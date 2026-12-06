// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/components/AuthProvider";
import Card, { PageTitle } from "@/components/Card";
import EmptyState from "@/components/EmptyState";
import Pager, { usePaged } from "@/components/Pager";
import { SkeletonList } from "@/components/Skeleton";
import AutoLedgerTools from "@/components/AutoLedgerTools";
import DatePartInput, { EMPTY_DATE_PARTS, partsToIso, type DateParts } from "@/components/DatePartInput";
import TrendsPanel from "@/components/TrendsPanel";
import {
  channelLabel,
  fmtVnd,
  paymentLabel,
  type BankInfo,
  type LedgerEntry,
  type LedgerProfile,
  type LedgerSummary,
} from "@/lib/ledger";
import { sectorsForUser, type Sector } from "@/lib/sectors";
import { fmtDay, type ProductSummary } from "@/lib/trace";

export default function WorkshopLedgerPage() {
  const { apiFetch, user } = useAuth();
  const canWrite = Boolean(user.permissions["ledger.create"]);

  const profileKey = "vn-hkd-2026";
  const [profile, setProfile] = useState<LedgerProfile | null>(null);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [banks, setBanks] = useState<BankInfo[]>([]);
  const [entries, setEntries] = useState<LedgerEntry[] | null>(null);
  const [summary, setSummary] = useState<LedgerSummary | null>(null);
  const [products, setProducts] = useState<ProductSummary[]>([]);

  const [masked, setMasked] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState<"all" | "income" | "expense" | "receivable">("all");
  const [fromParts, setFromParts] = useState<DateParts>(EMPTY_DATE_PARTS);
  const [toParts, setToParts] = useState<DateParts>(EMPTY_DATE_PARTS);
  const [voidTarget, setVoidTarget] = useState<LedgerEntry | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const from = partsToIso(fromParts);
  const to = partsToIso(toParts);
  const hasDateInput = Boolean(fromParts.d || fromParts.m || fromParts.y || toParts.d || toParts.m || toParts.y);

  const loadAll = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const qStr = qs.toString() ? `?${qs.toString()}` : "";

      const [cfgR, entR, sumR, prodR] = await Promise.all([
        apiFetch(`/api/trace/ledger/config?profile=${encodeURIComponent(profileKey)}`),
        apiFetch(`/api/trace/ledger/entries${qStr}`),
        apiFetch(`/api/trace/ledger/summary${qStr}`),
        apiFetch("/api/trace/products"),
      ]);
      if (!cfgR.ok || !entR.ok || !sumR.ok) throw new Error("Không tải được dữ liệu sổ thu chi xưởng");

      const cfgJson = (await cfgR.json()) as {
        profile: LedgerProfile;
        sectors: Sector[];
        banks?: BankInfo[];
      };
      const entJson = (await entR.json()) as { entries: LedgerEntry[] };
      const sumJson = (await sumR.json()) as { summary: LedgerSummary };
      setProfile(cfgJson.profile);
      setSectors(sectorsForUser(cfgJson.sectors, user) ?? cfgJson.sectors);
      setBanks(cfgJson.banks ?? []);
      setEntries(entJson.entries);
      setSummary(sumJson.summary);

      if (prodR.ok) {
        const pj = (await prodR.json()) as { products: ProductSummary[] };
        setProducts(pj.products.filter((p) => !p.owner || p.owner === user.name || user.roles.includes("admin")));
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải sổ thu chi");
    }
  }, [apiFetch, from, to, profileKey, user]);

  useEffect(() => {
    const t = setTimeout(() => void loadAll(), 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  async function markFullyPaid(entry: LedgerEntry) {
    setError(null);
    try {
      const res = await apiFetch(`/api/trace/ledger/entries/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paid_amount_vnd: entry.amount_vnd }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Không cập nhật được công nợ");
      setNotice("Đã ghi nhận thu đủ công nợ.");
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi cập nhật");
    }
  }

  async function voidEntry(entry: LedgerEntry) {
    setError(null);
    setVoiding(true);
    try {
      const res = await apiFetch(`/api/trace/ledger/entries/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ void: true }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Không hủy được khoản này");
      setNotice("Đã hủy khoản thu chi khỏi tổng kết.");
      setVoidTarget(null);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi hủy khoản thu chi");
    } finally {
      setVoiding(false);
    }
  }

  async function downloadBook(book: "S1a-HKD" | "S3-HKD", format: "csv" | "pdf") {
    setError(null);
    try {
      const qs = new URLSearchParams({ book, format });
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await apiFetch(`/api/trace/ledger/export?${qs.toString()}`);
      if (!res.ok) throw new Error(`Không xuất được sổ ${book}`);
      const sha = res.headers.get("x-sha256");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `so-${book.toLowerCase()}-${user.name}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Đã tải ${book === "S1a-HKD" ? "sổ doanh thu" : "sổ chi phí"} (${format.toUpperCase()})${sha ? ` · mã xác thực ${sha.slice(0, 12)}` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi xuất sổ");
    }
  }

  const shownEntries = (entries ?? []).filter((e) => {
    if (typeFilter === "income") return e.entry_type === "income";
    if (typeFilter === "expense") return e.entry_type === "expense";
    if (typeFilter === "receivable") return e.entry_type === "income" && e.paid_amount_vnd < e.amount_vnd;
    return true;
  });
  const pagedEntries = usePaged(shownEntries, 8, `${typeFilter}|${from}|${to}`);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle flush title="Sổ thu chi xưởng" />
        <button
          type="button"
          onClick={() => setMasked((v) => !v)}
          className="inline-flex w-32 items-center justify-center rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
        >
          {masked ? "Hiện số tiền" : "Ẩn số tiền"}
        </button>
      </div>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {summary && (
        <>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-stone-200 bg-surface p-4">
              <p className="text-xs font-medium text-stone-500">Tổng tiền đã thu</p>
              <p className="mt-1 text-xl font-bold text-stone-900">{fmtVnd(summary.total_income_vnd, masked)}</p>
              <p className="mt-1 text-xs text-stone-500">{summary.entries_count} khoản giao dịch</p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-surface p-4">
              <p className="text-xs font-medium text-stone-500">Tổng tiền đã chi</p>
              <p className="mt-1 text-xl font-bold text-stone-900">{fmtVnd(summary.total_expense_vnd, masked)}</p>
              <p className="mt-1 text-xs text-stone-500">
                {summary.non_cash_warning_count > 0 ? `${summary.non_cash_warning_count} khoản chi tiền mặt lớn` : "Chi phí sản xuất"}
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-surface p-4">
              <p className="text-xs font-medium text-stone-500">Tiền lãi tạm tính</p>
              <p className={`mt-1 text-xl font-bold ${summary.net_profit_vnd >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                {fmtVnd(summary.net_profit_vnd, masked)}
              </p>
              <p className="mt-1 text-xs text-stone-500">Tổng thu trừ tổng chi</p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-surface p-4">
              <p className="text-xs font-medium text-stone-500">Khách hàng còn nợ</p>
              <p className="mt-1 text-xl font-bold text-brand-700">{fmtVnd(summary.outstanding_receivable_vnd, masked)}</p>
              <p className="mt-1 text-xs text-stone-500">
                {summary.overdue_receivable_count > 0 ? `${summary.overdue_receivable_count} khoản quá hạn` : "Chưa có khoản quá hạn"}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-surface px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium text-stone-800">
                Doanh thu cả năm so với ngưỡng tính thuế: {fmtVnd(summary.annual_revenue_vnd, masked)} / {fmtVnd(summary.tax_threshold_vnd, masked)}
              </span>
              <span className="text-xs text-stone-500">{Math.round(summary.tax_threshold_ratio * 100)}% mức tham chiếu</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-stone-100">
              <div
                className={`h-full rounded-full ${
                  summary.tax_notice_level === "reached"
                    ? "bg-red-600"
                    : summary.tax_notice_level === "approaching"
                      ? "bg-amber-500"
                      : "bg-brand-600"
                }`}
                style={{ width: `${Math.min(100, Math.round(summary.tax_threshold_ratio * 100))}%` }}
              />
            </div>
          </div>
        </>
      )}

      {canWrite && sectors.length > 0 && (
        <AutoLedgerTools
          profile={profile}
          profileKey={profileKey}
          sectors={sectors}
          banks={banks}
          products={products}
          onCommitted={async (msg) => {
            setNotice(msg);
            await loadAll();
          }}
        />
      )}

      {entries === null ? (
        <SkeletonList rows={4} />
      ) : (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold tracking-[0.015em] text-stone-900">Danh sách thu chi</h2>
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                aria-expanded={exportOpen}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
              >
                <span>Xuất sổ</span>
                <span aria-hidden="true" className="text-stone-400">▾</span>
              </button>
              {exportOpen && (
                <div className="absolute right-0 z-20 mt-1.5 w-52 overflow-hidden rounded-xl border border-stone-200 bg-white py-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setExportOpen(false);
                      void downloadBook("S1a-HKD", "pdf");
                    }}
                    className="block w-full px-3.5 py-2 text-left text-xs font-medium text-stone-800 hover:bg-stone-50"
                  >
                    Sổ doanh thu (PDF)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportOpen(false);
                      void downloadBook("S1a-HKD", "csv");
                    }}
                    className="block w-full px-3.5 py-2 text-left text-xs font-medium text-stone-800 hover:bg-stone-50"
                  >
                    Sổ doanh thu (CSV)
                  </button>
                  <div className="my-1 border-t border-stone-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setExportOpen(false);
                      void downloadBook("S3-HKD", "pdf");
                    }}
                    className="block w-full px-3.5 py-2 text-left text-xs font-medium text-stone-800 hover:bg-stone-50"
                  >
                    Sổ chi phí (PDF)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportOpen(false);
                      void downloadBook("S3-HKD", "csv");
                    }}
                    className="block w-full px-3.5 py-2 text-left text-xs font-medium text-stone-800 hover:bg-stone-50"
                  >
                    Sổ chi phí (CSV)
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "Tất cả"],
                  ["income", "Khoản thu"],
                  ["expense", "Khoản chi"],
                  ["receivable", "Còn nợ"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTypeFilter(k)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${typeFilter === k ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-stone-500">Từ</span>
              <DatePartInput label="Từ ngày" value={fromParts} onChange={setFromParts} maxIso={to || undefined} />
              <span className="text-stone-500">đến</span>
              <DatePartInput label="Đến ngày" value={toParts} onChange={setToParts} minIso={from || undefined} />
              {hasDateInput && (
                <button
                  type="button"
                  onClick={() => {
                    setFromParts(EMPTY_DATE_PARTS);
                    setToParts(EMPTY_DATE_PARTS);
                  }}
                  className="font-medium text-brand-700 hover:underline"
                >
                  Xóa lọc
                </button>
              )}
            </div>
          </div>

          {!shownEntries.length ? (
            <EmptyState title="Chưa có khoản nào" hint="Nhập hóa đơn hoặc tạo mã chuyển khoản ở mục phía trên." />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-stone-200 text-[11px] uppercase text-stone-500">
                    <tr>
                      <th className="w-px py-2 pr-3 whitespace-nowrap">Ngày</th>
                      <th className="py-2 pr-3">Nội dung</th>
                      <th className="w-px py-2 pr-3 whitespace-nowrap">Hình thức</th>
                      <th className="w-px py-2 pr-3 text-right whitespace-nowrap">Số tiền</th>
                      <th className="w-px py-2 text-right whitespace-nowrap">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {pagedEntries.items.map((e) => {
                      const owed = e.entry_type === "income" ? Math.max(0, e.amount_vnd - e.paid_amount_vnd) : 0;
                      const nonCashWarn = e.entry_type === "expense" && e.payment_method === "cash" && e.amount_vnd >= (profile?.thresholds.nonCashExpenseMinVnd ?? 5_000_000);
                      const detail = [e.counterparty_name, e.note].filter(Boolean).join(" · ");
                      return (
                        <tr key={e.id} className="align-middle hover:bg-stone-50/70">
                          <td className="w-px py-2 pr-3 whitespace-nowrap font-medium text-stone-700">{fmtDay(e.occurred_on)}</td>
                          <td className="py-2 pr-3">
                            <div className="flex flex-wrap items-center gap-1.5 text-stone-900">
                              {e.product_code ? (
                                <Link href={`/trace/${encodeURIComponent(e.product_code)}`} className="font-medium text-brand-700 hover:underline">
                                  {e.product_code}
                                </Link>
                              ) : (
                                <span className="font-medium">Chung xưởng</span>
                              )}
                              {e.quantity > 0 && <span className="text-stone-500">({e.quantity} sản phẩm)</span>}
                              {detail && <span className="text-stone-500">· {detail}</span>}
                            </div>
                          </td>
                          <td className="w-px py-2 pr-3 whitespace-nowrap text-stone-600">{paymentLabel(profile, e.payment_method)}</td>
                          <td style={{ whiteSpace: "nowrap" }} className={`w-px py-2 pr-3 text-right font-semibold whitespace-nowrap ${e.entry_type === "income" ? "text-emerald-700" : "text-stone-900"}`}>
                            {e.entry_type === "income" ? "+" : "-"}
                            {fmtVnd(e.amount_vnd, masked)}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }} className="w-px py-2 text-right whitespace-nowrap">
                            <div style={{ whiteSpace: "nowrap" }} className="inline-flex items-center gap-2 whitespace-nowrap">
                              {owed > 0 ? (
                                <span style={{ whiteSpace: "nowrap" }} className="whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                                  Còn nợ {fmtVnd(owed, masked)}
                                </span>
                              ) : nonCashWarn ? (
                                <span className="whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                                  Tiền mặt lớn
                                </span>
                              ) : (
                                <span className="whitespace-nowrap rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">Đầy đủ</span>
                              )}
                              {owed > 0 && (
                                <button type="button" onClick={() => void markFullyPaid(e)} className="whitespace-nowrap font-medium text-brand-700 hover:underline">
                                  Thu đủ
                                </button>
                              )}
                              <button type="button" onClick={() => setVoidTarget(e)} className="whitespace-nowrap text-stone-400 hover:text-red-700">
                                Hủy
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pager paged={pagedEntries} noun="khoản" />
            </>
          )}
        </Card>
      )}

      {summary && (
        <Card title="Doanh thu theo kênh bán">
          {!summary.by_channel.length ? (
            <EmptyState title="Chưa có dữ liệu doanh thu" />
          ) : (
            <ul className="space-y-3">
              {summary.by_channel.map((c) => (
                <li key={c.channel} className="space-y-1 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-stone-800">{channelLabel(profile, c.channel)}</span>
                    <span className="text-xs text-stone-600">
                      {fmtVnd(c.revenue_vnd, masked)} · {c.share_pct}% · {c.orders} đơn
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, c.share_pct)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <TrendsPanel compact />

      {voidTarget && typeof document !== "undefined" &&
        createPortal(
          <div role="dialog" aria-modal="true" aria-label="Xác nhận hủy khoản thu chi" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-xl">
              <h2 className="text-lg font-bold text-stone-900">Xác nhận hủy khoản này?</h2>
              <p className="mt-2 text-sm text-stone-600">
                Khoản ngày <strong>{fmtDay(voidTarget.occurred_on)}</strong> ({voidTarget.product_code || "Chung xưởng"} · {fmtVnd(voidTarget.amount_vnd, masked)}) sẽ bị loại khỏi tổng thu chi.
              </p>
              <div className="mt-5 flex justify-center gap-3">
                <button
                  type="button"
                  disabled={voiding}
                  onClick={() => setVoidTarget(null)}
                  className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  Giữ lại
                </button>
                <button
                  type="button"
                  disabled={voiding}
                  onClick={() => void voidEntry(voidTarget)}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {voiding ? "Đang hủy..." : "Xác nhận hủy"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
