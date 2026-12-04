// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import { useEffect, useRef, useState } from "react";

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

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  reply?: BuyerReply;
  isError?: boolean;
}

const QUICK_SUGGESTIONS = [
  "Tóm tắt độ tin cậy",
  "Giá bán & nơi mua?",
  "Có chứng nhận OCOP chưa?",
  "Mẻ nung có đạt chuẩn?",
];

/** Cửa sổ chat nổi nhỏ gọn góc dưới phải cho Người mua (/verify/[code]): đóng mặc định, không làm ảnh hưởng bố cục trang. */
export default function BuyerAssistant({ productCode, productName }: { productCode: string; productName: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [history, setHistory] = useState<{ question: string; answer: string }[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
      inputRef.current?.focus();
    }
  }, [open, messages.length, busy]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    const userMsg: ChatMessage = { id: ++nextId.current, role: "user", text };
    setMessages((prev) => [...prev, userMsg]);
    setQ("");
    setBusy(true);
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
      setMessages((prev) => [...prev, { id: ++nextId.current, role: "assistant", text: next.answer, reply: next }]);
      setHistory((prev) => [...prev, { question: text, answer: next.answer }].slice(-3));
    } catch (e) {
      const errText = e instanceof Error ? e.message : "Lỗi kết nối tới trợ lý công khai";
      setMessages((prev) => [...prev, { id: ++nextId.current, role: "assistant", text: errText, isError: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={boxRef} className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-3">
      {open && (
        <section
          id="buyer-ai-chat"
          role="dialog"
          aria-label="Trợ lý AI Người mua"
          className="flex h-[min(32rem,calc(100vh-6rem))] w-[min(23.5rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
        >
          <header className="flex items-center justify-between gap-2 bg-brand-700 px-4 py-3 text-white">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">Trợ lý AI Người mua</p>
              <p className="truncate text-[11px] text-brand-100">
                <span className="font-mono">{productCode}</span> · Công khai · Không suy đoán
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setHistory([]);
                  }}
                  title="Làm mới cuộc trò chuyện"
                  aria-label="Làm mới cuộc trò chuyện"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-brand-100 hover:bg-white/15 hover:text-white"
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Đóng trợ lý AI"
                className="flex h-7 w-7 items-center justify-center rounded-full text-brand-100 hover:bg-white/15 hover:text-white"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto bg-stone-50/80 p-3">
            <div className="max-w-[90%] rounded-2xl rounded-bl-sm border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-800 shadow-xs">
              <p className="leading-relaxed">
                Chào bạn! Tôi có thể giải đáp nhanh về nguồn gốc, chất liệu, số liệu cảm biến và chứng nhận OCOP của{" "}
                <strong className="font-semibold text-stone-900">{productName}</strong>.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {QUICK_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={busy}
                    onClick={() => void ask(s)}
                    className="rounded-full border border-brand-200 bg-brand-50/70 px-2.5 py-1 text-left text-[11px] font-medium text-brand-800 hover:bg-brand-100 disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-brand-600 px-3.5 py-2 text-sm leading-relaxed text-white shadow-xs">
                    {m.text}
                  </div>
                </div>
              ) : (
                <div key={m.id} className="flex justify-start">
                  <div
                    className={`max-w-[90%] rounded-2xl rounded-bl-sm border px-3.5 py-2.5 text-sm leading-relaxed shadow-xs ${
                      m.isError
                        ? "border-red-200 bg-red-50 text-red-700"
                        : "border-stone-200 bg-white text-stone-800"
                    }`}
                  >
                    <p className="whitespace-pre-line">{m.text}</p>

                    {m.reply?.highlights && m.reply.highlights.length > 0 && (
                      <dl className="mt-2.5 grid grid-cols-2 gap-1.5">
                        {m.reply.highlights.map((h) => (
                          <div key={h.label} className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5">
                            <dt className="text-[10px] text-stone-500">{h.label}</dt>
                            <dd className="truncate text-xs font-semibold text-stone-900">{h.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}

                    {m.reply && m.reply.sources.length > 0 && (
                      <p className="mt-2 border-t border-stone-100 pt-1.5 text-[10px] text-stone-500">
                        {m.reply.mode === "llm-rag"
                          ? `AI (${m.reply.model ?? "LLM"})`
                          : m.reply.mode === "live-data"
                            ? "Đối chiếu hồ sơ"
                            : "Quy chuẩn"}
                        {" · "}
                        {m.reply.sources.map((s) => s.title).join(", ")}
                        {m.reply.privacyMode === "external-public-only" ? " · Chỉ dữ liệu công khai" : ""}
                      </p>
                    )}
                  </div>
                </div>
              ),
            )}

            {busy && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-sm border border-stone-200 bg-white px-3.5 py-2 text-xs text-stone-500 shadow-xs">
                  Đang trả lời…
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="flex items-center gap-2 border-t border-stone-200 bg-white p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(q);
            }}
          >
            <label className="sr-only" htmlFor="buyer-ai-input">
              Câu hỏi về sản phẩm
            </label>
            <input
              ref={inputRef}
              id="buyer-ai-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={300}
              placeholder="Hỏi giá, chất liệu, OCOP, cảm biến…"
              className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm text-stone-900 outline-none focus:border-brand-500 focus:bg-white focus:ring-1 focus:ring-brand-500"
            />
            <button
              type="submit"
              disabled={busy || !q.trim()}
              aria-label="Gửi câu hỏi"
              className="flex h-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 px-3.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              Gửi
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="buyer-ai-chat"
        className={`flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold shadow-lg transition-colors ${
          open ? "bg-stone-800 text-white" : "bg-brand-600 text-white hover:bg-brand-700"
        }`}
      >
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
        </svg>
        {open ? "Đóng" : "Hỏi AI"}
      </button>
    </div>
  );
}
