// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Bộ đọc & đối soát tự động (Cách 4):
 *   1. Hóa đơn điện tử chuẩn XML theo Quyết định 1450/QĐ-TCT (Nghị định 123/2020/NĐ-CP) — thuần Node.js, chặn XXE.
 *   2. Chuỗi QR trên hóa đơn điện tử (URL tra cứu Tổng cục Thuế/nhà cung cấp, chuỗi phân tách '|', hoặc TLV 2 số).
 *   3. Sao kê ngân hàng & báo cáo doanh thu sàn TMĐT dạng CSV (tự dò header, làm sạch tiền Việt, đối soát mã DXOS-* trả công nợ).
 */
const crypto = require("node:crypto");

const MAX_INPUT_BYTES = 512 * 1024; // Giới hạn 512 KB chống DoS

const VI_FOLD = [
  [/[àáạảãâầấậẩẫăằắặẳẵ]/g, "a"],
  [/[èéẹẻẽêềếệểễ]/g, "e"],
  [/[ìíịỉĩ]/g, "i"],
  [/[òóọỏõôồốộổỗơờớợởỡ]/g, "o"],
  [/[ùúụủũưừứựửữ]/g, "u"],
  [/[ỳýỵỷỹ]/g, "y"],
  [/đ/g, "d"],
];

function foldVi(s) {
  let out = String(s ?? "").normalize("NFC").toLowerCase();
  for (const [re, rep] of VI_FOLD) out = out.replace(re, rep);
  return out;
}

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s), "utf8").digest("hex");
}

function decodeXmlEntities(s) {
  return String(s ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .trim();
}

function tagText(xmlBlock, tagName) {
  if (!xmlBlock) return "";
  const re = new RegExp(`<(?:[\\w-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tagName}>`, "i");
  const m = re.exec(xmlBlock);
  return m ? decodeXmlEntities(m[1]) : "";
}

function tagAll(xmlBlock, tagName) {
  if (!xmlBlock) return [];
  const re = new RegExp(`<(?:[\\w-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tagName}>`, "gi");
  const out = [];
  let m;
  while ((m = re.exec(xmlBlock)) !== null) out.push(m[1]);
  return out;
}

function parseMoneyNumber(raw) {
  if (raw === null || raw === undefined) return 0;
  let s = String(raw).trim();
  if (!s) return 0;
  const neg = s.startsWith("-") || (s.startsWith("(") && s.endsWith(")"));
  s = s.replace(/[^\d.,]/g, "");
  if (!s) return 0;
  // Định dạng VN: 6.500.000 hoặc 6.500.000,00 hoặc EN: 6,500,000.00
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, "");
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    s = s.replace(",", ".");
  } else {
    s = s.replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".");
  }
  const n = Math.round(Number(s));
  if (!Number.isFinite(n)) return 0;
  return neg ? -Math.abs(n) : Math.abs(n);
}

function normalizeDate(raw, fallback = new Date().toISOString().slice(0, 10)) {
  const s = String(raw ?? "").trim();
  if (!s) return fallback;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return fallback;
}

function mapPaymentMethod(raw) {
  const f = foldVi(raw);
  if (!f) return "other";
  if (f.includes("ck") || f.includes("chuyen khoan") || f.includes("the") || f.includes("qr") || f.includes("vi ")) return "bank_transfer";
  if (f.includes("tm") || f.includes("tien mat")) return "cash";
  return "other";
}

const COST_KEYWORDS = [
  { key: "nhien-lieu-nung", words: ["gas", "khi hoa long", "lpg", "cui", "than da", "than cui", "tien dien", "dien luc", "dien nang", "nhien lieu", "lo nung"] },
  { key: "dat-set", words: ["dat set", "cao lanh", "dat trang", "dat gom", "phoi lieu"] },
  { key: "men-mau", words: ["men gom", "men ran", "trang men", "mau ve", "oxit", "bot mau"] },
  { key: "to-nguyen-lieu", words: ["to tam", "soi to", "soi det", "keo tam", "lua moc"] },
  { key: "thuoc-nhuom", words: ["thuoc nhuom", "axit", "chuoi keo", "hoa chat nhuom", "tro chat"] },
  { key: "bao-bi-van-chuyen", words: ["bao bi", "thung carton", "xop no", "van chuyen", "cuoc xe", "giao hang", "buu chinh", "dong goi", "hop qua"] },
  { key: "nhan-cong-det", words: ["nhan cong det", "tho det", "cong det"] },
  { key: "nhan-cong", words: ["nhan cong", "tien cong", "tho vuot", "tho ve", "thue tho"] },
  { key: "hoan-tat", words: ["may vien", "theu", "hoan tat", "la ui"] },
];

