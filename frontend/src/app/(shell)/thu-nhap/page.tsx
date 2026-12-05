// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import Card, { PageTitle } from "@/components/Card";
import EmptyState from "@/components/EmptyState";
import { SkeletonList } from "@/components/Skeleton";
import AutoLedgerTools from "@/components/AutoLedgerTools";
import TrendsPanel from "@/components/TrendsPanel";
import {
  channelLabel,
  fmtVnd,
  paymentLabel,
  sourceKindLabel,
  type BankInfo,
  type LedgerEntry,
  type LedgerProfile,
  type LedgerProfileMeta,
  type LedgerSummary,
} from "@/lib/ledger";
import type { Sector } from "@/lib/sectors";
import type { ProductSummary } from "@/lib/trace";
import type { OcopSummary } from "@/lib/ocop";

const inputCls =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500";

const verdictBadge: Record<string, { label: string; cls: string }> = {
  ok: { label: "IoT đạt chuẩn", cls: "bg-emerald-50 text-emerald-700" },
  warn: { label: "IoT cần xem lại", cls: "bg-amber-50 text-amber-800" },
  alert: { label: "IoT bất thường", cls: "bg-red-50 text-red-700" },
};

export default function WorkshopLedgerPage() {
  const { apiFetch, user } = useAuth();
  const canWrite = Boolean(user.permissions["ledger.create"]);

  const [profileKey, setProfileKey] = useState("vn-hkd-2026");
  const [availableProfiles, setAvailableProfiles] = useState<LedgerProfileMeta[]>([]);
  const [profile, setProfile] = useState<LedgerProfile | null>(null);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [banks, setBanks] = useState<BankInfo[]>([]);
  const [entries, setEntries] = useState<LedgerEntry[] | null>(null);
  const [summary, setSummary] = useState<LedgerSummary | null>(null);
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [apps, setApps] = useState<OcopSummary[]>([]);

  const [masked, setMasked] = useState(false);
  const [tab, setTab] = useState<"entries" | "lots" | "export">("entries");
  const [formMode, setFormMode] = useState<"income" | "expense" | null>(null);
  const [typeFilter, setTypeFilter] = useState<"all" | "income" | "expense" | "receivable">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // State biểu mẫu nhập nhanh 15 giây
  const [fProductCode, setFProductCode] = useState("");
  const [fSector, setFSector] = useState("gom");
  const [fChannel, setFChannel] = useState("tai-xuong");
  const [fCategoryKey, setFCategoryKey] = useState("nhien-lieu-nung");
  const [fPartner, setFPartner] = useState("");
  const [fQty, setFQty] = useState("1");
  const [fDefective, setFDefective] = useState("0");
  const [fUnitPrice, setFUnitPrice] = useState("");
  const [fAmount, setFAmount] = useState("");
  const [fPaid, setFPaid] = useState("");
  const [fPayment, setFPayment] = useState<"cash" | "bank_transfer" | "other">("cash");
  const [fDueDate, setFDueDate] = useState("");
  const [fOccurred, setFOccurred] = useState(() => new Date().toISOString().slice(0, 10));
  const [fNote, setFNote] = useState("");

  // State đính kèm OCOP
  const [attachCode, setAttachCode] = useState("");
  const [hidePartners, setHidePartners] = useState(true);
  const [attaching, setAttaching] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const qStr = qs.toString() ? `?${qs.toString()}` : "";

      const [cfgR, entR, sumR, prodR, appR] = await Promise.all([
        apiFetch(`/api/trace/ledger/config?profile=${encodeURIComponent(profileKey)}`),
        apiFetch(`/api/trace/ledger/entries${qStr}`),
        apiFetch(`/api/trace/ledger/summary${qStr}`),
        apiFetch("/api/trace/products"),
        apiFetch("/api/trace/applications"),
      ]);
      if (!cfgR.ok || !entR.ok || !sumR.ok) throw new Error("Không tải được dữ liệu sổ thu chi xưởng");

      const cfgJson = (await cfgR.json()) as {
        profile: LedgerProfile;
        available_profiles?: LedgerProfileMeta[];
        sectors: Sector[];
        banks?: BankInfo[];
      };
      const entJson = (await entR.json()) as { entries: LedgerEntry[] };
      const sumJson = (await sumR.json()) as { summary: LedgerSummary };
      setProfile(cfgJson.profile);
      setAvailableProfiles(cfgJson.available_profiles ?? []);
      setSectors(cfgJson.sectors);
      setBanks(cfgJson.banks ?? []);
      setEntries(entJson.entries);
      setSummary(sumJson.summary);

      if (prodR.ok) {
        const pj = (await prodR.json()) as { products: ProductSummary[] };
        setProducts(pj.products.filter((p) => !p.owner || p.owner === user.name || user.roles.includes("admin")));
      }
      if (appR.ok) {
        const aj = (await appR.json()) as { applications: OcopSummary[] };
        const editable = aj.applications.filter((a) => ["draft", "needs_revision"].includes(a.state));
        setApps(editable);
        if (editable[0] && !attachCode) setAttachCode(editable[0].code);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải sổ thu chi");
    }
  }, [apiFetch, from, to, profileKey, user.name, user.roles, attachCode]);

  useEffect(() => {
    const t = setTimeout(() => void loadAll(), 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const activeSector = sectors.find((s) => s.key === fSector) ?? sectors[0];
  const costCategories = activeSector?.costCategories ?? [];

  function openForm(mode: "income" | "expense") {
    setFormMode(mode);
    setNotice(null);
    setError(null);
    if (mode === "expense" && costCategories[0]) setFCategoryKey(costCategories[0].key);
  }

  function onPickProduct(code: string) {
    setFProductCode(code);
    const hit = products.find((p) => p.code === code);
    if (hit?.sector) {
      setFSector(hit.sector);
      const sec = sectors.find((s) => s.key === hit.sector);
      if (sec?.costCategories?.[0]) setFCategoryKey(sec.costCategories[0].key);
    }
  }

  const computedAmount = (() => {
    if (fAmount.trim() !== "") return Number(fAmount) || 0;
    const q = Number(fQty) || 0;
    const p = Number(fUnitPrice) || 0;
    return q > 0 && p > 0 ? q * p : 0;
  })();
  const showNonCashHint =
    formMode === "expense" &&
    fPayment === "cash" &&
    computedAmount >= (profile?.thresholds.nonCashExpenseMinVnd ?? 5_000_000);

  async function onCreateEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!formMode) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        profile: profileKey,
        entry_type: formMode,
        sector: fSector,
        product_code: fProductCode || undefined,
        channel: formMode === "income" ? fChannel : undefined,
        category_key: formMode === "expense" ? fCategoryKey : "ban-hang",
        counterparty_name: fPartner,
        quantity: Number(fQty) || 0,
        defective_qty: formMode === "expense" ? Number(fDefective) || 0 : 0,
        unit_price_vnd: Number(fUnitPrice) || 0,
        amount_vnd: fAmount.trim() !== "" ? Number(fAmount) : undefined,
        paid_amount_vnd: fPaid.trim() !== "" ? Number(fPaid) : undefined,
        payment_method: fPayment,
        due_date: formMode === "income" && fDueDate ? fDueDate : undefined,
        occurred_on: fOccurred,
        note: fNote,
      };
      const res = await apiFetch("/api/trace/ledger/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Lỗi ${res.status}`);
      setFormMode(null);
      setFPartner("");
      setFUnitPrice("");
      setFAmount("");
      setFPaid("");
      setFDueDate("");
      setFNote("");
      setFDefective("0");
      setNotice(
        j.entry?.non_cash_warning
          ? "Đã lưu bút toán. Lưu ý: khoản chi tiền mặt từ 5 triệu đồng trở lên nên kèm chứng từ chuyển khoản để đủ điều kiện chi phí hợp lệ."
          : "Đã ghi sổ thu chi thành công.",
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không lưu được bút toán");
    } finally {
      setSaving(false);
    }
  }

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
    try {
      const res = await apiFetch(`/api/trace/ledger/entries/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ void: true }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Không hủy được bút toán");
      setNotice("Đã đánh dấu hủy bút toán (dữ liệu kiểm toán vẫn được lưu vết).");
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi hủy bút toán");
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
      setNotice(`Đã tải ${book} (${format.toUpperCase()})${sha ? ` · SHA-256: ${sha.slice(0, 16)}…` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi xuất sổ");
    }
  }

  async function attachToOcop(e: React.FormEvent) {
    e.preventDefault();
    if (!attachCode) return;
    setAttaching(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch("/api/trace/ledger/attach-ocop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          application_code: attachCode,
          doc_key: "minh-chung-khac",
          from,
          to,
          hide_counterparties: hidePartners,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Lỗi ${res.status}`);
      setNotice(
        j.already_attached
          ? `Bản tóm tắt doanh thu (SHA-256: ${String(j.sha256).slice(0, 12)}…) đã có sẵn trong hồ sơ ${attachCode}.`
          : `Đã xuất PDF tóm tắt doanh thu và đính kèm thẳng vào hồ sơ ${attachCode}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không đính kèm được vào hồ sơ OCOP");
    } finally {
      setAttaching(false);
    }
  }

  const shownEntries = (entries ?? []).filter((e) => {
    if (typeFilter === "income") return e.entry_type === "income";
    if (typeFilter === "expense") return e.entry_type === "expense";
    if (typeFilter === "receivable") return e.entry_type === "income" && e.paid_amount_vnd < e.amount_vnd;
    return true;
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle
          flush
          title="Sổ thu chi xưởng"
          desc="Ghi thu chi, theo dõi công nợ và xuất chứng từ nộp OCOP."
        />
        <div className="flex flex-wrap items-center gap-2">
          {availableProfiles.length > 1 && (
            <select
              value={profileKey}
              onChange={(e) => setProfileKey(e.target.value)}
              aria-label="Chọn cấu hình sổ"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs font-medium text-stone-700"
            >
              {availableProfiles.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setMasked((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            {masked ? "Hiện số tiền" : "Ẩn số tiền"}
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => openForm("income")}
                className="inline-flex items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                + Ghi thu
              </button>
              <button
                type="button"
                onClick={() => openForm("expense")}
                className="inline-flex items-center rounded-lg border border-brand-600 bg-white px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
              >
                + Ghi chi
              </button>
            </>
          )}
        </div>
      </div>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {formMode && canWrite && (
        <Card title={formMode === "income" ? "Ghi doanh thu bán hàng" : "Ghi chi phí sản xuất"}>
          <form onSubmit={onCreateEntry} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">Gắn lô sản phẩm (tùy chọn)</span>
                <select value={fProductCode} onChange={(e) => onPickProduct(e.target.value)} className={inputCls}>
                  <option value="">-- Chung toàn xưởng --</option>
                  {products.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} · {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">Ngành nghề</span>
                <select value={fSector} onChange={(e) => setFSector(e.target.value)} className={inputCls}>
                  {sectors.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              {formMode === "income" ? (
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-600">Kênh bán</span>
                  <select value={fChannel} onChange={(e) => setFChannel(e.target.value)} className={inputCls}>
                    {(profile?.channels ?? []).map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-600">Nhóm chi phí</span>
                  <select value={fCategoryKey} onChange={(e) => setFCategoryKey(e.target.value)} className={inputCls}>
                    {costCategories.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">Ngày ghi sổ *</span>
                <input type="date" value={fOccurred} onChange={(e) => setFOccurred(e.target.value)} required className={inputCls} />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">Số lượng sản phẩm</span>
                <input type="number" min={0} value={fQty} onChange={(e) => setFQty(e.target.value)} className={inputCls} />
              </label>
              {formMode === "expense" && (
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-600">Số lượng hỏng/vỡ</span>
                  <input type="number" min={0} value={fDefective} onChange={(e) => setFDefective(e.target.value)} className={inputCls} />
                </label>
              )}
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">Đơn giá (đ)</span>
                <input type="number" min={0} value={fUnitPrice} onChange={(e) => setFUnitPrice(e.target.value)} className={inputCls} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">Tổng tiền (đ)</span>
                <input type="number" min={1} value={fAmount} onChange={(e) => setFAmount(e.target.value)} placeholder={computedAmount ? String(computedAmount) : undefined} className={inputCls} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">Hình thức thanh toán</span>
                <select value={fPayment} onChange={(e) => setFPayment(e.target.value as "cash" | "bank_transfer" | "other")} className={inputCls}>
                  {(profile?.paymentMethods ?? []).map((pm) => (
                    <option key={pm.key} value={pm.key}>
                      {pm.label}
                    </option>
                  ))}
                </select>
              </label>
              {formMode === "income" && (
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-600">Đã thu (đ)</span>
                  <input type="number" min={0} value={fPaid} onChange={(e) => setFPaid(e.target.value)} className={inputCls} />
                </label>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-sm">
                <span className="mb-1 block text-stone-600">{formMode === "income" ? "Khách hàng / Đại lý" : "Nhà cung cấp"}</span>
                <input value={fPartner} onChange={(e) => setFPartner(e.target.value)} maxLength={160} className={inputCls} />
              </label>
              {formMode === "income" && (
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-600">Hạn trả công nợ</span>
                  <input type="date" value={fDueDate} onChange={(e) => setFDueDate(e.target.value)} className={inputCls} />
                </label>
              )}
              <label className="block text-sm sm:col-span-1">
                <span className="mb-1 block text-stone-600">Ghi chú</span>
                <input value={fNote} onChange={(e) => setFNote(e.target.value)} maxLength={500} className={inputCls} />
              </label>
            </div>

            {showNonCashHint && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Khoản chi từ 5.000.000 đ trở lên nên chuyển khoản để có chứng từ hợp lệ.
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={saving} className="rounded-lg bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
                {saving ? "Đang lưu..." : "Lưu"}
              </button>
              <button type="button" onClick={() => setFormMode(null)} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700 hover:bg-stone-50">
                Đóng
              </button>
            </div>
          </form>
        </Card>
      )}

      {summary && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-stone-200 bg-surface p-4">
              <p className="text-xs font-medium text-stone-500">Doanh thu ghi sổ trong kỳ</p>
              <p className="mt-1 text-2xl font-bold text-stone-900">{fmtVnd(summary.total_income_vnd, masked)}</p>
              <p className="mt-1 text-xs text-stone-500">
                {summary.entries_count} khoản
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-surface p-4">
              <p className="text-xs font-medium text-stone-500">Tổng chi sản xuất</p>
              <p className="mt-1 text-2xl font-bold text-stone-900">{fmtVnd(summary.total_expense_vnd, masked)}</p>
              {summary.non_cash_warning_count > 0 && (
                <p className="mt-1 text-xs text-amber-700">{summary.non_cash_warning_count} khoản chi tiền mặt lớn</p>
              )}
            </div>
            <div className="rounded-xl border border-stone-200 bg-surface p-4">
              <p className="text-xs font-medium text-stone-500">Lãi ròng tạm tính</p>
              <p className={`mt-1 text-2xl font-bold ${summary.net_profit_vnd >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                {fmtVnd(summary.net_profit_vnd, masked)}
              </p>
              <p className="mt-1 text-xs text-stone-500">Lãi {summary.profit_margin_pct}% doanh thu</p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-surface p-4">
              <p className="text-xs font-medium text-stone-500">Công nợ cần thu</p>
              <p className="mt-1 text-2xl font-bold text-brand-700">{fmtVnd(summary.outstanding_receivable_vnd, masked)}</p>
              <p className="mt-1 text-xs text-stone-500">
                {summary.overdue_receivable_count > 0 ? `${summary.overdue_receivable_count} khoản quá hạn` : "Chưa có khoản quá hạn"}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium text-stone-800">
                Doanh thu lũy kế năm: {fmtVnd(summary.annual_revenue_vnd, masked)} / {fmtVnd(summary.tax_threshold_vnd, masked)}
              </span>
              <span className="text-xs text-stone-500">{Math.round(summary.tax_threshold_ratio * 100)}%</span>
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

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["entries", "Giao dịch & Công nợ"],
              ["lots", "Lãi lỗ theo lô"],
              ["export", "Xuất sổ & Nộp OCOP"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                tab === k ? "bg-brand-600 text-white" : "bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Từ ngày" className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5" />
          <span className="text-stone-400">→</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Đến ngày" className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5" />
          {(from || to) && (
            <button type="button" onClick={() => { setFrom(""); setTo(""); }} className="text-brand-700 hover:underline">
              Xóa lọc ngày
            </button>
          )}
        </div>
      </div>

      {entries === null ? (
        <SkeletonList rows={4} />
      ) : tab === "entries" ? (
        <Card>
          <div className="mb-4 flex flex-wrap gap-2">
            {(
              [
                ["all", "Tất cả"],
                ["income", "Khoản thu"],
                ["expense", "Khoản chi"],
                ["receivable", "Đang công nợ"],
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

          {!shownEntries.length ? (
            <EmptyState title="Chưa có khoản nào" hint="Bấm Ghi thu hoặc Ghi chi ở góc trên." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-stone-200 text-xs uppercase text-stone-500">
                  <tr>
                    <th className="py-2 pr-3">Ngày / Sổ</th>
                    <th className="py-2 pr-3">Lô / Nội dung</th>
                    <th className="py-2 pr-3">Kênh / Nhóm</th>
                    <th className="py-2 pr-3 text-right">Số tiền</th>
                    <th className="py-2 pr-3">Trạng thái</th>
                    <th className="py-2 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {shownEntries.map((e) => {
                    const owed = e.entry_type === "income" ? Math.max(0, e.amount_vnd - e.paid_amount_vnd) : 0;
                    const nonCashWarn = e.entry_type === "expense" && e.payment_method === "cash" && e.amount_vnd >= (profile?.thresholds.nonCashExpenseMinVnd ?? 5_000_000);
                    return (
                      <tr key={e.id} className="align-top">
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <div className="font-medium text-stone-900">{e.occurred_on}</div>
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-stone-500">
                            <span>{e.book_code}</span>
                            {e.source_kind && e.source_kind !== "manual" && (
                              <span className="rounded bg-brand-50 px-1.5 py-0.5 font-medium text-brand-700">
                                {sourceKindLabel(e.source_kind)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-stone-900">
                            {e.product_code ? (
                              <Link href={`/trace/${encodeURIComponent(e.product_code)}`} className="text-brand-700 hover:underline">
                                {e.product_code}
                              </Link>
                            ) : (
                              "Chung xưởng"
                            )}
                            {e.quantity > 0 ? ` · ${e.quantity} sp` : ""}
                            {e.defective_qty > 0 ? <span className="ml-1 text-xs text-red-700">hỏng {e.defective_qty}</span> : null}
                          </div>
                          <div className="text-xs text-stone-500">{[e.counterparty_name, e.note].filter(Boolean).join(" · ") || "—"}</div>
                        </td>
                        <td className="py-3 pr-3 text-xs text-stone-700">
                          <div>{e.entry_type === "income" ? channelLabel(profile, e.channel) : e.category_key}</div>
                          <div className="text-stone-500">{paymentLabel(profile, e.payment_method)}</div>
                        </td>
                        <td className={`py-3 pr-3 text-right font-semibold whitespace-nowrap ${e.entry_type === "income" ? "text-emerald-700" : "text-stone-900"}`}>
                          {e.entry_type === "income" ? "+" : "-"}
                          {fmtVnd(e.amount_vnd, masked)}
                        </td>
                        <td className="py-3 pr-3 text-xs">
                          {owed > 0 ? (
                            <span className="inline-block rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800">
                              Còn nợ {fmtVnd(owed, masked)}
                            </span>
                          ) : nonCashWarn ? (
                            <span className="inline-block rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800">
                              Tiền mặt lớn
                            </span>
                          ) : (
                            <span className="inline-block rounded-full bg-stone-100 px-2.5 py-0.5 text-stone-600">Đầy đủ</span>
                          )}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap text-xs">
                          <div className="inline-flex items-center gap-2">
                            {owed > 0 && (
                              <button type="button" onClick={() => void markFullyPaid(e)} className="font-medium text-brand-700 hover:underline">
                                Thu đủ
                              </button>
                            )}
                            <button type="button" onClick={() => void voidEntry(e)} className="text-stone-500 hover:text-red-700">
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
          )}
        </Card>
      ) : tab === "lots" && summary ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Dòng tiền theo lô sản phẩm">
            <p className="mb-3 text-xs text-stone-600">Số đã thu, đã chi của các bút toán thuộc kỳ được chọn.</p>
            {!summary.by_product.length ? (
              <EmptyState title="Chưa có bút toán gắn mã lô" hint="Gắn mã lô khi ghi sổ để xem dòng tiền tại đây." />
            ) : (
              <ul className="space-y-3">
                {summary.by_product.map((p) => {
                  const vb = p.kiln_verdict ? verdictBadge[p.kiln_verdict] : null;
                  return (
                    <li key={p.product_code} className="rounded-xl border border-stone-200 p-3.5 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link href={`/trace/${encodeURIComponent(p.product_code)}`} className="font-semibold text-brand-700 hover:underline">
                          {p.product_code}
                        </Link>
                        {vb && <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${vb.cls}`}>{vb.label}</span>}
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-stone-600">
                        <div>Đã thu: <strong className="text-stone-900">{fmtVnd(p.received_vnd, masked)}</strong></div>
                        <div>Đã chi: <strong className="text-stone-900">{fmtVnd(p.paid_vnd, masked)}</strong></div>
                        <div>
                          Dòng tiền ròng:{" "}
                          <strong className={p.net_cashflow_vnd >= 0 ? "text-emerald-700" : "text-red-700"}>
                            {fmtVnd(p.net_cashflow_vnd, masked)}
                          </strong>
                        </div>
                      </div>
                      {p.kiln_note && <p className="mt-1.5 text-xs text-stone-500">{p.kiln_note}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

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
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Xuất sổ">
            <p className="mb-4 text-sm text-stone-600">
              Tải sổ thu và sổ chi của riêng bạn.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void downloadBook("S1a-HKD", "csv")} className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50">
                Tải S1a-HKD (CSV)
              </button>
              <button type="button" onClick={() => void downloadBook("S1a-HKD", "pdf")} className="rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
                Tải S1a-HKD (PDF)
              </button>
              <button type="button" onClick={() => void downloadBook("S3-HKD", "csv")} className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50">
                Tải S3-HKD (CSV)
              </button>
              <button type="button" onClick={() => void downloadBook("S3-HKD", "pdf")} className="rounded-lg border border-brand-600 bg-white px-3.5 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50">
                Tải S3-HKD (PDF)
              </button>
            </div>
          </Card>

          <Card title="Đính kèm doanh thu vào hồ sơ OCOP">
            <p className="mb-4 text-sm text-stone-600">
              Tạo bản tổng hợp doanh thu và đính kèm vào hồ sơ OCOP đang soạn.
            </p>
            {!apps.length ? (
              <p className="text-sm text-stone-500">Bạn chưa có hồ sơ OCOP nào ở trạng thái nháp hoặc cần bổ sung.</p>
            ) : (
              <form onSubmit={attachToOcop} className="space-y-3">
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-600">Chọn hồ sơ OCOP của bạn</span>
                  <select value={attachCode} onChange={(e) => setAttachCode(e.target.value)} className={inputCls}>
                    {apps.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} · {a.product_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm text-stone-700">
                  <input type="checkbox" checked={hidePartners} onChange={(e) => setHidePartners(e.target.checked)} className="h-4 w-4 rounded border-stone-300 accent-brand-600" />
                  <span>Ẩn tên khách hàng/đại lý trong bản nộp</span>
                </label>
                <button type="submit" disabled={attaching} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
                  {attaching ? "Đang tạo & đính kèm..." : "Xuất & đính kèm vào hồ sơ OCOP"}
                </button>
              </form>
            )}
          </Card>
        </div>
      )}

      <TrendsPanel compact />
    </div>
  );
}
