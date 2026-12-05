// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * trace-api — API truy xuất nguồn gốc sản phẩm làng nghề (Tầng 3 của DX-OS).
 *
 * Hỗ trợ đường dẫn theo phiên bản `/v1/*` và bí danh không tiền tố (APISIX bỏ `/api/trace`).
 * Các nhóm tuyến đã tách thành module độc lập trong `routes/`.
 */

const http = require("node:http");
const { Pool, Client } = require("pg");
const fs = require("node:fs");
const path = require("node:path");
const access = require("./access");
const { runMigrations } = require("./migrations");
const { loadDevices, devicesForUser } = require("./devices");
const { IotError, parseWindow, createS3Client, buildEvidence, readLatestReadings } = require("./iot");
const ocop = require("./ocop");
const attachments = require("./attachments");
const lifecycle = require("./lifecycle");
const kiln = require("./kiln");
const sectors = require("./sectors");
const ledger = require("./ledger");
const ledgerImport = require("./ledger-import");
const vietqr = require("./vietqr");
const trends = require("./trends");
const overview = require("./overview");
const members = require("./members");
const { createKeycloakAdmin, KeycloakAdminError } = require("./keycloak-admin");
const audit = require("./audit");
const scan = require("./scan");
const reminders = require("./reminders");
const lake = require("./lake");
const assistant = require("./assistant");
const { createAssistantContext } = require("./assistant-context");
const alerting = require("./alerting");
const pdf = require("./pdf");
const gs1 = require("./gs1");
const { createFlowableClient } = require("./flowable");
const { HttpError, send, makeAuthHelpers } = require("./http-util");

const { createConfigRoutes } = require("./routes/config");
const { createIotRoutes } = require("./routes/iot");
const { createProductRoutes } = require("./routes/products");
const { createOcopRoutes } = require("./routes/ocop");
const { createLedgerRoutes } = require("./routes/ledger");
const { createTrendRoutes } = require("./routes/trends");
const { createAlertRoutes } = require("./routes/alerts");
const { createLakeRoutes } = require("./routes/lake");
const { createMemberRoutes } = require("./routes/members");
const { createAuditRoutes } = require("./routes/audit");

const PORT = Number(process.env.PORT ?? 3000);
const pgBase = {
  host: process.env.PG_HOST ?? "postgres",
  port: Number(process.env.PG_PORT ?? 5432),
  user: process.env.PG_USER ?? "postgres",
  password: process.env.PG_PASSWORD ?? "postgres",
};
const DB_NAME = process.env.TRACE_DB ?? "traceability";
const SEED = (process.env.TRACE_SEED ?? "true") !== "false";

const ACCESS = access.load(process.env.ACCESS_FILE ?? "/app/config/access.json");
const devices = loadDevices(process.env.IOT_DEVICES_FILE ?? "/app/config/iot-devices.json");
const iotDayCache = new Map();

const s3 =
  process.env.S3_ENDPOINT && process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY
    ? createS3Client({
        endpoint: process.env.S3_ENDPOINT,
        accessKey: process.env.S3_ACCESS_KEY,
        secretKey: process.env.S3_SECRET_KEY,
        bucket: process.env.S3_BUCKET ?? "dxos-data",
      })
    : null;

const OCOP = ocop.loadProfiles(process.env.OCOP_PROFILES_FILE ?? "/app/config/ocop-profiles.json");
const flowable = process.env.FLOWABLE_URL
  ? createFlowableClient(
      process.env.FLOWABLE_PROXY_KEY
        ? { baseUrl: process.env.FLOWABLE_URL, apiKey: process.env.FLOWABLE_PROXY_KEY }
        : { baseUrl: process.env.FLOWABLE_URL, user: process.env.FLOWABLE_USER ?? "rest-admin", password: process.env.FLOWABLE_PASSWORD ?? "" },
    )
  : null;

const SECTORS = sectors.load(process.env.SECTORS_FILE ?? "/app/config/sectors.json");
const KILN = kiln.loadProfiles(process.env.KILN_PROFILES_FILE ?? "/app/config/kiln-profiles.json");
const ledgerCfgPath = process.env.LEDGER_PROFILES_FILE ?? (fs.existsSync("/app/config/ledger-profiles.json") ? "/app/config/ledger-profiles.json" : path.join(__dirname, "..", "..", "config", "ledger-profiles.json"));
const LEDGER = ledger.loadProfiles(ledgerCfgPath);