/** Tự suy nhóm chi phí phù hợp với `sectorDef.costCategories` dựa trên mô tả hàng hóa / diễn giải. */
function classifyExpenseCategory(text, sectorDef) {
  const allowed = sectorDef?.costCategories ?? [];
  const allowedKeys = new Set(allowed.map((c) => c.key));
  const f = foldVi(text).replace(/\s+/g, " ").trim();
  for (const rule of COST_KEYWORDS) {
    if (allowedKeys.size && !allowedKeys.has(rule.key)) continue;
    const hit = rule.words.find((w) => new RegExp(`(?:^|\\b)${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\b|$)`).test(f));
    if (hit) {
      return {
        category_key: rule.key,
        confidence: "high",
        classify_reason: `Khớp từ khóa "${hit}"`,
      };
    }
  }
  for (const c of allowed) {
    const tokens = foldVi(c.label).split(/\s+/).filter((t) => t.length >= 3);
    const hit = tokens.find((t) => f.includes(t));
    if (hit) {
      return { category_key: c.key, confidence: "medium", classify_reason: `Khớp tên nhóm "${c.label}"` };
    }
  }
  const fallback = allowed.find((c) => c.key === "chi-phi-khac")?.key ?? allowed[0]?.key ?? "chi-phi-khac";
  return { category_key: fallback, confidence: "low", classify_reason: "Mặc định nhóm chi phí khác" };
}

function classifyIncomeChannel(text, profile) {
  const f = foldVi(text);
  const channels = new Set((profile?.channels ?? []).map((c) => c.key));
  if (/shopee|tiktok|lazada|postmart|voso|tiki|sendo/.test(f) && channels.has("san-tmdt")) {
    return { channel: "san-tmdt", confidence: "high", classify_reason: "Nhận diện từ sàn TMĐT" };
  }
  if (/livestream|live|facebook|zalo/.test(f) && channels.has("livestream")) {
    return { channel: "livestream", confidence: "medium", classify_reason: "Nhận diện đơn mạng xã hội / livestream" };
  }
  if (/dai ly|ban si|nha hang|khach san|hop dong/.test(f) && channels.has("ban-si")) {
    return { channel: "ban-si", confidence: "medium", classify_reason: "Nhận diện đơn bán sỉ / đại lý" };
  }
  if (/qua tang|dat rieng|doanh nghiep/.test(f) && channels.has("dat-hang-rieng")) {
    return { channel: "dat-hang-rieng", confidence: "medium", classify_reason: "Nhận diện đơn đặt riêng" };
  }
  return { channel: profile?.channels?.[0]?.key ?? "tai-xuong", confidence: "low", classify_reason: "Kênh bán mặc định" };
}

/**
 * Đọc file XML Hóa đơn điện tử chuẩn QĐ 1450/QĐ-TCT (Nghị định 123/2020/NĐ-CP).
 * Chặn XXE (`<!DOCTYPE`, `<!ENTITY`). Trả `{ source_kind, warnings, rows }`.
 */
