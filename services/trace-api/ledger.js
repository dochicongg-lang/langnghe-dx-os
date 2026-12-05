// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Nghiệp vụ Sổ thu chi xưởng cho chủ thể sản xuất (tham khảo Thông tư 152/2025/TT-BTC và minh chứng OCOP).
 * Toàn bộ là hàm THUẦN (không đụng mạng hay CSDL) để unit test độc lập.
 */
const fs = require("node:fs");
const crypto = require("node:crypto");
const PDFDocument = require("pdfkit");
const { renderPdf, wrapLine } = require("./pdf");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateProfiles(cfg) {
  if (!cfg || typeof cfg !== "object" || !cfg.defaultProfile || !cfg.profiles || typeof cfg.profiles !== "object") {
    throw new Error("ledger-profiles.json: thiếu defaultProfile hoặc profiles");
  }
  if (!cfg.profiles[cfg.defaultProfile]) {
    throw new Error(`ledger-profiles.json: không tìm thấy defaultProfile "${cfg.defaultProfile}"`);
  }
  for (const [key, p] of Object.entries(cfg.profiles)) {
    if (!p.name || !Array.isArray(p.books) || !Array.isArray(p.channels) || !Array.isArray(p.paymentMethods)) {
      throw new Error(`ledger-profiles.json[${key}]: thiếu books, channels hoặc paymentMethods`);
    }
    if (!p.thresholds || typeof p.thresholds.annualRevenueTaxNoticeVnd !== "number") {
      throw new Error(`ledger-profiles.json[${key}]: thiếu thresholds`);
    }
  }
  return cfg;
}

function loadProfiles(file) {
  return validateProfiles(JSON.parse(fs.readFileSync(file, "utf8")));
}

function getProfile(cfg, key) {
  const k = key && cfg.profiles[key] ? key : cfg.defaultProfile;
  return { key: k, ...cfg.profiles[k] };
}

function isIsoDate(s) {
  if (!DATE_RE.test(String(s ?? ""))) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function cleanText(v, max = 200) {
  return String(v ?? "").trim().slice(0, max);
}

function nonNegInt(v, label) {
  if (v === undefined || v === null || v === "") return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) throw new Error(`${label} phải là số nguyên không âm`);
  return n;
}

/**
 * Kiểm tra và chuẩn hóa dữ liệu bút toán thu/chi mới.
 * Tự suy `book_code` (income -> S1a-HKD, expense -> S3-HKD) và tính `amount_vnd` nếu nhập SL x đơn giá.
 */
