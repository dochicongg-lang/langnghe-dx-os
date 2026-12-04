// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { create as createQr } from "qrcode";
import { useMemo, useState } from "react";
import { useAuth } from "./AuthProvider";
import Card from "./Card";
import QrScannerButton from "./QrScannerButton";
import {
  fmtVnd,
  type BankInfo,
  type ImportPreviewResult,
  type ImportPreviewRow,
  type LedgerProfile,
  type VietQrResult,
} from "@/lib/ledger";
import type { Sector } from "@/lib/sectors";
import type { ProductSummary } from "@/lib/trace";

const inputCls =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500";

function buildQrSvgPath(text: string) {
  const { modules } = createQr(text, { errorCorrectionLevel: "M" });
  const n = modules.size;
  const quiet = 4;
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules.get(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
  }
  return { size: n + quiet * 2, d };
}

export default function AutoLedgerTools({
  profile,
  profileKey,
  sectors,
  banks,
  products,
  onCommitted,
}: {
  profile: LedgerProfile | null;
  profileKey: string;
  sectors: Sector[];
  banks: BankInfo[];
  products: ProductSummary[];
  onCommitted: (msg: string) => Promise<void>;
}) {
  const { apiFetch } = useAuth();
  const [toolTab, setToolTab] = useState<"import" | "vietqr" | "dispatch">("import");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // ---- Cách 4: Nhập chứng từ XML / QR HĐĐT / Sao kê CSV ----
  const [, setImportMode] = useState<"einvoice_xml" | "bank_csv" | "einvoice_qr">("einvoice_xml");
  const [importSector, setImportSector] = useState(() => sectors[0]?.key ?? "gom");
  const [qrInput, setQrInput] = useState("");
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // ---- Cách 2: VietQR tại xưởng ----
  const [bankBin, setBankBin] = useState(() => (typeof window !== "undefined" ? localStorage.getItem("dxos_bank_bin") || "970436" : "970436"));
  const [accountNo, setAccountNo] = useState(() => (typeof window !== "undefined" ? localStorage.getItem("dxos_bank_acc") || "" : ""));
  const [vqrProduct, setVqrProduct] = useState("");
  const [vqrAmount, setVqrAmount] = useState("");
  const [vqrNote, setVqrNote] = useState("");
  const [vqrResult, setVqrResult] = useState<VietQrResult | null>(null);

  // ---- Cách 5: Quét / Chọn QR lô hàng giao đại lý ----
  const [dProduct, setDProduct] = useState(() => products[0]?.code ?? "");
  const [dQty, setDQty] = useState("10");
  const [dAmount, setDAmount] = useState("");
  const [dPaid, setDPaid] = useState("");
  const [dPartner, setDPartner] = useState("");
  const [dDue, setDDue] = useState("");
  const [dLocation, setDLocation] = useState("Xuất xưởng giao đại lý");

  function extractProductCodeFromQr(raw: string): string {
    const t = raw.trim();
    const verifyHit = /\/verify\/([A-Za-z0-9-]+)/i.exec(t);
    if (verifyHit) return verifyHit[1];
    const gs1Hit = /\/10\/([A-Za-z0-9-]+)/i.exec(t);
    if (gs1Hit) return gs1Hit[1];
    return t;
  }

  const activeSector = sectors.find((s) => s.key === importSector) ?? sectors[0];

  async function runPreview(mode: "einvoice_xml" | "bank_csv" | "einvoice_qr", opts: { content?: string; sample?: boolean }) {
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch("/api/trace/ledger/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          profile: profileKey,
          sector: importSector || sectors[0]?.key || "gom",
          content: opts.content ?? "",
          sample: opts.sample === true,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Lỗi đọc chứng từ (${res.status})`);
      const prev = j as ImportPreviewResult;
      setPreview(prev);
      setSelectedIds(new Set(prev.rows.filter((r) => !r.duplicate).map((r) => r.preview_id)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Không phân tích được chứng từ");
    } finally {
      setBusy(false);
    }
  }

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const isXml = file.name.toLowerCase().endsWith(".xml") || text.trimStart().startsWith("<");
    const mode = isXml ? "einvoice_xml" : "bank_csv";
    setImportMode(mode);
    await runPreview(mode, { content: text });
    e.target.value = "";
  }

  function updatePreviewRow(id: string, patch: Partial<ImportPreviewRow>) {
    if (!preview) return;
    setPreview({
      ...preview,
      rows: preview.rows.map((r) => (r.preview_id === id ? { ...r, ...patch } : r)),
    });
  }

  function toggleRow(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  }

  async function commitImport() {
    if (!preview) return;
    const picked = preview.rows.filter((r) => selectedIds.has(r.preview_id));
    if (!picked.length) {
      setErr("Hãy chọn ít nhất 1 dòng chưa trùng để ghi sổ.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch("/api/trace/ledger/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_kind: preview.source_kind, profile: profileKey, rows: picked }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Lỗi ghi sổ (${res.status})`);
      setPreview(null);
      setQrInput("");
      await onCommitted(`Đã nhập tự động ${j.inserted} bút toán mới, tự gạch nợ ${j.settled} khoản công nợ (bỏ qua ${j.skipped} dòng trùng).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Không lưu được dữ liệu nhập");
    } finally {
      setBusy(false);
    }
  }

  async function generateVietQr(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem("dxos_bank_bin", bankBin);
        localStorage.setItem("dxos_bank_acc", accountNo);
      }
      const res = await apiFetch("/api/trace/ledger/vietqr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bank_bin: bankBin,
          account_no: accountNo,
          amount_vnd: Number(vqrAmount) || 0,
          product_code: vqrProduct || undefined,
          note: vqrNote,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Lỗi tạo VietQR (${res.status})`);
      setVqrResult(j as VietQrResult);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Không tạo được VietQR");
    } finally {
      setBusy(false);
    }
  }

  async function recordVietQrPaid() {
    if (!vqrResult || vqrResult.amount_vnd <= 0) {
      setErr("Nhập số tiền bán trước khi ghi sổ nhanh.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch("/api/trace/ledger/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entry_type: "income",
          profile: profileKey,
          product_code: vqrProduct || undefined,
          channel: "tai-xuong",
          amount_vnd: vqrResult.amount_vnd,
          paid_amount_vnd: vqrResult.amount_vnd,
          payment_method: "bank_transfer",
          note: `VietQR tại xưởng (${vqrResult.reconcile_code})${vqrNote ? ` · ${vqrNote}` : ""}`,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Không ghi được sổ");
      setVqrResult(null);
      setVqrAmount("");
      setVqrNote("");
      await onCommitted("Đã ghi nhận khoản thu VietQR tại xưởng vào Sổ doanh thu S1a-HKD.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Lỗi ghi sổ VietQR");
    } finally {
      setBusy(false);
    }
  }

  async function submitDispatch(e: React.FormEvent) {
    e.preventDefault();
    const targetCode = dProduct || products[0]?.code;
    if (!targetCode) {
      setErr("Chưa có mã lô sản phẩm để xuất hàng.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch("/api/trace/ledger/dispatch-sale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile: profileKey,
          product_code: targetCode,
          quantity: Number(dQty) || 0,
          amount_vnd: Number(dAmount) || 0,
          paid_amount_vnd: dPaid.trim() !== "" ? Number(dPaid) : Number(dAmount) || 0,
          counterparty_name: dPartner,
          due_date: dDue || undefined,
          location: dLocation,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Lỗi xuất hàng (${res.status})`);
      setDAmount("");
      setDPaid("");
      setDPartner("");
      setDDue("");
      await onCommitted(`Đã ghi công đoạn phân phối cho lô ${targetCode} và tạo sổ thu kèm mã đối soát ${j.reconcile_code}.`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Không thực hiện được xuất hàng");
    } finally {
      setBusy(false);
    }
  }

  function downloadSampleFile(kind: "xml" | "csv") {
    const today = new Date().toISOString().slice(0, 10);
    const d1 = new Date(Date.now() - 86_400_000).toLocaleDateString("en-GB");
    const d2 = new Date().toLocaleDateString("en-GB");
    const content =
      kind === "xml"
        ? `<?xml version="1.0" encoding="UTF-8"?>\n<HDon><DLHDon Id="DLHDon"><TTChung><KHMSHDon>1</KHMSHDon><KHHDon>C26TBT</KHHDon><SHDon>00001842</SHDon><NLap>${today}</NLap><HTTToan>Chuyển khoản</HTTToan></TTChung><NDHDon><NBan><Ten>Công ty Khí đốt Bát Tràng</Ten><MST>0108889991</MST></NBan><DSHHDVu><HHDVu><THHDVu>Khí gas công nghiệp nung lò gốm</THHDVu><SLuong>5</SLuong><ThTien>5750000</ThTien></HHDVu></DSHHDVu><TToan><TgTTTBSo>6210000</TgTTTBSo></TToan></NDHDon></DLHDon><MCCQT>0026C26TBT00001842</MCCQT></HDon>`
        : `SAO KE TAI KHOAN & SAN TMDT\nNgay giao dich,Ghi co,Ghi no,Phi san,Noi dung giao dich\n${d1},"3.500.000",0,0,"Khach quet VietQR DXOS-GOM-BT-2026 mua binh gom"\n${d2},"1.850.000",0,"148.000","Shopee Pay doi soat don hang gom trang tri"\n${d2},0,"950.000",0,"Thanh toan cuoc van chuyen dong goi thung carton"\n`;
    const blob = new Blob([content], { type: kind === "xml" ? "application/xml" : "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = kind === "xml" ? "mau-hoa-don-qd1450.xml" : "mau-sao-ke-san-tmdt.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const vqrSvg = useMemo(() => (vqrResult?.payload ? buildQrSvgPath(vqrResult.payload) : null), [vqrResult]);

  return (
    <Card title="Ghi sổ không cần gõ tay">
      <div className="mb-4 flex flex-wrap gap-2">
        {(
          [
            ["import", "Nạp hóa đơn & sao kê"],
            ["vietqr", "Tạo mã thu tiền"],
            ["dispatch", "Giao hàng đại lý"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setToolTab(k);
              setErr(null);
            }}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              toolTab === k ? "bg-brand-600 text-white" : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {err && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}

      {toolTab === "import" && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-stone-600">Ngành xưởng</span>
              <select value={importSector} onChange={(e) => setImportSector(e.target.value)} className={inputCls}>
                {sectors.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-stone-600">Chọn tệp hóa đơn hoặc sao kê</span>
              <input
                type="file"
                accept=".xml,.csv,.txt"
                onChange={(e) => void onPickFile(e)}
                className="block w-full rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3 py-1.5 text-xs text-stone-700"
              />
            </label>

            <div className="flex flex-col justify-end gap-1.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setImportMode("einvoice_xml");
                    void runPreview("einvoice_xml", { sample: true });
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  Thử mẫu hóa đơn
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setImportMode("bank_csv");
                    void runPreview("bank_csv", { sample: true });
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  Thử mẫu sao kê
                </button>
                <button
                  type="button"
                  onClick={() => downloadSampleFile("xml")}
                  className="rounded-lg px-2 py-1.5 text-[11px] text-brand-700 hover:underline"
                >
                  Tải hóa đơn mẫu
                </button>
                <button
                  type="button"
                  onClick={() => downloadSampleFile("csv")}
                  className="rounded-lg px-2 py-1.5 text-[11px] text-brand-700 hover:underline"
                >
                  Tải sao kê mẫu
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Hoặc dán mã QR trên hóa đơn"
              className="min-w-[240px] flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900"
            />
            <QrScannerButton
              label="Quét QR hóa đơn"
              onScan={(raw) => {
                setQrInput(raw);
                setImportMode("einvoice_qr");
                void runPreview("einvoice_qr", { content: raw });
              }}
            />
            <button
              type="button"
              disabled={busy || !qrInput.trim()}
              onClick={() => {
                setImportMode("einvoice_qr");
                void runPreview("einvoice_qr", { content: qrInput });
              }}
              className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
            >
              Đọc mã QR
            </button>
          </div>

          {preview && (
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-stone-800">
                  Xem trước {preview.rows.length} dòng — kiểm tra trước khi lưu
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void commitImport()}
                    className="rounded-lg bg-brand-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                  >
                    Xác nhận ghi {selectedIds.size} dòng vào sổ
                  </button>
                  <button type="button" onClick={() => setPreview(null)} className="text-xs text-stone-500 hover:underline">
                    Bỏ qua
                  </button>
                </div>
              </div>

              {preview.warnings.map((w, idx) => (
                <p key={idx} className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                  {w}
                </p>
              ))}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-stone-200 text-stone-500">
                    <tr>
                      <th className="py-2 pr-2">Chọn</th>
                      <th className="py-2 pr-2">Ngày / Loại</th>
                      <th className="py-2 pr-2">Nội dung & Phân loại</th>
                      <th className="py-2 pr-2">Nhóm / Kênh</th>
                      <th className="py-2 pr-2 text-right">Số tiền</th>
                      <th className="py-2">Trạng thái đối soát</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 bg-white">
                    {preview.rows.map((r) => (
                      <tr key={r.preview_id} className={r.duplicate ? "opacity-55" : ""}>
                        <td className="py-2.5 pl-2 pr-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(r.preview_id)}
                            disabled={r.duplicate}
                            onChange={() => toggleRow(r.preview_id)}
                            className="h-4 w-4 accent-brand-600"
                          />
                        </td>
                        <td className="py-2.5 pr-2 whitespace-nowrap">
                          <div className="font-medium text-stone-900">{r.occurred_on}</div>
                          <div className="text-stone-500">{r.entry_type === "income" ? "Thu" : "Chi"}</div>
                        </td>
                        <td className="py-2.5 pr-2">
                          <div className="font-medium text-stone-900">{r.counterparty_name || r.note}</div>
                        </td>
                        <td className="py-2.5 pr-2">
                          {r.action === "settle_receivable" ? (
                            <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                              {r.matched_receivable_label}
                            </span>
                          ) : r.entry_type === "expense" ? (
                            <select
                              value={r.category_key}
                              onChange={(e) => updatePreviewRow(r.preview_id, { category_key: e.target.value })}
                              className="rounded border border-stone-300 bg-white px-2 py-1 text-xs"
                            >
                              {(activeSector?.costCategories ?? []).map((c) => (
                                <option key={c.key} value={c.key}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <select
                              value={r.channel ?? "tai-xuong"}
                              onChange={(e) => updatePreviewRow(r.preview_id, { channel: e.target.value })}
                              className="rounded border border-stone-300 bg-white px-2 py-1 text-xs"
                            >
                              {(profile?.channels ?? []).map((c) => (
                                <option key={c.key} value={c.key}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className={`py-2.5 pr-2 text-right font-semibold whitespace-nowrap ${r.entry_type === "income" ? "text-emerald-700" : "text-stone-900"}`}>
                          {fmtVnd(r.amount_vnd)}
                        </td>
                        <td className="py-2.5 pr-2">
                          {r.duplicate ? (
                            <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] text-stone-700">Đã có trong sổ</span>
                          ) : r.action === "settle_receivable" ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">Tự gạch nợ</span>
                          ) : r.non_cash_warning ? (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">Tiền mặt lớn</span>
                          ) : r.invoice_meta?.tax_authority_coded ? (
                            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800">Hóa đơn có mã thuế</span>
                          ) : (
                            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-700">Sẵn sàng ghi</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {toolTab === "vietqr" && (
        <div className="grid gap-5 md:grid-cols-[1.2fr_1fr]">
          <form onSubmit={generateVietQr} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="mb-1 block text-stone-600">Ngân hàng nhận tiền</span>
                <select value={bankBin} onChange={(e) => setBankBin(e.target.value)} className={inputCls}>
                  {banks.map((b) => (
                    <option key={b.bin} value={b.bin}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs">
                <span className="mb-1 block text-stone-600">Số tài khoản *</span>
                <input value={accountNo} onChange={(e) => setAccountNo(e.target.value)} required className={inputCls} />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs">
                <span className="mb-1 block text-stone-600">Gắn lô</span>
                <select value={vqrProduct} onChange={(e) => setVqrProduct(e.target.value)} className={inputCls}>
                  <option value="">-- Tác phẩm lẻ --</option>
                  {products.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs">
                <span className="mb-1 block text-stone-600">Giá tác phẩm (đ) *</span>
                <input type="number" min={1000} value={vqrAmount} onChange={(e) => setVqrAmount(e.target.value)} required className={inputCls} />
              </label>
              <label className="block text-xs">
                <span className="mb-1 block text-stone-600">Ghi chú ngắn</span>
                <input value={vqrNote} onChange={(e) => setVqrNote(e.target.value)} maxLength={30} className={inputCls} />
              </label>
            </div>
            <button type="submit" disabled={busy} className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
              Tạo mã thu tiền
            </button>
          </form>

          <div className="flex flex-col items-center justify-center rounded-xl border border-stone-200 bg-stone-50 p-4 text-center">
            {vqrResult && vqrSvg ? (
              <div className="space-y-2.5">
                <svg viewBox={`0 0 ${vqrSvg.size} ${vqrSvg.size}`} className="mx-auto h-40 w-40 rounded-lg border border-stone-200 bg-white" shapeRendering="crispEdges">
                  <rect width="100%" height="100%" fill="#fff" />
                  <path d={vqrSvg.d} fill="#000" />
                </svg>
                <div className="text-xs">
                  <p className="font-bold text-stone-900">{fmtVnd(vqrResult.amount_vnd)}</p>
                  <p className="text-stone-600">Nội dung CK: <code className="font-mono font-semibold text-brand-700">{vqrResult.add_info}</code></p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void recordVietQrPaid()}
                  className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  Khách đã chuyển khoản
                </button>
              </div>
            ) : (
              <p className="text-xs text-stone-500">Mã thu tiền sẽ hiện ở đây để khách quét.</p>
            )}
          </div>
        </div>
      )}

      {toolTab === "dispatch" && (
        <form onSubmit={submitDispatch} className="space-y-3">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <QrScannerButton
              label="Quét tem QR lô hàng"
              onScan={(raw) => {
                const code = extractProductCodeFromQr(raw);
                const hit = products.find((p) => p.code.toLowerCase() === code.toLowerCase());
                if (hit) {
                  setDProduct(hit.code);
                  setErr(null);
                } else {
                  setErr(`Không tìm thấy mã lô "${code}" trong danh sách sản phẩm của bạn.`);
                }
              }}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs">
              <span className="mb-1 block text-stone-600">Mã lô hàng *</span>
              <select value={dProduct || products[0]?.code || ""} onChange={(e) => setDProduct(e.target.value)} className={inputCls}>
                {products.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} · {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-stone-600">Số lượng giao</span>
              <input type="number" min={1} value={dQty} onChange={(e) => setDQty(e.target.value)} className={inputCls} />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-stone-600">Giá trị thỏa thuận (đ) *</span>
              <input type="number" min={1000} value={dAmount} onChange={(e) => setDAmount(e.target.value)} required className={inputCls} />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-stone-600">Đại lý đã trả trước (đ)</span>
              <input type="number" min={0} value={dPaid} onChange={(e) => setDPaid(e.target.value)} placeholder="Để trống nếu trả đủ" className={inputCls} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs">
              <span className="mb-1 block text-stone-600">Tên đại lý / Khách sỉ</span>
              <input value={dPartner} onChange={(e) => setDPartner(e.target.value)} className={inputCls} />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-stone-600">Hạn thanh toán phần còn lại</span>
              <input type="date" value={dDue} onChange={(e) => setDDue(e.target.value)} className={inputCls} />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-stone-600">Địa điểm xuất giao</span>
              <input value={dLocation} onChange={(e) => setDLocation(e.target.value)} className={inputCls} />
            </label>
          </div>
          <button type="submit" disabled={busy || !products.length} className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
            Xuất giao đại lý & Ghi sổ
          </button>
        </form>
      )}
    </Card>
  );
}