function parseEinvoiceXml(xmlText, { sectorDef, profile, existingRefs = new Set() } = {}) {
  const raw = String(xmlText ?? "");
  if (Buffer.byteLength(raw, "utf8") > MAX_INPUT_BYTES) throw new Error("Tệp XML vượt quá giới hạn 512 KB");
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw new Error("Từ chối tệp XML chứa khai báo DTD/ENTITY không an toàn");
  if (!/<(?:\w+:)?(HDon|DLHDon)\b/i.test(raw)) throw new Error("Không đúng cấu trúc XML hóa đơn điện tử QĐ 1450 (<HDon>/<DLHDon>)");

  const ttChung = tagText(raw, "TTChung") ? raw.match(/<(?:\w+:)?TTChung[\s\S]*?<\/(?:\w+:)?TTChung>/i)?.[0] : raw;
  const nBan = raw.match(/<(?:\w+:)?NBan[\s\S]*?<\/(?:\w+:)?NBan>/i)?.[0] ?? "";
  const tToan = raw.match(/<(?:\w+:)?TToan[\s\S]*?<\/(?:\w+:)?TToan>/i)?.[0] ?? "";

  const khms = tagText(ttChung, "KHMSHDon");
  const khhd = tagText(ttChung, "KHHDon");
  const shdon = tagText(ttChung, "SHDon");
  const nlap = normalizeDate(tagText(ttChung, "NLap"));
  const httt = tagText(ttChung, "HTTToan");
  const sellerName = tagText(nBan, "Ten") || "Nhà cung cấp trên HĐĐT";
  const sellerMst = tagText(nBan, "MST");
  const mccqt = tagText(raw, "MCCQT");

  const totalAmount = parseMoneyNumber(tagText(tToan, "TgTTTBSo") || tagText(tToan, "TgTCThue"));
  if (totalAmount <= 0) throw new Error("Không đọc được tổng tiền thanh toán (<TgTTTBSo>) hợp lệ từ hóa đơn");

  const items = tagAll(raw, "HHDVu").map((block) => ({
    name: tagText(block, "THHDVu"),
    unit: tagText(block, "DVTinh"),
    qty: Number(tagText(block, "SLuong") || 0) || 0,
    amount: parseMoneyNumber(tagText(block, "ThTien")),
  }));

  const desc = items.map((i) => i.name).filter(Boolean).join("; ") || sellerName;
  const totalQty = items.reduce((a, i) => a + (i.qty > 0 ? Math.round(i.qty) : 0), 0);
  const cls = classifyExpenseCategory(`${sellerName} ${desc}`, sectorDef);
  const pm = mapPaymentMethod(httt);
  const nonCashMin = Number(profile?.thresholds?.nonCashExpenseMinVnd ?? 5_000_000);
  const nonCashWarn = pm === "cash" && totalAmount >= nonCashMin;

  const refKey = `HD:${sha256Hex(`${sellerMst}|${khms}|${khhd}|${shdon}|${nlap}|${totalAmount}`).slice(0, 24)}`;
  const duplicate = existingRefs.has(refKey);

  return {
    source_kind: "einvoice_xml",
    warnings: nonCashWarn ? ["Hóa đơn tiền mặt từ 5 triệu đồng trở lên: nên kiểm tra chứng từ thanh toán không dùng tiền mặt."] : [],
    rows: [
      {
        preview_id: "xml-1",
        action: "create",
        entry_type: "expense",
        book_code: "S3-HKD",
        sector: sectorDef?.key ?? "gom",
        category_key: cls.category_key,
        channel: null,
        counterparty_name: sellerName.slice(0, 160),
        quantity: totalQty,
        unit_price_vnd: totalQty > 0 ? Math.round(totalAmount / totalQty) : totalAmount,
        amount_vnd: totalAmount,
        paid_amount_vnd: totalAmount,
        payment_method: pm,
        occurred_on: nlap,
        note: `HĐĐT ${khhd}-${shdon}${sellerMst ? ` (MST ${sellerMst})` : ""}: ${desc}`.slice(0, 480),
        external_ref: refKey,
        duplicate,
        non_cash_warning: nonCashWarn,
        confidence: cls.confidence,
        classify_reason: cls.classify_reason,
        invoice_meta: {
          khmshdon: khms,
          khhdon: khhd,
          shdon,
          seller_mst: sellerMst,
          tax_authority_coded: Boolean(mccqt),
          mccqt: mccqt.slice(0, 40),
          items: items.slice(0, 20),
        },
      },
    ],
  };
}

