// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Card from "./Card";
import { useAuth } from "./AuthProvider";
import ContactList from "./ContactList";
import { contactChannels } from "@/lib/contact";

type PersonaKey = "buyer" | "producer" | "admin";

type PrivacyMode = "local-only" | "local-llm" | "external-public-only";

interface PersonaMeta {
  persona: PersonaKey;
  personaLabel: string;
  roleLabel: string;
  subtitle: string;
  capabilities: string[];
  suggestions: string[];
  llmEnabled: boolean;
  privacyMode?: PrivacyMode;
}

interface Answer {
  persona?: PersonaKey;
  personaLabel?: string;
  roleLabel?: string;
  privacyMode?: PrivacyMode;
  matched: boolean;
  mode?: "llm-rag" | "live-data" | "bm25" | "bm25-fallback";
  model?: string;
  referral?: boolean;
  answer: string;
  highlights?: { label: string; value: string }[];
  actions?: { label: string; href: string }[];
  related?: { title: string; text: string }[];
  sources: { title: string; ref: string }[];
  suggestions?: string[];
}

interface Turn {
  id: number;
  question: string;
  reply: Answer;
}

const DEFAULT_PRODUCER: PersonaMeta = {
  persona: "producer",
  personaLabel: "Trợ lý Chủ thể sản xuất",
  roleLabel: "Chủ thể sản xuất",
  subtitle: "Theo dõi hồ sơ OCOP của riêng bạn, kiểm tra giấy tờ còn thiếu và trạng thái bằng chứng IoT lò nung.",
  capabilities: ["Kiểm tra giấy tờ thiếu trong hồ sơ", "Theo dõi mẻ nung & sản phẩm", "Tra cứu quy định OCOP"],
  suggestions: [
    "Hôm nay tôi cần làm gì cho hồ sơ và sản phẩm của mình?",
    "Hồ sơ của tôi hiện đang thiếu giấy tờ gì?",
    "Mẻ nung sản phẩm của tôi có đạt chuẩn không?",
    "Hồ sơ OCOP nhóm hàng thủ công mỹ nghệ cần giấy tờ gì?",
  ],
  llmEnabled: false,
};

const DEFAULT_ADMIN: PersonaMeta = {
  persona: "admin",
  personaLabel: "Trợ lý Quản trị & Điều hành",
  roleLabel: "Quản trị / Cán bộ",
  subtitle: "Tổng hợp phễu hồ sơ OCOP quá hạn, đề xuất cảnh báo chờ duyệt, chất lượng mẻ nung 90 ngày và kiểm toán theo quyền.",
  capabilities: ["Tổng quan điều hành theo phạm vi", "Hồ sơ sắp/quá hạn 15 ngày", "Đề xuất cảnh báo & kiểm toán"],
  suggestions: [
    "Tổng quan hệ thống hôm nay cần xử lý gì?",
    "Có hồ sơ nào sắp hoặc quá hạn sơ duyệt không?",
    "Hiện có bao nhiêu đề xuất cảnh báo chờ duyệt?",
    "Tình hình chất lượng các mẻ nung 90 ngày gần đây thế nào?",
  ],
  llmEnabled: false,
};

