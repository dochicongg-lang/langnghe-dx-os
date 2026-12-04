// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ledgerImport = require("../ledger-import");
const vietqr = require("../vietqr");
const sectors = require("../sectors");
const ledger = require("../ledger");

const ROOT = path.join(__dirname, "..", "..", "..");
const SECTORS = sectors.load(path.join(ROOT, "config", "sectors.json"));
const GOM = SECTORS.sectors.find((s) => s.key === "gom");
const LUA = SECTORS.sectors.find((s) => s.key === "lua");
const PROFILE = ledger.getProfile(ledger.loadProfiles(path.join(ROOT, "config", "ledger-profiles.json")));

test("parseEinvoiceXml: đọc chuẩn QĐ 1450/QĐ-TCT, tự phân loại chi phí, kiểm tra MCCQT và chống XXE", () => {
  const xml = ledgerImport.sampleEinvoiceXml();
  const out = ledgerImport.parseEinvoiceXml(xml, { sectorDef: GOM, profile: PROFILE });
  assert.equal(out.source_kind, "einvoice_xml");
  assert.equal(out.rows.length, 1);
  const r = out.rows[0];
  assert.equal(r.entry_type, "expense");
  assert.equal(r.book_code, "S3-HKD");
  assert.equal(r.amount_vnd, 6_210_000);
  assert.equal(r.payment_method, "bank_transfer");
  assert.equal(r.category_key, "nhien-lieu-nung");
  assert.equal(r.invoice_meta.tax_authority_coded, true);
  assert.equal(r.invoice_meta.seller_mst, "0108889991");
  assert.equal(r.duplicate, false);

  // Phát hiện trùng khi đưa lại cùng external_ref
  const dup = ledgerImport.parseEinvoiceXml(xml, { sectorDef: GOM, profile: PROFILE, existingRefs: new Set([r.external_ref]) });
  assert.equal(dup.rows[0].duplicate, true);

  // Chặn XXE
  assert.throws(
    () => ledgerImport.parseEinvoiceXml(`<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><HDon><DLHDon></DLHDon></HDon>`, { sectorDef: GOM, profile: PROFILE }),
    /DTD\/ENTITY/,
  );
});

test("parseEinvoiceXml: hóa đơn tiền mặt >= 5 triệu gắn cảnh báo non_cash_warning", () => {
  const cashXml = ledgerImport
    .sampleEinvoiceXml()
    .replace("<HTTToan>Chuyển khoản</HTTToan>", "<HTTToan>Tiền mặt</HTTToan>")
    .replace("Khí gas công nghiệp nung lò gốm (bình 45kg)", "Tơ tằm nhập Bảo Lộc");
  const out = ledgerImport.parseEinvoiceXml(cashXml, { sectorDef: LUA, profile: PROFILE });
  assert.equal(out.rows[0].payment_method, "cash");
  assert.equal(out.rows[0].non_cash_warning, true);
  assert.equal(out.rows[0].category_key, "to-nguyen-lieu");
});

test("parseEinvoiceQr: hỗ trợ URL tra cứu, chuỗi phân tách '|', và TLV 2 chữ số", () => {
  const urlQr = "https://hoadondientu.gdt.gov.vn/tra-cuu?mst=0108889991&khhdon=C26TBT&shdon=00001842&nlap=2026-12-01&tgtttbso=5500000&ten=Tram%20Gas";
  const r1 = ledgerImport.parseEinvoiceQr(urlQr, { sectorDef: GOM, profile: PROFILE });
  assert.equal(r1.rows[0].amount_vnd, 5_500_000);
  assert.equal(r1.rows[0].occurred_on, "2026-12-01");
  assert.equal(r1.rows[0].category_key, "nhien-lieu-nung");

  const pipeQr = "0101234567|1C26TAA|000123|02/12/2026|1.250.000|Xuong thung carton|TM";
  const r2 = ledgerImport.parseEinvoiceQr(pipeQr, { sectorDef: GOM, profile: PROFILE });
  assert.equal(r2.rows[0].amount_vnd, 1_250_000);
  assert.equal(r2.rows[0].occurred_on, "2026-12-02");
  assert.equal(r2.rows[0].payment_method, "cash");
  assert.equal(r2.rows[0].category_key, "bao-bi-van-chuyen");

  const tlvQr = "011001099988870306C26TAB0404009905102026-12-03060724000000807Men gom";
  const r3 = ledgerImport.parseEinvoiceQr(tlvQr, { sectorDef: GOM, profile: PROFILE });
  assert.equal(r3.rows[0].amount_vnd, 2_400_000);
  assert.equal(r3.rows[0].category_key, "men-mau");
});