const docsS3 =
  process.env.S3_ENDPOINT && process.env.DOCS_S3_ACCESS_KEY && process.env.DOCS_S3_SECRET_KEY
    ? createS3Client({
        endpoint: process.env.S3_ENDPOINT,
        accessKey: process.env.DOCS_S3_ACCESS_KEY,
        secretKey: process.env.DOCS_S3_SECRET_KEY,
        bucket: process.env.DOCS_BUCKET ?? "dxos-docs",
      })
    : null;

// Bucket riêng cho hồ dữ liệu phân tích (Parquet phân vùng Hive); dự phòng về docsS3 nếu chưa tách khóa.
const lakeS3 =
  process.env.S3_ENDPOINT && process.env.LAKE_S3_ACCESS_KEY && process.env.LAKE_S3_SECRET_KEY
    ? createS3Client({
        endpoint: process.env.S3_ENDPOINT,
        accessKey: process.env.LAKE_S3_ACCESS_KEY,
        secretKey: process.env.LAKE_S3_SECRET_KEY,
        bucket: process.env.LAKE_BUCKET ?? "dxos-lake",
      })
    : docsS3;

const scanner = process.env.CLAMAV_HOST ? scan.createScanner({ host: process.env.CLAMAV_HOST, port: Number(process.env.CLAMAV_PORT ?? 3310) }) : null;
const SCAN_REQUIRED = String(process.env.CLAMAV_REQUIRED ?? "true").toLowerCase() !== "false";

const anchorS3 =
  process.env.S3_ENDPOINT && process.env.ANCHOR_S3_ACCESS_KEY && process.env.ANCHOR_S3_SECRET_KEY
    ? createS3Client({
        endpoint: process.env.S3_ENDPOINT,
        accessKey: process.env.ANCHOR_S3_ACCESS_KEY,
        secretKey: process.env.ANCHOR_S3_SECRET_KEY,
        bucket: process.env.ANCHOR_BUCKET ?? "dxos-audit",
      })
    : null;

const kcAdmin = process.env.KC_MEMBERS_SECRET
  ? createKeycloakAdmin({ baseUrl: process.env.KEYCLOAK_INTERNAL_URL ?? "http://keycloak:8080", realm: process.env.KEYCLOAK_REALM ?? "dxos", clientId: process.env.KC_MEMBERS_CLIENT ?? "dxos-members", clientSecret: process.env.KC_MEMBERS_SECRET })
  : null;

const ASSISTANT_CHUNKS = assistant.buildKnowledge({
  profile: ocop.getProfile(OCOP),
  kilnCfg: KILN,
  accessCfg: ACCESS,
  faq: assistant.loadFaq(process.env.ASSISTANT_FAQ_FILE ?? "/app/config/assistant-faq.json"),
});
const ASSISTANT_INDEXES = assistant.buildRoleIndexes(ASSISTANT_CHUNKS);

let pool;
const getPool = () => pool;
const { requirePermission, needScope } = makeAuthHelpers(access, ACCESS);
const assistantContext = createAssistantContext({ getPool, access, ACCESS, ocop, OCOP, kiln, KILN, sectors, SECTORS, overview });

async function ensureDatabase() {
  const admin = new Client({ ...pgBase, database: "postgres" });
  await admin.connect();
  try {
    const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB_NAME]);
    if (!rowCount) await admin.query(`CREATE DATABASE "${DB_NAME.replace(/"/g, "")}"`);
  } finally {
    await admin.end();
  }
}

