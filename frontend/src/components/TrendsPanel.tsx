// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "./AuthProvider";
import Card from "./Card";
import EmptyState from "./EmptyState";
import { fmtVnd } from "@/lib/ledger";
import { sectorsForUser, useSectors } from "@/lib/sectors";

interface TrendItem {
  sector: string;
  sector_label: string;
  category: string;
  producer_count: number;
  trend_score: number;
  status: "hot" | "emerging" | "stable" | "cooling";
  status_label: string;
  recommendation: string;
  growth_pct: number;
  deseasonalized_growth_pct: number;
  burst_z: number;
  units_sold: number;
  revenue_vnd: number;
  qr_hits: number;
  top_channel: string | null;
  seasonal_note: string;
  breakdown: {
    sales_velocity_pct: number;
    growth_pct: number;
    qr_interest_pct: number;
    margin_pct: number;
  };
}

interface TrendsResponse {
  scope: string;
  coop: string;
  window_weeks: number;
  k_anonymity_min: number;
  suppressed_count: number;
  items: TrendItem[];
  channels: { channel: string; label: string; revenue_vnd: number; units_sold: number; share_pct: number; growth_pct: number | null }[];
  qr_conversion_gaps: { sector: string; category: string; qr_hits: number; units_sold: number; ratio: number; note: string }[];
  methodology: { name: string; half_life_weeks: number };
}

const badgeTone: Record<TrendItem["status"], string> = {
  hot: "bg-brand-50 text-brand-800 border border-brand-200",
  emerging: "bg-emerald-50 text-emerald-800 border border-emerald-200",
  stable: "bg-stone-100 text-stone-700 border border-stone-200",
  cooling: "bg-amber-50 text-amber-800 border border-amber-200",
};

export default function TrendsPanel({ compact = false }: { compact?: boolean }) {
  const { apiFetch, user } = useAuth();
  const canTrends = Boolean(user.permissions["trends.read"]);
  const sectors = sectorsForUser(useSectors(), user);
  const [sectorFilter, setSectorFilter] = useState("");
  const [windowWeeks, setWindowWeeks] = useState(12);
  const [data, setData] = useState<TrendsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canTrends) return;
    try {
      const qs = new URLSearchParams({ window_weeks: String(windowWeeks) });
      if (sectorFilter) qs.set("sector", sectorFilter);
      const res = await apiFetch(`/api/trace/intelligence/trends?${qs.toString()}`);
      if (!res.ok) throw new Error(`Không tải được xu hướng (mã ${res.status})`);
      setData((await res.json()) as TrendsResponse);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải xu hướng");
    }
  }, [apiFetch, canTrends, sectorFilter, windowWeeks]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  if (!canTrends) return null;

  const shownItems = compact && data ? data.items.slice(0, 4) : (data?.items ?? []);

  return (
    <Card title={compact ? "Thị trường đang chuộng gì" : "Xu hướng thị trường làng nghề"}>
      {!compact && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {data && (
            <span className="text-xs text-stone-500">Tổng hợp số liệu bán hàng trong {windowWeeks} tuần gần đây</span>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              aria-label="Lọc ngành"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800"
            >
              <option value="">Tất cả ngành nghề</option>
              {(sectors ?? []).map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            <select
              value={windowWeeks}
              onChange={(e) => setWindowWeeks(Number(e.target.value))}
              aria-label="Khoảng thời gian"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800"
            >
              <option value={8}>8 tuần</option>
              <option value={12}>12 tuần</option>
              <option value={24}>24 tuần</option>
            </select>
          </div>
        </div>
      )}

      {error && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

      {!data ? (
        <p className="text-sm text-stone-500">Đang tổng hợp xu hướng thị trường...</p>
      ) : !shownItems.length ? (
        <EmptyState
          title="Chưa đủ dữ liệu đạt ngưỡng ẩn danh"
          hint="Khi có từ 3 chủ thể sản xuất trở lên ghi nhận doanh số hoặc lượt quét QR trong cùng danh mục, bảng xu hướng sẽ hiển thị."
        />
      ) : (
        <div className="space-y-5">
          <div className={`grid gap-3 ${compact ? "md:grid-cols-2" : "lg:grid-cols-2"}`}>
            {shownItems.map((it) => (
              <div key={`${it.sector}-${it.category}`} className="rounded-xl border border-stone-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-stone-500">
                      {it.sector_label}
                    </p>
                    <h3 className="text-base font-bold text-stone-900">{it.category}</h3>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeTone[it.status]}`}>
                    {it.status_label}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-stone-50 p-2.5 text-center text-xs">
                  <div>
                    <span className="block text-stone-500">Đã bán</span>
                    <strong className="text-stone-900">{it.units_sold} sản phẩm</strong>
                  </div>
                  <div>
                    <span className="block text-stone-500">So với tháng trước</span>
                    <strong className={it.deseasonalized_growth_pct >= 0 ? "text-emerald-700" : "text-red-700"}>
                      {it.deseasonalized_growth_pct >= 0 ? "+" : ""}
                      {it.deseasonalized_growth_pct}%
                    </strong>
                  </div>
                  <div>
                    <span className="block text-stone-500">Lượt xem</span>
                    <strong className="text-stone-900">{it.qr_hits} lượt</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {!compact && data.channels.length > 0 && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-stone-200 p-4">
                <h3 className="mb-3 text-sm font-semibold text-stone-900">Hiệu quả theo Kênh bán (toàn vùng/HTX)</h3>
                <ul className="space-y-2.5 text-xs">
                  {data.channels.map((c) => (
                    <li key={c.channel} className="space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="font-medium text-stone-800">{c.label}</span>
                        <span className="text-stone-600">
                          {fmtVnd(c.revenue_vnd)} · {c.share_pct}%{c.growth_pct == null ? "" : ` (${c.growth_pct >= 0 ? "+" : ""}${c.growth_pct}%)`}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                        <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, c.share_pct)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-stone-200 p-4">
                <h3 className="mb-3 text-sm font-semibold text-stone-900">Khoảng trống chuyển đổi QR → Bán hàng</h3>
                {!data.qr_conversion_gaps.length ? (
                  <p className="text-xs text-stone-500">Tỷ lệ chuyển đổi giữa lượt quét QR và sản lượng bán hiện đang cân đối.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {data.qr_conversion_gaps.map((g) => (
                      <li key={`${g.sector}-${g.category}`} className="rounded-lg bg-amber-50 p-2.5 text-amber-900">
                        <strong className="block">{g.category} ({g.ratio} lượt quét / 1 sp bán)</strong>
                        <span>{g.note}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
