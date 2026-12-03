// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useState } from "react";

export interface GraphEvent {
  id?: number;
  stage: string;
  note: string;
  location: string;
  created_at: string;
  insight?: { verdict: string; summary: string } | null;
}

/**
 * Đồ thị chuỗi cung ứng liên kết (Linked Open Data · EPCIS 2.0 `previousEventId`).
 * Trực quan hóa dòng chảy từ nguyên liệu đầu nguồn tới phân phối, bấm vào từng nút để xem siêu dữ liệu liên kết.
 */
export default function SupplyChainGraph({
  code,
  gtin,
  events,
  labelOf,
}: {
  code: string;
  gtin?: string;
  events: GraphEvent[];
  labelOf: (stage: string) => string;
}) {
  const [selected, setSelected] = useState<number>(events.length > 0 ? events.length - 1 : -1);
  if (!events.length) return null;
  const active = events[selected] ?? events[events.length - 1];
  const prev = selected > 0 ? events[selected - 1] : null;

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Chuỗi công đoạn liên kết</p>
          <h2 className="text-lg font-semibold text-stone-900">Hành trình sản phẩm qua từng khâu</h2>
        </div>
        {gtin && <span className="rounded-full bg-stone-100 px-3 py-1 font-mono text-xs text-stone-600">GTIN {gtin}</span>}
      </div>

      <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-2">
        <div className="shrink-0 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-xs text-stone-600">
          <span className="block font-semibold text-stone-800">Nguồn đầu vào</span>
          <span>{events[0]?.location || "Vùng nguyên liệu"}</span>
        </div>
        {events.map((ev, idx) => {
          const isSel = idx === selected;
          const v = ev.insight?.verdict;
          const dot = v === "alert" ? "bg-red-500" : v === "warn" ? "bg-amber-500" : v === "ok" ? "bg-emerald-500" : "bg-brand-600";
          return (
            <div key={`${ev.stage}-${idx}`} className="flex shrink-0 items-center gap-2">
              <span aria-hidden="true" className="text-stone-400">→</span>
              <button
                type="button"
                onClick={() => setSelected(idx)}
                className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                  isSel ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600" : "border-stone-200 bg-white hover:bg-stone-50"
                }`}
              >
                <span className="flex items-center gap-1.5 font-semibold text-stone-900">
                  <span className={`h-2 w-2 rounded-full ${dot}`} />
                  {idx + 1}. {labelOf(ev.stage)}
                </span>
                <span className="mt-0.5 block max-w-[140px] truncate text-stone-500">{ev.location || "—"}</span>
              </button>
            </div>
          );
        })}
      </div>

      {active && (
        <div className="mt-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-stone-900">
              Bước {selected + 1}: {labelOf(active.stage)}
            </span>
            <span className="font-mono text-stone-500">
              {code}-{String(selected + 1).padStart(3, "0")}
            </span>
          </div>
          {active.note && <p className="mt-1">{active.note}</p>}
          <p className="mt-1.5 text-stone-500">
            Công đoạn liền trước:{" "}
            <span className="font-medium text-stone-700">{prev ? labelOf(prev.stage) : "Khâu đầu tiên"}</span>
          </p>
        </div>
      )}
    </section>
  );
}
