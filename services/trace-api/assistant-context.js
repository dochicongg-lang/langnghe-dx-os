// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
const { productGtin } = require("./gs1");
/**
 * Nạp ngữ cảnh dữ liệu THẬT từ PostgreSQL đúng phạm vi quyền (Zero-Trust) cho từng nhân vật trợ lý:
 *   - Người mua (public): chỉ đọc thông tin công khai của 1 mã sản phẩm, ẩn hoàn toàn chủ sở hữu / HTX / tác nhân.
 *   - Chủ thể sản xuất: chỉ đọc hồ sơ OCOP của chính user và sản phẩm trong phạm vi product.read.
 *   - Quản trị / Cán bộ: đọc tổng quan điều hành + đề xuất chờ duyệt trong phạm vi; audit/archive/lakehouse chỉ nạp khi có quyền.
 */

function createAssistantContext(deps) {
  const { getPool, access, ACCESS, ocop, OCOP, kiln, KILN, sectors, SECTORS, overview } = deps;

  async function lookupCoopName(pool, coopCode) {
    if (!coopCode) return null;
    const { rows } = await pool.query("SELECT name FROM cooperatives WHERE code = $1", [coopCode]);
    return rows[0]?.name ?? null;
  }

  async function kilnPeaksMap(pool, deviceIds) {
    if (!deviceIds.length) return new Map();
    const { rows } = await pool.query(
      "SELECT id, iot->>'deviceId' AS device_id, (iot->>'max')::float AS peak FROM trace_events WHERE iot IS NOT NULL AND iot->>'deviceId' = ANY($1::text[])",
      [deviceIds],
    );
    const map = new Map();
    for (const r of rows) {
      if (!map.has(r.device_id)) map.set(r.device_id, []);
      map.get(r.device_id).push({ id: r.id, peak: r.peak });
    }
    return map;
  }

  /** Ngữ cảnh công khai cho Người mua (tại /verify/[code]). Tuyệt đối không trả owner, coop, created_by, actor. */
  async function loadBuyerContext(productCode) {
    const code = String(productCode ?? "").trim();
    if (!code) return { product: null };
    const pool = getPool();
    if (!pool) return { product: null };

    const { rows } = await pool.query(
      "SELECT id, code, gtin, name, category, village, artisan, created_at FROM products WHERE lower(code) = lower($1)",
      [code],
    );
    const p = rows[0];
    if (!p) return { product: null };

    const ev = await pool.query(
      "SELECT id, stage, note, location, iot, created_at FROM trace_events WHERE product_id = $1 ORDER BY created_at, id",
      [p.id],
    );
    const kilnProfile = kiln.pickProfile(KILN, p.category);
    const deviceIds = [...new Set(ev.rows.map((e) => e.iot?.deviceId).filter(Boolean))];
    const peaks = await kilnPeaksMap(pool, deviceIds);

    const events = ev.rows.map((e) => {
      let insight = null;
      if (e.iot) {
        const devPeaks = (peaks.get(e.iot.deviceId) ?? []).filter((x) => x.id !== e.id).map((x) => x.peak);
        const full = kiln.analyze(e.iot, kilnProfile, { baselinePeaks: devPeaks });
        if (kiln.publicAllows(KILN, full.verdict)) insight = full;
      }
      return {
        stage: e.stage,
        note: e.note,
        location: e.location,
        iot: e.iot,
        ...(insight ? { insight } : {}),
        created_at: e.created_at,
      };
    });

    const off = await pool.query(
      `SELECT r.stars, r.authority, r.decision_no, r.decided_at::text AS decided_at, r.valid_until::text AS valid_until, (r.valid_until >= CURRENT_DATE) AS active
       FROM ocop_results r JOIN ocop_applications a ON a.id = r.application_id
       WHERE lower(a.product_code) = lower($1) AND r.recognized ORDER BY r.decided_at DESC, r.id DESC LIMIT 1`,
      [p.code],
    );
    const plat = await pool.query(
      `SELECT h.created_at FROM ocop_application_history h JOIN ocop_applications a ON a.id = h.application_id
       WHERE lower(a.product_code) = lower($1) AND h.action = 'approve' ORDER BY h.id DESC LIMIT 1`,
      [p.code],
    );
    const ocopInfo = !off.rows.length && !plat.rows.length
      ? null
      : {
          platform: plat.rows.length ? { confirmed_at: plat.rows[0].created_at } : null,
          official: off.rows[0] ?? null,
        };

    const sec = sectors.sectorOf(SECTORS, p.category);
    const gtin = productGtin(p.code, p.gtin);
    return {
      product: {
        code: p.code,
        gtin,
        gs1: { gtin },
        name: p.name,
        category: p.category,
        sector: sec.key,
        sector_label: sec.label,
        sensor_stage: sec.sensorStage ?? null,
        stages: sec.stages,
        village: p.village,
        artisan: p.artisan,
        ocop: ocopInfo,
        events,
      },
    };
  }

  /** Ngữ cảnh riêng của Chủ thể sản xuất: hồ sơ OCOP do chính user tạo + sản phẩm trong phạm vi. */
  async function loadProducerContext(user) {
    const pool = getPool();
    if (!pool || !user) return null;
    const profile = ocop.getProfile(OCOP);

    const appRows = (
      await pool.query(
        `SELECT a.code, a.product_name, a.product_group, a.state, a.documents,
           (SELECT h.note FROM ocop_application_history h WHERE h.application_id = a.id AND h.to_state = 'needs_revision' ORDER BY h.id DESC LIMIT 1) AS revision_note
         FROM ocop_applications a WHERE a.owner_username = $1 ORDER BY a.updated_at DESC, a.id DESC LIMIT 30`,
        [user.name],
      )
    ).rows;

    const applications = appRows.map((a) => {
      const checklist = profile.checklist.filter(
        (c) => c.required && (!c.onlyGroups || c.onlyGroups.includes(a.product_group)) && !(c.exceptGroups && c.exceptGroups.includes(a.product_group)),
      );
      const have = new Set(Array.isArray(a.documents) ? a.documents : []);
      const missingDocs = checklist.filter((c) => !have.has(c.key)).map((c) => c.label);
      return {
        code: a.code,
        product_name: a.product_name,
        state: a.state,
        missingDocs,
        revisionNote: a.state === "needs_revision" ? (a.revision_note || "") : "",
      };
    });

    const prodScope = access.scopeFor(ACCESS, user.roles, "product.read");
    let products = [];
    let kilnRuns = [];
    if (prodScope && (prodScope !== "coop" || user.coop)) {
      const arg = prodScope === "all" ? [] : [user.coop];
      const where = prodScope === "all" ? "" : "WHERE c.code = $1";
      products = (
        await pool.query(
          `SELECT p.code, p.name, p.category, exists(SELECT 1 FROM trace_events e WHERE e.product_id = p.id AND e.iot IS NOT NULL) AS has_iot
           FROM products p LEFT JOIN cooperatives c ON c.id = p.coop_id ${where}
           ORDER BY p.id DESC LIMIT 50`,
          arg,
        )
      ).rows;

      const evRows = (
        await pool.query(
          `SELECT e.id, e.iot, p.code AS product_code, p.name AS product_name, p.category
           FROM trace_events e JOIN products p ON p.id = e.product_id LEFT JOIN cooperatives c ON c.id = p.coop_id
           WHERE e.iot IS NOT NULL ${prodScope === "all" ? "" : "AND c.code = $1"}
           ORDER BY e.id DESC LIMIT 40`,
          arg,
        )
      ).rows;
      const peaks = await kilnPeaksMap(pool, [...new Set(evRows.map((e) => e.iot?.deviceId).filter(Boolean))]);
      kilnRuns = evRows.map((e) => {
        const prof = kiln.pickProfile(KILN, e.category);
        const ins = kiln.analyze(e.iot, prof, {
          baselinePeaks: (peaks.get(e.iot.deviceId) ?? []).filter((x) => x.id !== e.id).map((x) => x.peak),
        });
        return {
          product_code: e.product_code,
          product_name: e.product_name,
          verdict: ins.verdict,
          peak: e.iot?.max ?? null,
          unit: e.iot?.unit ?? "°C",
        };
      });
    }

    let ledgerSummary = null;
    if (access.scopeFor(ACCESS, user.roles, "ledger.read") === "own") {
      const lRows = (
        await pool.query(
          `SELECT entry_type, product_category, product_code, channel, quantity,
                  amount_vnd::bigint AS amount_vnd, paid_amount_vnd::bigint AS paid_amount_vnd
           FROM ledger_entries WHERE voided_at IS NULL AND owner_username = $1`,
          [user.name],
        )
      ).rows;
      let incomeVnd = 0;
      let expenseVnd = 0;
      let receivableVnd = 0;
      const byProduct = new Map();
      const byChannel = new Map();
      for (const r of lRows) {
        const amt = Number(r.amount_vnd);
        if (r.entry_type === "income") {
          incomeVnd += amt;
          receivableVnd += Math.max(0, amt - Number(r.paid_amount_vnd));
          const pName = String(r.product_category || r.product_code || "Sản phẩm khác").trim();
          const pCur = byProduct.get(pName) ?? { name: pName, qty: 0, revenueVnd: 0 };
          pCur.qty += Math.max(0, Number(r.quantity ?? 0));
          pCur.revenueVnd += amt;
          byProduct.set(pName, pCur);

          const chKey = String(r.channel || "khac").trim();
          const chCur = byChannel.get(chKey) ?? { channel: chKey, orders: 0, revenueVnd: 0 };
          chCur.orders += 1;
          chCur.revenueVnd += amt;
          byChannel.set(chKey, chCur);
        } else {
          expenseVnd += amt;
        }
      }
      const topProducts = [...byProduct.values()].sort((a, b) => b.revenueVnd - a.revenueVnd || b.qty - a.qty).slice(0, 6);
      const topChannels = [...byChannel.values()].sort((a, b) => b.revenueVnd - a.revenueVnd).slice(0, 5);
      ledgerSummary = { entries: lRows.length, incomeVnd, expenseVnd, receivableVnd, topProducts, topChannels };
    }

    const [coopName, prodRow] = await Promise.all([
      lookupCoopName(pool, user.coop),
      pool.query("SELECT display_name FROM producers WHERE username = $1", [user.name]).then((r) => r.rows[0] ?? null),
    ]);
    const displayName = prodRow?.display_name || user.fullName || user.name;
    return { username: user.name, displayName, coop: user.coop || null, coopName, applications, products, kilnRuns, ledgerSummary };
  }

  /** Ngữ cảnh điều hành của Quản trị / Cán bộ HTX / Cán bộ OCOP, lọc chặt theo từng quyền. */
  async function loadAdminContext(user) {
    const pool = getPool();
    if (!pool || !user) return null;
    const scope = access.scopeFor(ACCESS, user.roles, "overview.read");
    const canAudit = Boolean(access.scopeFor(ACCESS, user.roles, "audit.read"));
    const canArchive = Boolean(access.scopeFor(ACCESS, user.roles, "archive.manage"));
    const canReview = Boolean(access.scopeFor(ACCESS, user.roles, "application.review"));

    let ov = null;
    if (scope && (scope !== "coop" || user.coop)) {
      const profile = ocop.getProfile(OCOP);
      const arg = scope === "all" ? [] : [user.coop];
      const byCoop = scope === "all" ? "" : "WHERE c.code = $1";
      const apps = (
        await pool.query(
          `SELECT a.code, a.product_name, c.code AS coop, a.state,
             (SELECT max(h.created_at) FROM ocop_application_history h WHERE h.application_id = a.id AND h.to_state = a.state AND h.action <> 'archive') AS state_since
           FROM ocop_applications a LEFT JOIN cooperatives c ON c.id = a.coop_id ${byCoop}`,
          arg,
        )
      ).rows;
      const renewals = (
        await pool.query(
          `SELECT a.code, a.product_name, c.code AS coop, r.valid_until::text AS valid_until
           FROM ocop_applications a LEFT JOIN cooperatives c ON c.id = a.coop_id
           JOIN LATERAL (SELECT valid_until FROM ocop_results WHERE application_id = a.id AND recognized ORDER BY id DESC LIMIT 1) r ON TRUE
           WHERE a.state = 'recognized' ${scope === "all" ? "" : "AND c.code = $1"}`,
          arg,
        )
      ).rows.filter((r) => r.valid_until);
      const evs = (
        await pool.query(
          `SELECT e.id, e.iot, p.category, c.code AS coop FROM trace_events e JOIN products p ON p.id = e.product_id LEFT JOIN cooperatives c ON c.id = p.coop_id
           WHERE e.iot IS NOT NULL ${scope === "all" ? "" : "AND c.code = $1"} ORDER BY e.id DESC LIMIT 200`,
          arg,
        )
      ).rows;
      const peaks = await kilnPeaksMap(pool, [...new Set(evs.map((e) => e.iot?.deviceId).filter(Boolean))]);
      const runs = evs.map((e) => {
        const ins = kiln.analyze(e.iot, kiln.pickProfile(KILN, e.category), {
          baselinePeaks: (peaks.get(e.iot.deviceId) ?? []).filter((x) => x.id !== e.id).map((x) => x.peak),
        });
        return { coop: e.coop, sector: sectors.sectorOf(SECTORS, e.category).key, verdict: ins.verdict, at: e.iot.to };
      });
      ov = overview.buildOverview({ now: new Date(), scope, profile, apps, runs, renewals });
    }

    let pendingProposals = [];
    if (canReview) {
      const propRows = (
        await pool.query("SELECT id, severity, title, subject, coop FROM agent_proposals WHERE status = 'pending' ORDER BY id DESC LIMIT 50")
      ).rows;
      pendingProposals = propRows.filter((r) => access.authorize(ACCESS, user, "application.review", { coop: r.coop }));
    }

    let auditSummary = null;
    if (canAudit) {
      auditSummary = (
        await pool.query("SELECT count(*)::int AS total, count(*) FILTER (WHERE NOT verified)::int AS unverified, max(ts) AS last_at FROM audit_log")
      ).rows[0] ?? { total: 0, unverified: 0, last_at: null };
    }

    let storageSummary = null;
    if (canArchive) {
      const ar = (await pool.query("SELECT count(*)::int AS n FROM archive_runs")).rows[0]?.n ?? 0;
      const lk = (await pool.query("SELECT count(*)::int AS n FROM lake_runs")).rows[0]?.n ?? 0;
      storageSummary = { archiveRuns: ar, lakeRuns: lk };
    }

    const coopName = await lookupCoopName(pool, user.coop);
    return {
      username: user.name,
      displayName: user.fullName || user.name,
      scope: scope ?? "coop",
      coop: user.coop || null,
      coopName,
      canAudit,
      canArchive,
      overview: ov,
      pendingProposals,
      auditSummary,
      storageSummary,
    };
  }

  return { loadBuyerContext, loadProducerContext, loadAdminContext };
}

module.exports = { createAssistantContext };