/**
 * Bóc tách chuỗi QR trên hóa đơn điện tử Việt Nam (URL tra cứu / chuỗi phân tách '|' / TLV 2 chữ số).
 */
function parseEinvoiceQr(qrText, { sectorDef, profile, existingRefs = new Set() } = {}) {
  const raw = String(qrText ?? "").trim();
  if (!raw) throw new Error("Chuỗi QR hóa đơn trống");
  if (raw.length > 4096) throw new Error("Chuỗi QR quá dài");

  let mst = "";
  let khhd = "";
  let shdon = "";
  let nlap = new Date().toISOString().slice(0, 10);
  let amount = 0;
  let sellerName = "";
  let httt = "";

  if (/^https?:\/\//i.test(raw)) {
    const u = new URL(raw);
    const q = u.searchParams;
    mst = q.get("mst") ?? q.get("nbmst") ?? q.get("tin") ?? "";
    khhd = q.get("khhdon") ?? q.get("serial") ?? q.get("kh") ?? "";
    shdon = q.get("shdon") ?? q.get("no") ?? q.get("so") ?? "";
    nlap = normalizeDate(q.get("nlap") ?? q.get("date") ?? q.get("tdlap") ?? "", nlap);
    amount = parseMoneyNumber(q.get("tgtttbso") ?? q.get("total") ?? q.get("amount") ?? "0");
    sellerName = q.get("ten") ?? q.get("seller") ?? u.hostname;
    httt = q.get("httt") ?? "";
  } else if (raw.includes("|")) {
    const parts = raw.split("|").map((p) => p.trim());
    // Dạng bảng kê phổ biến: MST|KHHDon|SHDon|NLap|TgTTTBSo|[TenNBan]|[HTTToan]
    mst = parts[0] ?? "";
    khhd = parts[1] ?? "";
    shdon = parts[2] ?? "";
    nlap = normalizeDate(parts[3] ?? "", nlap);
    amount = parseMoneyNumber(parts[4] ?? "0");
    sellerName = parts[5] ?? "";
    httt = parts[6] ?? "";
  } else if (/^\d{4}/.test(raw)) {
    // Chuỗi TLV 2 chữ số (ID + LEN + VAL)
    const tags = {};
    let i = 0;
    while (i + 4 <= raw.length) {
      const id = raw.slice(i, i + 2);
      const len = Number(raw.slice(i + 2, i + 4));
      if (!Number.isInteger(len) || len <= 0 || i + 4 + len > raw.length) break;
      tags[id] = raw.slice(i + 4, i + 4 + len);
      i += 4 + len;
    }
    mst = tags["01"] ?? tags["02"] ?? "";
    khhd = tags["03"] ?? "";
    shdon = tags["04"] ?? "";
    nlap = normalizeDate(tags["05"] ?? "", nlap);
    amount = parseMoneyNumber(tags["06"] ?? tags["07"] ?? "0");
    sellerName = tags["08"] ?? "";
  } else {
    throw new Error("Không nhận dạng được định dạng mã QR hóa đơn điện tử");
  }

  if (amount <= 0) {
    throw new Error("Mã QR chỉ chứa đường dẫn tra cứu chưa kèm số tiền; hãy tải tệp XML gốc của hóa đơn hoặc nhập số tiền");
  }

  const cls = classifyExpenseCategory(sellerName, sectorDef);
  const pm = mapPaymentMethod(httt || "CK");
  const nonCashMin = Number(profile?.thresholds?.nonCashExpenseMinVnd ?? 5_000_000);
  const nonCashWarn = pm === "cash" && amount >= nonCashMin;
  const refKey = `HDQR:${sha256Hex(`${mst}|${khhd}|${shdon}|${nlap}|${amount}`).slice(0, 24)}`;

  return {
    source_kind: "einvoice_qr",
    warnings: nonCashWarn ? ["Khoản chi tiền mặt ≥ 5 triệu đồng cần lưu ý chứng từ thanh toán."] : [],
    rows: [
      {
        preview_id: "qr-1",
        action: "create",
        entry_type: "expense",
        book_code: "S3-HKD",
        sector: sectorDef?.key ?? "gom",
        category_key: cls.category_key,
        channel: null,
        counterparty_name: (sellerName || (mst ? `MST ${mst}` : "Nhà cung cấp HĐĐT")).slice(0, 160),
        quantity: 0,
        unit_price_vnd: amount,
        amount_vnd: amount,
        paid_amount_vnd: amount,
        payment_method: pm,
        occurred_on: nlap,
        note: `QR HĐĐT ${[khhd, shdon].filter(Boolean).join("-")}${mst ? ` (MST ${mst})` : ""}`.trim(),
        external_ref: refKey,
        duplicate: existingRefs.has(refKey),
        non_cash_warning: nonCashWarn,
        confidence: cls.confidence,
        classify_reason: cls.classify_reason,
        invoice_meta: { khhdon: khhd, shdon, seller_mst: mst, raw_kind: /^https?:\/\//i.test(raw) ? "url" : raw.includes("|") ? "pipe" : "tlv" },
      },
    ],
  };
}

function splitCsvLine(line, sep) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectCsvHeader(lines) {
  for (let i = 0; i < Math.min(15, lines.length); i++) {
    const line = lines[i];
    const sep = (line.match(/;/g)?.length ?? 0) > (line.match(/,/g)?.length ?? 0) ? ";" : ",";
    const cols = splitCsvLine(line, sep).map(foldVi);
    const hasDate = cols.some((c) => /ngay|date|thoi gian/.test(c));
    const hasMoney = cols.some((c) => /ghi co|ghi no|tien|so tien|credit|debit|amount|doanh thu|chi phi/.test(c));
    if (hasDate && hasMoney) return { headerIdx: i, sep, cols };
  }
  return null;
}

/**
 * Đọc sao kê ngân hàng hoặc báo cáo sàn TMĐT (CSV UTF-8), tự đối soát mã `DXOS-...` với công nợ đang mở.
 */
function parseStatementCsv(csvText, { ownerUsername = "", sectorDef, profile, existingRefs = new Set(), openReceivables = [], knownProductCodes = [] } = {}) {
  const clean = String(csvText ?? "").replace(/^\uFEFF/, "");
  if (Buffer.byteLength(clean, "utf8") > MAX_INPUT_BYTES) throw new Error("Tệp CSV vượt quá giới hạn 512 KB");
  const lines = clean.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) throw new Error("Tệp CSV không đủ dòng dữ liệu");

  const detected = detectCsvHeader(lines);
  if (!detected) throw new Error("Không tìm thấy dòng tiêu đề Ngày & Số tiền trong tệp sao kê CSV");

  const { headerIdx, sep, cols } = detected;
  const idxDate = cols.findIndex((c) => /ngay|date|thoi gian/.test(c));
  const idxCredit = cols.findIndex((c) => /ghi co|tien vao|credit|thu|doanh thu/.test(c));
  const idxDebit = cols.findIndex((c) => /ghi no|tien ra|debit|chi phi/.test(c));
  const idxAmount = cols.findIndex((c) => /so tien|amount|gia tri/.test(c));
  const idxDesc = cols.findIndex((c) => /noi dung|dien giai|mo ta|description|memo|chi tiet/.test(c));
  const idxPartner = cols.findIndex((c) => /doi tac|khach hang|nguoi gui|nguoi nhan|counterparty/.test(c));
  const idxFee = cols.findIndex((c) => /phi san|phi dich vu|phi van chuyen|platform fee|shipping fee/.test(c));

  const codeSet = new Set((knownProductCodes ?? []).map((c) => String(c).toUpperCase()));
  const rows = [];
  const warnings = [];

  for (let i = headerIdx + 1; i < lines.length && rows.length < 200; i++) {
    const cells = splitCsvLine(lines[i], sep);
    const occurredOn = normalizeDate(cells[idxDate], "");
    if (!occurredOn) continue;

    let entryType = null;
    let amount = 0;
    if (idxCredit >= 0 || idxDebit >= 0) {
      const cr = idxCredit >= 0 ? parseMoneyNumber(cells[idxCredit]) : 0;
      const db = idxDebit >= 0 ? parseMoneyNumber(cells[idxDebit]) : 0;
      if (cr > 0) {
        entryType = "income";
        amount = cr;
      } else if (db > 0) {
        entryType = "expense";
        amount = db;
      }
    } else if (idxAmount >= 0) {
      const rawAmtStr = String(cells[idxAmount] ?? "").trim();
      const signed = parseMoneyNumber(rawAmtStr);
      if (signed !== 0) {
        entryType = signed > 0 ? "income" : "expense";
        amount = Math.abs(signed);
      }
    }
    if (!entryType || amount <= 0) continue;

    const desc = (idxDesc >= 0 ? cells[idxDesc] : cells.join(" ")) || "";
    const partner = idxPartner >= 0 ? cells[idxPartner] : "";
    const normDesc = foldVi(desc).replace(/\s+/g, " ").trim();
    const refKey = `IMP:${sha256Hex(`${ownerUsername}|${occurredOn}|${entryType}|${amount}|${normDesc}`).slice(0, 24)}`;

    // Tìm mã đối soát DXOS-... hoặc mã lô hàng
    const recMatch = /\b(DXOS[- ][A-Z0-9-]+)\b/i.exec(desc);
    const matchedCode = recMatch ? recMatch[1].toUpperCase().replace(/\s+/g, "-") : null;
    let matchedProduct = null;
    for (const pc of codeSet) {
      if (desc.toUpperCase().includes(pc)) {
        matchedProduct = pc;
        break;
      }
    }

    let action = "create";
    let matchedReceivable = null;
    if (entryType === "income" && openReceivables.length) {
      if (matchedCode) {
        matchedReceivable = openReceivables.find((r) => r.reconcile_code && r.reconcile_code.toUpperCase() === matchedCode);
      }
      if (!matchedReceivable) {
        matchedReceivable = openReceivables.find((r) => {
          const owed = Math.max(0, Number(r.amount_vnd) - Number(r.paid_amount_vnd));
          const pName = foldVi(r.counterparty_name);
          return owed > 0 && amount <= owed && pName && normDesc.includes(pName);
        });
      }
      if (matchedReceivable) action = "settle_receivable";
    }

    const cls = entryType === "expense" ? classifyExpenseCategory(desc, sectorDef) : classifyIncomeChannel(desc, profile);
    rows.push({
      preview_id: `csv-${i}`,
      action,
      matched_receivable_id: matchedReceivable?.id ?? null,
      matched_receivable_label: matchedReceivable
        ? `Gạch nợ ${matchedReceivable.counterparty_name || matchedReceivable.product_code || `#${matchedReceivable.id}`}`
        : null,
      entry_type: entryType,
      book_code: entryType === "income" ? "S1a-HKD" : "S3-HKD",
      sector: sectorDef?.key ?? "gom",
      product_code: matchedReceivable?.product_code ?? matchedProduct,
      category_key: entryType === "expense" ? cls.category_key : "ban-hang",
      channel: entryType === "income" ? cls.channel : null,
      counterparty_name: (partner || matchedReceivable?.counterparty_name || "").slice(0, 160),
      quantity: 0,
      unit_price_vnd: amount,
      amount_vnd: amount,
      paid_amount_vnd: amount,
      payment_method: "bank_transfer",
      occurred_on: occurredOn,
      note: desc.slice(0, 480),
      external_ref: refKey,
      duplicate: existingRefs.has(refKey),
      non_cash_warning: false,
      confidence: action === "settle_receivable" ? "high" : cls.confidence,
      classify_reason: action === "settle_receivable" ? `Khớp tự động mã đối soát/đại lý` : cls.classify_reason,
    });

    const feeAmt = idxFee >= 0 && entryType === "income" ? parseMoneyNumber(cells[idxFee]) : 0;
    if (feeAmt > 0) {
      const feeCls = classifyExpenseCategory(`phi san bao bi van chuyen ${desc}`, sectorDef);
      const feeRef = `IMPFEE:${sha256Hex(`${ownerUsername}|${occurredOn}|${feeAmt}|${normDesc}`).slice(0, 22)}`;
      rows.push({
        preview_id: `csv-${i}-fee`,
        action: "create",
        matched_receivable_id: null,
        matched_receivable_label: null,
        entry_type: "expense",
        book_code: "S3-HKD",
        sector: sectorDef?.key ?? "gom",
        product_code: matchedReceivable?.product_code ?? matchedProduct,
        category_key: feeCls.category_key,
        channel: null,
        counterparty_name: /shopee|tiktok|postmart|lazada|voso/i.test(desc) ? "Phí sàn TMĐT" : "Phí dịch vụ / vận chuyển",
        quantity: 0,
        unit_price_vnd: feeAmt,
        amount_vnd: feeAmt,
        paid_amount_vnd: feeAmt,
        payment_method: "bank_transfer",
        occurred_on: occurredOn,
        note: `Tách tự động phí sàn/dịch vụ từ đơn: ${desc}`.slice(0, 480),
        external_ref: feeRef,
        duplicate: existingRefs.has(feeRef),
        non_cash_warning: false,
        confidence: "high",
        classify_reason: "Tự tách từ cột Phí sàn/dịch vụ của sao kê TMĐT",
      });
    }
  }

  if (!rows.length) warnings.push("Không có dòng thu/chi hợp lệ nào trong tệp CSV.");
  return { source_kind: "bank_csv", warnings, rows };
}