function validateEntryInput(body, { profile, sectorDef, now = new Date() }) {
  if (!body || typeof body !== "object") throw new Error("Dữ liệu bút toán không hợp lệ");
  const entryType = String(body.entry_type ?? "").trim();
  if (entryType !== "income" && entryType !== "expense") throw new Error("entry_type phải là 'income' hoặc 'expense'");
  const bookCode = entryType === "income" ? "S1a-HKD" : "S3-HKD";

  const quantity = nonNegInt(body.quantity, "Số lượng");
  const defectiveQty = nonNegInt(body.defective_qty, "Số lượng hỏng/vỡ");
  if (defectiveQty > quantity && quantity > 0) throw new Error("Số lượng hỏng/vỡ không được vượt quá tổng số lượng");
  const unitPriceVnd = nonNegInt(body.unit_price_vnd, "Đơn giá");

  let amountVnd;
  if (body.amount_vnd !== undefined && body.amount_vnd !== null && body.amount_vnd !== "") {
    amountVnd = nonNegInt(body.amount_vnd, "Thành tiền");
  } else if (quantity > 0 && unitPriceVnd > 0) {
    amountVnd = quantity * unitPriceVnd;
  } else {
    throw new Error("Cần nhập số tiền (amount_vnd) hoặc số lượng và đơn giá");
  }
  if (amountVnd <= 0) throw new Error("Số tiền phải lớn hơn 0");

  const paidRaw = body.paid_amount_vnd === undefined || body.paid_amount_vnd === null || body.paid_amount_vnd === ""
    ? amountVnd
    : nonNegInt(body.paid_amount_vnd, "Số tiền đã thanh toán");
  if (paidRaw > amountVnd) throw new Error("Số tiền đã thanh toán không được lớn hơn tổng tiền");

  const validMethods = new Set(profile.paymentMethods.map((m) => m.key));
  const paymentMethod = String(body.payment_method ?? "cash").trim();
  if (!validMethods.has(paymentMethod)) throw new Error("Phương thức thanh toán không hợp lệ");

  let channel = null;
  if (entryType === "income") {
    const validChannels = new Set(profile.channels.map((c) => c.key));
    channel = String(body.channel ?? profile.channels[0]?.key ?? "tai-xuong").trim();
    if (!validChannels.has(channel)) throw new Error("Kênh bán không hợp lệ trong cấu hình");
  }

  let categoryKey = cleanText(body.category_key, 40);
  if (entryType === "expense") {
    const allowedCost = new Set((sectorDef?.costCategories ?? []).map((c) => c.key));
    if (!categoryKey) categoryKey = sectorDef?.costCategories?.[0]?.key ?? "chi-phi-khac";
    else if (allowedCost.size > 0 && !allowedCost.has(categoryKey)) throw new Error("Nhóm chi phí không thuộc cấu hình ngành");
  } else {
    categoryKey = categoryKey || "ban-hang";
  }

  const occurredOn = body.occurred_on ? String(body.occurred_on).trim() : now.toISOString().slice(0, 10);
  if (!isIsoDate(occurredOn)) throw new Error("occurred_on phải có dạng YYYY-MM-DD");

  let dueDate = null;
  if (body.due_date !== undefined && body.due_date !== null && String(body.due_date).trim() !== "") {
    dueDate = String(body.due_date).trim();
    if (!isIsoDate(dueDate)) throw new Error("due_date phải có dạng YYYY-MM-DD");
  }

  const productCode = cleanText(body.product_code, 40) || null;
  const productCategory = cleanText(body.product_category, 100);
  const counterpartyName = cleanText(body.counterparty_name, 160);
  const note = cleanText(body.note, 500);

  const nonCashWarning =
    entryType === "expense" &&
    paymentMethod === "cash" &&
    amountVnd >= Number(profile.thresholds.nonCashExpenseMinVnd ?? 5000000);

  return {
    entry_type: entryType,
    book_code: bookCode,
    product_code: productCode,
    product_category: productCategory,
    category_key: categoryKey,
    channel,
    counterparty_name: counterpartyName,
    quantity,
    defective_qty: defectiveQty,
    unit_price_vnd: unitPriceVnd,
    amount_vnd: amountVnd,
    paid_amount_vnd: paidRaw,
    payment_method: paymentMethod,
    due_date: dueDate,
    occurred_on: occurredOn,
    note,
    non_cash_warning: nonCashWarning,
  };
}

