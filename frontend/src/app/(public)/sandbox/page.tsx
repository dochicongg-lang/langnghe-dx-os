// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { useState } from "react";

interface AntiFraudResult {
  scenario: string;
  profile: string;
  verdict: string;
  metrics: { peak: number | null; heatWork?: number; holdMinutes?: number; samples: number };
  findings: { code: string; level: string; text: string }[];
}

interface ProbeResult {
  label: string;
  method: string;
  path: string;
  status: number;
  expected: string;
  ok: boolean;
  snippet: string;
}

const SCENARIOS = [
  { key: "ok", label: "Mẻ nung bình thường", desc: "Nhiệt độ đạt chuẩn, giữ nhiệt ổn định và không trùng mẻ cũ." },
  { key: "curve-replay", label: "Lấy số liệu mẻ cũ sửa ngày", desc: "Giả lập tình huống sao chép đường cong nhiệt cũ để nộp lại." },
  { key: "synthetic-smooth", label: "Vẽ đường nhiệt nhân tạo", desc: "Số liệu tăng đều bất thường do phần mềm tạo ra, không phải lò thật." },
  { key: "overheat", label: "Lò quá nhiệt nguy hiểm", desc: "Nhiệt độ vượt quá giới hạn an toàn của hồ sơ nung." },
];

export default function SandboxPage() {
  const [afLoading, setAfLoading] = useState(false);
  const [afResult, setAfResult] = useState<AntiFraudResult | null>(null);
  const [probes, setProbes] = useState<ProbeResult[]>([]);
  const [probeBusy, setProbeBusy] = useState(false);

  async function runAntiFraud(scenario: string) {
    setAfLoading(true);
    try {
      const r = await fetch(`/api/public/trace/sandbox/anti-fraud?scenario=${encodeURIComponent(scenario)}`);
      setAfResult((await r.json()) as AntiFraudResult);
    } finally {
      setAfLoading(false);
    }
  }

  async function runZeroTrustProbe() {
    setProbeBusy(true);
    const checks = [
      { label: "Đọc Audit Log khi KHÔNG có token", method: "GET", path: "/api/trace/audit", expect: [401] },
      { label: "Gọi xóa quy trình Flowable trái phép", method: "DELETE", path: "/api/workflow/repository/deployments/demo", expect: [401, 403] },
      { label: "Đọc trực tiếp bucket tệp hồ sơ (MinIO)", method: "GET", path: "/api/trace/applications/fake/attachments/1", expect: [401] },
      { label: "Truy vấn dữ liệu mở công khai (hợp lệ)", method: "GET", path: "/api/public/trace/GOM-BT-0001", expect: [200] },
    ];
    const out: ProbeResult[] = [];
    for (const c of checks) {
      try {
        const r = await fetch(c.path, { method: c.method });
        const txt = await r.text();
        out.push({
          label: c.label,
          method: c.method,
          path: c.path,
          status: r.status,
          expected: c.expect.join(" / "),
          ok: c.expect.includes(r.status),
          snippet: txt.slice(0, 140),
        });
      } catch (e) {
        out.push({
          label: c.label,
          method: c.method,
          path: c.path,
          status: 0,
          expected: c.expect.join(" / "),
          ok: false,
          snippet: e instanceof Error ? e.message : "Lỗi mạng",
        });
      }
    }
    setProbes(out);
    setProbeBusy(false);
  }

  return (
    <div className="min-h-screen bg-canvas text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Kiểm tra an toàn hệ thống</p>
            <h1 className="text-xl font-bold text-stone-900">Thử nghiệm phát hiện gian lận và bảo mật</h1>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 text-sm">
            <Link href="/doi-tac-tmdt" className="rounded-lg border border-stone-300 px-3 py-1.5 font-medium text-stone-700 hover:bg-stone-100">
              Gian hàng đối tác
            </Link>
            <Link href="/gioi-thieu" className="rounded-lg bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700">
              Về Làng Nghề Số
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl grid gap-6 px-4 py-8 lg:grid-cols-2">
        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-stone-900">1. Thử gửi số liệu lò nung bất thường</h2>
          <p className="mt-1 text-sm text-stone-600">
            Chọn một tình huống bên dưới để kiểm tra khả năng phát hiện số liệu giả trên máy chủ. Thử nghiệm này không làm thay đổi dữ liệu thật.
          </p>
          <div className="mt-4 divide-y divide-stone-100 overflow-hidden rounded-xl bg-stone-50">
            {SCENARIOS.map((s) => (
              <button
                key={s.key}
                type="button"
                disabled={afLoading}
                onClick={() => void runAntiFraud(s.key)}
                className="w-full px-4 py-3 text-left transition hover:bg-brand-50 disabled:opacity-50"
              >
                <span className="block text-sm font-semibold text-stone-900">{s.label}</span>
                <span className="block text-xs text-stone-600">{s.desc}</span>
              </button>
            ))}
          </div>

          {afResult && (
            <div className="mt-5 border-t border-stone-200 pt-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-stone-900">Kết luận máy chủ</span>
                <span
                  className={`rounded-full px-3 py-0.5 text-xs font-bold uppercase ${
                    afResult.verdict === "ok"
                      ? "bg-emerald-100 text-emerald-800"
                      : afResult.verdict === "warn"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-red-100 text-red-800"
                  }`}
                >
                  {afResult.verdict}
                </span>
              </div>
              <p className="mt-1 text-xs text-stone-500">
                Đỉnh nhiệt: {afResult.metrics.peak ?? "—"} °C · Số mẫu: {afResult.metrics.samples}
              </p>
              <ul className="mt-3 divide-y divide-stone-100 text-xs">
                {afResult.findings.map((f, i) => (
                  <li key={i} className="py-2 text-stone-700">
                    <strong className="uppercase">[{f.level}]</strong> {f.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-stone-900">2. Thử truy cập khu vực nội bộ khi chưa đăng nhập</h2>
          <p className="mt-1 text-sm text-stone-600">
            Kiểm tra phản hồi từ cổng bảo vệ khi gọi các API nội bộ không kèm quyền truy cập hợp lệ.
          </p>
          <button
            type="button"
            disabled={probeBusy}
            onClick={() => void runZeroTrustProbe()}
            className="mt-4 w-full rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
          >
            {probeBusy ? "Đang kiểm tra…" : "Chạy kiểm tra bảo mật"}
          </button>

          {probes.length > 0 && (
            <ul className="mt-5 divide-y divide-stone-100 border-t border-stone-200 text-xs">
              {probes.map((p) => (
                <li key={p.path} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-stone-900">{p.label}</span>
                    <span className={`rounded-full px-2.5 py-0.5 font-mono font-bold ${p.ok ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                      HTTP {p.status}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-stone-600">
                    {p.method} {p.path}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
