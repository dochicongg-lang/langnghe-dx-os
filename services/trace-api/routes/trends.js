// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
const { HttpError, send, getUser } = require("../http-util");

/** Tuyến phân tích xu hướng & thịnh hành thị trường làng nghề (bảo vệ k-anonymity & cách ly HTX). */
function createTrendRoutes(ctx) {
  const { getPool, access, ACCESS, trends, ledger, LEDGER, SECTORS } = ctx;

  return async function handleTrends(req, res, parts, url, m) {
    if (parts[0] !== "intelligence" || parts[1] !== "trends" || parts.length !== 2 || m !== "GET") {
      return false;
    }
    const user = getUser(req);
    if (!access.canApi(ACCESS, user.roles)) throw new HttpError(403, "Vai trò của bạn không dùng được API này");
    const scope = access.scopeFor(ACCESS, user.roles, "trends.read");
    if (!scope) throw new HttpError(403, "Vai trò của bạn không có quyền xem phân tích xu hướng thị trường");

    const requestedCoop = url.searchParams.get("coop")?.trim() || "";
    if (scope === "coop") {
      if (!user.coop) throw new HttpError(403, "Tài khoản chưa được gắn HTX để xem xu hướng của HTX");
      if (requestedCoop && requestedCoop !== user.coop) {
        throw new HttpError(403, "Không được phép xem xu hướng thị trường của hợp tác xã khác");
      }
    }

    const effectiveCoop = scope === "coop" ? user.coop : requestedCoop;
    const sectorFilter = url.searchParams.get("sector")?.trim() || "";
    const windowWeeks = Math.min(52, Math.max(4, Math.trunc(Number(url.searchParams.get("window_weeks") ?? 12) || 12)));

    const pool = getPool();
    const profile = ledger.getProfile(LEDGER);
    const sinceDay = new Date(Date.now() - (windowWeeks + 1) * 7 * 86_400_000).toISOString().slice(0, 10);

    const salesParams = [sinceDay];
    const salesConds = ["l.voided_at IS NULL", "l.occurred_on >= $1::date"];
    if (effectiveCoop) {
      salesParams.push(effectiveCoop);
      salesConds.push(`c.code = $${salesParams.length}`);
    }
    if (sectorFilter) {
      salesParams.push(sectorFilter);
      salesConds.push(`l.sector = $${salesParams.length}`);
    }

    const salesQuery = await pool.query(
      `SELECT to_char(date_trunc('week', l.occurred_on)::date, 'YYYY-MM-DD') AS week_start,
              l.sector,
              COALESCE(NULLIF(l.product_category, ''), 'Sản phẩm chung') AS product_category,
              COALESCE(l.channel, 'khac') AS channel,
              COALESCE(array_agg(DISTINCT l.owner_username) FILTER (WHERE l.entry_type = 'income' AND l.amount_vnd > 0), ARRAY[]::text[]) AS producers,
              (COUNT(DISTINCT l.owner_username) FILTER (WHERE l.entry_type = 'income' AND l.amount_vnd > 0))::int AS producer_count,
              COALESCE(SUM(l.quantity) FILTER (WHERE l.entry_type = 'income'), 0)::int AS units_sold,
              COALESCE(SUM(l.amount_vnd) FILTER (WHERE l.entry_type = 'income'), 0)::bigint AS revenue_vnd,
              COALESCE(SUM(l.amount_vnd) FILTER (WHERE l.entry_type = 'expense'), 0)::bigint AS expense_vnd
       FROM ledger_entries l LEFT JOIN cooperatives c ON c.id = l.coop_id
       WHERE ${salesConds.join(" AND ")}
       GROUP BY 1, 2, 3, 4`,
      salesParams,
    );

    const qrParams = [sinceDay];
    const qrConds = ["q.day >= $1::date"];
    if (effectiveCoop) {
      qrParams.push(effectiveCoop);
      qrConds.push(`c.code = $${qrParams.length}`);
    }
    if (sectorFilter) {
      qrParams.push(sectorFilter);
      qrConds.push(`q.sector = $${qrParams.length}`);
    }
    const qrQuery = await pool.query(
      `SELECT to_char(date_trunc('week', q.day)::date, 'YYYY-MM-DD') AS week_start,
              q.sector,
              COALESCE(NULLIF(q.product_category, ''), '') AS product_category,
              SUM(q.hit_count)::int AS hits
       FROM public_engagement_daily q LEFT JOIN cooperatives c ON c.id = q.coop_id
       WHERE ${qrConds.join(" AND ")}
       GROUP BY 1, 2, 3`,
      qrParams,
    );

    const analysis = trends.analyzeMarketTrends({
      salesRows: salesQuery.rows,
      qrRows: qrQuery.rows,
      sectorsCfg: SECTORS,
      ledgerProfile: profile,
      windowWeeks,
      sectorFilter,
    });

    const lakeInfo = await pool.query(
      "SELECT id, rows, created_at FROM lake_runs WHERE dataset = 'market_sales_weekly' ORDER BY id DESC LIMIT 1",
    );

    send(res, 200, {
      scope,
      coop: effectiveCoop || "all",
      sector: sectorFilter || "all",
      lakehouse_snapshot: lakeInfo.rows[0] ?? null,
      ...analysis,
    });
    return true;
  };
}

module.exports = { createTrendRoutes };
