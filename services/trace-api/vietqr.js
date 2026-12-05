// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Bộ sinh chuỗi VietQR chuẩn NAPAS EMVCo Merchant-Presented Mode (Tag 38, AID A000000727, CRC16-CCITT)
 * không phụ thuộc thư viện ngoài, kèm mã đối soát ngắn để tự động khớp sao kê (Cách 2 + Cách 4).
 */
const crypto = require("node:crypto");

const MAX_AMOUNT_VND = 50_000_000_000;

function normalizeAccountNo(v) {
  return String(v ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

const VN_BANKS = [
  { bin: "970436", code: "VCB", name: "Vietcombank" },
  { bin: "970405", code: "AGR", name: "Agribank" },
  { bin: "970418", code: "BIDV", name: "BIDV" },
  { bin: "970415", code: "VTB", name: "VietinBank" },
  { bin: "970407", code: "TCB", name: "Techcombank" },
  { bin: "970422", code: "MB", name: "MB Bank" },
  { bin: "970416", code: "ACB", name: "ACB" },
  { bin: "970432", code: "VPB", name: "VPBank" },
  { bin: "970403", code: "STB", name: "Sacombank" },
  { bin: "970423", code: "TPB", name: "TPBank" },
];

function tlv(id, val) {
  const s = String(val ?? "");
  const len = String(s.length).padStart(2, "0");
  return `${id}${len}${s}`;
}

/** Tính checksum CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) theo chuẩn EMVCo. */
function crc16Ccitt(str) {
  let crc = 0xffff;
  const buf = Buffer.from(String(str), "utf8");
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function asciiClean(text, max = 50) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9 ._-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Sinh mã đối soát gọn để nhúng vào nội dung chuyển khoản VietQR / công nợ đại lý. */
function makeReconcileCode(productCode = "") {
  const tag = String(productCode || "XUONG")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 10) || "XUONG";
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `DXOS-${tag}-${rand}`;
}

/**
 * Dựng payload VietQR NAPAS EMVCo.
 * Tag 38 = 00(A000000727) + 01(00:BIN + 01:Account) + 02(QRIBFTTA)
 */
function buildVietQrPayload({ bankBin, accountNo, amountVnd = 0, addInfo = "", dynamic = true }) {
  const bin = String(bankBin ?? "").trim();
  const acc = String(accountNo ?? "").replace(/\s+/g, "").trim();
  if (!/^\d{6}$/.test(bin)) throw new Error("Mã BIN ngân hàng phải gồm 6 chữ số");
  if (!/^[A-Za-z0-9]{4,25}$/.test(acc)) throw new Error("Số tài khoản ngân hàng không hợp lệ");

  const ben = tlv("00", bin) + tlv("01", acc);
  const tag38Body = tlv("00", "A000000727") + tlv("01", ben) + tlv("02", "QRIBFTTA");

  const amt = Math.round(Number(amountVnd) || 0);
  const infoClean = asciiClean(addInfo, 50);

  let body = "";
  body += tlv("00", "01"); // Payload Format Indicator
  body += tlv("01", dynamic && amt > 0 ? "12" : "11"); // 12 = Dynamic QR, 11 = Static QR
  body += tlv("38", tag38Body);
  body += tlv("53", "704"); // VND
  if (amt > 0) body += tlv("54", String(amt));
  body += tlv("58", "VN");
  if (infoClean) body += tlv("62", tlv("08", infoClean));
  body += "6304";
  return body + crc16Ccitt(body);
}

function normalizeReconcileKey(code) {
  return String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Trích mã đối soát DXOS-... từ nội dung chuyển khoản (hỗ trợ cả dạng bị ngân hàng bỏ dấu gạch ngang). */
function extractReconcileCode(text) {
  const s = String(text ?? "").toUpperCase();
  const hyphenated = /\b(DXOS(?:-[A-Z0-9]{1,12}){1,4})\b/.exec(s);
  if (hyphenated) return hyphenated[1];
  const compact = /\b(DXOS[A-Z0-9]{6,20})\b/.exec(s);
  return compact ? compact[1] : null;
}

function safeEqualStr(a, b) {
  const ha = crypto.createHash("sha256").update(String(a ?? ""), "utf8").digest();
  const hb = crypto.createHash("sha256").update(String(b ?? ""), "utf8").digest();
  return crypto.timingSafeEqual(ha, hb);
}

function verifyBasicAuth(authHeader, expectedUser, expectedPass) {
  const u = String(expectedUser ?? "");
  const p = String(expectedPass ?? "");
  if (!u || !p) return false;
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(String(authHeader ?? "").trim());
  if (!m) return false;
  let decoded = "";
  try {
    decoded = Buffer.from(m[1], "base64").toString("utf8");
  } catch {
    return false;
  }
  const sep = decoded.indexOf(":");
  if (sep < 0) return false;
  return safeEqualStr(decoded.slice(0, sep), u) && safeEqualStr(decoded.slice(sep + 1), p);
}

function issueCallbackToken({ secret, username = "vietqr", ttlSec = 300, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const sec = String(secret ?? "").trim();
  if (!sec) throw new Error("Thiếu khóa ký token VietQR callback");
  const payload = Buffer.from(
    JSON.stringify({ sub: String(username || "vietqr"), scope: "vietqr:sync", exp: nowSec + Math.max(30, Number(ttlSec) || 300) }),
    "utf8",
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", sec).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyCallbackToken(authHeaderOrToken, { secret, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const sec = String(secret ?? "").trim();
  if (!sec) return null;
  const raw = String(authHeaderOrToken ?? "").trim().replace(/^Bearer\s+/i, "");
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const payloadB64 = raw.slice(0, dot);
  const sigB64 = raw.slice(dot + 1);
  if (!payloadB64 || !sigB64) return null;
  const expectedSig = crypto.createHmac("sha256", sec).update(payloadB64).digest("base64url");
  if (!safeEqualStr(sigB64, expectedSig)) return null;
  try {
    const data = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (data?.scope !== "vietqr:sync" || !Number.isFinite(Number(data?.exp)) || Number(data.exp) <= nowSec) return null;
    return data;
  } catch {
    return null;
  }
}

function verifyHmacSignature(rawBody, sigHeader, secret) {
  const sec = String(secret ?? "").trim();
  const sigRaw = String(sigHeader ?? "").trim().replace(/^sha256=/i, "").toLowerCase();
  if (!sec || !sigRaw) return false;
  const expected = crypto.createHmac("sha256", sec).update(Buffer.isBuffer(rawBody) ? rawBody : String(rawBody ?? ""), "utf8").digest("hex");
  return safeEqualStr(sigRaw, expected);
}

function parseTransactionSync(body) {
  const b = body && typeof body === "object" ? body : {};
  const transactionId = String(b.transactionid ?? b.transactionId ?? b.referenceCode ?? b.transId ?? b.id ?? "")
    .trim()
    .slice(0, 120);
  if (!transactionId) throw new Error("Thiếu mã giao dịch transactionid");
  const transType = String(b.transType ?? b.transtype ?? "C").trim().toUpperCase();
  if (["D", "DEBIT", "OUT"].includes(transType)) {
    return { transactionId, ignoredDebit: true, transType };
  }
  if (transType && !["C", "CREDIT", "IN"].includes(transType)) {
    throw new Error("Loại giao dịch không hợp lệ");
  }
  const amountVnd = Math.round(Number(b.amount ?? 0));
  if (!Number.isFinite(amountVnd) || amountVnd <= 0) {
    throw new Error("Số tiền giao dịch phải lớn hơn 0");
  }
  if (amountVnd > MAX_AMOUNT_VND) {
    throw new Error("Số tiền giao dịch vượt giới hạn cho phép");
  }
  const content = String(b.content ?? b.description ?? b.addInfo ?? "").trim().slice(0, 500);
  const orderId = String(b.orderId ?? b.orderid ?? "").trim().slice(0, 120);
  const bankAccount = String(b.bankAccount ?? b.bankaccount ?? "").trim().slice(0, 60);
  const occurredAt = b.transactiontime ?? b.transTime ?? null;
  return { transactionId, ignoredDebit: false, transType: "C", amountVnd, content, orderId, bankAccount, occurredAt };
}

module.exports = {
  VN_BANKS,
  MAX_AMOUNT_VND,
  normalizeAccountNo,
  crc16Ccitt,
  makeReconcileCode,
  buildVietQrPayload,
  asciiClean,
  normalizeReconcileKey,
  extractReconcileCode,
  verifyBasicAuth,
  issueCallbackToken,
  verifyCallbackToken,
  verifyHmacSignature,
  parseTransactionSync,
};