test("parseStatementCsv: bỏ dòng metadata ngân hàng, khớp công nợ DXOS-* và nhận diện sàn TMĐT", () => {
  const csv = "\uFEFF" + ledgerImport.sampleBankStatementCsv("DXOS-GOM0001-AB12");
  const openReceivables = [
    { id: 77, product_code: "GOM-BT-0001", counterparty_name: "Đại lý Gia Lâm", amount_vnd: 5_000_000, paid_amount_vnd: 1_000_000, reconcile_code: "DXOS-GOM0001-AB12" },
  ];
  const out = ledgerImport.parseStatementCsv(csv, {
    ownerUsername: "hoa",
    sectorDef: GOM,
    profile: PROFILE,
    openReceivables,
    knownProductCodes: ["GOM-BT-0001"],
  });
  // 3 dòng gốc + 1 dòng phí sàn Shopee được tách tự động
  assert.equal(out.rows.length, 4);
  assert.equal(out.rows[0].action, "settle_receivable");
  assert.equal(out.rows[0].matched_receivable_id, 77);
  assert.equal(out.rows[0].amount_vnd, 3_500_000);

  assert.equal(out.rows[1].action, "create");
  assert.equal(out.rows[1].entry_type, "income");
  assert.equal(out.rows[1].channel, "san-tmdt");
  assert.equal(out.rows[1].amount_vnd, 1_850_000);

  assert.equal(out.rows[2].entry_type, "expense");
  assert.equal(out.rows[2].amount_vnd, 148_000);
  assert.equal(out.rows[2].category_key, "bao-bi-van-chuyen");
  assert.match(out.rows[2].counterparty_name, /Phí sàn/);

  assert.equal(out.rows[3].entry_type, "expense");
  assert.equal(out.rows[3].category_key, "bao-bi-van-chuyen");
  assert.equal(out.rows[3].amount_vnd, 950_000);

  // Kiểm tra chống trùng
  const out2 = ledgerImport.parseStatementCsv(csv, {
    ownerUsername: "hoa",
    sectorDef: GOM,
    profile: PROFILE,
    existingRefs: new Set([out.rows[1].external_ref]),
  });
  assert.equal(out2.rows[1].duplicate, true);
  assert.equal(out2.rows[0].duplicate, false);
});

test("ledger-profiles: nạp được profile hanoi-langnghe-2026 kèm kênh hoi-cho-ocop", () => {
  const cfg = ledger.loadProfiles(path.join(ROOT, "config", "ledger-profiles.json"));
  const hanoi = ledger.getProfile(cfg, "hanoi-langnghe-2026");
  assert.equal(hanoi.key, "hanoi-langnghe-2026");
  assert.ok(hanoi.channels.some((c) => c.key === "hoi-cho-ocop"));
  const inc = ledger.validateEntryInput(
    { entry_type: "income", channel: "hoi-cho-ocop", amount_vnd: 2_200_000, payment_method: "bank_transfer" },
    { profile: hanoi, sectorDef: GOM },
  );
  assert.equal(inc.channel, "hoi-cho-ocop");
});

test("vietqr: sinh chuỗi EMVCo chuẩn NAPAS Tag 38 (A000000727) kèm CRC16-CCITT hợp lệ", () => {
  const rec = vietqr.makeReconcileCode("GOM-BT-0001");
  assert.match(rec, /^DXOS-GOMBT0001-[0-9A-F]{4}$/);

  const payload = vietqr.buildVietQrPayload({
    bankBin: "970436",
    accountNo: "1012345678",
    amountVnd: 3_500_000,
    addInfo: `${rec} Binh men ran`,
  });
  assert.ok(payload.startsWith("00020101021238"));
  assert.ok(payload.includes("0010A000000727"));
  assert.ok(payload.includes("QRIBFTTA"));
  assert.ok(payload.includes("5303704"));
  assert.ok(payload.includes("54073500000"));
  assert.ok(payload.includes("5802VN"));
  const withoutCrc = payload.slice(0, -4);
  const crc = payload.slice(-4);
  assert.equal(crc, vietqr.crc16Ccitt(withoutCrc));
});
