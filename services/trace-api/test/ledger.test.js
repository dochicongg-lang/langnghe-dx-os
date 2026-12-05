// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const crypto = require("node:crypto");
const ledger = require("../ledger");
const sectors = require("../sectors");
const reminders = require("../reminders");

const ROOT = path.join(__dirname, "..", "..", "..");
const CFG = ledger.loadProfiles(path.join(ROOT, "config", "ledger-profiles.json"));
const PROFILE = ledger.getProfile(CFG);
const SECTORS = sectors.load(path.join(ROOT, "config", "sectors.json"));
const GOM = SECTORS.sectors.find((s) => s.key === "gom");

test("validateEntryInput: tự tính thành tiền, suy mã sổ S1a/S3-HKD và cảnh báo chi tiền mặt >= 5tr", () => {
  const inc = ledger.validateEntryInput(
    { entry_type: "income", product_code: "GOM-BT-0001", channel: "tai-xuong", quantity: 10, unit_price_vnd: 500000, paid_amount_vnd: 3000000, payment_method: "bank_transfer", occurred_on: "2026-11-15" },
    { profile: PROFILE, sectorDef: GOM },
  );
  assert.equal(inc.book_code, "S1a-HKD");
  assert.equal(inc.amount_vnd, 5000000);
  assert.equal(inc.paid_amount_vnd, 3000000);
  assert.equal(inc.non_cash_warning, false);

  const expCash = ledger.validateEntryInput(
    { entry_type: "expense", product_code: "GOM-BT-0001", category_key: "nhien-lieu-nung", quantity: 100, defective_qty: 12, amount_vnd: 6500000, payment_method: "cash", occurred_on: "2026-11-16" },
    { profile: PROFILE, sectorDef: GOM },
  );
  assert.equal(expCash.book_code, "S3-HKD");
  assert.equal(expCash.non_cash_warning, true);
  assert.equal(expCash.defective_qty, 12);

  assert.throws(
    () => ledger.validateEntryInput({ entry_type: "expense", category_key: "nhien-lieu-nung", quantity: 10, defective_qty: 15, amount_vnd: 100000 }, { profile: PROFILE, sectorDef: GOM }),
    /vượt quá/,
  );
  assert.throws(
    () => ledger.validateEntryInput({ entry_type: "income", channel: "kenh-la", amount_vnd: 100000 }, { profile: PROFILE, sectorDef: GOM }),
    /Kênh bán/,
  );
});

test("summarizeLedger: tính lãi ròng, công nợ quá hạn, giá vốn thực sau hao hụt và liên kết IoT", () => {
  const entries = [
    { id: 1, entry_type: "income", source_kind: "vietqr", product_code: "GOM-BT-0001", product_category: "Gốm sứ", channel: "tai-xuong", quantity: 20, defective_qty: 0, amount_vnd: 13000000, paid_amount_vnd: 13000000, payment_method: "cash", occurred_on: "2026-11-01" },
    { id: 2, entry_type: "income", source_kind: "qr_dispatch", product_code: "GOM-BT-0002", product_category: "Gốm sứ", channel: "ban-si", quantity: 20, defective_qty: 0, amount_vnd: 10000000, paid_amount_vnd: 4000000, payment_method: "bank_transfer", due_date: "2026-11-10", occurred_on: "2026-11-02" },
    { id: 3, entry_type: "expense", source_kind: "manual", product_code: "GOM-BT-0002", product_category: "Gốm sứ", category_key: "nhien-lieu-nung", quantity: 50, defective_qty: 10, amount_vnd: 6000000, paid_amount_vnd: 6000000, payment_method: "cash", occurred_on: "2026-11-01" },
    { id: 4, entry_type: "income", product_code: "GOM-BT-0001", channel: "tai-xuong", quantity: 5, amount_vnd: 9999999, paid_amount_vnd: 9999999, occurred_on: "2026-11-03", voided_at: "2026-11-04T00:00:00Z" },
  ];
  const kilnMap = new Map([["GOM-BT-0002", { verdict: "alert", summary: "Quá nhiệt 1285°C" }]]);
  const s = ledger.summarizeLedger(entries, { profile: PROFILE, now: new Date("2026-11-20T00:00:00Z"), kilnByProduct: kilnMap, allYearIncomeVnd: 850_000_000 });

  assert.equal(s.entries_count, 3); // bỏ bút toán đã hủy
  assert.equal(s.automation_rate_pct, 66.7);
  assert.equal(s.source_breakdown.vietqr, 1);
  assert.equal(s.total_income_vnd, 23_000_000);
  assert.equal(s.total_expense_vnd, 6_000_000);
  assert.equal(s.net_profit_vnd, 17_000_000);
  assert.equal(s.outstanding_receivable_vnd, 6_000_000);
  assert.equal(s.overdue_receivable_count, 1);
  assert.equal(s.non_cash_warning_count, 1);
  assert.equal(s.tax_notice_level, "approaching"); // 850M >= 80% của 1 tỷ

  const p2 = s.by_product.find((x) => x.product_code === "GOM-BT-0002");
  assert.equal(p2.income_vnd, 10_000_000);
  assert.equal(p2.expense_vnd, 6_000_000);
  assert.equal(p2.received_vnd, 4_000_000);
  assert.equal(p2.paid_vnd, 6_000_000);
  assert.equal(p2.net_cashflow_vnd, -2_000_000);
  assert.equal("real_unit_cost_vnd" in p2, false);
  assert.ok(p2.valuation_note.includes("nghệ nhân"));
  assert.equal(p2.kiln_verdict, "alert");
});

