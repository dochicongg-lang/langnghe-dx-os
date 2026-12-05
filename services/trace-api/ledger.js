// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Nghiệp vụ Sổ thu chi xưởng cho chủ thể sản xuất (tham khảo Thông tư 152/2025/TT-BTC và minh chứng OCOP).
 * Toàn bộ là hàm THUẦN (không đụng mạng hay CSDL) để unit test độc lập.
 */
const fs = require("node:fs");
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

/** Xuất sổ S1a-HKD hoặc S3-HKD sang CSV kèm UTF-8 BOM để mở trực tiếp bằng Excel tiếng Việt. */
function exportBookCsv(entries, { bookCode = "S1a-HKD", ownerName = "", from = "", to = "" } = {}) {
  const targetType = bookCode === "S3-HKD" ? "expense" : "income";
  const rows = (entries ?? []).filter((e) => !e.voided_at && e.entry_type === targetType);
  const header =
    targetType === "income"
      ? ["Ngay ghi so", "Ma so", "Ma lo san pham", "Kenh ban", "Khach hang / Doi tac", "So luong", "Don gia (VND)", "Doanh thu (VND)", "Da thu (VND)", "Cong no con lai (VND)", "Hinh thuc TT", "Ghi chu"]
      : ["Ngay ghi so", "Ma so", "Ma lo san pham", "Nhom chi phi", "Nha cung cap", "So luong", "Hong/vo", "Chi phi (VND)", "Hinh thuc TT", "Canh bao chung tu >=5tr", "Ghi chu"];

  const lines = [
    [`So ke toan tham khao ${bookCode} (TT 152/2025/TT-BTC)`, `Chu the: ${ownerName}`, `Ky: ${from || "tu dau"} -> ${to || "hien tai"}`].map(csvCell).join(","),
    header.map(csvCell).join(","),
  ];

  for (const e of rows) {
    const amt = Number(e.amount_vnd ?? 0);
    const paid = Number(e.paid_amount_vnd ?? 0);
    const day = formatDateStr(e.occurred_on);
    const cols =
      targetType === "income"
        ? [day, bookCode, e.product_code ?? "", e.channel ?? "", e.counterparty_name ?? "", e.quantity ?? 0, e.unit_price_vnd ?? 0, amt, paid, Math.max(0, amt - paid), e.payment_method, e.note ?? ""]
        : [day, bookCode, e.product_code ?? "", e.category_key ?? "", e.counterparty_name ?? "", e.quantity ?? 0, e.defective_qty ?? 0, amt, e.payment_method, e.payment_method === "cash" && amt >= 5000000 ? "CO" : "KHONG", e.note ?? ""];
    lines.push(cols.map(csvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function fmtMoneyAscii(v) {
  return `${Math.round(Number(v ?? 0)).toLocaleString("en-US")} VND`;
}

/** Xuất PDF Sổ doanh thu/chi phí hoặc Bản tóm tắt tài chính đính kèm hồ sơ OCOP (trả `{ buffer, sha256 }`). */
function buildLedgerSummaryPdf({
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
  const lines = [];
  lines.push({ size: 13, bold: true, text: `BAO CAO SO THU CHI XUONG (${bookCode}) - HO TRO HO SO OCOP` });
  lines.push({ size: 9, text: "Nen tang Lang Nghe So (DX-OS Open-Core) - Tham khao TT 152/2025/TT-BTC & QD 26/2026/QD-TTg" });
  lines.push({ size: 10, text: "--------------------------------------------------------------------------------" });
  lines.push({ size: 10, text: `Chu the: ${ownerName}   |   HTX: ${coopCode || "Khong gan HTX"}` });
  lines.push({ size: 10, text: `Ky bao cao: ${from || "Tu dau"} den ${to || "Hien tai"}   |   Bo quy tac: ${profile?.name ?? "vn-hkd-2026"}` });
  if (profile?.verified === false) {
    lines.push({ size: 9, text: "Luu y: Nguong thue va mau so la tham khao, can doi chieu co quan thue khi ke khai chinh thuc." });
  }
  lines.push({ size: 10, text: "" });
  lines.push({ size: 11, bold: true, text: "I. TONG HOP KET QUA SAN XUAT KINH DOANH" });
  lines.push({ size: 10, text: `Tong doanh thu (${summary.entries_count} but toan hoat dong): ${fmtMoneyAscii(summary.total_income_vnd)}` });
  lines.push({ size: 10, text: `Tong chi phi san xuat: ${fmtMoneyAscii(summary.total_expense_vnd)}` });
  lines.push({ size: 10, bold: true, text: `Loi nhuan rong thuc nhan: ${fmtMoneyAscii(summary.net_profit_vnd)} (Bien lai: ${summary.profit_margin_pct}%)` });
  lines.push({ size: 10, text: `Cong no con phai thu: ${fmtMoneyAscii(summary.outstanding_receivable_vnd)} (Qua han: ${summary.overdue_receivable_count})` });
  lines.push({ size: 10, text: `Doanh thu luy ke nam: ${fmtMoneyAscii(summary.annual_revenue_vnd)} / Nguong ${fmtMoneyAscii(summary.tax_threshold_vnd)} (${Math.round(summary.tax_threshold_ratio * 100)}%)` });

  if (summary.by_channel?.length) {
    lines.push({ size: 10, text: "" });
    lines.push({ size: 11, bold: true, text: "II. PHAN BO DOANH THU THEO KENH BAN (MINH CHUNG TIEP THI OCOP)" });
    for (const c of summary.by_channel) {
      lines.push({ size: 9, text: `- Kenh ${c.channel}: ${fmtMoneyAscii(c.revenue_vnd)} (${c.share_pct}% | ${c.orders} don | ${c.units_sold} sp)` });
    }
  }

  if (summary.by_product?.length) {
    lines.push({ size: 10, text: "" });
    lines.push({ size: 11, bold: true, text: "III. DONG TIEN THUC GHI NHAN THEO LO SAN PHAM & KY THUAT IOT" });
    for (const p of summary.by_product.slice(0, 15)) {
      const iotTxt = p.kiln_verdict ? ` | IoT: ${p.kiln_verdict}` : "";
      lines.push({ size: 9, text: `- ${p.product_code}: Da thu ${fmtMoneyAscii(p.received_vnd)} | Da chi ${fmtMoneyAscii(p.paid_vnd)} | Dong tien rong ${fmtMoneyAscii(p.net_cashflow_vnd)}${iotTxt}` });
    }
  }

  const targetType = bookCode === "S3-HKD" ? "expense" : "income";
  const detailRows = (entries ?? []).filter((e) => !e.voided_at && e.entry_type === targetType).slice(0, 35);
  if (detailRows.length) {
    lines.push({ size: 10, text: "" });
    lines.push({ size: 11, bold: true, text: `IV. CHI TIET SO ${bookCode} (${detailRows.length} dong gan nhat)` });
    for (const e of detailRows) {
      const partner = hideCounterparties ? "Da an doi tac" : (e.counterparty_name || "-");
      const line = `${formatDateStr(e.occurred_on)} | ${e.product_code || "-"} | ${e.channel || e.category_key} | ${partner} | ${fmtMoneyAscii(e.amount_vnd)}`;
      for (const wl of wrapLine(line, 86)) lines.push({ size: 8, text: wl });
    }
  }

  lines.push({ size: 10, text: "" });
  lines.push({ size: 9, text: `Xuat bao cao luc: ${generatedAt}` });
  return renderPdf(lines);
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
