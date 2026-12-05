// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
const crypto = require("node:crypto");
const { HttpError, send, sendBinary, readJson, readBuffer, getUser, str } = require("../http-util");
const scan = require("../scan");

/** Tuyến Sổ thu chi xưởng cho chủ thể sản xuất (tách biệt tuyệt đối quyền own; hỗ trợ nhập tự động QĐ 1450/CSV, VietQR, quét QR xuất hàng và đính kèm OCOP). */
function createLedgerRoutes(ctx) {
  const {
    getPool,
    access,
    ACCESS,
    requirePermission,
    ledger,
    ledgerImport,
    vietqr,
    LEDGER,
    sectors,
    SECTORS,
    kiln,
    KILN,
    ocop,
    OCOP,
    attachments,
    docsS3,
    scanner,
    scanRequired,
    vietqrCallback,
  } = ctx;

  const cbCfg = {
    user: String(vietqrCallback?.user ?? "").trim(),
    pass: String(vietqrCallback?.pass ?? "").trim(),
    secret: String(vietqrCallback?.secret ?? "").trim(),
    intentTtlMinutes: Math.max(1, Math.min(1440, Number(vietqrCallback?.intentTtlMinutes) || 15)),
  };
  const signingSecret = cbCfg.secret || cbCfg.pass;

  const formatIntent = (row) => (row ? {
    ...row,
    amount_vnd: Number(row.amount_vnd ?? 0),
    paid_amount_vnd: Number(row.paid_amount_vnd ?? 0),
    ledger_entry_id: row.ledger_entry_id ? Number(row.ledger_entry_id) : null,
  } : null);

  async function expireStaleIntents(db, user, scope) {
    if (!db) return;
    if (scope === "all") {
      await db.query("UPDATE vietqr_intents SET status = 'expired', updated_at = now() WHERE status = 'pending' AND expires_at < now()");
    } else {
      await db.query(
        "UPDATE vietqr_intents SET status = 'expired', updated_at = now() WHERE status = 'pending' AND expires_at < now() AND owner_username = $1",
        [user.name],
      );
    }
  }

  async function readLargeJson(req, limit = 600_000) {
    const buf = await readBuffer(req, limit);
    if (!buf.length) return {};
    try {
      return JSON.parse(buf.toString("utf8"));
    } catch {
      throw new HttpError(400, "JSON không hợp lệ");
    }
  }

  function assertLedgerScope(user, action) {
    if (!access.canApi(ACCESS, user.roles)) throw new HttpError(403, "Vai trò của bạn không dùng được API này");
    const scope = access.scopeFor(ACCESS, user.roles, action);
    if (!scope) throw new HttpError(403, "Chỉ chủ thể sản xuất hoặc quản trị mới được truy cập sổ thu chi xưởng");
    return scope;
  }

  async function resolveUserCoopId(pool, coopCode) {
    if (!coopCode) return null;
    const { rows } = await pool.query("SELECT id FROM cooperatives WHERE code = $1", [coopCode]);
    return rows[0]?.id ?? null;
  }

  async function loadKilnInsightsForProducts(pool, codes) {
    const map = new Map();
    const list = [...new Set((codes ?? []).filter(Boolean))];
    if (!list.length) return map;
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (p.code) p.code, p.category, e.iot
       FROM trace_events e JOIN products p ON p.id = e.product_id
       WHERE lower(p.code) = ANY($1::text[]) AND e.iot IS NOT NULL
       ORDER BY p.code, e.created_at DESC, e.id DESC`,
      [list.map((c) => c.toLowerCase())],
    );
    for (const r of rows) {
      try {
        const res = kiln.analyze(r.iot, kiln.pickProfile(KILN, r.category));
        map.set(r.code, { verdict: res.verdict, summary: res.summary ?? res.findings?.[0]?.message ?? "" });
      } catch {
        /* bỏ qua lỗi dữ liệu IoT lẻ */
      }
    }
    return map;
  }

  async function queryEntries(pool, user, scope, searchParams, { paginate = true } = {}) {
    const conds = [];
    const params = [];
    if (scope !== "all") {
      params.push(user.name);
      conds.push(`l.owner_username = $${params.length}`);
    } else {
      const ownerFilter = searchParams.get("owner")?.trim();
      const coopFilter = searchParams.get("coop")?.trim();
      if (ownerFilter) {
        params.push(ownerFilter);
        conds.push(`l.owner_username = $${params.length}`);
      }
      if (coopFilter) {
        params.push(coopFilter);
        conds.push(`c.code = $${params.length}`);
      }
    }

    const from = searchParams.get("from")?.trim();
    const to = searchParams.get("to")?.trim();
    if ((from && !ledger.isIsoDate(from)) || (to && !ledger.isIsoDate(to)) || (from && to && from > to)) {
      throw new HttpError(400, "Khoảng ngày ghi sổ không hợp lệ");
    }
    if (from && ledger.isIsoDate(from)) {
      params.push(from);
      conds.push(`l.occurred_on >= $${params.length}::date`);
    }
    if (to && ledger.isIsoDate(to)) {
      params.push(to);
      conds.push(`l.occurred_on <= $${params.length}::date`);
    }
    const entryType = searchParams.get("type")?.trim();
    if (entryType === "income" || entryType === "expense") {
      params.push(entryType);
      conds.push(`l.entry_type = $${params.length}`);
    }
    const channel = searchParams.get("channel")?.trim();
    if (channel) {
      params.push(channel);
      conds.push(`l.channel = $${params.length}`);
    }
    const productCode = searchParams.get("product_code")?.trim();
    if (productCode) {
      params.push(productCode.toLowerCase());
      conds.push(`lower(l.product_code) = $${params.length}`);
    }
    if (searchParams.get("receivable_only") === "true") {
      conds.push("l.entry_type = 'income' AND l.paid_amount_vnd < l.amount_vnd");
    }
    if (searchParams.get("include_voided") !== "true") {
      conds.push("l.voided_at IS NULL");
    }

    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    if (paginate) {
      const limit = Math.min(500, Math.max(1, Math.trunc(Number(searchParams.get("limit") ?? 200) || 200)));
      params.push(limit);
    }
    const { rows } = await pool.query(
      `SELECT l.id, l.owner_username, c.code AS coop, l.sector, l.entry_type, l.book_code,
              l.product_code, l.product_category, l.category_key, l.channel, l.counterparty_name,
              l.quantity, l.defective_qty, l.unit_price_vnd::bigint AS unit_price_vnd,
              l.amount_vnd::bigint AS amount_vnd, l.paid_amount_vnd::bigint AS paid_amount_vnd,
              l.payment_method, l.due_date::text AS due_date, l.occurred_on::text AS occurred_on,
              l.note, l.source_kind, l.reconcile_code, l.invoice_meta, l.voided_at, l.created_at, l.updated_at
       FROM ledger_entries l LEFT JOIN cooperatives c ON c.id = l.coop_id
       ${where}
       ORDER BY l.occurred_on DESC, l.id DESC${paginate ? ` LIMIT $${params.length}` : ""}`,
      params,
    );
    return rows.map((r) => ({
      ...r,
      unit_price_vnd: Number(r.unit_price_vnd),
      amount_vnd: Number(r.amount_vnd),
      paid_amount_vnd: Number(r.paid_amount_vnd),
    }));
  }

  async function queryAnnualIncomeVnd(pool, user, scope, searchParams) {
    const year = new Date().toISOString().slice(0, 4);
    const params = [`${year}-01-01`, `${Number(year) + 1}-01-01`];
    const filters = [];
    const targetOwner = scope !== "all" ? user.name : searchParams.get("owner")?.trim();
    if (targetOwner) {
      params.push(targetOwner);
      filters.push(` AND l.owner_username = $${params.length}`);
    }
    const coop = scope === "all" ? searchParams.get("coop")?.trim() : "";
    if (coop) {
      params.push(coop);
      filters.push(` AND c.code = $${params.length}`);
    }
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(l.amount_vnd), 0)::bigint AS total
       FROM ledger_entries l LEFT JOIN cooperatives c ON c.id = l.coop_id
       WHERE l.voided_at IS NULL AND l.entry_type = 'income' AND l.occurred_on >= $1::date AND l.occurred_on < $2::date${filters.join("")}`,
      params,
    );
    return Number(rows[0]?.total ?? 0);
  }

  return async function handleLedger(req, res, parts, url, m) {
    if (parts[0] === "public" && parts[1] === "vietqr") {
      const pool = getPool();
      if (parts.length === 3 && parts[2] === "token_generate" && m === "POST") {
        if (!cbCfg.user || !cbCfg.pass || !signingSecret) {
          throw new HttpError(503, "Chưa cấu hình tài khoản VietQR callback");
        }
        if (!vietqr.verifyBasicAuth(req.headers.authorization, cbCfg.user, cbCfg.pass)) {
          throw new HttpError(401, "Sai thông tin xác thực VietQR callback");
        }
        const accessToken = vietqr.issueCallbackToken({ secret: signingSecret, username: cbCfg.user, ttlSec: 300 });
        send(res, 200, { access_token: accessToken, token_type: "Bearer", expires_in: 300 });
        return true;
      }

      if (parts.length === 3 && parts[2] === "transaction-sync" && m === "POST") {
        const hasBearerAuth = Boolean(cbCfg.user && cbCfg.pass && signingSecret);
        const hasHmacAuth = Boolean(cbCfg.secret);
        if (!hasBearerAuth && !hasHmacAuth) {
          throw new HttpError(503, "Chưa cấu hình xác thực VietQR callback");
        }
        const rawBuf = await readBuffer(req, 100_000);
        const sigHeader = req.headers["x-vietqr-signature"] ?? req.headers["x-signature"];
        const bearerOk = hasBearerAuth && Boolean(vietqr.verifyCallbackToken(req.headers.authorization, { secret: signingSecret }));
        const hmacOk = hasHmacAuth && vietqr.verifyHmacSignature(rawBuf, sigHeader, cbCfg.secret);
        if (!bearerOk && !hmacOk) {
          throw new HttpError(401, "Xác thực VietQR callback không hợp lệ");
        }
        let body = {};
        if (rawBuf.length) {
          try {
            body = JSON.parse(rawBuf.toString("utf8"));
          } catch {
            throw new HttpError(400, "JSON không hợp lệ");
          }
        }
        let parsed;
        try {
          parsed = vietqr.parseTransactionSync(body);
        } catch (e) {
          throw new HttpError(400, e.message);
        }
        if (parsed.ignoredDebit) {
          send(res, 200, { error: false, errorReason: null, status: "ignored_debit", toastMessage: "OK", object: { reftransactionid: parsed.transactionId } });
          return true;
        }

        const rawCode = vietqr.extractReconcileCode(parsed.content) || vietqr.extractReconcileCode(parsed.orderId);
        const normKey = rawCode ? vietqr.normalizeReconcileKey(rawCode) : "";
        const txDate = (() => {
          const d = parsed.occurredAt ? new Date(parsed.occurredAt) : new Date();
          return Number.isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
        })();

        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const txIns = await client.query(
            `INSERT INTO vietqr_callback_txs (provider_tx_id, reconcile_code, amount_vnd, bank_account, raw_content)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (provider_tx_id) DO NOTHING
             RETURNING provider_tx_id`,
            [parsed.transactionId, rawCode, parsed.amountVnd, parsed.bankAccount, parsed.content],
          );
          if (txIns.rowCount === 0) {
            await client.query("COMMIT");
            send(res, 200, { error: false, errorReason: null, status: "duplicate_ignored", toastMessage: "OK", object: { reftransactionid: parsed.transactionId } });
            return true;
          }

          if (!normKey) {
            await client.query("COMMIT");
            send(res, 200, { error: false, errorReason: null, status: "unmatched", toastMessage: "OK", object: { reftransactionid: parsed.transactionId } });
            return true;
          }

          const intentRes = await client.query(
            `SELECT id, reconcile_code, owner_username, coop_id, sector, product_code, product_category,
                    channel, account_no, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd,
                    add_info, status, ledger_entry_id
             FROM vietqr_intents
             WHERE upper(replace(reconcile_code, '-', '')) = $1
             ORDER BY id DESC LIMIT 1 FOR UPDATE`,
            [normKey],
          );
          const intent = intentRes.rows[0];
          if (intent) {
            if (intent.status === "paid") {
              await client.query(
                "UPDATE vietqr_callback_txs SET intent_id = $1, ledger_entry_id = $2 WHERE provider_tx_id = $3",
                [intent.id, intent.ledger_entry_id, parsed.transactionId],
              );
              await client.query("COMMIT");
              send(res, 200, {
                error: false,
                errorReason: null,
                status: "already_paid",
                toastMessage: "OK",
                object: { reftransactionid: parsed.transactionId, ledger_entry_id: intent.ledger_entry_id ? Number(intent.ledger_entry_id) : null },
              });
              return true;
            }
            if (intent.status === "cancelled") {
              await client.query("UPDATE vietqr_callback_txs SET intent_id = $1 WHERE provider_tx_id = $2", [intent.id, parsed.transactionId]);
              await client.query("COMMIT");
              send(res, 200, { error: false, errorReason: null, status: "intent_cancelled", toastMessage: "OK", object: { reftransactionid: parsed.transactionId } });
              return true;
            }
            if (
              parsed.bankAccount &&
              intent.account_no &&
              vietqr.normalizeAccountNo(parsed.bankAccount) !== vietqr.normalizeAccountNo(intent.account_no)
            ) {
              await client.query("UPDATE vietqr_callback_txs SET intent_id = $1 WHERE provider_tx_id = $2", [intent.id, parsed.transactionId]);
              await client.query("COMMIT");
              send(res, 200, { error: false, errorReason: null, status: "account_mismatch", toastMessage: "OK", object: { reftransactionid: parsed.transactionId } });
              return true;
            }

            const targetAmt = Number(intent.amount_vnd) > 0 ? Number(intent.amount_vnd) : parsed.amountVnd;
            const newPaid = Math.min(targetAmt, Number(intent.paid_amount_vnd || 0) + parsed.amountVnd);
            const nextStatus = newPaid >= targetAmt ? "paid" : "partial";
            let ledgerEntryId = intent.ledger_entry_id ? Number(intent.ledger_entry_id) : null;

            if (ledgerEntryId) {
              await client.query(
                `UPDATE ledger_entries
                 SET paid_amount_vnd = $1,
                     note = left(note || ' | CK ' || $2, 500),
                     updated_at = now()
                 WHERE id = $3`,
                [newPaid, parsed.transactionId, ledgerEntryId],
              );
            } else {
              const noteText = `VietQR tự động (${intent.reconcile_code})${intent.add_info ? ` · ${intent.add_info}` : ""} [GD: ${parsed.transactionId}]`.slice(0, 500);
              const leIns = await client.query(
                `INSERT INTO ledger_entries (
                   owner_username, coop_id, sector, entry_type, book_code, product_code, product_category,
                   category_key, channel, counterparty_name, quantity, defective_qty, unit_price_vnd,
                   amount_vnd, paid_amount_vnd, payment_method, due_date, occurred_on, note,
                   source_kind, external_ref, reconcile_code
                 ) VALUES ($1,$2,$3,'income','S1a-HKD',$4,$5,'ban-hang',$6,'Khách chuyển khoản VietQR',1,0,$7,$7,$8,'bank_transfer',NULL,$9,$10,'vietqr',$11,$12)
                 ON CONFLICT (owner_username, external_ref) WHERE external_ref IS NOT NULL AND voided_at IS NULL
                 DO UPDATE SET paid_amount_vnd = LEAST(ledger_entries.amount_vnd, GREATEST(ledger_entries.paid_amount_vnd, EXCLUDED.paid_amount_vnd)), updated_at = now()
                 RETURNING id`,
                [
                  intent.owner_username,
                  intent.coop_id,
                  intent.sector,
                  intent.product_code,
                  intent.product_category || "",
                  intent.channel || "tai-xuong",
                  targetAmt,
                  newPaid,
                  txDate,
                  noteText,
                  `vietqr:${intent.reconcile_code}`,
                  intent.reconcile_code,
                ],
              );
              ledgerEntryId = leIns.rows[0]?.id ? Number(leIns.rows[0].id) : null;
            }

            await client.query(
              `UPDATE vietqr_intents
               SET status = $1,
                   amount_vnd = $2,
                   paid_amount_vnd = $3,
                   ledger_entry_id = $4,
                   paid_at = CASE WHEN $1 = 'paid' AND paid_at IS NULL THEN now() ELSE paid_at END,
                   updated_at = now()
               WHERE id = $5`,
              [nextStatus, targetAmt, newPaid, ledgerEntryId, intent.id],
            );
            await client.query(
              "UPDATE vietqr_callback_txs SET intent_id = $1, ledger_entry_id = $2 WHERE provider_tx_id = $3",
              [intent.id, ledgerEntryId, parsed.transactionId],
            );
            await client.query("COMMIT");
            send(res, 200, {
              error: false,
              errorReason: null,
              status: nextStatus,
              toastMessage: "OK",
              object: { reftransactionid: parsed.transactionId, ledger_entry_id: ledgerEntryId },
            });
            return true;
          }

          const recRes = await client.query(
            `SELECT id, amount_vnd, paid_amount_vnd
             FROM ledger_entries
             WHERE reconcile_code IS NOT NULL
               AND upper(replace(reconcile_code, '-', '')) = $1
               AND voided_at IS NULL AND entry_type = 'income' AND paid_amount_vnd < amount_vnd
             ORDER BY id DESC LIMIT 1 FOR UPDATE`,
            [normKey],
          );
          const rec = recRes.rows[0];
          if (rec) {
            await client.query(
              `UPDATE ledger_entries
               SET paid_amount_vnd = LEAST(amount_vnd, paid_amount_vnd + $1),
                   note = CASE WHEN note = '' THEN $2 ELSE left(note || ' | ' || $2, 500) END,
                   updated_at = now()
               WHERE id = $3`,
              [parsed.amountVnd, `VietQR ${parsed.transactionId}`, rec.id],
            );
            await client.query(
              "UPDATE vietqr_callback_txs SET ledger_entry_id = $1 WHERE provider_tx_id = $2",
              [rec.id, parsed.transactionId],
            );
            await client.query("COMMIT");
            send(res, 200, {
              error: false,
              errorReason: null,
              status: "receivable_settled",
              toastMessage: "OK",
              object: { reftransactionid: parsed.transactionId, ledger_entry_id: Number(rec.id) },
            });
            return true;
          }

          await client.query("COMMIT");
          send(res, 200, { error: false, errorReason: null, status: "unmatched", toastMessage: "OK", object: { reftransactionid: parsed.transactionId } });
          return true;
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      }
      return false;
    }

    if (parts[0] !== "ledger") return false;
    const user = getUser(req);
    const pool = getPool();
    const pickProfile = (body = null) => ledger.getProfile(LEDGER, body?.profile || url.searchParams.get("profile") || undefined);
    const availableProfiles = Object.entries(LEDGER.profiles ?? {}).map(([key, p]) => ({
      key,
      name: p.name,
      verified: Boolean(p.verified),
    }));
    const profile = pickProfile();

    if (parts.length === 2 && parts[1] === "config" && m === "GET") {
      assertLedgerScope(user, "ledger.read");
      send(res, 200, { profile, available_profiles: availableProfiles, sectors: sectors.publicView(SECTORS).sectors, banks: vietqr?.VN_BANKS ?? [] });
      return true;
    }

    if (parts.length === 2 && parts[1] === "entries" && m === "GET") {
      const scope = assertLedgerScope(user, "ledger.read");
      const entries = await queryEntries(pool, user, scope, url.searchParams);
      send(res, 200, { entries });
      return true;
    }

    if (parts.length === 2 && parts[1] === "entries" && m === "POST") {
      requirePermission(user, "ledger.create", { coop: user.coop });
      const scope = access.scopeFor(ACCESS, user.roles, "ledger.create");
      const body = await readJson(req);

      let productRow = null;
      const requestedCode = str(body?.product_code, 40, "product_code");
      if (requestedCode) {
        const pr = await pool.query(
          `SELECT p.code, p.category, p.owner_username AS owner, c.code AS coop, p.coop_id
           FROM products p LEFT JOIN cooperatives c ON c.id = p.coop_id WHERE lower(p.code) = lower($1)`,
          [requestedCode],
        );
        productRow = pr.rows[0] ?? null;
        if (!productRow || !access.authorize(ACCESS, user, "product.read", productRow)) {
          throw new HttpError(404, "Không tìm thấy mã sản phẩm trong phạm vi của bạn");
        }
      }

      const sectorKey = productRow
        ? sectors.sectorOf(SECTORS, productRow.category).key
        : (str(body?.sector, 40, "sector") || SECTORS.defaultSector);
      const sectorDef = SECTORS.sectors.find((s) => s.key === sectorKey) ?? SECTORS.sectors[0];

      let parsed;
      try {
        parsed = ledger.validateEntryInput(
          {
            ...body,
            product_code: productRow?.code ?? requestedCode,
            product_category: productRow?.category ?? body?.product_category ?? "",
          },
          { profile: pickProfile(body), sectorDef },
        );
      } catch (e) {
        throw new HttpError(400, e.message);
      }

      const ownerUsername = scope === "all" && str(body?.owner_username, 80) ? str(body.owner_username, 80) : user.name;
      const coopId = productRow?.coop_id ?? (await resolveUserCoopId(pool, user.coop));

      const { rows } = await pool.query(
        `INSERT INTO ledger_entries (
           owner_username, coop_id, sector, entry_type, book_code, product_code, product_category,
           category_key, channel, counterparty_name, quantity, defective_qty, unit_price_vnd,
           amount_vnd, paid_amount_vnd, payment_method, due_date, occurred_on, note
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
         RETURNING id, owner_username, sector, entry_type, book_code, product_code, product_category,
                   category_key, channel, counterparty_name, quantity, defective_qty,
                   unit_price_vnd::bigint AS unit_price_vnd, amount_vnd::bigint AS amount_vnd,
                   paid_amount_vnd::bigint AS paid_amount_vnd, payment_method,
                   due_date::text AS due_date, occurred_on::text AS occurred_on, note, voided_at, created_at`,
        [
          ownerUsername,
          coopId,
          sectorDef.key,
          parsed.entry_type,
          parsed.book_code,
          parsed.product_code,
          parsed.product_category,
          parsed.category_key,
          parsed.channel,
          parsed.counterparty_name,
          parsed.quantity,
          parsed.defective_qty,
          parsed.unit_price_vnd,
          parsed.amount_vnd,
          parsed.paid_amount_vnd,
          parsed.payment_method,
          parsed.due_date,
          parsed.occurred_on,
          parsed.note,
        ],
      );
      const entry = {
        ...rows[0],
        unit_price_vnd: Number(rows[0].unit_price_vnd),
        amount_vnd: Number(rows[0].amount_vnd),
        paid_amount_vnd: Number(rows[0].paid_amount_vnd),
        non_cash_warning: parsed.non_cash_warning,
      };
      send(res, 201, { entry });
      return true;
    }

    if (parts.length === 3 && parts[1] === "entries" && m === "PATCH") {
      const id = Number(parts[2]);
      if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, "Không tìm thấy bút toán");
      const found = await pool.query(
        `SELECT l.*, c.code AS coop FROM ledger_entries l LEFT JOIN cooperatives c ON c.id = l.coop_id WHERE l.id = $1`,
        [id],
      );
      const cur = found.rows[0];
      if (!cur || !access.authorize(ACCESS, user, "ledger.read", { owner: cur.owner_username, coop: cur.coop ?? "" })) {
        throw new HttpError(404, "Không tìm thấy bút toán");
      }
      requirePermission(user, "ledger.update", { owner: cur.owner_username, coop: cur.coop ?? "" });
      if (cur.voided_at) throw new HttpError(409, "Bút toán đã bị hủy trước đó");

      const body = await readJson(req);
      if (body?.void === true) {
        const { rows } = await pool.query(
          "UPDATE ledger_entries SET voided_at = now(), updated_at = now() WHERE id = $1 RETURNING id, voided_at",
          [id],
        );
        send(res, 200, { entry: rows[0] });
        return true;
      }

      const sets = [];
      const vals = [];
      if (body?.paid_amount_vnd !== undefined) {
        const paid = Number(body.paid_amount_vnd);
        if (!Number.isInteger(paid) || paid < 0 || paid > Number(cur.amount_vnd)) {
          throw new HttpError(400, "Số tiền đã thanh toán không hợp lệ");
        }
        vals.push(paid);
        sets.push(`paid_amount_vnd = $${vals.length}`);
      }
      if (body?.payment_method !== undefined) {
        const pm = String(body.payment_method).trim();
        if (!profile.paymentMethods.some((x) => x.key === pm)) throw new HttpError(400, "Phương thức thanh toán không hợp lệ");
        vals.push(pm);
        sets.push(`payment_method = $${vals.length}`);
      }
      if (body?.note !== undefined) {
        vals.push(str(body.note, 500, "note"));
        sets.push(`note = $${vals.length}`);
      }
      if (!sets.length) throw new HttpError(400, "Không có trường hợp lệ để cập nhật");
      vals.push(id);
      const { rows } = await pool.query(
        `UPDATE ledger_entries SET ${sets.join(", ")}, updated_at = now() WHERE id = $${vals.length}
         RETURNING id, owner_username, sector, entry_type, book_code, product_code, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd, payment_method, note, updated_at`,
        vals,
      );
      send(res, 200, {
        entry: { ...rows[0], amount_vnd: Number(rows[0].amount_vnd), paid_amount_vnd: Number(rows[0].paid_amount_vnd) },
      });
      return true;
    }

    if (parts.length === 2 && parts[1] === "summary" && m === "GET") {
      const scope = assertLedgerScope(user, "ledger.read");
      const entries = await queryEntries(pool, user, scope, url.searchParams, { paginate: false });
      const kilnByProduct = await loadKilnInsightsForProducts(pool, entries.map((e) => e.product_code));
      const allYearIncomeVnd = await queryAnnualIncomeVnd(pool, user, scope, url.searchParams);
      const summary = ledger.summarizeLedger(entries, { profile, kilnByProduct, allYearIncomeVnd });
      send(res, 200, { profile: { key: profile.key, name: profile.name, verified: profile.verified, thresholds: profile.thresholds }, summary });
      return true;
    }

    if (parts.length === 2 && parts[1] === "export" && m === "GET") {
      const scope = assertLedgerScope(user, "ledger.read");
      const bookCode = url.searchParams.get("book") === "S3-HKD" ? "S3-HKD" : "S1a-HKD";
      const format = url.searchParams.get("format") === "pdf" ? "pdf" : "csv";
      const from = url.searchParams.get("from")?.trim() ?? "";
      const to = url.searchParams.get("to")?.trim() ?? "";
      const entries = await queryEntries(pool, user, scope, url.searchParams, { paginate: false });

      if (format === "pdf") {
        const kilnByProduct = await loadKilnInsightsForProducts(pool, entries.map((e) => e.product_code));
        const allYearIncomeVnd = await queryAnnualIncomeVnd(pool, user, scope, url.searchParams);
        const summary = ledger.summarizeLedger(entries, { profile, kilnByProduct, allYearIncomeVnd });
        const { buffer, sha256 } = await ledger.buildLedgerSummaryPdf({
          ownerName: user.name,
          coopCode: user.coop,
          profile,
          summary,
          entries,
          bookCode,
          from,
          to,
        });
        sendBinary(res, 200, buffer, {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="so-${bookCode.toLowerCase()}-${user.name}.pdf"`,
          "x-sha256": sha256,
          "cache-control": "private, no-store",
        });
        return true;
      }

      const csv = ledger.exportBookCsv(entries, { bookCode, ownerName: user.name, from, to });
      const sha256 = crypto.createHash("sha256").update(Buffer.from(csv, "utf8")).digest("hex");
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="so-${bookCode.toLowerCase()}-${user.name}.csv"`,
        "x-sha256": sha256,
        "cache-control": "private, no-store",
      });
      res.end(csv);
      return true;
    }

    if (parts.length === 2 && parts[1] === "attach-ocop" && m === "POST") {
      const scope = assertLedgerScope(user, "ledger.read");
      const body = await readJson(req);
      const appCode = str(body?.application_code, 40, "application_code", true);
      const docKey = str(body?.doc_key, 60) || "minh-chung-khac";
      const from = str(body?.from, 10);
      const to = str(body?.to, 10);
      const hideCounterparties = body?.hide_counterparties !== false;

      const appRes = await pool.query(
        `SELECT a.id, a.code, a.state, a.profile, a.product_group, a.owner_username AS owner, c.code AS coop
         FROM ocop_applications a LEFT JOIN cooperatives c ON c.id = a.coop_id WHERE lower(a.code) = lower($1)`,
        [appCode],
      );
      const appRow = appRes.rows[0];
      const resource = appRow ? { owner: appRow.owner, coop: appRow.coop ?? "" } : {};
      if (!appRow || !access.authorize(ACCESS, user, "application.read", resource)) {
        throw new HttpError(404, "Không tìm thấy hồ sơ OCOP");
      }
      requirePermission(user, "application.update", resource);
      if (!["draft", "needs_revision"].includes(appRow.state)) {
        throw new HttpError(409, `Hồ sơ "${appRow.code}" đang ở trạng thái "${appRow.state}", không đính kèm thêm tệp được`);
      }
      const ocopProfile = ocop.getProfile(OCOP, appRow.profile);
      if (!ocop.checklistFor(ocopProfile, appRow.product_group).some((c) => c.key === docKey)) {
        throw new HttpError(400, "Mã giấy tờ không nằm trong danh mục của hồ sơ OCOP này");
      }
      if (!docsS3) throw new HttpError(503, "Chưa cấu hình kho lưu trữ tệp (DOCS_S3_ACCESS_KEY)");

      const params = new URLSearchParams();
      params.set("owner", appRow.owner);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const entries = await queryEntries(pool, user, scope, params, { paginate: false });
      const kilnByProduct = await loadKilnInsightsForProducts(pool, entries.map((e) => e.product_code));
      const allYearIncomeVnd = await queryAnnualIncomeVnd(pool, user, scope, params);
      const summary = ledger.summarizeLedger(entries, { profile, kilnByProduct, allYearIncomeVnd });
      const { buffer, sha256 } = await ledger.buildLedgerSummaryPdf({
        ownerName: appRow.owner,
        coopCode: appRow.coop ?? user.coop,
        profile,
        summary,
        entries,
        bookCode: "S1a-HKD",
        from,
        to,
        hideCounterparties,
      });

      const av = await scan.evaluateScan({ scanner, buf: buffer, required: scanRequired });
      if (av.blocked) throw new HttpError(av.status, av.message);

      const safeFile = attachments.safeName(`tong-hop-doanh-thu-${appRow.code}.pdf`, "application/pdf");
      const key = attachments.objectKey(appRow.code, docKey, sha256, safeFile);
      const dup = await pool.query(
        "SELECT id FROM application_attachments WHERE application_id = $1 AND doc_key = $2 AND sha256 = $3 AND removed_at IS NULL",
        [appRow.id, docKey, sha256],
      );
      if (dup.rowCount) {
        send(res, 200, { already_attached: true, sha256, summary });
        return true;
      }

      const versionId = await docsS3.putObject(key, buffer, "application/pdf");
      const client = await pool.connect();
      let inserted;
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          `INSERT INTO application_attachments (application_id, doc_key, filename, content_type, size, sha256, object_key, uploaded_by, scan_engine, scanned_at)
           VALUES ($1,$2,$3,'application/pdf',$4,$5,$6,$7,$8, CASE WHEN $8::text = 'clamav' THEN now() ELSE NULL END)
           RETURNING id, doc_key, filename, content_type, size, sha256, uploaded_by, created_at, scan_engine`,
          [appRow.id, docKey, safeFile, buffer.length, sha256, key, user.name, av.engine ?? av.avStatus],
        );
        await client.query(
          "UPDATE ocop_applications SET documents = CASE WHEN documents @> to_jsonb($1::text) THEN documents ELSE documents || to_jsonb($1::text) END, updated_at = now() WHERE id = $2",
          [docKey, appRow.id],
        );
        await client.query(
          "INSERT INTO ocop_application_history (application_id, action, from_state, to_state, actor, note) VALUES ($1,'attach',$2,$2,$3,$4)",
          [appRow.id, appRow.state, user.name, `${docKey}: ${safeFile} (tu so thu chi)`],
        );
        await client.query("COMMIT");
        inserted = rows[0];
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        if (docsS3.deleteObject) await docsS3.deleteObject(key, versionId).catch(() => {});
        throw e;
      } finally {
        client.release();
      }

      send(res, 201, { attachment: inserted, sha256, summary });
      return true;
    }

    if (parts.length === 3 && parts[1] === "import" && parts[2] === "preview" && m === "POST") {
      requirePermission(user, "ledger.create", { coop: user.coop });
      const scope = access.scopeFor(ACCESS, user.roles, "ledger.create");
      const body = await readLargeJson(req);
      const activeProfile = pickProfile(body);
      const mode = str(body?.mode, 30, "mode", true);
      const sectorKey = str(body?.sector, 40) || SECTORS.defaultSector;
      const sectorDef = SECTORS.sectors.find((s) => s.key === sectorKey) ?? SECTORS.sectors[0];
      const targetOwner = scope === "all" && str(body?.owner_username, 80) ? str(body.owner_username, 80) : user.name;

      const [extRes, recRes, prodRes] = await Promise.all([
        pool.query("SELECT external_ref FROM ledger_entries WHERE owner_username = $1 AND external_ref IS NOT NULL AND voided_at IS NULL", [targetOwner]),
        pool.query(
          `SELECT id, product_code, counterparty_name, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd, reconcile_code
           FROM ledger_entries
           WHERE owner_username = $1 AND voided_at IS NULL AND entry_type = 'income' AND paid_amount_vnd < amount_vnd`,
          [targetOwner],
        ),
        pool.query(
          `SELECT p.code FROM products p LEFT JOIN cooperatives c ON c.id = p.coop_id
           WHERE $1::text = 'all' OR c.code = $2`,
          [scope, user.coop ?? ""],
        ),
      ]);
      const existingRefs = new Set(extRes.rows.map((r) => r.external_ref));
      const openReceivables = recRes.rows;
      const knownProductCodes = prodRes.rows.map((r) => r.code);

      let content = typeof body?.content === "string" ? body.content : "";
      if (body?.sample === true) {
        if (mode === "einvoice_xml") content = ledgerImport.sampleEinvoiceXml();
        else if (mode === "bank_csv") {
          const sampleRec = openReceivables.find((r) => r.reconcile_code)?.reconcile_code || "DXOS-GOM-BT-0001";
          content = ledgerImport.sampleBankStatementCsv(sampleRec);
        }
      }

      try {
        let preview;
        if (mode === "einvoice_xml") preview = ledgerImport.parseEinvoiceXml(content, { sectorDef, profile: activeProfile, existingRefs });
        else if (mode === "einvoice_qr") preview = ledgerImport.parseEinvoiceQr(content, { sectorDef, profile: activeProfile, existingRefs });
        else if (mode === "bank_csv") {
          preview = ledgerImport.parseStatementCsv(content, {
            ownerUsername: targetOwner,
            sectorDef,
            profile: activeProfile,
            existingRefs,
            openReceivables,
            knownProductCodes,
          });
        } else {
          throw new HttpError(400, "mode phải là einvoice_xml, einvoice_qr hoặc bank_csv");
        }
        send(res, 200, { ...preview, sample_used: body?.sample === true });
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, e.message);
      }
      return true;
    }

    if (parts.length === 3 && parts[1] === "import" && parts[2] === "commit" && m === "POST") {
      requirePermission(user, "ledger.create", { coop: user.coop });
      const scope = access.scopeFor(ACCESS, user.roles, "ledger.create");
      const body = await readLargeJson(req);
      const rawRows = Array.isArray(body?.rows) ? body.rows : [];
      if (!rawRows.length) throw new HttpError(400, "Chưa chọn dòng nào để ghi sổ");
      if (rawRows.length > 200) throw new HttpError(400, "Mỗi lần ghi tối đa 200 dòng");

      const targetOwner = scope === "all" && str(body?.owner_username, 80) ? str(body.owner_username, 80) : user.name;
      const defaultCoopId = await resolveUserCoopId(pool, user.coop);
      const sourceKind = ["einvoice_xml", "einvoice_qr", "bank_csv"].includes(body?.source_kind) ? body.source_kind : "bank_csv";

      const commitProfile = pickProfile(body);
      const client = await pool.connect();
      let inserted = 0;
      let settled = 0;
      let skipped = 0;
      try {
        await client.query("BEGIN");
        for (const r of rawRows) {
          const action = r?.action === "settle_receivable" ? "settle_receivable" : "create";
          if (action === "settle_receivable" && r.matched_receivable_id) {
            const recId = Number(r.matched_receivable_id);
            const amt = Math.round(Number(r.amount_vnd) || 0);
            if (Number.isInteger(recId) && amt > 0) {
              const upd = await client.query(
                `UPDATE ledger_entries
                 SET paid_amount_vnd = LEAST(amount_vnd, paid_amount_vnd + $1),
                     note = CASE WHEN note = '' THEN $2 ELSE left(note || ' | ' || $2, 500) END,
                     updated_at = now()
                 WHERE id = $3 AND owner_username = $4 AND voided_at IS NULL AND paid_amount_vnd < amount_vnd`,
                [amt, `Đối soát sao kê ${r.occurred_on ?? ""}`.trim(), recId, targetOwner],
              );
              if (upd.rowCount > 0) {
                settled += 1;
                continue;
              }
            }
          }

          const sectorKey = str(r?.sector, 40) || SECTORS.defaultSector;
          const sectorDef = SECTORS.sectors.find((s) => s.key === sectorKey) ?? SECTORS.sectors[0];
          let parsed;
          try {
            parsed = ledger.validateEntryInput(r, { profile: commitProfile, sectorDef });
          } catch (e) {
            throw new HttpError(400, `Dòng không hợp lệ: ${e.message}`);
          }
          const extRef = str(r?.external_ref, 80) || null;
          const rowSource = ["einvoice_xml", "einvoice_qr", "bank_csv"].includes(r?.source_kind) ? r.source_kind : sourceKind;
          let invoiceMetaJson = null;
          if (r?.invoice_meta !== undefined && r?.invoice_meta !== null) {
            if (typeof r.invoice_meta !== "object" || Array.isArray(r.invoice_meta)) {
              throw new HttpError(400, "invoice_meta quá lớn hoặc không hợp lệ");
            }
            invoiceMetaJson = JSON.stringify(r.invoice_meta);
            if (invoiceMetaJson.length > 8192) {
              throw new HttpError(400, "invoice_meta quá lớn hoặc không hợp lệ");
            }
          }
          const ins = await client.query(
            `INSERT INTO ledger_entries (
               owner_username, coop_id, sector, entry_type, book_code, product_code, product_category,
               category_key, channel, counterparty_name, quantity, defective_qty, unit_price_vnd,
               amount_vnd, paid_amount_vnd, payment_method, due_date, occurred_on, note,
               source_kind, external_ref, invoice_meta
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
             ON CONFLICT (owner_username, external_ref) WHERE external_ref IS NOT NULL AND voided_at IS NULL DO NOTHING`,
            [
              targetOwner,
              defaultCoopId,
              sectorDef.key,
              parsed.entry_type,
              parsed.book_code,
              parsed.product_code,
              parsed.product_category,
              parsed.category_key,
              parsed.channel,
              parsed.counterparty_name,
              parsed.quantity,
              parsed.defective_qty,
              parsed.unit_price_vnd,
              parsed.amount_vnd,
              parsed.paid_amount_vnd,
              parsed.payment_method,
              parsed.due_date,
              parsed.occurred_on,
              parsed.note,
              rowSource,
              extRef,
              invoiceMetaJson,
            ],
          );
          if (ins.rowCount > 0) inserted += 1;
          else skipped += 1;
        }
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
      send(res, 200, { inserted, settled, skipped });
      return true;
    }

    if (parts.length === 2 && parts[1] === "vietqr" && m === "POST") {
      requirePermission(user, "ledger.create", { coop: user.coop });
      const body = await readJson(req);
      const bankBin = str(body?.bank_bin, 10, "bank_bin", true);
      const accountNo = str(body?.account_no, 30, "account_no", true);
      const amountVnd = Math.round(Number(body?.amount_vnd) || 0);
      if (amountVnd < 0) throw new HttpError(400, "Số tiền không hợp lệ");
      if (amountVnd > vietqr.MAX_AMOUNT_VND) throw new HttpError(400, "Số tiền vượt giới hạn cho phép");
      const productCode = str(body?.product_code, 40);
      let prodRow = null;
      if (productCode) {
        const pr = await pool.query(
          `SELECT p.code, p.category, p.owner_username AS owner, c.code AS coop, p.coop_id
           FROM products p LEFT JOIN cooperatives c ON c.id = p.coop_id WHERE lower(p.code) = lower($1)`,
          [productCode],
        );
        prodRow = pr.rows[0] ?? null;
        if (!prodRow || !access.authorize(ACCESS, user, "product.read", prodRow)) {
          throw new HttpError(404, "Không tìm thấy mã sản phẩm trong phạm vi của bạn");
        }
      }
      const sectorDef = prodRow ? sectors.sectorOf(SECTORS, prodRow.category) : (SECTORS.sectors.find((s) => s.key === SECTORS.defaultSector) ?? SECTORS.sectors[0]);
      const validChannels = new Set((profile.channels ?? []).map((c) => c.key));
      const requestedChannel = str(body?.channel, 40);
      const channel = requestedChannel && validChannels.has(requestedChannel) ? requestedChannel : (profile.channels?.[0]?.key ?? "tai-xuong");
      const reconcileCode = vietqr.makeReconcileCode(prodRow?.code ?? productCode);
      const addInfo = [reconcileCode, str(body?.note, 30)].filter(Boolean).join(" ");
      let payload;
      try {
        payload = vietqr.buildVietQrPayload({ bankBin, accountNo, amountVnd, addInfo, dynamic: amountVnd > 0 });
      } catch (e) {
        throw new HttpError(400, e.message);
      }

      const addInfoClean = vietqr.asciiClean(addInfo, 50);
      let intentMeta = {};
      if (amountVnd > 0) {
        const expiresAt = new Date(Date.now() + cbCfg.intentTtlMinutes * 60_000).toISOString();
        const coopId = prodRow?.coop_id ?? (await resolveUserCoopId(pool, user.coop));
        const { rows } = await pool.query(
          `INSERT INTO vietqr_intents (
             reconcile_code, owner_username, coop_id, sector, product_code, product_category,
             channel, bank_bin, account_no, amount_vnd, add_info, status, expires_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending',$12)
           RETURNING id, status, expires_at`,
          [
            reconcileCode,
            user.name,
            coopId,
            sectorDef.key,
            prodRow?.code ?? (productCode || null),
            prodRow?.category ?? "",
            channel,
            bankBin,
            accountNo.replace(/\s+/g, "").trim(),
            amountVnd,
            addInfoClean,
            expiresAt,
          ],
        );
        if (rows[0]) {
          intentMeta = { intent_id: Number(rows[0].id), status: rows[0].status, expires_at: rows[0].expires_at };
        }
      }

      send(res, 200, {
        payload,
        reconcile_code: reconcileCode,
        bank: vietqr.VN_BANKS.find((b) => b.bin === bankBin) ?? null,
        amount_vnd: amountVnd,
        add_info: addInfoClean,
        ...intentMeta,
      });
      return true;
    }

    if (parts.length === 3 && parts[1] === "vietqr" && parts[2] === "intents" && m === "GET") {
      const scope = assertLedgerScope(user, "ledger.read");
      await expireStaleIntents(pool, user, scope);
      const { rows } = await pool.query(
        `SELECT id, reconcile_code, owner_username, product_code, product_category, channel,
                bank_bin, account_no, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd,
                add_info, status, ledger_entry_id, expires_at, paid_at, created_at
         FROM vietqr_intents
         ${scope === "all" ? "" : "WHERE owner_username = $1"}
         ORDER BY created_at DESC, id DESC LIMIT 20`,
        scope === "all" ? [] : [user.name],
      );
      send(res, 200, { intents: rows.map(formatIntent) });
      return true;
    }

    if (parts.length === 4 && parts[1] === "vietqr" && parts[2] === "intents" && m === "GET") {
      const scope = assertLedgerScope(user, "ledger.read");
      const code = str(parts[3], 40, "code", true);
      await expireStaleIntents(pool, user, scope);
      const { rows } = await pool.query(
        `SELECT id, reconcile_code, owner_username, product_code, product_category, channel,
                bank_bin, account_no, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd,
                add_info, status, ledger_entry_id, expires_at, paid_at, created_at
         FROM vietqr_intents WHERE reconcile_code = $1`,
        [code],
      );
      const intent = rows[0];
      if (!intent || (scope !== "all" && intent.owner_username !== user.name)) {
        throw new HttpError(404, "Không tìm thấy phiên VietQR");
      }
      send(res, 200, { intent: formatIntent(intent) });
      return true;
    }

    if (parts.length === 5 && parts[1] === "vietqr" && parts[2] === "intents" && parts[4] === "cancel" && m === "POST") {
      requirePermission(user, "ledger.create", { coop: user.coop });
      const scope = access.scopeFor(ACCESS, user.roles, "ledger.create");
      const code = str(parts[3], 40, "code", true);
      const { rows } = await pool.query(
        `SELECT id, reconcile_code, owner_username, status, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd, ledger_entry_id
         FROM vietqr_intents WHERE reconcile_code = $1`,
        [code],
      );
      const cur = rows[0];
      if (!cur || (scope !== "all" && cur.owner_username !== user.name)) {
        throw new HttpError(404, "Không tìm thấy phiên VietQR");
      }
      if (cur.status === "paid" || cur.status === "partial") {
        throw new HttpError(409, "Giao dịch đã ghi nhận thanh toán, không thể hủy");
      }
      if (cur.status === "cancelled") {
        send(res, 200, { intent: formatIntent(cur) });
        return true;
      }
      const upd = await pool.query(
        `UPDATE vietqr_intents SET status = 'cancelled', updated_at = now() WHERE id = $1
         RETURNING id, reconcile_code, product_code, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd, status, ledger_entry_id, expires_at, paid_at, created_at`,
        [cur.id],
      );
      send(res, 200, { intent: formatIntent(upd.rows[0]) });
      return true;
    }

    if (parts.length === 5 && parts[1] === "vietqr" && parts[2] === "intents" && parts[4] === "confirm" && m === "POST") {
      requirePermission(user, "ledger.create", { coop: user.coop });
      const scope = access.scopeFor(ACCESS, user.roles, "ledger.create");
      const code = str(parts[3], 40, "code", true);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          `SELECT id, reconcile_code, owner_username, coop_id, sector, product_code, product_category,
                  channel, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd,
                  add_info, status, ledger_entry_id, expires_at, paid_at, created_at
           FROM vietqr_intents WHERE reconcile_code = $1 FOR UPDATE`,
          [code],
        );
        const cur = rows[0];
        if (!cur || (scope !== "all" && cur.owner_username !== user.name)) {
          throw new HttpError(404, "Không tìm thấy phiên VietQR");
        }
        if (cur.status === "cancelled") {
          throw new HttpError(409, "Phiên VietQR đã hủy, hãy tạo mã mới");
        }
        if (cur.status === "paid") {
          await client.query("COMMIT");
          send(res, 200, { intent: formatIntent(cur), ledger_entry_id: cur.ledger_entry_id ? Number(cur.ledger_entry_id) : null, already_paid: true });
          return true;
        }

        const targetAmt = Number(cur.amount_vnd);
        const today = new Date().toISOString().slice(0, 10);
        let ledgerEntryId = cur.ledger_entry_id ? Number(cur.ledger_entry_id) : null;
        if (ledgerEntryId) {
          await client.query(
            "UPDATE ledger_entries SET paid_amount_vnd = $1, updated_at = now() WHERE id = $2",
            [targetAmt, ledgerEntryId],
          );
        } else {
          const noteText = `VietQR tại xưởng (${cur.reconcile_code})${cur.add_info ? ` · ${cur.add_info}` : ""}`.slice(0, 500);
          const leIns = await client.query(
            `INSERT INTO ledger_entries (
               owner_username, coop_id, sector, entry_type, book_code, product_code, product_category,
               category_key, channel, counterparty_name, quantity, defective_qty, unit_price_vnd,
               amount_vnd, paid_amount_vnd, payment_method, due_date, occurred_on, note,
               source_kind, external_ref, reconcile_code
             ) VALUES ($1,$2,$3,'income','S1a-HKD',$4,$5,'ban-hang',$6,'Khách tại xưởng',1,0,$7,$7,$7,'bank_transfer',NULL,$8,$9,'vietqr',$10,$11)
             ON CONFLICT (owner_username, external_ref) WHERE external_ref IS NOT NULL AND voided_at IS NULL
             DO UPDATE SET paid_amount_vnd = EXCLUDED.amount_vnd, updated_at = now()
             RETURNING id`,
            [
              cur.owner_username,
              cur.coop_id,
              cur.sector,
              cur.product_code,
              cur.product_category || "",
              cur.channel || "tai-xuong",
              targetAmt,
              today,
              noteText,
              `vietqr:${cur.reconcile_code}`,
              cur.reconcile_code,
            ],
          );
          ledgerEntryId = leIns.rows[0]?.id ? Number(leIns.rows[0].id) : null;
        }

        const upd = await client.query(
          `UPDATE vietqr_intents
           SET status = 'paid', paid_amount_vnd = $1, ledger_entry_id = $2, paid_at = COALESCE(paid_at, now()), updated_at = now()
           WHERE id = $3
           RETURNING id, reconcile_code, product_code, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd, status, ledger_entry_id, expires_at, paid_at, created_at`,
          [targetAmt, ledgerEntryId, cur.id],
        );
        await client.query("COMMIT");
        send(res, 200, { intent: formatIntent(upd.rows[0]), ledger_entry_id: ledgerEntryId, already_paid: false });
        return true;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    if (parts.length === 2 && parts[1] === "dispatch-sale" && m === "POST") {
      requirePermission(user, "ledger.create", { coop: user.coop });
      const scope = access.scopeFor(ACCESS, user.roles, "ledger.create");
      const body = await readJson(req);
      const code = str(body?.product_code, 40, "product_code", true);

      const pr = await pool.query(
        `SELECT p.id, p.code, p.category, p.owner_username AS owner, c.code AS coop, p.coop_id
         FROM products p LEFT JOIN cooperatives c ON c.id = p.coop_id WHERE lower(p.code) = lower($1)`,
        [code],
      );
      const prod = pr.rows[0];
      if (!prod || !access.authorize(ACCESS, user, "product.read", prod)) {
        throw new HttpError(404, "Không tìm thấy lô sản phẩm trong phạm vi của bạn");
      }
      requirePermission(user, "product.update", prod);

      const sectorDef = sectors.sectorOf(SECTORS, prod.category);
      const parsed = (() => {
        try {
          return ledger.validateEntryInput(
            {
              ...body,
              entry_type: "income",
              channel: body?.channel || "ban-si",
              product_code: prod.code,
              product_category: prod.category,
              payment_method: body?.payment_method || "bank_transfer",
            },
            { profile: pickProfile(body), sectorDef },
          );
        } catch (e) {
          throw new HttpError(400, e.message);
        }
      })();

      const reconcileCode = vietqr.makeReconcileCode(prod.code);
      const ownerUsername = scope === "all" && str(body?.owner_username, 80) ? str(body.owner_username, 80) : user.name;
      const location = str(body?.location, 200) || "Xuất xưởng giao đại lý";
      const dispatchNote = `Xuất giao${parsed.counterparty_name ? ` cho ${parsed.counterparty_name}` : ""}${parsed.quantity ? ` (${parsed.quantity} sp)` : ""}${parsed.note ? ` · ${parsed.note}` : ""}`;

      const client = await pool.connect();
      let entry;
      try {
        await client.query("BEGIN");
        const lastStage = sectorDef.stages?.[sectorDef.stages.length - 1]?.key ?? "phan-phoi";
        await client.query(
          "INSERT INTO trace_events (product_id, stage, note, location, actor) VALUES ($1,$2,$3,$4,$5)",
          [prod.id, lastStage, dispatchNote, location, user.name],
        );
        const { rows } = await client.query(
          `INSERT INTO ledger_entries (
             owner_username, coop_id, sector, entry_type, book_code, product_code, product_category,
             category_key, channel, counterparty_name, quantity, defective_qty, unit_price_vnd,
             amount_vnd, paid_amount_vnd, payment_method, due_date, occurred_on, note,
             source_kind, reconcile_code
           ) VALUES ($1,$2,$3,'income','S1a-HKD',$4,$5,'ban-hang',$6,$7,$8,0,$9,$10,$11,$12,$13,$14,$15,'qr_dispatch',$16)
           RETURNING id, product_code, amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd, reconcile_code, occurred_on::text AS occurred_on`,
          [
            ownerUsername,
            prod.coop_id ?? (await resolveUserCoopId(pool, user.coop)),
            sectorDef.key,
            prod.code,
            prod.category,
            parsed.channel,
            parsed.counterparty_name,
            parsed.quantity,
            parsed.unit_price_vnd,
            parsed.amount_vnd,
            parsed.paid_amount_vnd,
            parsed.payment_method,
            parsed.due_date,
            parsed.occurred_on,
            `${dispatchNote} [Mã đối soát: ${reconcileCode}]`.slice(0, 480),
            reconcileCode,
          ],
        );
        await client.query("COMMIT");
        entry = {
          ...rows[0],
          amount_vnd: Number(rows[0].amount_vnd),
          paid_amount_vnd: Number(rows[0].paid_amount_vnd),
        };
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
      send(res, 201, { entry, trace_stage_recorded: true, reconcile_code: reconcileCode });
      return true;
    }

    return false;
  };
}

module.exports = { createLedgerRoutes };
