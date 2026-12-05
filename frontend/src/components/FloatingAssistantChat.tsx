// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "./AuthProvider";

type PersonaKey = "buyer" | "producer" | "admin";
type PrivacyMode = "local-only" | "local-llm" | "external-public-only";

interface PersonaMeta {
  persona: PersonaKey;
  personaLabel: string;
  roleLabel: string;
  suggestions: string[];
  llmEnabled: boolean;
  privacyMode?: PrivacyMode;
}

interface Answer {
  matched: boolean;
  mode?: "llm-rag" | "live-data" | "bm25" | "bm25-fallback";
  privacyMode?: PrivacyMode;
  model?: string;
  answer: string;
  highlights?: { label: string; value: string }[];
  actions?: { label: string; href: string }[];
  sources: { title: string; ref: string }[];
}

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  reply?: Answer;
  isError?: boolean;
}

const DEFAULT_PRODUCER: PersonaMeta = {
  persona: "producer",
  personaLabel: "Trợ lý xưởng nghề",
  roleLabel: "Chủ thể sản xuất",
  suggestions: [
    "Hôm nay tôi cần làm gì?",
    "Hồ sơ của tôi thiếu giấy tờ gì?",
    "Mẻ nung vừa rồi có đạt chuẩn không?",
  ],
  llmEnabled: false,
};

const DEFAULT_ADMIN: PersonaMeta = {
  persona: "admin",
  personaLabel: "Trợ lý điều hành",
  roleLabel: "Quản trị / Cán bộ",
  suggestions: [
    "Hôm nay có việc gì cần xử lý?",
    "Có hồ sơ nào sắp quá hạn không?",
    "Có cảnh báo nào cần duyệt không?",
  ],
  llmEnabled: false,
};

const PRIVACY_SHORT: Record<PrivacyMode, string> = {
  "local-only": "Dữ liệu nội bộ",
  "local-llm": "Xử lý nội bộ",
  "external-public-only": "Thông tin công khai",
};

