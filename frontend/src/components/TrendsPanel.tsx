// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "./AuthProvider";
import Card from "./Card";
import EmptyState from "./EmptyState";
import { fmtVnd } from "@/lib/ledger";
import { useSectors } from "@/lib/sectors";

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
  suppressed_categories: { sector: string; category: string; producer_count: number; reason: string }[];
  items: TrendItem[];
  channels: { channel: string; label: string; revenue_vnd: number; units_sold: number; share_pct: number; growth_pct: number }[];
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
  const sectors = useSectors();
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
    <Card title={compact ? "Thị trường ngành đang chuộng gì (ẩn danh)" : "Xu hướng & Thịnh hành thị trường làng nghề"}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
          <span className="rounded-full bg-stone-100 px-2.5 py-1 font-medium text-stone-700">
            Bảo vệ riêng tư: k ≥ {data?.k_anonymity_min ?? 3} chủ thể
          </span>
          {data && data.suppressed_count > 0 && (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800">
              Đã ẩn chi tiết {data.suppressed_count} nhóm dưới ngưỡng ẩn danh
            </span>
          )}
          {data && !compact && (
            <span className="text-stone-500">{data.methodology.name} · nửa đời {data.methodology.half_life_weeks} tuần</span>
          )}
        </div>
        {!compact && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              aria-label="Lọc ngành"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800"
            >
              <option value="">Tất cả ngành</option>
              {(sectors ?? []).map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            <select
              value={windowWeeks}
              onChange={(e) => setWindowWeeks(Number(e.target.value))}
              aria-label="Cửa sổ phân tích"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-stone-800"
            >
              <option value={8}>8 tuần</option>
              <option value={12}>12 tuần</option>
              <option value={24}>24 tuần</option>
            </select>
          </div>
        )}
      </div>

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
                      {it.sector_label} · {it.producer_count} chủ thể
                    </p>
                    <h3 className="text-base font-bold text-stone-900">{it.category}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeTone[it.status]}`}>
                      {it.status_label}
                    </span>
                    <span className="rounded-lg bg-stone-900 px-2 py-0.5 text-xs font-bold text-white">
                      {it.trend_score}/100
                    </span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-stone-50 p-2.5 text-center text-xs">
                  <div>
                    <span className="block text-stone-500">Bán ra</span>
                    <strong className="text-stone-900">{it.units_sold} sp</strong>
                  </div>
                  <div>
                    <span className="block text-stone-500">Tăng trưởng thực</span>
                    <strong className={it.deseasonalized_growth_pct >= 0 ? "text-emerald-700" : "text-red-700"}>
                      {it.deseasonalized_growth_pct >= 0 ? "+" : ""}
                      {it.deseasonalized_growth_pct}%
                    </strong>
                  </div>
                  <div>
                    <span className="block text-stone-500">Quét QR / Xem</span>
                    <strong className="text-stone-900">{it.qr_hits} lượt</strong>
                  </div>
                </div>

                {!compact && (
                  <>
                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[11px] text-stone-500">
                        <span>Đóng góp: Bán {it.breakdown.sales_velocity_pct}% · Tăng {it.breakdown.growth_pct}% · QR {it.breakdown.qr_interest_pct}% · Biên lãi {it.breakdown.margin_pct}%</span>
                        <span>MAD z={it.burst_z}</span>
                      </div>
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                        <div className="bg-brand-600" style={{ width: `${it.breakdown.sales_velocity_pct}%` }} />
                        <div className="bg-emerald-600" style={{ width: `${it.breakdown.growth_pct}%` }} />
                        <div className="bg-sky-600" style={{ width: `${it.breakdown.qr_interest_pct}%` }} />
                        <div className="bg-amber-500" style={{ width: `${it.breakdown.margin_pct}%` }} />
                      </div>
                    </div>
                    <p className="mt-2.5 text-xs text-stone-600">{it.seasonal_note}</p>
                  </>
                )}

                <p className="mt-2 text-xs font-medium text-brand-800">{it.recommendation}</p>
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
                          {fmtVnd(c.revenue_vnd)} · {c.share_pct}% ({c.growth_pct >= 0 ? "+" : ""}{c.growth_pct}%)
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
