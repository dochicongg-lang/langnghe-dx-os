// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const vietqr = require("../vietqr");
const ledger = require("../ledger");
const sectors = require("../sectors");
const access = require("../access");
const { createLedgerRoutes } = require("../routes/ledger");

const ROOT = path.join(__dirname, "..", "..", "..");
const LEDGER = ledger.loadProfiles(path.join(ROOT, "config", "ledger-profiles.json"));
const SECTORS = sectors.load(path.join(ROOT, "config", "sectors.json"));
const ACCESS = access.load(path.join(ROOT, "config", "access.json"));

/** Fake Stateful PostgreSQL in-memory cho toàn bộ vòng đời VietQR Intent + Callback + Ledger Entry. */
function makeStatefulDb() {
  const state = {
    intents: [],
    txs: new Map(),
    entries: [],
    products: [
      { id: 1, code: "GOM-BT-0001", category: "Gốm sứ", owner_username: "hoa", coop: "htx-demo", coop_id: 1 },
    ],
  };

  function handleQuery(sql, params = []) {
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT id FROM cooperatives WHERE code = $1")) return { rows: [{ id: 1 }], rowCount: 1 };
    if (sql.includes("FROM products p LEFT JOIN cooperatives c")) {
      const code = String(params[0] ?? "").toLowerCase();
      const row = state.products.find((p) => p.code.toLowerCase() === code);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes("INSERT INTO vietqr_intents")) {
      const [reconcile_code, owner_username, coop_id, sector, product_code, product_category, channel, bank_bin, account_no, amount_vnd, add_info, expires_at] = params;
      const row = {
        id: state.intents.length + 1,
        reconcile_code,
        owner_username,
        coop_id,
        sector,
        product_code,
        product_category,
        channel,
        bank_bin,
        account_no,
        amount_vnd: Number(amount_vnd),
        paid_amount_vnd: 0,
        add_info,
        status: "pending",
        ledger_entry_id: null,
        expires_at,
        paid_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      state.intents.push(row);
      return { rows: [{ id: row.id, status: row.status, expires_at: row.expires_at }], rowCount: 1 };
    }
    if (sql.includes("UPDATE vietqr_intents SET status = 'expired'")) {
      const nowMs = Date.now();
      for (const it of state.intents) {
        if (it.status === "pending" && Date.parse(it.expires_at) < nowMs && (!params[0] || it.owner_username === params[0])) {
          it.status = "expired";
        }
      }
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("FROM vietqr_intents") && sql.includes("upper(replace(reconcile_code")) {
      const norm = params[0];
      const hit = [...state.intents].reverse().find((it) => vietqr.normalizeReconcileKey(it.reconcile_code) === norm);
      return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
    }
    if (sql.includes("FROM vietqr_intents WHERE reconcile_code = $1")) {
      const hit = state.intents.find((it) => it.reconcile_code === params[0]);
      return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
    }
    if (sql.includes("FROM vietqr_intents") && sql.includes("ORDER BY created_at DESC")) {
      const rows = params.length ? state.intents.filter((it) => it.owner_username === params[0]) : state.intents;
      return { rows: [...rows].reverse().map((x) => ({ ...x })), rowCount: rows.length };
    }
    if (sql.includes("UPDATE vietqr_intents SET status = 'cancelled'")) {
      const hit = state.intents.find((it) => it.id === params[0]);
      if (hit) hit.status = "cancelled";
      return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
    }
    if (sql.includes("UPDATE vietqr_intents") && sql.includes("SET status = $1")) {
      const [status, amount_vnd, paid_amount_vnd, ledger_entry_id, id] = params;
      const hit = state.intents.find((it) => it.id === id);
      if (hit) {
        hit.status = status;
        hit.amount_vnd = Number(amount_vnd);
        hit.paid_amount_vnd = Number(paid_amount_vnd);
        hit.ledger_entry_id = ledger_entry_id;
        if (status === "paid" && !hit.paid_at) hit.paid_at = new Date().toISOString();
      }
      return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
    }
    if (sql.includes("UPDATE vietqr_intents") && sql.includes("SET status = 'paid'")) {
      const [paid_amount_vnd, ledger_entry_id, id] = params;
      const hit = state.intents.find((it) => it.id === id);
      if (hit) {
        hit.status = "paid";
        hit.paid_amount_vnd = Number(paid_amount_vnd);
        hit.ledger_entry_id = ledger_entry_id;
        if (!hit.paid_at) hit.paid_at = new Date().toISOString();
      }
      return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
    }
    if (sql.includes("INSERT INTO vietqr_callback_txs")) {
      const [provider_tx_id, reconcile_code, amount_vnd, bank_account, raw_content] = params;
      if (state.txs.has(provider_tx_id)) return { rows: [], rowCount: 0 };
      const tx = { provider_tx_id, reconcile_code, amount_vnd, bank_account, raw_content, intent_id: null, ledger_entry_id: null };
      state.txs.set(provider_tx_id, tx);
      return { rows: [{ provider_tx_id }], rowCount: 1 };
    }
    if (sql.includes("UPDATE vietqr_callback_txs")) {
      const tx = state.txs.get(params[params.length - 1]);
      if (tx) {
        if (params.length === 3) {
          tx.intent_id = params[0];
          tx.ledger_entry_id = params[1];
        } else if (sql.includes("ledger_entry_id")) {
          tx.ledger_entry_id = params[0];
        } else {
          tx.intent_id = params[0];
        }
      }
      return { rows: [], rowCount: tx ? 1 : 0 };
    }
    if (sql.includes("INSERT INTO ledger_entries")) {
      const [owner_username, coop_id, sector, product_code, product_category, channel, amount_vnd, paid_amount_vnd, occurred_on, note, external_ref, reconcile_code] = params;
      const existing = state.entries.find((e) => e.owner_username === owner_username && e.external_ref === external_ref && !e.voided_at);
      if (existing) {
        existing.paid_amount_vnd = Math.min(existing.amount_vnd, Math.max(existing.paid_amount_vnd, Number(paid_amount_vnd)));
        return { rows: [{ id: existing.id }], rowCount: 1 };
      }
      const entry = {
        id: state.entries.length + 1,
        owner_username,
        coop_id,
        sector,
        entry_type: "income",
        product_code,
        product_category,
        channel,
        amount_vnd: Number(amount_vnd),
        paid_amount_vnd: Number(paid_amount_vnd),
        occurred_on,
        note,
        source_kind: "vietqr",
        external_ref,
        reconcile_code,
        voided_at: null,
      };
      state.entries.push(entry);
      return { rows: [{ id: entry.id }], rowCount: 1 };
    }
    if (sql.includes("UPDATE ledger_entries") && sql.includes("WHERE id = $3")) {
      const [paid_amount_vnd, _txId, id] = params;
      const hit = state.entries.find((e) => e.id === id);
      if (hit) hit.paid_amount_vnd = Number(paid_amount_vnd);
      return { rows: [], rowCount: hit ? 1 : 0 };
    }
    if (sql.includes("UPDATE ledger_entries") && sql.includes("WHERE id = $2")) {
      const [paid_amount_vnd, id] = params;
      const hit = state.entries.find((e) => e.id === id);
      if (hit) hit.paid_amount_vnd = Number(paid_amount_vnd);
      return { rows: [], rowCount: hit ? 1 : 0 };
    }
    if (sql.includes("FROM ledger_entries") && sql.includes("paid_amount_vnd < amount_vnd")) {
      return { rows: [], rowCount: 0 };
    }
    throw new Error(`Unexpected SQL in mock DB: ${sql}`);
  }

  const pool = {
    query: async (sql, params) => handleQuery(sql, params),
    connect: async () => ({
      query: async (sql, params) => handleQuery(sql, params),
      release: () => {},
    }),
  };
  return { pool, state };
}

function invoke(handler, { method, parts, body = null, headers = {} }) {
  const req = body === null ? Readable.from([]) : Readable.from([Buffer.from(typeof body === "string" ? body : JSON.stringify(body), "utf8")]);
  req.headers = headers;
  let status = 0;
  let json = null;
  const res = {
    writeHead: (s) => {
      status = s;
    },
    end: (d) => {
      json = JSON.parse(d);
    },
  };
  const url = new URL(`http://localhost/${parts.join("/")}`);
  return handler(req, res, parts, url, method).then((handled) => ({ handled, status, json }));
}

function hoaHeaders() {
  const p = Buffer.from(JSON.stringify({ preferred_username: "hoa", coop: "htx-demo", policy: ["producer"] })).toString("base64url");
  return { authorization: `Bearer x.${p}.y` };
}

test("vietqr core: payload EMVCo CRC16, trích mã đối soát (kể cả khi mất dấu gạch ngang), token & HMAC", () => {
  const payload = vietqr.buildVietQrPayload({ bankBin: "970436", accountNo: "1012345678", amountVnd: 250000, addInfo: "DXOS-GOMBT0001-A1B2 Thu tai xuong", dynamic: true });
  assert.ok(payload.includes("0010A000000727"));
  assert.ok(payload.includes("5303704"));
  const bodyNoCrc = payload.slice(0, -4);
  assert.equal(payload.slice(-4), vietqr.crc16Ccitt(bodyNoCrc));

  assert.equal(vietqr.extractReconcileCode("Khach CK DXOS-GOMBT0001-A1B2 cam on"), "DXOS-GOMBT0001-A1B2");
  assert.equal(vietqr.extractReconcileCode("CT NHAN DXOSGOMBT0001A1B2 MUA GOM"), "DXOSGOMBT0001A1B2");
  assert.equal(vietqr.normalizeReconcileKey("DXOSGOMBT0001A1B2"), vietqr.normalizeReconcileKey("DXOS-GOMBT0001-A1B2"));

  assert.equal(vietqr.verifyBasicAuth(`Basic ${Buffer.from("vqr_user:super_secret").toString("base64")}`, "vqr_user", "super_secret"), true);
  assert.equal(vietqr.verifyBasicAuth(`Basic ${Buffer.from("vqr_user:wrong").toString("base64")}`, "vqr_user", "super_secret"), false);

  const tok = vietqr.issueCallbackToken({ secret: "hmac-secret-1", username: "vqr_user", ttlSec: 120, nowSec: 1000 });
  assert.equal(vietqr.verifyCallbackToken(`Bearer ${tok}`, { secret: "hmac-secret-1", nowSec: 1050 }).sub, "vqr_user");
  assert.equal(vietqr.verifyCallbackToken(tok, { secret: "hmac-secret-1", nowSec: 1200 }), null); // hết hạn
  assert.equal(vietqr.verifyCallbackToken(`${tok}x`, { secret: "hmac-secret-1", nowSec: 1050 }), null); // giả mạo

  const rawBody = JSON.stringify({ transactionid: "TX-1", amount: 100000 });
  const hmac = crypto.createHmac("sha256", "hmac-secret-1").update(rawBody).digest("hex");
  assert.equal(vietqr.verifyHmacSignature(rawBody, `sha256=${hmac}`, "hmac-secret-1"), true);
  assert.equal(vietqr.verifyHmacSignature(rawBody, "0000", "hmac-secret-1"), false);
});

test("VietQR Intent & Webhook Callback: fail-closed 503, chỉ quét chưa chuyển KHÔNG tăng doanh thu, callback idempotent & xử lý tranh chấp confirm", async () => {
  const { pool, state } = makeStatefulDb();
  const unconfigured = createLedgerRoutes({
    getPool: () => pool, access, ACCESS, requirePermission: () => {}, ledger, LEDGER, sectors, SECTORS, vietqr,
    vietqrCallback: { user: "", pass: "", secret: "" },
  });
  await assert.rejects(
    () => invoke(unconfigured, { method: "POST", parts: ["public", "vietqr", "token_generate"], headers: {} }),
    (e) => e.status === 503,
  );
  await assert.rejects(
    () => invoke(unconfigured, { method: "POST", parts: ["public", "vietqr", "transaction-sync"], body: {}, headers: {} }),
    (e) => e.status === 503,
  );

  const handler = createLedgerRoutes({
    getPool: () => pool, access, ACCESS, requirePermission: () => {}, ledger, LEDGER, sectors, SECTORS, vietqr,
    vietqrCallback: { user: "bank_gw", pass: "gw_pass_123", secret: "hmac_secret_xyz", intentTtlMinutes: 15 },
  });

  // 1. Tạo mã VietQR nhưng khách chỉ quét chưa chuyển -> pending trong vietqr_intents, 0 dòng trong ledger_entries
  const mk1 = await invoke(handler, {
    method: "POST",
    parts: ["ledger", "vietqr"],
    body: { bank_bin: "970436", account_no: "1012345678", amount_vnd: 500_000, product_code: "GOM-BT-0001", note: "Mua tai xuong" },
    headers: hoaHeaders(),
  });
  assert.equal(mk1.status, 200);
  assert.equal(mk1.json.status, "pending");
  assert.equal(state.intents.length, 1);
  assert.equal(state.entries.length, 0);

  // Khách đổi ý chưa chuyển -> bấm Hủy mã -> vẫn 0 dòng trong ledger_entries
  const cancelRes = await invoke(handler, {
    method: "POST",
    parts: ["ledger", "vietqr", "intents", mk1.json.reconcile_code, "cancel"],
    headers: hoaHeaders(),
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.json.intent.status, "cancelled");
  assert.equal(state.entries.length, 0);

  // 2. Token Generate + Callback Transaction Sync với mã bị mất dấu gạch ngang + trả từng phần (partial -> paid) + trùng lặp
  const mk2 = await invoke(handler, {
    method: "POST",
    parts: ["ledger", "vietqr"],
    body: { bank_bin: "970436", account_no: "1012345678", amount_vnd: 1_000_000, product_code: "GOM-BT-0001" },
    headers: hoaHeaders(),
  });
  const recCode = mk2.json.reconcile_code;
  const compactCode = vietqr.normalizeReconcileKey(recCode); // mô phỏng ngân hàng bỏ dấu gạch ngang

  await assert.rejects(
    () => invoke(handler, { method: "POST", parts: ["public", "vietqr", "token_generate"], headers: { authorization: "Basic d3Jvbmc6d3Jvbmc=" } }),
    (e) => e.status === 401,
  );
  const tokRes = await invoke(handler, {
    method: "POST",
    parts: ["public", "vietqr", "token_generate"],
    headers: { authorization: `Basic ${Buffer.from("bank_gw:gw_pass_123").toString("base64")}` },
  });
  assert.equal(tokRes.status, 200);
  const bearer = `Bearer ${tokRes.json.access_token}`;

  // Chuyển đợt 1 (400k / 1M) -> partial
  const cb1 = await invoke(handler, {
    method: "POST",
    parts: ["public", "vietqr", "transaction-sync"],
    body: { transactionid: "TX-1001", amount: 400_000, content: `KHACH CK ${compactCode} DOT 1`, transType: "C" },
    headers: { authorization: bearer },
  });
  assert.equal(cb1.status, 200);
  assert.equal(cb1.json.status, "partial");
  assert.equal(state.entries.length, 1);
  assert.equal(state.entries[0].paid_amount_vnd, 400_000);

  // Ngân hàng gửi lại cùng TX-1001 -> bị chặn idempotent (duplicate_ignored), không tăng tiền!
  const cbDup = await invoke(handler, {
    method: "POST",
    parts: ["public", "vietqr", "transaction-sync"],
    body: { transactionid: "TX-1001", amount: 400_000, content: `KHACH CK ${compactCode} DOT 1`, transType: "C" },
    headers: { authorization: bearer },
  });
  assert.equal(cbDup.json.status, "duplicate_ignored");
  assert.equal(state.entries[0].paid_amount_vnd, 400_000);

  // Giao dịch chi ra (transType = D) qua HMAC -> bỏ qua an toàn
  const debitBody = JSON.stringify({ transactionid: "TX-DEBIT-1", amount: 50_000, content: recCode, transType: "D" });
  const debitSig = crypto.createHmac("sha256", "hmac_secret_xyz").update(debitBody).digest("hex");
  const cbDebit = await invoke(handler, {
    method: "POST",
    parts: ["public", "vietqr", "transaction-sync"],
    body: debitBody,
    headers: { "x-vietqr-signature": `sha256=${debitSig}` },
  });
  assert.equal(cbDebit.json.status, "ignored_debit");

  // Chuyển đợt 2 (600k còn lại) -> paid
  const cb2 = await invoke(handler, {
    method: "POST",
    parts: ["public", "vietqr", "transaction-sync"],
    body: { transactionid: "TX-1002", amount: 600_000, content: `CK ${recCode} DOT 2`, transType: "C" },
    headers: { authorization: bearer },
  });
  assert.equal(cb2.json.status, "paid");
  assert.equal(state.entries.length, 1);
  assert.equal(state.entries[0].paid_amount_vnd, 1_000_000);

  // Nghệ nhân bấm Confirm sau khi Callback đã ghi -> trả already_paid=true, KHÔNG tạo dòng thứ 2!
  const confirmDup = await invoke(handler, {
    method: "POST",
    parts: ["ledger", "vietqr", "intents", recCode, "confirm"],
    headers: hoaHeaders(),
  });
  assert.equal(confirmDup.status, 200);
  assert.equal(confirmDup.json.already_paid, true);
  assert.equal(state.entries.length, 1);

  // 3. Trường hợp ngược lại: Nghệ nhân bấm Confirm trước, sau đó Callback ngân hàng mới tới -> vẫn KHÔNG tạo dòng thứ 2!
  const mk3 = await invoke(handler, {
    method: "POST",
    parts: ["ledger", "vietqr"],
    body: { bank_bin: "970436", account_no: "1012345678", amount_vnd: 250_000, product_code: "GOM-BT-0001" },
    headers: hoaHeaders(),
  });
  const cManual = await invoke(handler, {
    method: "POST",
    parts: ["ledger", "vietqr", "intents", mk3.json.reconcile_code, "confirm"],
    headers: hoaHeaders(),
  });
  assert.equal(cManual.json.already_paid, false);
  assert.equal(state.entries.length, 2);

  const cbLate = await invoke(handler, {
    method: "POST",
    parts: ["public", "vietqr", "transaction-sync"],
    body: { transactionid: "TX-2001", amount: 250_000, content: mk3.json.reconcile_code, transType: "C" },
    headers: { authorization: bearer },
  });
  assert.equal(cbLate.json.status, "already_paid");
  assert.equal(state.entries.length, 2);

  // 4. Bảo mật: chặn số tiền vượt trần & chặn callback sai số tài khoản nhận (account_mismatch)
  assert.throws(
    () => vietqr.parseTransactionSync({ transactionid: "TX-HUGE", amount: 60_000_000_000, content: "test", transType: "C" }),
    /vượt giới hạn/,
  );

  const mkMismatch = await invoke(handler, {
    method: "POST",
    parts: ["ledger", "vietqr"],
    body: { bank_bin: "970436", account_no: "1012345678", amount_vnd: 400_000, product_code: "GOM-BT-0001" },
    headers: hoaHeaders(),
  });
  assert.equal(mkMismatch.status, 200);
  const cbMismatch = await invoke(handler, {
    method: "POST",
    parts: ["public", "vietqr", "transaction-sync"],
    body: { transactionid: "TX-MISMATCH-1", amount: 400_000, content: mkMismatch.json.reconcile_code, bankAccount: "9999999999", transType: "C" },
    headers: { authorization: bearer },
  });
  assert.equal(cbMismatch.status, 200);
  assert.equal(cbMismatch.json.status, "account_mismatch");
  assert.equal(state.entries.length, 2);
});
