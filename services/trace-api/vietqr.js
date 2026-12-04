// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Bộ sinh chuỗi VietQR chuẩn NAPAS EMVCo Merchant-Presented Mode (Tag 38, AID A000000727, CRC16-CCITT)
 * không phụ thuộc thư viện ngoài, kèm mã đối soát ngắn để tự động khớp sao kê (Cách 2 + Cách 4).
 */
const crypto = require("node:crypto");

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

module.exports = {
  VN_BANKS,
  crc16Ccitt,
  makeReconcileCode,
  buildVietQrPayload,
  asciiClean,
};