async function seed() {
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM products");
  if (rows[0].n > 0) return;
  const demo = [
    {
      code: "GOM-BT-0001",
      name: "Bình gốm men rạn Bát Tràng",
      category: "Gốm sứ",
      village: "Làng gốm Bát Tràng, Hà Nội",
      artisan: "Nghệ nhân Nguyễn Văn Hà",
      events: [
        ["nguyen-lieu", "Đất sét trắng khai thác tại Yên Bái, đã kiểm tra độ dẻo", "Kho đất sét Bát Tràng"],
        ["so-che", "Lọc, ủ đất 30 ngày", "Xưởng sơ chế"],
        ["tao-hinh", "Vuốt tay trên bàn xoay, cao 38 cm", "Xưởng tạo hình"],
        ["nung-hoan-thien", "Nung 1.150 °C trong 14 giờ, phủ men rạn", "Lò nung số 1"],
        ["kiem-dinh", "Đạt chuẩn: không nứt, men đều", "Tổ kiểm định"],
      ],
    },
    {
      code: "LUA-VP-0007",
      name: "Khăn lụa tơ tằm nhuộm tự nhiên",
      category: "Dệt may",
      village: "Làng lụa Vạn Phúc, Hà Đông",
      artisan: "Hợp tác xã lụa Vạn Phúc",
      events: [
        ["nguyen-lieu", "Tơ tằm nhập từ Bảo Lộc (Lâm Đồng), kiểm tra độ đều và độ bóng của sợi", "Kho tơ Vạn Phúc"],
        ["so-che", "Đánh ống, se sợi và mắc sợi chuẩn bị lên khung", "Xưởng chuẩn bị sợi"],
        ["tao-hinh", "Dệt trên khung cửi, hoa văn đối xứng", "Xưởng dệt Vạn Phúc"],
      ],
    },
  ];
  for (const p of demo) {
    const { rows: r } = await pool.query("INSERT INTO products (code, name, category, village, artisan, created_by) VALUES ($1,$2,$3,$4,$5,'seed') RETURNING id", [
      p.code,
      p.name,
      p.category,
      p.village,
      p.artisan,
    ]);
    let minutesAgo = p.events.length * 1440;
    for (const [stage, note, location] of p.events) {
      await pool.query("INSERT INTO trace_events (product_id, stage, note, location, actor, created_at) VALUES ($1,$2,$3,$4,'seed', now() - make_interval(mins => $5))", [
        r[0].id,
        stage,
        note,
        location,
        minutesAgo,
      ]);
      minutesAgo -= 1440;
    }
  }
  console.log("[trace-api] đã nạp dữ liệu mẫu (2 sản phẩm)");
}

async function ensureDemoCoop(code, name, previousName) {
  const { rows } = await pool.query(
    `INSERT INTO cooperatives (code, name) VALUES ($1, $2)
     ON CONFLICT (code) DO UPDATE SET name = CASE WHEN cooperatives.name = $3 THEN EXCLUDED.name ELSE cooperatives.name END
     RETURNING id`,
    [code, name, previousName],
  );
  return rows[0].id;
}