test("exportBookCsv & buildLedgerSummaryPdf: xuất sổ S1a-HKD, S3-HKD và kiểm băm SHA-256", () => {
  const entries = [
    { entry_type: "income", product_code: "GOM-BT-0001", channel: "tai-xuong", counterparty_name: "Khách đoàn", quantity: 5, unit_price_vnd: 600000, amount_vnd: 3000000, paid_amount_vnd: 3000000, payment_method: "cash", occurred_on: "2026-11-10", note: "Bán tại xưởng" },
    { entry_type: "expense", product_code: "GOM-BT-0001", category_key: "nhien-lieu-nung", counterparty_name: "Trạm gas", quantity: 50, defective_qty: 2, amount_vnd: 5500000, paid_amount_vnd: 5500000, payment_method: "cash", occurred_on: "2026-11-09", note: "Gas" },
  ];
  const csv1 = ledger.exportBookCsv(entries, { bookCode: "S1a-HKD", ownerName: "hoa" });
  assert.ok(csv1.startsWith("\uFEFF"));
  assert.ok(csv1.includes("S1a-HKD") && csv1.includes("GOM-BT-0001") && !csv1.includes("Tram gas"));

  const csv3 = ledger.exportBookCsv(entries, { bookCode: "S3-HKD", ownerName: "hoa" });
  assert.ok(csv3.includes("S3-HKD") && csv3.includes("5500000") && csv3.includes(",CO,"));

  const summary = ledger.summarizeLedger(entries, { profile: PROFILE });
  const pdfOut = ledger.buildLedgerSummaryPdf({ ownerName: "hoa", coopCode: "htx-demo", profile: PROFILE, summary, entries, hideCounterparties: true });
  assert.ok(pdfOut.buffer.toString("latin1").startsWith("%PDF-1.4"));
  assert.equal(pdfOut.sha256, crypto.createHash("sha256").update(pdfOut.buffer).digest("hex"));
  assert.ok(!pdfOut.buffer.toString("latin1").includes("Khach doan")); // đã ẩn tên đối tác khi đính kèm OCOP
});

test("computeLedgerReminders: gửi riêng cho chủ thể (for_user) công nợ quá hạn và ngưỡng doanh thu năm", () => {
  const now = new Date("2026-11-20T00:00:00Z");
  const out = reminders.computeLedgerReminders(
    now,
    {
      receivables: [
        { id: 10, owner_username: "hoa", counterparty_name: "Đại lý A", amount_vnd: 5000000, paid_amount_vnd: 2000000, due_date: "2026-11-18" },
        { id: 11, owner_username: "hoa", counterparty_name: "Đại lý B", amount_vnd: 4000000, paid_amount_vnd: 0, due_date: "2026-11-22" },
      ],
      annualRevenues: [{ owner_username: "hoa", revenue_vnd: 1_050_000_000 }],
    },
    PROFILE,
  );
  assert.equal(out.length, 3);
  assert.ok(out.every((n) => n.for_user === "hoa" && n.for_role === null && n.for_coop === null));
  assert.ok(out.some((n) => n.kind === "ledger_receivable_overdue" && n.level === "alert"));
  assert.ok(out.some((n) => n.kind === "ledger_receivable_due" && n.level === "warn"));
  assert.ok(out.some((n) => n.kind === "ledger_tax_reached" && n.level === "alert"));
});
