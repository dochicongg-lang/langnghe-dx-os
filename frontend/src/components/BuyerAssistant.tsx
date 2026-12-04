// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useState } from "react";

interface BuyerReply {
  matched: boolean;
  mode?: "llm-rag" | "live-data" | "bm25" | "bm25-fallback";
  privacyMode?: "local-only" | "local-llm" | "external-public-only";
  model?: string;
  answer: string;
  highlights?: { label: string; value: string }[];
  sources: { title: string; ref: string }[];
  suggestions?: string[];
}

const DEFAULT_SUGGESTIONS = [
  "Tóm tắt độ tin cậy sản phẩm này",
  "Sản phẩm này đã được chứng nhận OCOP chưa?",
  "Mẻ nung / nhuộm của sản phẩm có đạt chuẩn không?",
  "Hành trình sản phẩm có đủ công đoạn và GS1 không?",
];

/** Trợ lý công khai dành riêng cho Người mua tại trang quét QR (/verify/[code]): không cần đăng nhập, chỉ đọc dữ liệu công khai của mã sản phẩm. */
export default function BuyerAssistant({ productCode, productName }: { productCode: string; productName: string }) {
  const [open, setOpen] = useState(true);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState("");
  const [reply, setReply] = useState<BuyerReply | null>(null);
  const [history, setHistory] = useState<{ question: string; answer: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function ask(question: string) {
    const text = question.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    setAsked(text);
    try {
      const r = await fetch("/api/public/trace/assistant/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, productCode, history: history.slice(-3) }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.status === 429) throw new Error("Bạn hỏi hơi nhanh, vui lòng đợi vài giây rồi thử lại.");
      if (!r.ok) throw new Error(body.error ?? `Không tra cứu được lúc này (mã ${r.status}).`);
      const next = body as BuyerReply;
      setReply(next);
      setHistory((prev) => [...prev, { question: text, answer: next.answer }].slice(-3));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi kết nối tới trợ lý công khai");
    } finally {
      setBusy(false);
    }
  }

  const suggestions = reply?.suggestions?.length ? reply.suggestions : DEFAULT_SUGGESTIONS;

  return (
    <section aria-labelledby="buyer-ai-heading" className="rounded-2xl border border-brand-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Trợ lý AI Người mua (Công khai)</p>
          <h2 id="buyer-ai-heading" className="text-base font-semibold text-stone-900">
            Hỏi nhanh về nguồn gốc &amp; độ tin cậy của {productName}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-lg border border-stone-300 px-3 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
        >
          {open ? "Thu gọn" : "Mở trợ lý"}
        </button>
      </div>

      {open && (
        <div className="mt-3">
          <p className="text-xs text-stone-600">
            Chỉ tra cứu dữ liệu công khai của mã <span className="font-mono font-semibold text-stone-800">{productCode}</span> — không cần đăng nhập, không tự suy đoán ngoài hồ sơ.
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            {suggestions.map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={busy}
                onClick={() => {
                  setQ(ex);
                  void ask(ex);
                }}
                className="rounded-full border border-stone-300 bg-stone-50 px-3 py-1 text-left text-xs text-stone-700 hover:bg-brand-50 hover:text-brand-800 disabled:opacity-50"
              >
                {ex}
              </button>
            ))}
          </div>

          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(q);
            }}
          >
            <label className="sr-only" htmlFor="buyer-ai-input">
              Câu hỏi về sản phẩm
            </label>
            <input
              id="buyer-ai-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={300}
              placeholder="Ví dụ: sản phẩm này đạt chuẩn nung và chứng nhận OCOP chưa?"
              className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
            />
            <button
              type="submit"
              disabled={busy || !q.trim()}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy ? "Đang kiểm tra…" : "Hỏi"}
            </button>
          </form>

          {error && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              {error}
            </p>
          )}

          {reply && (
            <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-4" role="status">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-stone-500">Câu hỏi: {asked}</p>
                {reply.matched && (
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-medium text-brand-700">
                    {reply.mode === "llm-rag"
                      ? `AI tổng hợp (${reply.model ?? "RAG"})`
                      : reply.mode === "live-data"
                        ? "Đối chiếu hồ sơ công khai"
                        : "Từ quy chuẩn hệ thống"}
                  </span>
                )}
              </div>
              <p className={`mt-2 text-sm leading-relaxed ${reply.matched ? "text-stone-900" : "text-stone-600"}`}>{reply.answer}</p>

              {reply.highlights && reply.highlights.length > 0 && (
                <dl className="mt-3 grid gap-2 sm:grid-cols-3">
                  {reply.highlights.map((h) => (
                    <div key={h.label} className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                      <dt className="text-[11px] text-stone-500">{h.label}</dt>
                      <dd className="text-sm font-semibold text-stone-900">{h.value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              {reply.sources.length > 0 && (
                <p className="mt-3 text-xs text-stone-500">
                  Nguồn: {reply.sources.map((s) => `${s.title} (${s.ref})`).join("; ")}
                  {reply.privacyMode === "external-public-only" ? " · Chỉ dữ liệu công khai · Không lưu" : ""}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