async function seedDomain() {
  const coopId = await ensureDemoCoop("htx-demo", "HTX Gốm Bát Tràng", "Hợp tác xã làng nghề mẫu (demo)");
  for (const v of ["Làng gốm Bát Tràng, Hà Nội", "Làng lụa Vạn Phúc, Hà Đông"]) {
    await pool.query("INSERT INTO villages (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [v]);
  }
  await pool.query(
    "INSERT INTO producers (username, display_name, type, coop_id, village_id) VALUES ('gom', $1, 'nghe-nhan', $2, (SELECT id FROM villages WHERE name = $3)) ON CONFLICT (username) DO NOTHING",
    ["Chị Hoa (nghệ nhân gốm Bát Tràng)", coopId, "Làng gốm Bát Tràng, Hà Nội"],
  );
  await pool.query("UPDATE products SET coop_id = $1 WHERE coop_id IS NULL AND created_by = 'seed'", [coopId]);
  const luaId = await ensureDemoCoop("htx-lua", "HTX Lụa Vạn Phúc", "Hợp tác xã lụa Vạn Phúc (demo)");
  await pool.query(
    "INSERT INTO producers (username, display_name, type, coop_id, village_id) VALUES ('lua', $1, 'nghe-nhan', $2, (SELECT id FROM villages WHERE name = $3)) ON CONFLICT (username) DO NOTHING",
    ["Chị Lụa (nghệ nhân dệt lụa Vạn Phúc)", luaId, "Làng lụa Vạn Phúc, Hà Đông"],
  );
  const movable = await pool.query("SELECT id, category FROM products WHERE coop_id IS NULL OR coop_id = $1", [coopId]);
  for (const r of movable.rows) {
    if (sectors.sectorOf(SECTORS, r.category).key === "lua") await pool.query("UPDATE products SET coop_id = $1 WHERE id = $2", [luaId, r.id]);
  }
  await pool.query("UPDATE products p SET village_id = v.id FROM villages v WHERE p.village_id IS NULL AND p.village = v.name");
  await seedLedgerDemo(coopId, luaId);
}

/**
 * Nạp dữ liệu mẫu Sổ thu chi & Lượt quét QR cho 12 tuần gần nhất (idempotent qua `seed_ref`),
 * phục vụ cả demo quản lý thu nhập của `gom`/`lua` lẫn thuật toán phân tích xu hướng đa ngành & k-anonymity.
 */
async function seedLedgerDemo(gomCoopId, luaCoopId) {
  const { rows: existing } = await pool.query("SELECT 1 FROM ledger_entries WHERE seed_ref IS NOT NULL LIMIT 1");
  if (existing.length > 0) return;

  const extraProducers = [
    ["hoa-xuong-2", "Xưởng gốm Minh Long (HTX Bát Tràng)", gomCoopId],
    ["hoa-xuong-3", "Xưởng gốm Thanh Hải (HTX Bát Tràng)", gomCoopId],
    ["lua-xuong-2", "Xưởng dệt Hải Hà (HTX Vạn Phúc)", luaCoopId],
    ["lua-xuong-3", "Xưởng lụa Phương Lan (HTX Vạn Phúc)", luaCoopId],
  ];
  for (const [u, disp, cid] of extraProducers) {
    await pool.query("INSERT INTO producers (username, display_name, type, coop_id) VALUES ($1,$2,'ho',$3) ON CONFLICT (username) DO NOTHING", [u, disp, cid]);
  }

  const dayAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const items = [];
  const pushInc = (ref, owner, coopId, sector, pcode, pcat, ch, partner, qty, price, paidPct, daysAgo, dueDays) => {
    const amt = qty * price;
    items.push([
      ref, owner, coopId, sector, "income", "S1a-HKD", pcode, pcat, "ban-hang", ch, partner,
      qty, 0, price, amt, Math.round(amt * paidPct), paidPct < 1 ? "bank_transfer" : "cash",
      dueDays !== null ? dayAgo(dueDays) : null, dayAgo(daysAgo), `Đơn bán ${pcat}`,
    ]);
  };
  const pushExp = (ref, owner, coopId, sector, pcode, pcat, catKey, partner, qty, defQty, amt, method, daysAgo, note) => {
    items.push([
      ref, owner, coopId, sector, "expense", "S3-HKD", pcode, pcat, catKey, null, partner,
      qty, defQty, qty > 0 ? Math.round(amt / qty) : amt, amt, amt, method,
      null, dayAgo(daysAgo), note,
    ]);
  };

  // HTX Gốm (k >= 3 chủ thể cho các nhóm chính + 1 nhóm k=1 để kiểm chứng ẩn danh k-anonymity)
  for (let w = 11; w >= 0; w--) {
    const d = w * 7 + 2;
    const hotQty = 18 + (11 - w) * 2;
    pushInc(`seed-gom-binh-hoa-w${w}`, "gom", gomCoopId, "gom", "GOM-BT-0001", "Bình gốm men rạn", "tai-xuong", "Khách đoàn du lịch", hotQty, 650000, 1, d, null);
    pushInc(`seed-gom-binh-x2-w${w}`, "hoa-xuong-2", gomCoopId, "gom", null, "Bình gốm men rạn", "ban-si", "Đại lý Hà Nội", hotQty - 4, 580000, 1, d + 1, null);
    pushInc(`seed-gom-binh-x3-w${w}`, "hoa-xuong-3", gomCoopId, "gom", null, "Bình gốm men rạn", "san-tmdt", "Gian hàng TMĐT", 12 + (11 - w), 680000, 1, d, null);

    // Nhóm chủ lực ổn định: Ấm chén gốm
    pushInc(`seed-gom-am-hoa-w${w}`, "gom", gomCoopId, "gom", null, "Ấm chén gốm", "ban-si", "Cửa hàng Trà Việt", 14, 420000, 1, d + 2, null);
    pushInc(`seed-gom-am-x2-w${w}`, "hoa-xuong-2", gomCoopId, "gom", null, "Ấm chén gốm", "tai-xuong", "Khách lẻ", 12, 450000, 1, d + 1, null);
    pushInc(`seed-gom-am-x3-w${w}`, "hoa-xuong-3", gomCoopId, "gom", null, "Ấm chén gốm", "ban-si", "Đại lý Hải Phòng", 15, 410000, 1, d, null);

    // Nhóm hạ nhiệt: Đèn gốm cổ điển
    const coolQty = Math.max(2, 16 - (11 - w));
    pushInc(`seed-gom-den-hoa-w${w}`, "gom", gomCoopId, "gom", null, "Đèn gốm cổ điển", "tai-xuong", "Khách tham quan", coolQty, 520000, 1, d + 1, null);
    pushInc(`seed-gom-den-x2-w${w}`, "hoa-xuong-2", gomCoopId, "gom", null, "Đèn gốm cổ điển", "ban-si", "Nhà hàng phố cổ", coolQty, 490000, 1, d + 2, null);
    pushInc(`seed-gom-den-x3-w${w}`, "hoa-xuong-3", gomCoopId, "gom", null, "Đèn gốm cổ điển", "san-tmdt", "Sàn TMĐT", Math.max(1, coolQty - 2), 510000, 1, d, null);

    // Nhóm mới nổi (Emerging): Gốm trang trí mới nổi tăng đột biến 2 tuần gần đây qua livestream
    const emQty = w <= 1 ? 26 : 3;
    pushInc(`seed-gom-moi-hoa-w${w}`, "gom", gomCoopId, "gom", null, "Gốm trang trí mới nổi", "livestream", "Khách livestream", emQty, 360000, 1, d, null);
    pushInc(`seed-gom-moi-x2-w${w}`, "hoa-xuong-2", gomCoopId, "gom", null, "Gốm trang trí mới nổi", "livestream", "Khách TikTok", emQty - 1, 350000, 1, d, null);
    pushInc(`seed-gom-moi-x3-w${w}`, "hoa-xuong-3", gomCoopId, "gom", null, "Gốm trang trí mới nổi", "san-tmdt", "Đơn online", Math.max(2, emQty - 4), 370000, 1, d, null);
  }

  // Chi phí + công nợ quá hạn + cảnh báo chi tiền mặt >= 5tr + mẻ vỡ nhiều (GOM-BT-0002) cho hoa
  pushExp("seed-gom-exp-binh-1", "gom", gomCoopId, "gom", "GOM-BT-0001", "Bình gốm men rạn", "nhien-lieu-nung", "Trạm gas Bát Tràng", 120, 4, 6200000, "cash", 10, "Tiền gas nung mẻ GOM-BT-0001 (trên 5tr trả tiền mặt - nhắc chứng từ)");
  pushExp("seed-gom-exp-binh-2", "gom", gomCoopId, "gom", "GOM-BT-0001", "Bình gốm men rạn", "dat-set", "Hộ cung cấp đất Yên Bái", 120, 0, 4800000, "bank_transfer", 18, "Đất sét & men rạn");
  pushExp("seed-gom-exp-l02", "gom", gomCoopId, "gom", "GOM-BT-0002", "Bình gốm men rạn", "nhien-lieu-nung", "Trạm gas Bát Tràng", 60, 18, 8400000, "bank_transfer", 15, "Mẻ nung quá nhiệt GOM-BT-0002 làm nứt vỡ 18/60 sản phẩm");
  pushInc("seed-gom-inc-l02", "gom", gomCoopId, "gom", "GOM-BT-0002", "Bình gốm men rạn", "ban-si", "Đại lý Gia Lâm", 20, 620000, 0.4, 12, 4);
  pushInc("seed-gom-k1-only", "gom", gomCoopId, "gom", null, "Tượng gốm đặt riêng", "dat-hang-rieng", "Khách doanh nghiệp", 8, 2500000, 0.5, 5, -5);

  // HTX Lụa (cách ly theo htx-lua)
  for (let w = 11; w >= 0; w--) {
    const d = w * 7 + 1;
    const silkQty = 20 + (11 - w) * 2;
    pushInc(`seed-lua-khan-1-w${w}`, "lua", luaCoopId, "lua", "LUA-VP-0007", "Khăn lụa tơ tằm", "tai-xuong", "Khách du lịch Vạn Phúc", silkQty, 480000, 1, d, null);
    pushInc(`seed-lua-khan-2-w${w}`, "lua-xuong-2", luaCoopId, "lua", null, "Khăn lụa tơ tằm", "san-tmdt", "Shop Lụa Việt", silkQty - 3, 510000, 1, d, null);
    pushInc(`seed-lua-khan-3-w${w}`, "lua-xuong-3", luaCoopId, "lua", null, "Khăn lụa tơ tằm", "dat-hang-rieng", "Quà tặng hội nghị", 14, 520000, 1, d + 1, null);

    const aoDaiQty = w <= 1 ? 18 : 2;
    pushInc(`seed-lua-ad-1-w${w}`, "lua", luaCoopId, "lua", null, "Áo dài lụa vẽ tay", "livestream", "Khách livestream", aoDaiQty, 1650000, 1, d, null);
    pushInc(`seed-lua-ad-2-w${w}`, "lua-xuong-2", luaCoopId, "lua", null, "Áo dài lụa vẽ tay", "dat-hang-rieng", "Nhà may Hà Nội", aoDaiQty - 1, 1750000, 1, d, null);
    pushInc(`seed-lua-ad-3-w${w}`, "lua-xuong-3", luaCoopId, "lua", null, "Áo dài lụa vẽ tay", "tai-xuong", "Khách đặt may", Math.max(1, aoDaiQty - 3), 1800000, 1, d, null);
  }
  pushExp("seed-lua-exp-1", "lua", luaCoopId, "lua", "LUA-VP-0007", "Khăn lụa tơ tằm", "to-nguyen-lieu", "Xưởng ươm tơ Bảo Lộc", 150, 3, 18500000, "bank_transfer", 14, "Tơ tằm nhập Bảo Lộc");

  for (const row of items) {
    await pool.query(
      `INSERT INTO ledger_entries (
         seed_ref, owner_username, coop_id, sector, entry_type, book_code, product_code, product_category,
         category_key, channel, counterparty_name, quantity, defective_qty, unit_price_vnd,
         amount_vnd, paid_amount_vnd, payment_method, due_date, occurred_on, note
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::date,$19::date,$20)
       ON CONFLICT (seed_ref) DO NOTHING`,
      row,
    );
  }

  // Lượt quét QR & xem danh bạ ẩn danh 12 tuần (khớp sản phẩm mẫu và nhóm mới nổi)
  for (let w = 11; w >= 0; w--) {
    const day = dayAgo(w * 7 + 1);
    const qrRows = [
      [day, "GOM-BT-0001", "Bình gốm men rạn", "gom", gomCoopId, "verify_scan", 35 + (11 - w) * 6],
      [day, "GOM-TRANGTRI-DEMO", "Gốm trang trí mới nổi", "gom", gomCoopId, "verify_scan", w <= 1 ? 140 : 12],
      [day, "GOM-AMCHEN-DEMO", "Ấm chén gốm", "gom", gomCoopId, "directory_view", 24],
      [day, "GOM-DEN-DEMO", "Đèn gốm cổ điển", "gom", gomCoopId, "verify_scan", Math.max(4, 28 - (11 - w) * 2)],
      [day, "LUA-VP-0007", "Khăn lụa tơ tằm", "lua", luaCoopId, "verify_scan", 30 + (11 - w) * 5],
      [day, "LUA-AODAI-DEMO", "Áo dài lụa vẽ tay", "lua", luaCoopId, "verify_scan", w <= 1 ? 110 : 10],
    ];
    for (const qr of qrRows) {
      await pool.query(
        `INSERT INTO public_engagement_daily (day, product_code, product_category, sector, coop_id, event_type, hit_count)
         VALUES ($1::date,$2,$3,$4,$5,$6,$7) ON CONFLICT (day, product_code, event_type) DO NOTHING`,
        qr,
      );
    }
  }
}

// ---------- Các tác vụ định kỳ & liên kết giữa các router ----------
const ARCHIVE_KEEP_DAYS = lifecycle.validateKeepDays(process.env.ARCHIVE_KEEP_DAYS ?? 90);
const ARCHIVE_INTERVAL_HOURS = Number(process.env.ARCHIVE_INTERVAL_HOURS ?? 24);
const LAKE_INTERVAL_HOURS = Number(process.env.LAKE_INTERVAL_HOURS ?? 24);
const NOTIFY_INTERVAL_MINUTES = Number(process.env.NOTIFY_INTERVAL_MINUTES ?? 60);
const ANCHOR_INTERVAL_MINUTES = Number(process.env.ANCHOR_INTERVAL_MINUTES ?? 60);

async function runLakeExport(triggeredBy) {
  if (!lakeS3) throw new HttpError(503, "Chưa cấu hình kho dữ liệu phân tích (LAKE_S3_ACCESS_KEY / DOCS_S3_ACCESS_KEY)");
  try {
    return await lake.exportAll(
      { pool, s3: lakeS3, kiln: { analyze: kiln.analyze, pickProfile: kiln.pickProfile, config: KILN },
        readArchive: (id) => lifecycle.readRun(pool, docsS3, id), marketMinProducers: ledger.getProfile(LEDGER).privacy?.trendMinProducers },
      triggeredBy,
    );
  } catch (e) {
    console.error("[trace-api] lỗi xuất kho dữ liệu phân tích:", e.message);
    throw new HttpError(502, "Xuất dữ liệu phân tích thất bại, dữ liệu nguồn không bị ảnh hưởng");
  }
}

async function scanReminders() {
  const { rows } = await pool.query(
    `SELECT a.code, a.product_name, a.owner_username AS owner, c.code AS coop, a.state, a.profile,
       (SELECT max(h.created_at) FROM ocop_application_history h WHERE h.application_id = a.id AND h.to_state = a.state AND h.action <> 'archive') AS state_since,
       (SELECT r.valid_until FROM ocop_results r WHERE r.application_id = a.id AND r.recognized ORDER BY r.id DESC LIMIT 1) AS valid_until
     FROM ocop_applications a LEFT JOIN cooperatives c ON c.id = a.coop_id
     WHERE a.state IN ('in_review','needs_revision','awaiting_result','recognized')`,
  );
  const now = new Date();
  let created = 0;
  for (const a of rows) {
    for (const n of reminders.computeReminders(now, [a], ocop.getProfile(OCOP, a.profile))) {
      const ins = await pool.query(
        `INSERT INTO notifications (dedupe_key, kind, level, title, body, link, for_user, for_role, for_coop)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (dedupe_key) DO NOTHING`,
        [n.dedupe_key, n.kind, n.level, n.title, n.body, n.link ?? null, n.for_user ?? null, n.for_role ?? null, n.for_coop ?? null],
      );
      created += ins.rowCount;
    }
  }
  const recRows = (
    await pool.query(
      `SELECT id, owner_username, counterparty_name, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd, due_date::text AS due_date
       FROM ledger_entries WHERE voided_at IS NULL AND entry_type = 'income' AND due_date IS NOT NULL AND paid_amount_vnd < amount_vnd`,
    )
  ).rows;
  const yearStart = `${now.toISOString().slice(0, 4)}-01-01`;
  const annRows = (
    await pool.query(
      `SELECT owner_username, COALESCE(SUM(amount_vnd), 0)::bigint AS revenue_vnd
       FROM ledger_entries WHERE voided_at IS NULL AND entry_type = 'income' AND occurred_on >= $1::date
       GROUP BY owner_username`,
      [yearStart],
    )
  ).rows;
  for (const n of reminders.computeLedgerReminders(now, { receivables: recRows, annualRevenues: annRows }, ledger.getProfile(LEDGER))) {
    const ins = await pool.query(
      `INSERT INTO notifications (dedupe_key, kind, level, title, body, link, for_user, for_role, for_coop)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (dedupe_key) DO NOTHING`,
      [n.dedupe_key, n.kind, n.level, n.title, n.body, n.link ?? null, n.for_user ?? null, n.for_role ?? null, n.for_coop ?? null],
    );
    created += ins.rowCount;
  }
  return { scanned: rows.length, created };
}

async function runAnchor() {
  if (!anchorS3) throw new HttpError(503, "Chưa cấu hình kho neo nhật ký (ANCHOR_S3_ACCESS_KEY, ANCHOR_S3_SECRET_KEY)");
  try {
    return await audit.writeAnchor(pool, anchorS3);
  } catch (e) {
    console.error("[trace-api] lỗi neo nhật ký:", e.message);
    throw new HttpError(502, "Không ghi được bản neo vào kho khóa chống sửa");
  }
}

const { handleAlerts, scanAlerts } = createAlertRoutes({ getPool, access, ACCESS, requirePermission, kiln, KILN, alerting });
const { handleAudit, runArchive } = createAuditRoutes({
  getPool, access, ACCESS, requirePermission, audit, anchorS3, docsS3, lifecycle,
  archiveKeepDays: ARCHIVE_KEEP_DAYS, archiveIntervalHours: ARCHIVE_INTERVAL_HOURS, scanReminders, runAnchor,
});

const routers = [
  createConfigRoutes({ getPool, access, ACCESS, SECTORS, sectors, assistant, ASSISTANT_INDEXES, assistantContext, kiln, KILN }),
  createIotRoutes({ access, ACCESS, devices, devicesForUser, SECTORS, KILN, kiln, s3, readLatestReadings, iotDayCache }),
  createProductRoutes({ getPool, access, ACCESS, requirePermission, sectors, SECTORS, kiln, KILN, ocop, OCOP, overview, devices, s3, IotError, parseWindow, buildEvidence, gs1, getScanAlerts: () => scanAlerts }),
  createOcopRoutes({ getPool, access, ACCESS, requirePermission, ocop, OCOP, flowable, docsS3, attachments, scanner, scanRequired: SCAN_REQUIRED, pdf }),
  createLedgerRoutes({
    getPool, access, ACCESS, requirePermission, ledger, ledgerImport, vietqr, LEDGER, sectors, SECTORS, kiln, KILN, ocop, OCOP, attachments, docsS3, scanner, scanRequired: SCAN_REQUIRED,
    vietqrCallback: {
      user: process.env.VIETQR_CALLBACK_USER ?? "",
      pass: process.env.VIETQR_CALLBACK_PASS ?? "",
      secret: process.env.VIETQR_WEBHOOK_SECRET ?? "",
      intentTtlMinutes: Number(process.env.VIETQR_INTENT_TTL_MINUTES || 15),
    },
  }),
  createTrendRoutes({ getPool, access, ACCESS, trends, ledger, LEDGER, SECTORS }),
  handleAlerts,
  createLakeRoutes({ getPool, access, ACCESS, requirePermission, lake, getLakeS3: () => lakeS3, runLakeExport }),
  createMemberRoutes({
    getPool, access, ACCESS, needScope, members, kcAdmin, KeycloakAdminError,
    inviteOrigin: (process.env.MEMBERS_INVITE_ORIGIN ?? process.env.FRONTEND_ORIGIN ?? "http://localhost:3000").replace(/\/$/, ""),
    inviteDays: Math.max(1, Number(process.env.MEMBERS_INVITE_DAYS ?? 7)),
  }),
  handleAudit,
];

async function route(req, res) {
  const url = new URL(req.url, "http://x");
  const rawParts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const parts = rawParts[0] === "v1" ? rawParts.slice(1) : rawParts;
  const m = req.method;
  for (const h of routers) {
    if (await h(req, res, parts, url, m)) return;
  }
  throw new HttpError(404, "Không có tuyến này");
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error("[trace-api] lỗi:", err);
    send(res, 500, { error: "Lỗi máy chủ" });
  }
});

