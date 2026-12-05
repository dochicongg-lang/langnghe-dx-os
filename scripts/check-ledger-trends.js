#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
/**
 * Kiểm chứng chạy thật tính năng Quản lý Thu nhập (Sổ Xưởng) và Thuật toán Xu hướng / Thịnh hành
 * đi qua đầy đủ APISIX + Keycloak JWT + PostgreSQL + MinIO Lakehouse.
 *
 * Chạy: node scripts/check-ledger-trends.js  (sau bash scripts/upgrade.sh && node scripts/seed-demo.js)
 */
"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { demoPassword } = require("./lib-demo");

const env = Object.fromEntries(
  fs
    .readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Za-z_]\w*)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const GW = `http://localhost:${env.APISIX_GATEWAY_PORT ?? 9080}`;
const KC = `http://localhost:8080/realms/${env.KEYCLOAK_REALM ?? "dxos"}/protocol/openid-connect/token`;

async function token(user) {
  const r = await fetch(KC, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: env.KEYCLOAK_CLIENT_ID,
      client_secret: env.KEYCLOAK_CLIENT_SECRET,
      username: user,
      password: demoPassword(user, env),
    }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Không lấy được token cho ${user}: ${j.error_description ?? j.error ?? r.status}`);
  return j.access_token;
}

async function req(tok, method, path, body) {
  const r = await fetch(`${GW}${path}`, {
    method,
    headers: {
      ...(tok ? { authorization: `Bearer ${tok}` } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(buf.toString("utf8"));
  } catch {
    /* binary or csv */
  }
  return { status: r.status, headers: r.headers, buf, json };
}

(async () => {
  console.log("=== Kiểm chứng Zero-Trust: Sổ thu chi xưởng & Thuật toán xu hướng ===");
  const [hoa, lua, tuan, ocop, viewer, tester] = await Promise.all([
    token("gom"),
    token("lua"),
    token("htxgom"),
    token("ocop"),
    token("viewer"),
    token("admin"),
  ]);

  // 1. Dương: hoa tạo bút toán chi tiền mặt >= 5tr (nhận cảnh báo) và thu bán chịu rồi cập nhật thu đủ
  const exp = await req(hoa, "POST", "/api/trace/v1/ledger/entries", {
    entry_type: "expense",
    product_code: "GOM-BT-0001",
    category_key: "nhien-lieu-nung",
    quantity: 50,
    defective_qty: 2,
    amount_vnd: 5_200_000,
    payment_method: "cash",
    note: "check-ledger-trends test expense",
  });
  assert.equal(exp.status, 201, "hoa phải tạo được bút toán chi");
  assert.equal(exp.json.entry.book_code, "S3-HKD");
  assert.equal(exp.json.entry.non_cash_warning, true);

  const inc = await req(hoa, "POST", "/api/trace/v1/ledger/entries", {
    entry_type: "income",
    product_code: "GOM-BT-0001",
    channel: "tai-xuong",
    quantity: 4,
    unit_price_vnd: 500_000,
    paid_amount_vnd: 1_000_000,
    payment_method: "bank_transfer",
    note: "check-ledger-trends test income",
  });
  assert.equal(inc.status, 201, "hoa phải tạo được bút toán thu");
  assert.equal(inc.json.entry.amount_vnd, 2_000_000);

  const paid = await req(hoa, "PATCH", `/api/trace/v1/ledger/entries/${inc.json.entry.id}`, { paid_amount_vnd: 2_000_000 });
  assert.equal(paid.status, 200);
  assert.equal(paid.json.entry.paid_amount_vnd, 2_000_000);
  const badRange = await req(hoa, "GET", "/api/trace/v1/ledger/summary?from=2026-12-10&to=2026-12-01");
  assert.equal(badRange.status, 400, "khoảng ngày ngược from > to phải trả 400");
  const sumCheck = await req(hoa, "GET", "/api/trace/v1/ledger/summary?limit=3");
  assert.equal(sumCheck.status, 200);
  for (const bp of sumCheck.json.summary.by_product ?? []) {
    assert.equal(typeof bp.received_vnd, "number");
    assert.equal(typeof bp.paid_vnd, "number");
    assert.equal(bp.net_cashflow_vnd, bp.received_vnd - bp.paid_vnd, `lô ${bp.product_code} phải khớp dòng tiền thực`);
  }
  console.log("✔ 1. Chủ thể gom tạo thu/chi, nhận cảnh báo >=5tr tiền mặt và thu đủ công nợ");

  // 2. Xuất sổ S1a-HKD PDF và kiểm tra SHA-256
  const pdfRes = await req(hoa, "GET", "/api/trace/v1/ledger/export?book=S1a-HKD&format=pdf");
  assert.equal(pdfRes.status, 200);
  assert.ok(pdfRes.buf.toString("latin1").startsWith("%PDF-1.4"));
  const expectedSha = crypto.createHash("sha256").update(pdfRes.buf).digest("hex");
  assert.equal(pdfRes.headers.get("x-sha256"), expectedSha);
  console.log(`✔ 2. Xuất sổ S1a-HKD PDF hợp lệ, khớp SHA-256 (${expectedSha.slice(0, 12)}…)`);

  // 3. Âm (Zero-Trust): cán bộ HTX (htxgom), OCOP (ocop), chỉ xem (viewer) BỊ CHẶN xem sổ chi tiết
  for (const [label, tok] of [["htxgom (coop-officer)", tuan], ["ocop (ocop-officer)", ocop], ["viewer (readonly)", viewer]]) {
    const r = await req(tok, "GET", "/api/trace/v1/ledger/entries");
    assert.equal(r.status, 403, `${label} phải bị từ chối 403 khi đọc sổ chi tiết`);
  }
  // Nghệ nhân khác (lua) không thể PATCH bút toán của hoa -> 404 (không lộ sự tồn tại)
  const cross = await req(lua, "PATCH", `/api/trace/v1/ledger/entries/${inc.json.entry.id}`, { note: "sua len" });
  assert.equal(cross.status, 404, "lua sửa bút toán của hoa phải bị 404");
  console.log("✔ 3. Zero-Trust: chặn cán bộ HTX/OCOP/readonly đọc sổ và chặn sửa chéo giữa các xưởng");

  // Dọn 2 bút toán thử bằng void
  await req(hoa, "PATCH", `/api/trace/v1/ledger/entries/${exp.json.entry.id}`, { void: true });
  await req(hoa, "PATCH", `/api/trace/v1/ledger/entries/${inc.json.entry.id}`, { void: true });

  // 4. Kiểm chứng Cách 5 (Quét QR giao đại lý) -> Cách 2 (VietQR NAPAS) -> Cách 4 (XML QĐ 1450 + CSV tự gạch nợ + chống trùng)
  const testProdCode = `GOM-E2E-${Date.now().toString().slice(-6)}`;
  const mkProd = await req(hoa, "POST", "/api/trace/v1/products", {
    code: testProdCode,
    name: "Lô gốm kiểm chứng xuất hàng E2E",
    category: "Gốm sứ",
    village: "Làng gốm Bát Tràng, Hà Nội",
    artisan: "Chị Hoa",
  });
  assert.equal(mkProd.status, 201, "hoa phải tạo được lô sản phẩm mới");

  const disp = await req(hoa, "POST", "/api/trace/v1/ledger/dispatch-sale", {
    product_code: testProdCode,
    quantity: 6,
    amount_vnd: 4_000_000,
    paid_amount_vnd: 1_500_000,
    counterparty_name: "Đại lý thử nghiệm E2E",
    location: "Kho Bát Tràng",
  });
  assert.equal(disp.status, 201, "hoa phải xuất giao đại lý thành công");
  assert.equal(disp.json.trace_stage_recorded, true);
  const recCode = disp.json.reconcile_code;
  assert.ok(recCode && recCode.startsWith("DXOS-"));

  const vqr = await req(hoa, "POST", "/api/trace/v1/ledger/vietqr", {
    bank_bin: "970436",
    account_no: "1012345678",
    amount_vnd: 2_500_000,
    product_code: "GOM-BT-0001",
    note: "Thu tai xuong",
  });
  assert.equal(vqr.status, 200);
  assert.ok(vqr.json.payload.includes("0010A000000727") && vqr.json.payload.includes("5303704"));

  const xmlPrev = await req(hoa, "POST", "/api/trace/v1/ledger/import/preview", { mode: "einvoice_xml", sector: "gom", sample: true });
  assert.equal(xmlPrev.status, 200);
  assert.equal(xmlPrev.json.rows.length, 1);
  const xmlCom1 = await req(hoa, "POST", "/api/trace/v1/ledger/import/commit", { source_kind: "einvoice_xml", rows: xmlPrev.json.rows });
  assert.equal(xmlCom1.status, 200);
  const xmlCom2 = await req(hoa, "POST", "/api/trace/v1/ledger/import/commit", { source_kind: "einvoice_xml", rows: xmlPrev.json.rows });
  assert.equal(xmlCom2.status, 200);
  assert.equal(xmlCom2.json.skipped, 1, "nhập lại cùng hóa đơn XML phải tự chống trùng");

  const csvBody = `Ngay giao dich,Ghi co,Ghi no,Noi dung\n${new Date().toLocaleDateString("en-GB")},2500000,0,CK tra no ${recCode}`;
  const csvPrev = await req(hoa, "POST", "/api/trace/v1/ledger/import/preview", { mode: "bank_csv", sector: "gom", content: csvBody });
  assert.equal(csvPrev.status, 200);
  assert.equal(csvPrev.json.rows[0].action, "settle_receivable", "CSV chứa mã đối soát phải tự gợi ý gạch nợ");
  const csvCom = await req(hoa, "POST", "/api/trace/v1/ledger/import/commit", { source_kind: "bank_csv", rows: csvPrev.json.rows });
  assert.equal(csvCom.status, 200);
  assert.equal(csvCom.json.settled, 1);

  // Kiểm chứng âm Zero-Trust cho Cách 2/4/5
  for (const [label, tok] of [["htxgom", tuan], ["ocop", ocop], ["viewer", viewer]]) {
    assert.equal((await req(tok, "POST", "/api/trace/v1/ledger/vietqr", { bank_bin: "970436", account_no: "1012345678", amount_vnd: 100000 })).status, 403, `${label} bị chặn VietQR`);
    assert.equal((await req(tok, "POST", "/api/trace/v1/ledger/import/preview", { mode: "einvoice_xml", sample: true })).status, 403, `${label} bị chặn import`);
  }
  assert.equal(
    (await req(lua, "POST", "/api/trace/v1/ledger/dispatch-sale", { product_code: "GOM-BT-0001", quantity: 1, amount_vnd: 100000 })).status,
    404,
    "lua không thể xuất hàng trên lô của htx-demo",
  );

  // Dọn các bút toán thử vừa tạo
  await req(hoa, "PATCH", `/api/trace/v1/ledger/entries/${disp.json.entry.id}`, { void: true });
  const listAfter = await req(hoa, "GET", "/api/trace/v1/ledger/entries?limit=10");
  for (const row of listAfter.json?.entries ?? []) {
    if (row.external_ref === xmlPrev.json.rows[0].external_ref || String(row.note).includes("C26TBT-00001842")) {
      await req(hoa, "PATCH", `/api/trace/v1/ledger/entries/${row.id}`, { void: true });
    }
  }
  console.log("✔ 4. Cách 2 (VietQR), Cách 4 (XML QĐ 1450 + chống trùng + CSV tự gạch nợ) & Cách 5 (QR xuất hàng) đạt chuẩn Zero-Trust");

  // 5. Kiểm chứng Xu hướng & k-anonymity & cách ly HTX
  const trHoa = await req(hoa, "GET", "/api/trace/v1/intelligence/trends?window_weeks=12");
  assert.equal(trHoa.status, 200);
  assert.equal(trHoa.json.coop, "htx-demo");
  assert.ok(trHoa.json.items.length >= 1, "phải có danh mục thịnh hành trong htx-demo");
  assert.ok(!trHoa.json.items.some((x) => x.category === "Tượng gốm đặt riêng"), "nhóm k=1 phải bị ẩn bởi k-anonymity");
  assert.equal(trHoa.json.suppressed_categories, undefined, "không lộ danh sách nhóm bị ẩn dưới ngưỡng k");
  assert.ok(!JSON.stringify(trHoa.json).includes("Tượng gốm đặt riêng"), "không rò tên danh mục k=1 ra JSON phản hồi");
  assert.ok(trHoa.json.suppressed_count >= 1, "phải báo có nhóm bị ẩn dưới ngưỡng k");

  const trCross = await req(tuan, "GET", "/api/trace/v1/intelligence/trends?coop=htx-lua");
  assert.equal(trCross.status, 403, "cán bộ HTX Bát Tràng không được đọc xu hướng của HTX Lụa Vạn Phúc");

  const trAdmin = await req(tester, "GET", "/api/trace/v1/intelligence/trends?window_weeks=12");
  assert.equal(trAdmin.status, 200);
  assert.equal(trAdmin.json.scope, "all");
  console.log(`✔ 5. Thuật toán Xu hướng hoạt động chuẩn (${trAdmin.json.items.length} danh mục, ẩn ${trAdmin.json.suppressed_count} nhóm dưới k=${trAdmin.json.k_anonymity_min}, chặn đọc chéo HTX)`);

  console.log("\nTẤT CẢ KIỂM CHỨNG ĐẠT.");
})().catch((e) => {
  console.error("THẤT BẠI:", e.message);
  process.exit(1);
});