/** Cửa sổ chat AI nổi nhỏ gọn theo đúng vai trò sau đăng nhập (Chủ thể sản xuất / Quản trị & Cán bộ). */
export default function FloatingAssistantChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { apiFetch, user } = useAuth();
  const isOfficerOrAdmin = Boolean(
    user.permissions["overview.read"] ||
      user.permissions["audit.read"] ||
      user.permissions["application.review"] ||
      user.permissions["application.decide"],
  );
  const [meta, setMeta] = useState<PersonaMeta>(() => (isOfficerOrAdmin ? DEFAULT_ADMIN : DEFAULT_PRODUCER));
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [history, setHistory] = useState<{ question: string; answer: string }[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);

  useEffect(() => {
    let active = true;
    apiFetch("/api/trace/assistant/meta")
      .then(async (r) => (r.ok ? ((await r.json()) as PersonaMeta) : null))
      .then((m) => {
        if (active && m && m.personaLabel) setMeta(m);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [apiFetch]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
      inputRef.current?.focus();
    }
  }, [open, messages.length, busy]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setMessages((prev) => [...prev, { id: ++nextId.current, role: "user", text }]);
    setQ("");
    setBusy(true);
    try {
      const r = await apiFetch("/api/trace/assistant/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, history: history.slice(-3) }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error ?? `Hệ thống báo lỗi (mã ${r.status})`);
      const reply = body as Answer;
      setMessages((prev) => [...prev, { id: ++nextId.current, role: "assistant", text: reply.answer, reply }]);
      setHistory((prev) => [...prev, { question: text, answer: reply.answer }].slice(-3));
    } catch (e) {
      const errText = e instanceof Error ? e.message : "Lỗi kết nối tới trợ lý";
      setMessages((prev) => [...prev, { id: ++nextId.current, role: "assistant", text: errText, isError: true }]);
    } finally {
      setBusy(false);
    }
  }

  const isAdminTheme = meta.persona === "admin";
  const headerCls = isAdminTheme ? "bg-slate-800" : "bg-brand-700";
  const subCls = isAdminTheme ? "text-slate-300" : "text-brand-100";
  const userBubbleCls = isAdminTheme ? "bg-slate-800 text-white" : "bg-brand-600 text-white";
  const privacyLabel = PRIVACY_SHORT[meta.privacyMode ?? (meta.llmEnabled ? "local-llm" : "local-only")];

  return (
    <section
      id="ai-assistant-widget"
      role="dialog"
      aria-label={meta.personaLabel}
      aria-hidden={!open}
      className={`${open ? "pop-in flex" : "hidden"} h-[min(32rem,calc(100vh-6.5rem))] w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl`}
    >
      <header className={`flex items-center justify-between gap-2 px-4 py-3 text-white ${headerCls}`}>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{meta.personaLabel}</p>
          <p className={`truncate text-[11px] ${subCls}`}>
            {meta.roleLabel}
            {user.coopName ? ` · ${user.coopName}` : user.coop ? ` · HTX ${user.coop}` : ""} · {privacyLabel}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Link
            href="/tro-ly"
            onClick={onClose}
            title="Mở trang trợ lý đầy đủ"
            aria-label="Mở trang trợ lý đầy đủ"
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
            </svg>
          </Link>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setHistory([]);
              }}
              title="Làm mới cuộc trò chuyện"
              aria-label="Làm mới cuộc trò chuyện"
              className="flex h-7 w-7 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
              </svg>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng trợ lý AI"
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto bg-stone-50/80 p-3">
        <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-800 shadow-xs">
          <p className="leading-relaxed">
            Chào <strong className="font-semibold text-stone-900">{user.name || meta.roleLabel}</strong>! Bạn cần tra cứu thông tin sản phẩm, tiến độ hồ sơ OCOP hay quy định nào, cứ hỏi tôi nhé.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {meta.suggestions.slice(0, 4).map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy}
                onClick={() => void ask(s)}
                className="rounded-full border border-stone-300 bg-stone-50 px-2.5 py-1 text-left text-[11px] font-medium text-stone-700 hover:bg-brand-50 hover:text-brand-800 disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <div className={`max-w-[85%] rounded-2xl rounded-br-sm px-3.5 py-2 text-sm leading-relaxed shadow-xs ${userBubbleCls}`}>
                {m.text}
              </div>
            </div>
          ) : (
            <div key={m.id} className="flex justify-start">
              <div
                className={`max-w-[92%] rounded-2xl rounded-bl-sm border px-3.5 py-2.5 text-sm leading-relaxed shadow-xs ${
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

                {m.reply?.actions && m.reply.actions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.reply.actions.map((a) => (
                      <Link
                        key={a.href + a.label}
                        href={a.href}
                        onClick={onClose}
                        className="rounded-lg border border-brand-200 bg-brand-50/70 px-2.5 py-1 text-[11px] font-semibold text-brand-800 hover:bg-brand-100"
                      >
                        {a.label} →
                      </Link>
                    ))}
                  </div>
                )}

                {m.reply && m.reply.sources.length > 0 && (
                  <p className="mt-2 border-t border-stone-100 pt-1.5 text-[10px] text-stone-500">
                    {m.reply.mode === "llm-rag"
                      ? `AI (${m.reply.model ?? "LLM"})`
                      : m.reply.mode === "live-data"
                        ? "Nguồn"
                        : "Quy định"}
                    {" · "}
                    {m.reply.sources[0]?.title}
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
        <label className="sr-only" htmlFor="floating-ai-input">
          Câu hỏi cho trợ lý
        </label>
        <input
          ref={inputRef}
          id="floating-ai-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={300}
          placeholder="Hỏi bất kỳ điều gì trong phạm vi của bạn…"
          className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm text-stone-900 outline-none focus:border-brand-500 focus:bg-white focus:ring-1 focus:ring-brand-500"
        />
        <button
          type="submit"
          disabled={busy || !q.trim()}
          className="flex h-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 px-3.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
        >
          Gửi
        </button>
      </form>
    </section>
  );
}
