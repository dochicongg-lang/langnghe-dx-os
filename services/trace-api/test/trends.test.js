// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const trends = require("../trends");
const sectors = require("../sectors");
const ledger = require("../ledger");

const ROOT = path.join(__dirname, "..", "..", "..");
const SECTORS = sectors.load(path.join(ROOT, "config", "sectors.json"));
const LEDGER_PROFILE = ledger.getProfile(ledger.loadProfiles(path.join(ROOT, "config", "ledger-profiles.json")));

function makeWeekDates(now, count = 12) {
  const cur = Date.parse(`${trends.weekStartIso(now)}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(cur - (count - 1 - i) * 7 * 86_400_000).toISOString().slice(0, 10));
}

test("analyzeMarketTrends: phân loại chính xác 4 nhãn hot/emerging/stable/cooling và ẩn nhóm dưới ngưỡng k-anonymity", () => {
  const now = new Date("2026-11-25T00:00:00Z");
  const weeks = makeWeekDates(now, 12);
  const salesRows = [];
  const qrRows = [];

  for (let i = 0; i < weeks.length; i++) {
    const wk = weeks[i];
    // 1. Hot: Bình men rạn (quy mô lớn, tăng dần đều, k=3)
    salesRows.push({ week_start: wk, sector: "gom", product_category: "Bình gốm men rạn", channel: "tai-xuong", producers: ["hoa", "x2", "x3"], producer_count: 3, units_sold: 25 + i * 3, revenue_vnd: (25 + i * 3) * 600000, expense_vnd: 4000000 });
    qrRows.push({ week_start: wk, sector: "gom", product_category: "Bình gốm men rạn", hits: 30 + i * 5 });

    // 2. Emerging: Gốm trang trí (quy mô ban đầu nhỏ, 2 tuần cuối bùng nổ cả đơn & QR, MAD z >= 2.5)
    const emU = i >= 10 ? 45 : 3 + (i % 2);
    salesRows.push({ week_start: wk, sector: "gom", product_category: "Gốm trang trí mới", channel: "livestream", producers: ["hoa", "x2", "x3"], producer_count: 3, units_sold: emU, revenue_vnd: emU * 350000, expense_vnd: 500000 });
    qrRows.push({ week_start: wk, sector: "gom", product_category: "Gốm trang trí mới", hits: i >= 10 ? 150 : 8 });

    // 3. Stable: Ấm chén gốm (đều đặn mỗi tuần)
    salesRows.push({ week_start: wk, sector: "gom", product_category: "Ấm chén gốm", channel: "ban-si", producers: ["hoa", "x2", "x3"], producer_count: 3, units_sold: 28, revenue_vnd: 28 * 420000, expense_vnd: 4500000 });

    // 4. Cooling: Đèn gốm cổ điển (giảm mạnh qua các tuần)
    const coolU = Math.max(2, 34 - i * 3);
    salesRows.push({ week_start: wk, sector: "gom", product_category: "Đèn gốm cổ điển", channel: "tai-xuong", producers: ["hoa", "x2", "x3"], producer_count: 3, units_sold: coolU, revenue_vnd: coolU * 500000, expense_vnd: 3000000 });

    // 5. Bí mật kinh doanh k=1 (< 3 chủ thể): phải bị ẩn khỏi items
    salesRows.push({ week_start: wk, sector: "gom", product_category: "Tượng gốm độc quyền", channel: "dat-hang-rieng", producers: ["hoa"], producer_count: 1, units_sold: 100, revenue_vnd: 200000000, expense_vnd: 20000000 });
  }

  const out = trends.analyzeMarketTrends({ salesRows, qrRows, sectorsCfg: SECTORS, ledgerProfile: LEDGER_PROFILE, now, windowWeeks: 12 });

  assert.equal(out.k_anonymity_min, 3);
  assert.equal(out.suppressed_count, 1);
  assert.doesNotMatch(JSON.stringify(out), /Tượng gốm độc quyền|dat-hang-rieng/);
  assert.ok(!out.items.some((x) => x.category === "Tượng gốm độc quyền"));

  const byCat = Object.fromEntries(out.items.map((x) => [x.category, x]));
  assert.equal(byCat["Gốm trang trí mới"].status, "emerging");
  assert.ok(byCat["Gốm trang trí mới"].burst_z >= 2.5);
  assert.equal(byCat["Đèn gốm cổ điển"].status, "cooling");
  assert.equal(byCat["Bình gốm men rạn"].status, "hot");
  assert.equal(byCat["Ấm chén gốm"].status, "stable");

  // Tổng phân rã giải thích được = ~100%
  for (const item of out.items) {
    const b = item.breakdown;
    const sum = b.sales_velocity_pct + b.growth_pct + b.qr_interest_pct + b.margin_pct;
    assert.ok(sum >= 98 && sum <= 102, `breakdown sum=${sum}`);
    assert.ok(item.trend_score >= 0 && item.trend_score <= 100);
    assert.ok(item.seasonal_note.length > 0);
  }
  assert.ok(out.channels.length >= 3);
});

test("k-anonymity: ẩn số liệu kênh ít chủ thể và không tính tăng trưởng từ kỳ thiếu dữ liệu an toàn", () => {
  const now = new Date("2026-11-25T00:00:00Z");
  const weeks = makeWeekDates(now, 8);
  const base = { sector: "gom", product_category: "Gốm QA", units_sold: 1 };
  const out = trends.analyzeMarketTrends({ now, windowWeeks: 8, salesRows: [
    { ...base, week_start: weeks[0], channel: "tai-xuong", producers: ["a"], revenue_vnd: 100 },
    { ...base, week_start: weeks[7], channel: "tai-xuong", producers: ["a", "b", "c"], revenue_vnd: 300 },
    { ...base, week_start: weeks[7], channel: "private-channel", producers: ["a"], revenue_vnd: 90_000 },
  ] });
  assert.equal(out.items[0].top_channel, "tai-xuong");
  assert.equal(out.channels[0].revenue_vnd, 400);
  assert.equal(out.channels[0].growth_pct, null);
  assert.doesNotMatch(JSON.stringify(out), /private-channel/);
});

test("điểm xu hướng của ngành không thay đổi khi thêm dữ liệu ngành khác", () => {
  const now = new Date("2026-11-25T00:00:00Z");
  const base = { week_start: trends.weekStartIso(now), sector: "gom", channel: "tai-xuong", producers: ["a", "b", "c"] };
  const salesRows = [
    { ...base, product_category: "Gốm 1", units_sold: 20, revenue_vnd: 20_000 },
    { ...base, product_category: "Gốm 2", units_sold: 4, revenue_vnd: 4_000 },
  ];
  const first = trends.analyzeMarketTrends({ now, salesRows }).items;
  const all = trends.analyzeMarketTrends({ now, salesRows: [...salesRows,
    { ...base, sector: "lua", product_category: "Lụa", units_sold: 200, revenue_vnd: 10_000_000 },
  ] }).items.filter((item) => item.sector === "gom");
  assert.deepEqual(all, first);
});

test("analyzeMarketTrends: phát hiện khoảng trống chuyển đổi QR cao nhưng đơn bán ít", () => {
  const now = new Date("2026-11-25T00:00:00Z");
  const weeks = makeWeekDates(now, 8);
  const salesRows = weeks.map((wk) => ({ week_start: wk, sector: "lua", product_category: "Khăn lụa vẽ tay", channel: "tai-xuong", producers: ["a", "b", "c"], producer_count: 3, units_sold: 1, revenue_vnd: 500000, expense_vnd: 200000 }));
  const qrRows = weeks.map((wk) => ({ week_start: wk, sector: "lua", product_category: "Khăn lụa vẽ tay", hits: 25 }));

  const out = trends.analyzeMarketTrends({ salesRows, qrRows, sectorsCfg: SECTORS, ledgerProfile: LEDGER_PROFILE, now, windowWeeks: 8 });
  assert.equal(out.qr_conversion_gaps.length, 1);
  assert.equal(out.qr_conversion_gaps[0].qr_hits, 200);
  assert.equal(out.qr_conversion_gaps[0].units_sold, 8);
});