const MODE_BADGE: Record<NonNullable<Answer["mode"]>, { text: string; cls: string }> = {
  "live-data": { text: "Dữ liệu thật theo quyền", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  "llm-rag": { text: "AI LLM RAG", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  bm25: { text: "Trích từ quy định", cls: "bg-brand-50 text-brand-700 border-brand-200" },
  "bm25-fallback": { text: "Trích từ quy định (dự phòng)", cls: "bg-amber-50 text-amber-800 border-amber-200" },
};

const PRIVACY_BADGE: Record<PrivacyMode, string> = {
  "local-only": "Xử lý nội bộ 100% (không gửi ra ngoài)",
  "local-llm": "LLM cục bộ nội mạng (không rời máy chủ)",
  "external-public-only": "Bảo vệ nội bộ: chỉ gửi dữ liệu công khai · Không lưu",
};

/** Chỉ đường khi trợ lý không biết: hỏi đúng người theo việc của họ. */
function Referral() {
  const { user } = useAuth();
  const reviewer = Boolean(user.permissions["application.review"]);
  const targets = reviewer
    ? [
        { who: "Đơn vị đầu mối OCOP hoặc cơ quan có thẩm quyền", why: "Quy định, cách chấm điểm, kết quả chính thức và hiệu lực." },
        { who: "Quản trị viên hệ thống", why: "Tài khoản, quyền truy cập và lỗi của phần mềm." },
      ]
    : [
        { who: user.coop ? `Cán bộ hợp tác xã ${user.coop}` : "Cán bộ hợp tác xã của bạn", why: "Việc liên quan hồ sơ và sản phẩm của bạn." },
        { who: "Cơ quan có thẩm quyền về OCOP", why: "Quy định, điều kiện và kết quả chính thức." },
      ];
  return (
    <div className="mt-4 rounded-lg border border-brand-200 bg-brand-50 p-4">
      <p className="text-sm font-semibold text-stone-900">Bạn có thể hỏi trực tiếp</p>
      <ul className="mt-2 space-y-2">
        {targets.map((t) => (
          <li key={t.who} className="text-sm text-stone-700">
            <span className="font-medium text-stone-900">{t.who}</span>
            <span className="block text-xs text-stone-600">{t.why}</span>
          </li>
        ))}
      </ul>
      {contactChannels().length > 0 && (
        <div className="mt-3">
          <ContactList />
        </div>
      )}
      <Link href="/help#lien-he" className="mt-3 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
        Xem cách liên hệ
      </Link>
    </div>
  );
}

/** Hỏi đáp AI theo vai trò: Chủ thể sản xuất riêng, Quản trị & Cán bộ điều hành riêng (Zero-Trust). */
export default function AssistantPanel({ compact = false }: { compact?: boolean }) {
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
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState<string | null>(null);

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

  async function ask(question: string) {
    const text = question.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const history = [...turns]
        .slice(0, 3)
        .reverse()
        .map((t) => ({ question: t.question, answer: t.reply.answer }));
      const r = await apiFetch("/api/trace/assistant/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, history }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? `Hệ thống báo lỗi (mã ${r.status})`);
      const reply = body as Answer;
      setTurns((prev) => [{ id: Date.now(), question: text, reply }, ...prev].slice(0, compact ? 4 : 8));
      setQ("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    } finally {
      setBusy(false);
    }
  }

  const isAdminTheme = meta.persona === "admin";
  const bannerCls = isAdminTheme
    ? "border-slate-200 bg-slate-50"
    : "border-brand-200 bg-brand-50/70";
  const pillCls = isAdminTheme
    ? "bg-slate-800 text-white"
    : "bg-brand-700 text-white";

  return (
    <Card title={meta.personaLabel}>
      <div className={`mt-2 rounded-xl border p-4 ${bannerCls}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${pillCls}`}>{meta.roleLabel}</span>
            {user.coop && (
              <span className="rounded-full border border-stone-300 bg-white px-2.5 py-0.5 text-xs font-medium text-stone-700">
                HTX: {user.coop}
              </span>
            )}
          </div>
          <span className="rounded-full border border-stone-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
            {PRIVACY_BADGE[meta.privacyMode ?? (meta.llmEnabled ? "local-llm" : "local-only")]}
          </span>
        </div>
        <p className="mt-2 text-sm text-stone-700">{meta.subtitle}</p>
        {!compact && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {meta.capabilities.map((cap) => (
              <span key={cap} className="rounded-md bg-white/90 px-2 py-0.5 text-xs text-stone-600 ring-1 ring-stone-200">
                {cap}
              </span>
            ))}
          </div>
        )}
      </div>

      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
      >
        <label className="sr-only" htmlFor="assistant-q">
          Câu hỏi cho trợ lý
        </label>
        <input
          id="assistant-q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={300}
          placeholder={meta.suggestions[0] ?? "Nhập câu hỏi trong phạm vi công việc của bạn..."}
          className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
        />
        <button type="submit" disabled={busy || !q.trim()} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
          {busy ? "Đang tra…" : "Hỏi"}
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {meta.suggestions.map((ex) => (
            <button
              key={ex}
              type="button"
              disabled={busy}
              onClick={() => {
                setQ(ex);
                void ask(ex);
              }}
              className="rounded-full border border-stone-300 bg-white px-3 py-1 text-left text-xs text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              {ex}
            </button>
          ))}
        </div>
        {turns.length > 0 && (
          <button
            type="button"
            onClick={() => setTurns([])}
            className="text-xs font-medium text-stone-500 hover:text-stone-800"
          >
            Xóa lịch sử ({turns.length})
          </button>
        )}
      </div>

      {error && (
        <p className="mt-3 text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      {turns.length > 0 && (
        <div className="mt-4 space-y-3" role="status">
          {turns.map(({ id, question, reply }) => {
            const badge = reply.mode ? MODE_BADGE[reply.mode] : null;
            return (
              <div key={id} className="rounded-xl border border-stone-200 bg-stone-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-stone-600">Câu hỏi: {question}</p>
                  {reply.matched && badge && (
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                      {badge.text}
                      {reply.model ? ` (${reply.model})` : ""}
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

                {reply.actions && reply.actions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {reply.actions.map((a) => (
                      <Link
                        key={a.href + a.label}
                        href={a.href}
                        className="rounded-lg border border-brand-300 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                      >
                        {a.label} →
                      </Link>
                    ))}
                  </div>
                )}

                {reply.referral && <Referral />}

                {reply.sources.length > 0 && (
                  <p className="mt-3 text-xs text-stone-500">
                    Nguồn: {reply.sources.map((s) => `${s.title} (${s.ref})`).join("; ")}
                    {reply.privacyMode ? ` · ${PRIVACY_BADGE[reply.privacyMode]}` : ""}
                  </p>
                )}

                {reply.related && reply.related.length > 0 && (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer text-xs font-medium text-brand-700">Xem thêm quy định liên quan</summary>
                    {reply.related.map((r) => (
                      <div key={r.title} className="mt-2 rounded-lg bg-white p-2.5 ring-1 ring-stone-200">
                        <p className="text-xs font-semibold text-stone-700">{r.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-stone-700">{r.text}</p>
                      </div>
                    ))}
                  </details>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
