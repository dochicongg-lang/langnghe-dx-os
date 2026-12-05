// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useCallback, useEffect, useState } from "react";
import Card from "./Card";
import { useAuth } from "./AuthProvider";
import { fmtDate } from "@/lib/trace";

interface Dataset {
  dataset: string;
  title: string;
  latest: { created_at: string } | null;
}
interface Overview {
  datasets: Dataset[];
  analytics: { id: string; title: string; dataset: string }[];
}
interface Result {
  title: string;
  exported: boolean;
  as_of?: string;
  rows: Record<string, string | number>[];
}

const cleanDatasetTitle = (title: string) => title.replace(/\s*\([^)]*\)/g, "").trim();

/** Kho dữ liệu phân tích (chỉ quản trị): xuất bản tổng hợp, chạy các phân tích nhanh. */
export default function LakePanel() {
  const { apiFetch } = useAuth();
  const [ov, setOv] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch("/api/trace/lake");
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Hệ thống báo lỗi (mã ${res.status})`);
      setOv(body as Overview);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    }
  }, [apiFetch]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function exportNow() {
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      const res = await apiFetch("/api/trace/lake/export", { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Hệ thống báo lỗi (mã ${res.status})`);
      setMsg("skipped" in body ? "Một lần xuất khác đang chạy, thử lại sau." : `Đã xuất ${body.exported.length} bộ dữ liệu.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    } finally {
      setBusy(false);
    }
  }

  async function analyze(id: string) {
    setError(null);
    setResult(null);
    try {
      const res = await apiFetch(`/api/trace/lake/analytics/${id}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Hệ thống báo lỗi (mã ${res.status})`);
      setResult(body as Result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    }
  }

  const cols = result?.rows[0] ? Object.keys(result.rows[0]) : [];
  return (
    <Card title="Kho dữ liệu phân tích">
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button onClick={() => void exportNow()} disabled={busy} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
          {busy ? "Đang xuất…" : "Xuất dữ liệu phân tích ngay"}
        </button>
        {msg && (
          <p className="text-sm text-emerald-700" role="status">
            {msg}
          </p>
        )}
        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
      </div>

      {ov && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-stone-500">
              <tr>
                <th className="pb-2">Bộ dữ liệu</th>
                <th className="pb-2">Lần xuất mới nhất</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {ov.datasets.map((d) => (
                <tr key={d.dataset} className="align-top">
                  <td className="py-2 pr-3 font-medium text-stone-800">{cleanDatasetTitle(d.title)}</td>
                  <td className="py-2 text-xs text-stone-600">{d.latest ? fmtDate(d.latest.created_at) : "Chưa xuất"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {ov && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-stone-800">Phân tích nhanh</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {ov.analytics.map((a) => (
              <button key={a.id} onClick={() => void analyze(a.id)} className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
                {a.title}
              </button>
            ))}
          </div>
          {result && (
            <div className="mt-3 rounded-lg border border-stone-200 bg-stone-50 p-3">
              <p className="mb-2 text-sm font-medium text-stone-800">{result.title}</p>
              {!result.exported ? (
                <p className="text-sm text-stone-600">Bộ dữ liệu này chưa được xuất, hãy bấm &ldquo;Xuất dữ liệu phân tích ngay&rdquo;.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs uppercase text-stone-500">
                      <tr>
                        {cols.map((c) => (
                          <th key={c} className="pb-1 pr-4">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200">
                      {result.rows.map((r, i) => (
                        <tr key={i}>
                          {cols.map((c) => (
                            <td key={c} className="py-1 pr-4 text-stone-800">
                              {String(r[c])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {result.as_of && <p className="mt-2 text-xs text-stone-500">Số liệu tính trên bản xuất lúc {fmtDate(result.as_of)}.</p>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