function sampleEinvoiceXml() {
  const today = new Date().toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<HDon>
  <DLHDon Id="DLHDon">
    <TTChung>
      <PBan>2.0.1</PBan>
      <THDon>Hóa đơn giá trị gia tăng</THDon>
      <KHMSHDon>1</KHMSHDon>
      <KHHDon>C26TBT</KHHDon>
      <SHDon>00001842</SHDon>
      <NLap>${today}</NLap>
      <DVTTe>VND</DVTTe>
      <HTTToan>Chuyển khoản</HTTToan>
    </TTChung>
    <NDHDon>
      <NBan>
        <Ten>Công ty Khí đốt Bát Tràng</Ten>
        <MST>0108889991</MST>
        <DChi>Gia Lâm, Hà Nội</DChi>
      </NBan>
      <NMua>
        <Ten>Hộ sản xuất gốm Hoa</Ten>
        <MST>8123456789</MST>
      </NMua>
      <DSHHDVu>
        <HHDVu>
          <STT>1</STT>
          <THHDVu>Khí gas công nghiệp nung lò gốm (bình 45kg)</THHDVu>
          <DVTinh>Bình</DVTinh>
          <SLuong>5</SLuong>
          <DGia>1150000</DGia>
          <ThTien>5750000</ThTien>
        </HHDVu>
      </DSHHDVu>
      <TToan>
        <TgTCThue>5750000</TgTCThue>
        <TgTThue>460000</TgTThue>
        <TgTTTBSo>6210000</TgTTTBSo>
      </TToan>
    </NDHDon>
  </DLHDon>
  <MCCQT>0026C26TBT00001842ABCDEF123456</MCCQT>
</HDon>`;
}

function sampleBankStatementCsv(reconcileCode = "DXOS-GOM-BT-0001") {
  const d1 = new Date(Date.now() - 86_400_000).toLocaleDateString("en-GB");
  const d2 = new Date().toLocaleDateString("en-GB");
  return [
    "SAO KE TAI KHOAN & SAN TMDT HO KINH DOANH",
    "Ngay giao dich,Ghi co,Ghi no,Phi san,Noi dung giao dich",
    `${d1},"3.500.000",0,0,"Khach quet VietQR ${reconcileCode} mua binh gom men ran"`,
    `${d2},"1.850.000",0,"148.000","Shopee Pay doi soat don hang gom trang tri"`,
    `${d2},0,"950.000",0,"Thanh toan cuoc van chuyen dong goi thung carton"`,
  ].join("\n");
}

module.exports = {
  foldVi,
  parseMoneyNumber,
  normalizeDate,
  classifyExpenseCategory,
  classifyIncomeChannel,
  parseEinvoiceXml,
  parseEinvoiceQr,
  parseStatementCsv,
  sampleEinvoiceXml,
  sampleBankStatementCsv,
};