function startSchedulers() {
  if (docsS3 && ARCHIVE_INTERVAL_HOURS > 0) {
    const tick = () => runArchive("scheduler", ARCHIVE_KEEP_DAYS).catch((e) => console.error("[trace-api] lưu trữ tự động lỗi:", e.message));
    setTimeout(tick, 60_000).unref();
    setInterval(tick, ARCHIVE_INTERVAL_HOURS * 3600_000).unref();
  }
  if (anchorS3 && ANCHOR_INTERVAL_MINUTES > 0) {
    const tick = () => runAnchor().catch((e) => console.error("[trace-api] neo nhật ký lỗi:", e.message));
    setTimeout(tick, 90_000).unref();
    setInterval(tick, ANCHOR_INTERVAL_MINUTES * 60_000).unref();
  }
  if (NOTIFY_INTERVAL_MINUTES > 0) {
    const tick = () => scanReminders().catch((e) => console.error("[trace-api] quét nhắc hạn lỗi:", e.message));
    setTimeout(tick, 45_000).unref();
    setInterval(tick, NOTIFY_INTERVAL_MINUTES * 60_000).unref();
  }
  if (lakeS3 && LAKE_INTERVAL_HOURS > 0) {
    const tick = () => runLakeExport("scheduler").catch((e) => console.error("[trace-api] xuất hồ dữ liệu tự động lỗi:", e.message));
    setTimeout(tick, 120_000).unref();
    setInterval(tick, LAKE_INTERVAL_HOURS * 3600_000).unref();
  }
}

async function main() {
  for (let i = 1; ; i++) {
    try {
      await ensureDatabase();
      break;
    } catch (e) {
      if (i >= 20) throw e;
      console.error(`[trace-api] chờ PostgreSQL (${i}/20): ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  pool = new Pool({ ...pgBase, database: DB_NAME, max: 5 });
  await runMigrations(pool, path.join(__dirname, "migrations"));
  if (SEED) {
    await seed();
    await seedDomain();
  }
  startSchedulers();
  server.listen(PORT, () => console.log(`[trace-api] lắng nghe cổng ${PORT}, database "${DB_NAME}"`));
}

main().catch((e) => {
  console.error("[trace-api] không khởi động được:", e);
  process.exit(1);
});