function formatDateStr(v) {
  if (!v) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

/**
 * Tổng hợp sổ thu chi: lãi/lỗ, công nợ, ngưỡng doanh thu năm, phân tích theo kênh & theo lô sản phẩm (gắn IoT + hao hụt).
 */
function summarizeLedger(entries, { profile, now = new Date(), kilnByProduct = new Map(), allYearIncomeVnd = null } = {}) {
  const active = (entries ?? []).filter((e) => !e.voided_at);
  const today = now.toISOString().slice(0, 10);
  const curYear = today.slice(0, 4);
  const thresholds = profile?.thresholds ?? { annualRevenueTaxNoticeVnd: 1_000_000_000, annualRevenueWarnRatio: 0.8, nonCashExpenseMinVnd: 5_000_000 };

  let totalIncome = 0;
  let totalExpense = 0;
  let outstandingReceivable = 0;
  let overdueReceivableCount = 0;
  let nonCashWarningCount = 0;
  let computedYearIncome = 0;

  const channelMap = new Map();
  const productMap = new Map();
  const monthMap = new Map();
  const sourceMap = new Map();
  let autoCount = 0;

  for (const e of active) {
    const srcKind = e.source_kind || "manual";
    sourceMap.set(srcKind, (sourceMap.get(srcKind) ?? 0) + 1);
    if (srcKind !== "manual") autoCount += 1;
    const amt = Number(e.amount_vnd ?? 0);
    const paid = Number(e.paid_amount_vnd ?? 0);
    const qty = Number(e.quantity ?? 0);
    const day = formatDateStr(e.occurred_on);
    const ym = day.slice(0, 7);
    const due = formatDateStr(e.due_date);

    let m = monthMap.get(ym);
    if (!m) monthMap.set(ym, (m = { month: ym, income_vnd: 0, expense_vnd: 0, net_profit_vnd: 0 }));

    if (e.entry_type === "income") {
      totalIncome += amt;
      m.income_vnd += amt;
      if (day.startsWith(curYear)) computedYearIncome += amt;
      const owed = Math.max(0, amt - paid);
      outstandingReceivable += owed;
      if (owed > 0 && due && due < today) overdueReceivableCount += 1;

      const chKey = e.channel || "khac";
      let ch = channelMap.get(chKey);
      if (!ch) channelMap.set(chKey, (ch = { channel: chKey, revenue_vnd: 0, orders: 0, units_sold: 0 }));
      ch.revenue_vnd += amt;
      ch.orders += 1;
      ch.units_sold += qty;
    } else {
      totalExpense += amt;
      m.expense_vnd += amt;
      if (e.payment_method === "cash" && amt >= Number(thresholds.nonCashExpenseMinVnd ?? 5_000_000)) {
        nonCashWarningCount += 1;
      }
    }

    if (e.product_code) {
      let pr = productMap.get(e.product_code);
      if (!pr) {
        productMap.set(e.product_code, (pr = {
          product_code: e.product_code,
          product_category: e.product_category || "",
          income_vnd: 0,
          expense_vnd: 0,
          received_vnd: 0,
          paid_vnd: 0,
          net_cashflow_vnd: 0,
          units_sold: 0,
          kiln_verdict: null,
          kiln_note: null,
          valuation_note: "Số liệu dòng tiền thực ghi nhận; giá trị nghệ thuật và định giá do nghệ nhân quyết định.",
        }));
      }
      if (e.entry_type === "income") {
        pr.income_vnd += amt;
        pr.received_vnd += paid;
        pr.units_sold += qty;
      } else {
        pr.expense_vnd += amt;
        pr.paid_vnd += paid;
      }
    }
  }

  for (const m of monthMap.values()) m.net_profit_vnd = m.income_vnd - m.expense_vnd;

  const byProduct = [];
  for (const pr of productMap.values()) {
    pr.net_cashflow_vnd = pr.received_vnd - pr.paid_vnd;
    const iot = kilnByProduct instanceof Map ? kilnByProduct.get(pr.product_code) : null;
    if (iot) {
      pr.kiln_verdict = iot.verdict ?? null;
      pr.kiln_note = iot.summary ?? null;
    }
    byProduct.push(pr);
  }
  byProduct.sort((a, b) => b.income_vnd - a.income_vnd);

  const byChannel = [...channelMap.values()]
    .map((c) => ({
      ...c,
      share_pct: totalIncome > 0 ? Math.round((c.revenue_vnd / totalIncome) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.revenue_vnd - a.revenue_vnd);

  const annualRevenue = allYearIncomeVnd !== null && allYearIncomeVnd !== undefined ? Number(allYearIncomeVnd) : computedYearIncome;
  const taxThreshold = Number(thresholds.annualRevenueTaxNoticeVnd || 1_000_000_000);
  const taxRatio = Math.round((annualRevenue / taxThreshold) * 1000) / 1000;
  const warnRatio = Number(thresholds.annualRevenueWarnRatio ?? 0.8);
  const taxNoticeLevel = taxRatio >= 1 ? "reached" : taxRatio >= warnRatio ? "approaching" : "ok";

  const netProfit = totalIncome - totalExpense;
  return {
    entries_count: active.length,
    automation_rate_pct: active.length > 0 ? Math.round((autoCount / active.length) * 1000) / 10 : 0,
    source_breakdown: Object.fromEntries(sourceMap.entries()),
    total_income_vnd: totalIncome,
    total_expense_vnd: totalExpense,
    net_profit_vnd: netProfit,
    profit_margin_pct: totalIncome > 0 ? Math.round((netProfit / totalIncome) * 1000) / 10 : 0,
    outstanding_receivable_vnd: outstandingReceivable,
    overdue_receivable_count: overdueReceivableCount,
    non_cash_warning_count: nonCashWarningCount,
    annual_revenue_vnd: annualRevenue,
    tax_threshold_vnd: taxThreshold,
    tax_threshold_ratio: taxRatio,
    tax_notice_level: taxNoticeLevel,
    by_channel: byChannel,
    by_product: byProduct,
    by_month: [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

function csvCell(v) {
  let s = String(v ?? "");
  if (typeof v !== "number" && /^[\t\r\n ]*[=+\-@]/.test(s)) {
    s = `'${s}`;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CHANNEL_VI = {
  "tai-xuong": "Tại xưởng",
  "dai-ly": "Đại lý / Khách sỉ",
  tmdt: "Thương mại điện tử",
  "hoi-cho": "Hội chợ / Triển lãm",
  khac: "Khác",
};

const PAYMENT_VI = {
  cash: "Tiền mặt",
  bank_transfer: "Chuyển khoản",
  vietqr: "Chuyển khoản",
  other: "Khác",
};

const CATEGORY_VI = {
  "nhien-lieu-nung": "Nhiên liệu nung",
  "nguyen-lieu": "Nguyên vật liệu",
  "nhan-cong": "Nhân công",
  "van-chuyen": "Vận chuyển & đóng gói",
  "bao-bi": "Bao bì & tem nhãn",
  khac: "Chi phí khác",
};

function fmtViDate(v) {
  const s = formatDateStr(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
}

function fmtMoneyVi(v) {
  return `${Math.round(Number(v ?? 0)).toLocaleString("vi-VN")} đ`;
}

function pickUnicodeFont() {
  const candidates = [
    ["/usr/share/fonts/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"],
    ["C:\\Windows\\Fonts\\arial.ttf", "C:\\Windows\\Fonts\\arialbd.ttf"],
    ["C:\\Windows\\Fonts\\segoeui.ttf", "C:\\Windows\\Fonts\\segoeuib.ttf"],
  ];
  for (const [reg, bold] of candidates) {
    if (fs.existsSync(reg)) return { regular: reg, bold: fs.existsSync(bold) ? bold : reg };
  }
  return null;
}

/** Xuất sổ doanh thu hoặc sổ chi phí sang CSV kèm UTF-8 BOM để mở trực tiếp bằng Excel tiếng Việt. */
function exportBookCsv(entries, { bookCode = "S1a-HKD", ownerName = "", from = "", to = "" } = {}) {
  const targetType = bookCode === "S3-HKD" ? "expense" : "income";
  const rows = (entries ?? []).filter((e) => !e.voided_at && e.entry_type === targetType);
  const title = targetType === "income" ? "SỔ DOANH THU XƯỞNG" : "SỔ CHI PHÍ SẢN XUẤT";
  const period = `${from ? fmtViDate(from) : "Từ đầu"} đến ${to ? fmtViDate(to) : "Hiện tại"}`;
  const header =
    targetType === "income"
      ? ["Ngày ghi sổ", "Sản phẩm / Lô", "Kênh bán", "Khách hàng / Đối tác", "Số lượng", "Đơn giá (VNĐ)", "Thành tiền (VNĐ)", "Đã thu (VNĐ)", "Còn nợ (VNĐ)", "Hình thức thanh toán", "Ghi chú"]
      : ["Ngày ghi sổ", "Sản phẩm / Lô", "Nhóm chi phí", "Nhà cung cấp", "Số lượng", "Hỏng / vỡ", "Thành tiền (VNĐ)", "Hình thức thanh toán", "Ghi chú"];

  const lines = [
    [title, `Chủ thể: ${ownerName}`, `Kỳ: ${period}`].map(csvCell).join(","),
    header.map(csvCell).join(","),
  ];

  for (const e of rows) {
    const amt = Number(e.amount_vnd ?? 0);
    const paid = Number(e.paid_amount_vnd ?? 0);
    const day = fmtViDate(e.occurred_on);
    const payTxt = PAYMENT_VI[e.payment_method] ?? e.payment_method ?? "";
    const cols =
      targetType === "income"
        ? [day, e.product_code || "Chung xưởng", CHANNEL_VI[e.channel] ?? e.channel ?? "", e.counterparty_name ?? "", e.quantity ?? 0, e.unit_price_vnd ?? 0, amt, paid, Math.max(0, amt - paid), payTxt, e.note ?? ""]
        : [day, e.product_code || "Chung xưởng", CATEGORY_VI[e.category_key] ?? e.category_key ?? "", e.counterparty_name ?? "", e.quantity ?? 0, e.defective_qty ?? 0, amt, payTxt, e.note ?? ""];
    lines.push(cols.map(csvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Xuất PDF bảng Sổ doanh thu/chi phí tiếng Việt có dấu (trả `{ buffer, sha256 }`). */
async function buildLedgerSummaryPdf({
  ownerName,
  coopCode = "",
  profile,
  summary,
  entries = [],
  bookCode = "S1a-HKD",
  from = "",
  to = "",
  hideCounterparties = false,
  generatedAt = new Date().toISOString(),
}) {
  const fonts = pickUnicodeFont();
  if (!fonts) {
    const lines = [
      { size: 13, bold: true, text: `SO THU CHI (${bookCode}) - ${ownerName}` },
      { size: 10, text: `Tong thu: ${Math.round(summary.total_income_vnd)} | Tong chi: ${Math.round(summary.total_expense_vnd)}` },
    ];
    return renderPdf(lines);
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, pdfVersion: "1.4" });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("error", reject);
    doc.on("end", () => {
      const buffer = Buffer.concat(chunks);
      const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
      resolve({ buffer, sha256 });
    });

    doc.registerFont("Regular", fonts.regular);
    doc.registerFont("Bold", fonts.bold);

    const targetType = bookCode === "S3-HKD" ? "expense" : "income";
    const reportTitle = targetType === "income" ? "SỔ DOANH THU XƯỞNG" : "SỔ CHI PHÍ SẢN XUẤT";
    const periodText = `${from ? fmtViDate(from) : "Từ đầu"} – ${to ? fmtViDate(to) : "Hiện tại"}`;
    const pageW = doc.page.width - 80; // 515.28pt

    // Thanh tiêu đề trên cùng
    doc.rect(40, 36, pageW, 56).fill("#faf8f5");
    doc.rect(40, 36, 5, 56).fill("#c04a1f");
    doc.font("Bold").fontSize(15).fillColor("#1c1917").text(reportTitle, 56, 46);
    doc.font("Regular").fontSize(9).fillColor("#57534e").text(
      `Chủ thể: ${ownerName}${coopCode ? `  ·  Hợp tác xã: ${coopCode}` : ""}  ·  Kỳ báo cáo: ${periodText}`,
      56,
      68,
    );

    // 4 ô tóm tắt
    const cards = [
      { label: "Tổng tiền đã thu", val: fmtMoneyVi(summary.total_income_vnd), color: "#047857" },
      { label: "Tổng tiền đã chi", val: fmtMoneyVi(summary.total_expense_vnd), color: "#1c1917" },
      { label: "Tiền lãi tạm tính", val: fmtMoneyVi(summary.net_profit_vnd), color: summary.net_profit_vnd >= 0 ? "#047857" : "#b91c1c" },
      { label: "Khách hàng còn nợ", val: fmtMoneyVi(summary.outstanding_receivable_vnd), color: "#c04a1f" },
    ];
    const gap = 8;
    const cardW = (pageW - gap * 3) / 4;
    let y = 106;
    cards.forEach((c, idx) => {
      const cx = 40 + idx * (cardW + gap);
      doc.roundedRect(cx, y, cardW, 44, 4).fillAndStroke("#ffffff", "#e7e5e4");
      doc.font("Regular").fontSize(7.5).fillColor("#78716c").text(c.label, cx + 8, y + 8, { width: cardW - 16 });
      doc.font("Bold").fontSize(10).fillColor(c.color).text(c.val, cx + 8, y + 22, { width: cardW - 16 });
    });

    y = 166;
    const detailRows = (entries ?? []).filter((e) => !e.voided_at && e.entry_type === targetType);
    doc.font("Bold").fontSize(10.5).fillColor("#1c1917").text(
      `Chi tiết giao dịch (${detailRows.length} khoản)`,
      40,
      y,
    );
    y += 18;

    const cols = [
      { label: "Ngày", w: 66, align: "left" },
      { label: "Nội dung / Sản phẩm", w: 185, align: "left" },
      { label: "Hình thức", w: 82, align: "left" },
      { label: "Trạng thái", w: 84, align: "left" },
      { label: "Số tiền", w: pageW - (66 + 185 + 82 + 84), align: "right" },
    ];

    function drawTableHeader(topY) {
      doc.rect(40, topY, pageW, 22).fill("#f5f5f4");
      doc.rect(40, topY, pageW, 22).strokeColor("#d6d3d1").lineWidth(0.5).stroke();
      let x = 40;
      doc.font("Bold").fontSize(8).fillColor("#44403c");
      for (const col of cols) {
        doc.text(col.label, x + 6, topY + 7, { width: col.w - 12, align: col.align });
        x += col.w;
      }
      return topY + 22;
    }

    y = drawTableHeader(y);

    if (!detailRows.length) {
      doc.rect(40, y, pageW, 26).strokeColor("#e7e5e4").lineWidth(0.5).stroke();
      doc.font("Regular").fontSize(8.5).fillColor("#78716c").text("Chưa có giao dịch nào trong kỳ này.", 48, y + 8);
      y += 26;
    } else {
      for (let i = 0; i < detailRows.length; i++) {
        const e = detailRows[i];
        const amt = Number(e.amount_vnd ?? 0);
        const paid = Number(e.paid_amount_vnd ?? 0);
        const owed = e.entry_type === "income" ? Math.max(0, amt - paid) : 0;
        const partner = hideCounterparties ? "" : e.counterparty_name;
        const contentParts = [e.product_code || "Chung xưởng", partner, e.note].filter(Boolean);
        const contentTxt = contentParts.join(" · ");
        const payTxt = PAYMENT_VI[e.payment_method] ?? e.payment_method ?? "";
        const statusTxt = owed > 0 ? `Còn nợ ${fmtMoneyVi(owed)}` : "Đầy đủ";
        const amtTxt = `${e.entry_type === "income" ? "+" : "-"}${fmtMoneyVi(amt)}`;

        doc.font("Regular").fontSize(8);
        const contentH = doc.heightOfString(contentTxt, { width: cols[1].w - 12 });
        const rowH = Math.max(22, contentH + 10);

        if (y + rowH > doc.page.height - 52) {
          doc.addPage();
          y = 40;
          y = drawTableHeader(y);
        }

        doc.rect(40, y, pageW, rowH).fill(i % 2 === 1 ? "#fcfbf9" : "#ffffff");
        doc.rect(40, y, pageW, rowH).strokeColor("#e7e5e4").lineWidth(0.5).stroke();

        const cells = [fmtViDate(e.occurred_on), contentTxt, payTxt, statusTxt, amtTxt];
        let x = 40;
        cells.forEach((txt, ci) => {
          doc.font(ci === 4 ? "Bold" : "Regular")
            .fontSize(8)
            .fillColor(ci === 4 ? (e.entry_type === "income" ? "#047857" : "#1c1917") : "#292524")
            .text(txt, x + 6, y + 6, { width: cols[ci].w - 12, align: cols[ci].align });
          x += cols[ci].w;
        });
        y += rowH;
      }
    }

    const exportedAt = new Date(generatedAt).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    doc.font("Regular").fontSize(7.5).fillColor("#78716c").text(
      `Xuất từ Làng Nghề Số lúc ${exportedAt}`,
      40,
      Math.min(y + 14, doc.page.height - 34),
    );

    doc.end();
  });
}

module.exports = {
  loadProfiles,
  validateProfiles,
  getProfile,
  validateEntryInput,
  summarizeLedger,
  exportBookCsv,
  buildLedgerSummaryPdf,
  isIsoDate,
};
