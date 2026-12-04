// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Trợ lý hỏi đáp Hybrid Zero-Trust RAG theo 3 nhân vật (Người mua công khai / Chủ thể sản xuất / Quản trị & Cán bộ):
 *   1. Chỉ truy xuất tri thức và dữ liệu thật nằm trong ĐÚNG phạm vi quyền của nhân vật đó.
 *   2. Hiểu câu hỏi tự soạn tiếng Việt (từ đồng nghĩa, viết tắt thông dụng, ngữ cảnh hội thoại nhiều lượt).
 *   3. Bảo vệ rò rỉ dữ liệu nghiệp vụ (Zero-Leakage): endpoint ngoài mạng nội bộ bị CHẶN TUYỆT ĐỐI không nhận
 *      dữ liệu nội bộ của Chủ thể sản xuất / Quản trị; chỉ gọi được cho dữ liệu công khai sau khi khử PII + đặt `store: false`.
 */
const fs = require("node:fs");

const AUDIENCES = ["buyer", "producer", "admin"];
const STOP = new Set(
  "la va cua cho co cac mot nhung duoc bao nhieu gi the nao toi ban phai khi nhu o tai de hay thi se da dang voi trong ra vao lam hoi xin vui long ma neu thay nay".split(" "),
);

// Lưu ý: "cán" (cán bộ) và "cần" đều thành "can" khi bỏ dấu nên "can" KHÔNG nằm trong danh sách từ bị loại.
const ROLE_NAMES = {
  admin: "Quản trị",
  producer: "Chủ thể sản xuất",
  "coop-officer": "Cán bộ HTX",
  "ocop-officer": "Cán bộ đầu mối OCOP",
  readonly: "Chỉ xem",
  "iot-writer": "Thiết bị IoT",
};

const PERM_LABELS = {
  "overview.read": "xem tổng quan điều hành",
  "product.read": "xem sản phẩm",
  "product.create": "tạo sản phẩm",
  "product.update": "cập nhật sản phẩm",
  "application.read": "xem hồ sơ OCOP",
  "application.create": "lập hồ sơ OCOP",
  "application.update": "sửa/nộp hồ sơ OCOP",
  "application.review": "sơ duyệt & duyệt đề xuất cảnh báo",
  "application.decide": "ghi kết quả OCOP chính thức",
  "member.invite": "mời thành viên",
  "member.lock": "khóa/mở thành viên",
  "archive.manage": "quản lý lưu trữ/Lakehouse",
  "audit.read": "xem & kiểm tra nhật ký kiểm toán",
};

const STATE_LABELS = {
  draft: "Nháp",
  in_review: "Chờ HTX sơ duyệt",
  needs_revision: "Cần bổ sung",
  awaiting_result: "Chờ kết quả OCOP",
  rejected: "HTX không đạt",
  recognized: "Đã công nhận OCOP",
  not_recognized: "Không đạt OCOP",
};

const VERDICT_LABELS = {
  ok: "Đạt chuẩn",
  warn: "Cần xem lại",
  alert: "Cảnh báo",
  insufficient: "Chưa đủ dữ liệu",
};

const OUT_OF_DOMAIN_RE = /\b(gia vang|thoi tiet|xo so|bong da|chung khoan|nau pho|xem boi|ty so)\b/;
const FOLLOWUP_START_RE = /^(cu the|chi tiet|the con|con |vay |lam sao|vi sao|tai sao|sua the nao|them |noi ro|giai thich)/;
const STANDALONE_INTENT_RE = /(bao nhieu tien|gia ban|gia bao nhieu|gia ca|mua o dau|dat mua|lien he|ship|chat lieu|kich thuoc|cao bao nhieu|dat set|bao quan|xin chao|hello|ocop|sao|nung|nhuom|nhiet|cam bien|cong doan|nguon goc|nghe nhan|ho so|giay to|kiem toan|audit|qua han|tre han|de xuat|canh bao)/;
const isGreeting = (f) => /^(xin\s+)?chao\b|^(hi|hello|hey)\b|ban la ai|ban giup duoc gi|giup duoc gi|co the hoi gi/.test(String(f ?? "").trim());

/** Bỏ dấu tiếng Việt và đưa về chữ thường để so khớp không phụ thuộc cách gõ. */
const fold = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
const tokens = (s) => fold(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));
const hasAny = (folded, patterns) => patterns.some((p) => (p instanceof RegExp ? p.test(folded) : folded.includes(p)));

/** Chuẩn hóa viết tắt tiếng Việt thông dụng và mở rộng từ đồng nghĩa phục vụ câu hỏi tự soạn. */
function expandFoldedText(s) {
  let f = fold(s)
    .replace(/\bko\b/g, "khong")
    .replace(/\bdc\b/g, "duoc")
    .replace(/\bbn\b/g, "bao nhieu");
  const extras = [];
  if (/\b(tre|cham|muon)\s*han\b|\bton dong\b|\bbij?\s*tre\b|\btre han\b/.test(f)) extras.push("qua han so duyet");
  if (/\b(hang\s*)?(xin|nhai|that gia|chinh hang|uy tin|yen tam|dang tin|an toan)\b/.test(f)) extras.push("kiem chung ocop dat chuan");
  if (/\b(nong qua|lo nong|dot|lua)\b/.test(f)) extras.push("nung nhiet lo cam bien");
  if (/\b(may sao|xep hang|chung chi)\b/.test(f)) extras.push("sao ocop diem");
  if (/\b(tai lieu|minh chung|thu tuc|file dinh kem)\b/.test(f)) extras.push("giay to dinh kem");
  if (/\b(tra ve|sua lai|loi ho so)\b/.test(f)) extras.push("bo sung can");
  if (/\b(log bao mat|xam nhap|truy cap|ban neo)\b/.test(f)) extras.push("kiem toan audit chuoi bam");
  return extras.length ? `${f} ${extras.join(" ")}` : f;
}

function expandTokens(s) {
  return [...new Set(expandFoldedText(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t)))];
}

/** Chuẩn hóa lịch sử hội thoại (tối đa 3 lượt gần nhất). */
function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((h) => h && typeof h.question === "string" && typeof h.answer === "string")
    .slice(-3)
    .map((h) => ({
      question: h.question.trim().slice(0, 240),
      answer: h.answer.trim().slice(0, 320),
    }))
    .filter((h) => h.question && h.answer);
}

/** Gộp thêm ngữ cảnh từ lượt hỏi trước nếu câu hỏi hiện tại là câu nối tiếp ngắn gọn. */
function mergeFollowupQuery(question, history) {
  const q = String(question ?? "").trim().slice(0, 300);
  const f = expandFoldedText(q);
  const qTokens = tokens(q);
  const cleanHist = sanitizeHistory(history);
  if (!cleanHist.length) return q;
  if (FOLLOWUP_START_RE.test(f) || (qTokens.length <= 2 && !STANDALONE_INTENT_RE.test(f))) {
    const prev = cleanHist[cleanHist.length - 1];
    const prevTopics = tokens(prev.question).slice(0, 6).join(" ");
    return prevTopics ? `${q} ${prevTopics}` : q;
  }
  return q;
}

/** Kiểm tra địa chỉ LLM có nằm trên máy cục bộ / mạng nội bộ Docker / LAN riêng tư hay không. */
function isLocalLlmUrl(urlStr) {
  const raw = String(urlStr ?? "").trim();
  if (!raw) return false;
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host) return false;
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "host.docker.internal") return true;
    if (!host.includes(".") || host.endsWith(".local") || host.endsWith(".internal")) return true;
    if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
    return false;
  } catch {
    return false;
  }
}

/** Khử thông tin định danh cá nhân (email, SĐT, JWT, mã băm/khóa bí mật) trước khi gửi ra endpoint công cộng ngoài mạng nội bộ. */
function sanitizeForExternalLlm(text) {
  return String(text ?? "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/(?<!\d)(?:\+84[\s.-]?|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?!\d)/g, "[sdt]")
    .replace(/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g, "[token]")
    .replace(/\b(?:Bearer\s+[A-Za-z0-9._~+/=-]+|sk-[A-Za-z0-9_-]{16,})\b/gi, "[bi-mat]")
    .replace(/\b[a-f0-9]{32,}\b/gi, "[ma-bam]");
}

/** Dựng các đoạn tri thức: [{ id, title, text, ref, audiences }] từ cấu hình đã nạp. */
function buildKnowledge({ profile, kilnCfg, accessCfg, faq }) {
  const chunks = [];
  const add = (id, title, text, ref, audiences = ["producer", "admin"]) => chunks.push({ id, title, text, ref, audiences });
  const p = profile;
  const ref = "quy định OCOP";

  const parts = p.scoring.parts.map((x) => `${x.label} (${x.key}) tối đa ${x.max} điểm`).join("; ");
  const stars = [...p.scoring.stars]
    .sort((a, b) => b.stars - a.stars)
    .map((s) => `${s.stars} sao từ ${s.min} đến ${s.max >= p.scoring.maxTotal ? p.scoring.maxTotal : Math.floor(s.max)} điểm`)
    .join("; ");
  add("diem-sao", "Cách tính điểm và hạng sao OCOP", `Tổng điểm tối đa ${p.scoring.maxTotal}, gồm ${parts}. Hạng sao theo điểm: ${stars}. Từ ${p.scoring.minStarsRecognized} sao trở lên mới được công nhận. Người nộp tự chấm chỉ là điểm dự kiến; điểm và hạng sao chính thức do cơ quan có thẩm quyền quyết định.`, ref, ["buyer", "producer", "admin"]);

  add("hieu-luc", "Thời hạn hiệu lực và gia hạn kết quả OCOP", `Kết quả OCOP có hiệu lực ${p.validityMonths} tháng kể từ ngày quyết định. Cửa sổ gia hạn bắt đầu khi còn ${p.renewalWindowDays.from} ngày và nhắc gấp khi còn ${p.renewalWindowDays.to} ngày trước khi hết hiệu lực.`, ref, ["buyer", "producer", "admin"]);

  const rounds = (p.rounds ?? []).map((r) => `${r.name}: nộp trước ngày ${r.submitBefore}, hoàn tất trước ngày ${r.completeBefore}`).join("; ");
  add("han-xu-ly", "Hạn xử lý hồ sơ và các đợt đánh giá", `Hợp tác xã (cấp xã) sơ duyệt hồ sơ trong ${p.communeReviewWorkingDays} ngày làm việc kể từ khi nhận hồ sơ; hệ thống nhắc khi gần hạn và báo quản trị khi quá hạn. Các đợt đánh giá trong năm: ${rounds}.`, ref, ["producer", "admin"]);

  const auth = p.authority ?? {};
  add("co-quan", "Cơ quan có thẩm quyền quyết định", `Cơ quan thường trực: ${auth.coordinatingOffice ?? ""}. Hội đồng: ${auth.council ?? ""}. Quyết định hạng 3 và 4 sao: ${auth.star3and4 ?? ""}. Hạng 5 sao: ${auth.star5 ?? ""}.`, ref, ["buyer", "producer", "admin"]);
  add("doi-tuong", "Đối tượng được tham gia OCOP", `Chủ thể được tham gia: ${p.subjectTypes.join("; ")}. Nhóm sản phẩm: ${p.groups.map((g) => g.label).join("; ")}.`, ref, ["buyer", "producer", "admin"]);

  const att = p.attachments;
  add("tep-dinh-kem", "Tệp đính kèm hồ sơ", `Mỗi tệp tối đa ${Math.floor(att.maxBytes / 1024 / 1024)} MB, mỗi hồ sơ tối đa ${att.maxPerApplication} tệp, định dạng được nhận: ảnh JPEG, PNG, WEBP hoặc PDF. Hệ thống kiểm tra nội dung thật của tệp và quét mã độc trước khi lưu.`, "quy định OCOP", ["producer", "admin"]);

  for (const g of p.groups) {
    const items = p.checklist.filter((c) => (!c.onlyGroups || c.onlyGroups.includes(g.key)) && !(c.exceptGroups && c.exceptGroups.includes(g.key)));
    const need = items.filter((c) => c.required).map((c) => c.label);
    const opt = items.filter((c) => !c.required).map((c) => c.label);
    add(`giay-to-${g.key}`, `Giấy tờ cần có cho nhóm ${g.label}`, `Hồ sơ nhóm ${g.label} cần các giấy tờ bắt buộc: ${need.join("; ")}.${opt.length ? ` Giấy tờ không bắt buộc: ${opt.join("; ")}.` : ""}`, ref, ["producer", "admin"]);
  }

  for (const [id, k] of Object.entries(kilnCfg.profiles ?? {})) {
    add(`nung-${id}`, `Ngưỡng của ${k.terms?.profile ?? "hồ sơ nung"} ${k.name}`, `Đỉnh nhiệt chuẩn từ ${k.peak.min} đến ${k.peak.max} độ C, ngưỡng nguy hiểm trên ${k.criticalMax} độ C. Giữ trên ${k.hold.aboveC} độ C ít nhất ${k.hold.minMinutes} phút. Gia nhiệt tối đa ${k.ramp.maxPerHour} độ C mỗi giờ (tính từ ${k.ramp.fromC} độ C, cửa sổ ${k.ramp.windowMin} phút). Làm nguội tối đa ${k.cooling.maxPerHour} độ C mỗi giờ (từ ${k.cooling.fromC} xuống ${k.cooling.toC} độ C). Cần tối thiểu ${k.minSamples} mẫu đo.`, `quy định phân tích ${k.terms?.batch ?? "mẻ nung"}`, ["buyer", "producer", "admin"]);
  }

  for (const [role, def] of Object.entries(accessCfg.roles ?? {})) {
    if (def.alias) continue;
    const aud = role === "admin" || role === "iot-writer" ? ["admin"] : ["producer", "admin"];
    const rolePerms = Object.entries(accessCfg.permissions ?? {})
      .filter(([, scopes]) => scopes && role in scopes)
      .map(([k]) => PERM_LABELS[k] ?? k);
    const permText = rolePerms.length ? ` Việc được làm: ${rolePerms.join(", ")}.` : "";
    add(`vai-tro-${role}`, `Vai trò ${ROLE_NAMES[role] ?? role}`, `${def.desc}.${permText}`, "phân quyền theo vai trò", aud);
  }

  for (const e of faq.entries ?? []) {
    add(`faq-${e.id}`, e.title, e.text, "hướng dẫn sử dụng", e.audiences ?? ["producer", "admin"]);
  }
  return chunks;
}

/** Dựng chỉ mục BM25 (tiêu đề được tính hai lần để ưu tiên khớp tiêu đề). */
function buildIndex(chunks) {
  const docs = chunks.map((c) => {
    const toks = [...tokens(c.title), ...tokens(c.title), ...tokens(c.text)];
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    return { chunk: c, tf, len: toks.length || 1 };
  });
  const df = new Map();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const avg = docs.reduce((s, d) => s + d.len, 0) / (docs.length || 1);
  return { docs, df, avg, n: docs.length };
}

/** Dựng 4 chỉ mục riêng biệt: dùng chung (all) và từng nhân vật (buyer / producer / admin) theo ranh giới Zero-Trust. */
function buildRoleIndexes(chunks) {
  const out = { all: buildIndex(chunks) };
  for (const role of AUDIENCES) {
    out[role] = buildIndex(chunks.filter((c) => !c.audiences || c.audiences.includes(role)));
  }
  return out;
}

/** Suy ra nhân vật trợ lý hoàn toàn ở phía máy chủ từ thông tin xác thực JWT và config/access.json. */
function resolvePersona(access, ACCESS, user) {
  if (!user) return { persona: "buyer", roleLabel: "Người mua" };
  const roles = user.roles ?? [];
  const hasOverview = Boolean(access.scopeFor(ACCESS, roles, "overview.read"));
  const hasAudit = Boolean(access.scopeFor(ACCESS, roles, "audit.read"));
  const hasReview = Boolean(access.scopeFor(ACCESS, roles, "application.review"));
  const hasDecide = Boolean(access.scopeFor(ACCESS, roles, "application.decide"));
  if (hasOverview || hasAudit || hasReview || hasDecide) {
    const roleLabel = hasAudit
      ? "Quản trị hệ thống"
      : hasDecide
        ? "Cán bộ đầu mối OCOP"
        : "Cán bộ HTX";
    return { persona: "admin", roleLabel };
  }
  const roleLabel = roles.includes("producer") ? "Chủ thể sản xuất" : "Người xem";
  return { persona: "producer", roleLabel };
}

function resolvePrivacyMode({ ollamaUrl, llmApiUrl } = {}) {
  const extUrl = String(llmApiUrl ?? "").trim();
  const olUrl = String(ollamaUrl ?? "").trim();
  if (extUrl) return isLocalLlmUrl(extUrl) ? "local-llm" : "external-public-only";
  if (olUrl) return isLocalLlmUrl(olUrl) ? "local-llm" : "external-public-only";
  return "local-only";
}

/** Mô tả giao diện và câu hỏi gợi ý riêng cho từng nhân vật. */
function personaMeta(persona, roleLabel, { llmEnabled = false, canAudit = false, privacyMode = "local-only" } = {}) {
  const common = { persona, roleLabel, llmEnabled, privacyMode };
  if (persona === "buyer") {
    return {
      ...common,
      personaLabel: "Trợ lý Người mua (Công khai)",
      subtitle: "Giải đáp minh bạch về nguồn gốc, đường cong cảm biến lò và chứng nhận OCOP của sản phẩm đang xem — không cần đăng nhập.",
      capabilities: ["Tóm tắt độ tin cậy 3 lớp", "Hiểu câu hỏi tự soạn & hội thoại nối tiếp", "Phân biệt OCOP chính thức & xác nhận HTX"],
      suggestions: [
        "Tóm tắt độ tin cậy sản phẩm này",
        "Sản phẩm này đã được chứng nhận OCOP chưa?",
        "Mẻ nung / nhuộm của sản phẩm có đạt chuẩn không?",
        "Hành trình sản phẩm có đủ công đoạn và GS1 không?",
      ],
    };
  }
  if (persona === "admin") {
    return {
      ...common,
      personaLabel: "Trợ lý Quản trị & Điều hành",
      subtitle: "Tổng hợp phễu hồ sơ OCOP quá hạn, đề xuất cảnh báo chờ duyệt, chất lượng mẻ nung 90 ngày và trạng thái kiểm toán theo quyền.",
      capabilities: ["Tổng quan điều hành theo phạm vi", "Theo dõi hồ sơ trễ/sắp hạn 15 ngày", "Bảo vệ dữ liệu nội bộ (Zero-Leakage)"],
      suggestions: [
        "Tổng quan hệ thống hôm nay cần xử lý gì?",
        "Có hồ sơ nào sắp hoặc quá hạn sơ duyệt không?",
        "Hiện có bao nhiêu đề xuất cảnh báo chờ duyệt?",
        canAudit
          ? "Tình trạng nhật ký kiểm toán và kho lưu trữ hiện tại ra sao?"
          : "Tình hình chất lượng các mẻ nung 90 ngày gần đây thế nào?",
      ],
    };
  }
  return {
    ...common,
    personaLabel: "Trợ lý Chủ thể sản xuất",
    subtitle: "Theo dõi hồ sơ OCOP, sổ thu chi & công nợ riêng tư của bạn, bằng chứng IoT lò nung và giải đáp quy định.",
    capabilities: ["Kiểm tra giấy tờ thiếu trong hồ sơ", "Tóm tắt sổ thu chi & công nợ riêng tư", "Bảo vệ dữ liệu nội bộ (Zero-Leakage)"],
    suggestions: [
      "Hôm nay tôi cần làm gì cho hồ sơ và sản phẩm của mình?",
      "Tình hình thu chi và công nợ xưởng của tôi hiện ra sao?",
      "Hồ sơ của tôi hiện đang thiếu giấy tờ gì?",
      "Mẻ nung sản phẩm của tôi có đạt chuẩn không?",
    ],
  };
}

const K1 = 1.5;
const B = 0.75;
const idfOf = (index, t) => Math.log(1 + (index.n - (index.df.get(t) ?? 0) + 0.5) / ((index.df.get(t) ?? 0) + 0.5));

function score(index, d, qt) {
  let s = 0;
  let hit = 0;
  let total = 0;
  for (const t of qt) {
    const idf = idfOf(index, t);
    total += idf;
    const f = d.tf.get(t);
    if (!f) continue;
    hit += idf;
    s += idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / index.avg)));
  }
  return { s, coverage: total ? hit / total : 0 };
}

function rankDocs(index, qt, minCoverage) {
  return index.docs
    .map((d) => ({ d, ...score(index, d, qt) }))
    .filter((x) => x.coverage >= minCoverage)
    .sort((a, b) => b.s - a.s);
}

function softTopChunks(index, question, limit = 3) {
  const qt = expandTokens(question);
  if (!qt.length || !index?.docs) return [];
  return rankDocs(index, qt, 0.18)
    .slice(0, limit)
    .map((x) => x.d.chunk);
}

function ask(index, question, { history } = {}) {
  const rawQ = String(question ?? "").slice(0, 300);
  const rawTokens = [...new Set(tokens(rawQ))];
  if (rawTokens.length === 0) {
    return { matched: false, mode: "bm25", answer: "Bạn hãy nêu rõ hơn câu hỏi (ví dụ: \"hồ sơ OCOP nhóm thủ công cần giấy tờ gì\").", sources: [] };
  }
  if (OUT_OF_DOMAIN_RE.test(fold(rawQ))) {
    return { matched: false, mode: "bm25", referral: true, answer: "Tôi chưa tìm thấy thông tin phù hợp trong quy định và hướng dẫn của hệ thống nên không trả lời để tránh đoán sai. Bạn thử hỏi cách khác, hoặc hỏi trực tiếp người có thẩm quyền như gợi ý bên dưới.", sources: [] };
  }

  const effectiveQ = mergeFollowupQuery(rawQ, history);
  const qt = [...new Set(tokens(effectiveQ))];
  let ranked = rankDocs(index, qt, 0.5);
  if (ranked.length === 0) {
    const expanded = expandTokens(effectiveQ);
    if (expanded.length > qt.length) ranked = rankDocs(index, expanded, 0.42);
  }
  if (ranked.length === 0) {
    return { matched: false, mode: "bm25", referral: true, answer: "Tôi chưa tìm thấy thông tin phù hợp trong quy định và hướng dẫn của hệ thống nên không trả lời để tránh đoán sai. Bạn thử hỏi cách khác, hoặc hỏi trực tiếp người có thẩm quyền như gợi ý bên dưới.", sources: [] };
  }
  const top = ranked[0];
  const picks = [top, ...ranked.slice(1, 3).filter((x) => x.s >= top.s * 0.6)];
  return {
    matched: true,
    mode: "bm25",
    answer: top.d.chunk.text,
    related: picks.slice(1).map((x) => ({ title: x.d.chunk.title, text: x.d.chunk.text })),
    sources: picks.map((x) => ({ title: x.d.chunk.title, ref: x.d.chunk.ref })),
  };
}

function summarizeProductForBuyer(product, f) {
  const events = product.events ?? [];
  const totalStages = (product.stages ?? []).length;
  const recordedStages = new Set(events.map((e) => e.stage));
  const stageLabelOf = (key) => (product.stages ?? []).find((s) => s.key === key)?.label ?? key;
  const missingLabels = (product.stages ?? []).filter((s) => !recordedStages.has(s.key)).map((s) => s.label);
  const sensorEv = [...events].reverse().find((e) => e.iot);
  const off = product.ocop?.official ?? null;
  const plat = product.ocop?.platform ?? null;

  const isOcop = hasAny(f, [/\bocop\b/, /\bsao\b/, "chung nhan", "hieu luc", "xac nhan", "quyet dinh", "chung chi"]);
  const isKiln = hasAny(f, ["nung", "nhuom", "nhiet", /\blo\b/, "cam bien", "gian lan", "replay", /\bdtw\b/, "heat", "dat chuan", "qua nhiet", "duong cong", "bao nhieu do", "nong qua"]);
  const isOrigin = hasAny(f, ["cong doan", "hanh trinh", "nguon goc", "nghe nhan", "lang nghe", "thieu", "xuat xu", /\bgs1\b/, /\bgtin\b/, "epcis", /\bbuoc\b/]);
  const isExplicitSummary = hasAny(f, ["tom tat", "tong quan", "dang tin", "tin cay", "danh gia", "that gia", "hang xin", "nhai", "uy tin", "yen tam", "an toan"]);
  const isFakeQuery = /\bthat\s+gia\b|\bhang\s+gia\b|\bdo\s+gia\b/.test(f);
  const isPriceOrBuy = !isFakeQuery && hasAny(f, [
    "bao nhieu tien", "gia bao nhieu", "gia ban", "gia ca", "gia tien", "ban bao nhieu",
    "bao nhieu dong", "mua o dau", "dat mua", "dat hang", "cach mua", "lien he",
    "ship", "giao hang", "so dien thoai", "thanh toan", "chuyen khoan", "gia san pham",
    "bao nhieu 1", "bao nhieu mot",
  ]);
  const isSpecs = hasAny(f, [
    "chat lieu", "lam tu gi", "lam bang gi", "dat set", "cao bao nhieu", "kich thuoc",
    "chieu cao", "nang bao nhieu", "nang may", "may kg", "can nang", "khoi luong", "trong luong",
    /\bmen\b/, "mau sac", "bao quan", "cach dung", "ve sinh", "dung de", "cam hoa",
    "ghi chu", "mo ta", "dac diem", "chi tiet san pham", "lam nhu the nao", "quy trinh lam",
  ]);

  if (isGreeting(f) && !isOcop && !isKiln && !isOrigin && !isPriceOrBuy && !isSpecs && !isExplicitSummary) {
    return {
      answer: `Xin chào! Tôi là Trợ lý AI công khai cho "${product.name}" (${product.code}). Bạn có thể hỏi tôi về: nguồn gốc & chất liệu, chứng nhận OCOP, số liệu cảm biến lò nung, độ tin cậy, hoặc cách liên hệ nghệ nhân/cơ sở sản xuất để hỏi giá mua.`,
      highlights: [
        { label: "Sản phẩm", value: product.code },
        { label: "Làng nghề", value: product.village || "Chưa cập nhật" },
      ],
      sources: [{ title: `Hồ sơ công khai sản phẩm ${product.code}`, ref: "dữ liệu tra cứu công khai" }],
    };
  }

  if (isPriceOrBuy && !isExplicitSummary) {
    return {
      answer: `Cổng truy xuất nguồn gốc chỉ công bố thông tin xác thực xuất xứ và chất lượng, không niêm yết giá bán lẻ hay nhận đặt hàng trực tiếp. Để hỏi giá và đặt mua "${product.name}" (${product.code}), bạn vui lòng liên hệ trực tiếp ${product.artisan || "cơ sở sản xuất"} tại ${product.village || "làng nghề"}.`,
      highlights: [
        { label: "Giá bán lẻ", value: "Liên hệ cơ sở" },
        { label: "Cơ sở / Nghệ nhân", value: product.artisan || "Chưa cập nhật" },
        { label: "Làng nghề", value: product.village || "Chưa cập nhật" },
      ],
      sources: [{ title: `Hồ sơ công khai sản phẩm ${product.code}`, ref: "dữ liệu tra cứu công khai" }],
    };
  }

  if (isOcop && !isExplicitSummary) {
    const offText = off
      ? `${off.stars} sao (số QĐ ${off.decision_no}, cơ quan: ${off.authority}, hiệu lực tới ${off.valid_until}, ${off.active ? "còn hiệu lực" : "đã hết hiệu lực"})`
      : "Chưa có quyết định OCOP chính thức";
    const platText = plat ? "HTX đã sơ duyệt đạt trên nền tảng (chưa phải giấy chứng nhận OCOP)" : "Chưa có xác nhận sơ duyệt HTX";
    return {
      answer: `Về tình trạng OCOP của "${product.name}" (${product.code}): Kết quả chính thức: ${offText}. Xác nhận của nền tảng: ${platText}.`,
      highlights: [
        { label: "OCOP chính thức", value: off ? `${off.stars} sao` : "Chưa có" },
        { label: "Hiệu lực", value: off ? (off.active ? `Còn hạn (${off.valid_until})` : "Hết hạn") : "—" },
        { label: "Sơ duyệt HTX", value: plat ? "Đã đạt" : "Chưa có" },
      ],
      sources: [{ title: `Hồ sơ công khai sản phẩm ${product.code}`, ref: "dữ liệu tra cứu công khai" }],
    };
  }

  if (isKiln && !isExplicitSummary) {
    if (!sensorEv) {
      return {
        answer: `Sản phẩm "${product.name}" (${product.code}) hiện chưa công bố bằng chứng cảm biến IoT cho công đoạn ${product.sensor_stage || "nung/nhuộm"}.`,
        highlights: [{ label: "Cảm biến IoT", value: "Chưa gắn" }, { label: "Công đoạn", value: `${recordedStages.size}/${totalStages || events.length}` }],
        sources: [{ title: `Sự kiện công đoạn ${product.code}`, ref: "dữ liệu tra cứu công khai" }],
      };
    }
    const verdictText = sensorEv.insight ? (VERDICT_LABELS[sensorEv.insight.verdict] ?? sensorEv.insight.verdict) : "Đã ẩn theo cấu hình công khai";
    const flags = sensorEv.iot.quality?.flags ?? [];
    const flagNote = flags.length ? `Cảnh báo chất lượng/toàn vẹn: ${flags.join(", ")}.` : "Không phát hiện cờ bất thường hay sửa đổi dữ liệu WORM.";
    return {
      answer: `Bằng chứng cảm biến (${sensorEv.iot.deviceId}) của "${product.name}": đỉnh ${sensorEv.iot.max} ${sensorEv.iot.unit}, trung bình ${sensorEv.iot.avg} ${sensorEv.iot.unit}, thấp nhất ${sensorEv.iot.min} ${sensorEv.iot.unit}. Kết luận tự động: ${verdictText}. ${flagNote}`,
      highlights: [
        { label: "Đỉnh / TB", value: `${sensorEv.iot.max} / ${sensorEv.iot.avg} ${sensorEv.iot.unit}` },
        { label: "Kết luận", value: verdictText },
        { label: "Số mẫu", value: String(sensorEv.iot.samples ?? sensorEv.iot.curve?.length ?? 0) },
      ],
      sources: [{ title: `Bằng chứng IoT ${sensorEv.iot.deviceId}`, ref: "MinIO WORM + kiln.js" }],
    };
  }

  if (isSpecs && !isExplicitSummary) {
    const noteItems = events
      .filter((e) => e.note)
      .map((e) => `${stageLabelOf(e.stage)}${e.location ? ` (${e.location})` : ""}: ${e.note}`);
    if (noteItems.length > 0) {
      return {
        answer: `Theo nhật ký công đoạn của "${product.name}" (${product.code}): ${noteItems.join("; ")}. Các thông số ngoài nhật ký (như hướng dẫn bảo quản chi tiết hoặc đặt làm kích thước riêng), bạn vui lòng liên hệ ${product.artisan || "cơ sở sản xuất"}.`,
        highlights: [
          { label: "Công đoạn ghi nhận", value: `${recordedStages.size}/${totalStages || events.length}` },
          { label: "Làng nghề", value: product.village || "Chưa cập nhật" },
          { label: "Nghệ nhân", value: product.artisan || "Chưa cập nhật" },
        ],
        sources: [{ title: `Nhật ký công đoạn ${product.code}`, ref: "dữ liệu tra cứu công khai" }],
      };
    }
    return {
      answer: `Hồ sơ công khai của "${product.name}" (${product.code}) chưa ghi chú chi tiết phần chất liệu, kích thước hay hướng dẫn sử dụng bạn vừa hỏi. Bạn vui lòng liên hệ ${product.artisan || "cơ sở sản xuất"} tại ${product.village || "làng nghề"} để được tư vấn trực tiếp.`,
      highlights: [
        { label: "Nghệ nhân", value: product.artisan || "Chưa cập nhật" },
        { label: "Làng nghề", value: product.village || "Chưa cập nhật" },
      ],
      sources: [{ title: `Hồ sơ công khai sản phẩm ${product.code}`, ref: "dữ liệu tra cứu công khai" }],
    };
  }

  if (isOrigin && !isExplicitSummary) {
    const missingNote = missingLabels.length ? `Chưa công bố ${missingLabels.length} công đoạn (${missingLabels.join(", ")}).` : "Đã ghi nhận đủ mọi công đoạn trong chuỗi ngành.";
    return {
      answer: `"${product.name}" (${product.code}, nhóm ${product.sector_label || product.category}) do ${product.artisan || "chưa rõ nghệ nhân"} thực hiện tại ${product.village || "chưa rõ làng nghề"}. Đã công bố ${recordedStages.size}/${totalStages} công đoạn. ${missingNote}${product.gs1 ? ` Mã chuẩn quốc gia GTIN-14: ${product.gs1.gtin}.` : ""}`,
      highlights: [
        { label: "Nghệ nhân", value: product.artisan || "Chưa cập nhật" },
        { label: "Công đoạn", value: `${recordedStages.size}/${totalStages}` },
        { label: "GTIN-14", value: product.gs1?.gtin ?? "—" },
      ],
      sources: [{ title: `Nhật ký truy xuất ${product.code}`, ref: "GS1 Digital Link / TCVN 13274" }],
    };
  }

  if (isExplicitSummary || hasAny(f, ["kiem tra", "kiem chung"])) {
    const verdictText = sensorEv?.insight ? (VERDICT_LABELS[sensorEv.insight.verdict] ?? sensorEv.insight.verdict) : (sensorEv ? "Có số liệu cảm biến" : "Chưa có IoT");
    const ocopShort = off ? `${off.stars} sao (${off.active ? "còn hiệu lực" : "hết hiệu lực"})` : (plat ? "HTX đã sơ duyệt, chưa có QĐ chính thức" : "Chưa có OCOP");
    return {
      answer: `Tóm tắt kiểm chứng "${product.name}" (${product.code}): (1) Nguồn gốc: ${recordedStages.size}/${totalStages} công đoạn tại ${product.village || "làng nghề"} (${product.artisan || "ẩn danh"}); (2) Ngọn lửa/Cảm biến: ${sensorEv ? `${sensorEv.iot.max} ${sensorEv.iot.unit} — ${verdictText}` : "chưa có dữ liệu IoT"}; (3) Chứng nhận OCOP: ${ocopShort}.`,
      highlights: [
        { label: "Công đoạn", value: `${recordedStages.size}/${totalStages}` },
        { label: "Cảm biến", value: verdictText },
        { label: "OCOP", value: off ? `${off.stars} sao` : (plat ? "Sơ duyệt đạt" : "Chưa có") },
      ],
      sources: [{ title: `Hồ sơ kiểm chứng công khai ${product.code}`, ref: "dữ liệu tra cứu công khai" }],
    };
  }

  return null;
}

function summarizeForProducer(liveData, f) {
  if (hasAny(f, ["kiem toan", /\baudit\b/, "chuoi bam", "ban neo", "kho lanh", "lakehouse", "parquet"])) {
    return {
      matched: false,
      answer: "Thông tin nhật ký kiểm toán, bản neo WORM và kho lưu trữ chỉ dành cho Quản trị hệ thống. Trợ lý Chủ thể sản xuất chỉ tra cứu hồ sơ OCOP, sản phẩm và mẻ nung thuộc tài khoản của bạn.",
      sources: [],
    };
  }
  const apps = liveData.applications ?? [];
  const products = liveData.products ?? [];
  const runs = liveData.kilnRuns ?? [];
  if (isGreeting(f)) {
    return {
      answer: `Xin chào ${liveData.username}! Tôi là Trợ lý Chủ thể sản xuất. Tôi có thể kiểm tra ngay giúp bạn ${apps.length} hồ sơ OCOP của bạn (giấy tờ thiếu, lý do trả về), trạng thái cảm biến IoT của ${products.length} sản phẩm, hoặc giải đáp quy định OCOP.`,
      highlights: [
        { label: "Hồ sơ của tôi", value: String(apps.length) },
        { label: "Sản phẩm", value: String(products.length) },
      ],
      actions: [{ label: "Xem Hồ sơ OCOP", href: "/ocop" }],
      sources: [{ title: `Dữ liệu tài khoản ${liveData.username}`, ref: "cơ sở dữ liệu theo quyền" }],
    };
  }
  const hasMine = hasAny(f, ["cua toi", "toi dang", "toi co", "toi can", /\bminh\b/, "viec cua", /\bocop-[a-z0-9-]+\b/, /\b(gom|lua)-[a-z0-9-]+\b/]);
  const looksLikeRule = !hasMine && hasAny(f, ["ngay lam viec", "hieu luc bao lau", "la bao nhieu", "bao nhieu ngay", "toi da", "dinh dang", "quy dinh", "tt 152", "thong tu 152", "bo thue khoan"]);
  if (looksLikeRule) return null;
  const personalCue = hasMine || hasAny(f, ["trang thai", "tien do", "bo sung", "tra ve", "can lam gi", "hom nay", "chua gan", "danh sach", "tom tat", "ho so nao", "san pham nao", "co bao nhieu ho so", "co bao nhieu san pham", "thu chi", "cong no", "doanh thu", "loi nhuan", "so xuong"]);
  if (!personalCue) return null;

  const isLedger = hasAny(f, ["thu chi", "cong no", "doanh thu", "loi nhuan", "dong tien", "so xuong", "tien no"]);
  const isTodo = hasAny(f, ["can lam gi", "hom nay", "viec cua", "tom tat", "tong quan"]);
  const isApps = hasAny(f, ["ho so", "giay to", "thieu", "bo sung", "nop", "tien do", "trang thai", "tra ve"]);
  const isKiln = hasAny(f, ["me nung", "san pham", "chua gan", "cam bien", "lo nung", "dat chuan", "can xem lai", "canh bao", "nong qua"]);

  if (isLedger && liveData.ledgerSummary) {
    const l = liveData.ledgerSummary;
    const net = Number(l.incomeVnd ?? 0) - Number(l.expenseVnd ?? 0);
    const fmt = (n) => `${Math.round(Number(n ?? 0)).toLocaleString("vi-VN")} đ`;
    return {
      answer: `Sổ thu chi riêng của bạn (${liveData.username}, ${l.entries} bút toán đang hiệu lực): Tổng thu ${fmt(l.incomeVnd)}, tổng chi ${fmt(l.expenseVnd)}, dòng tiền ròng ${fmt(net)}, công nợ còn phải thu ${fmt(l.receivableVnd)}. Chỉ riêng bạn xem được chi tiết này.`,
      highlights: [
        { label: "Tổng thu", value: fmt(l.incomeVnd) },
        { label: "Tổng chi", value: fmt(l.expenseVnd) },
        { label: "Công nợ cần thu", value: fmt(l.receivableVnd) },
      ],
      actions: [{ label: "Mở Sổ thu chi xưởng", href: "/thu-nhap" }],
      sources: [{ title: `Sổ thu chi riêng tư (${liveData.username})`, ref: "Zero-Trust scope own" }],
    };
  }

  const needFixApps = apps.filter((a) => a.state === "needs_revision" || a.state === "draft");
  const missingIoT = products.filter((p) => !p.has_iot);
  const attnRuns = runs.filter((r) => r.verdict === "warn" || r.verdict === "alert");

  if (isTodo) {
    const parts = [];
    if (needFixApps.length) parts.push(`${needFixApps.length} hồ sơ đang nháp/cần bổ sung (${needFixApps.map((a) => `${a.code}${a.missingDocs?.length ? ` thiếu ${a.missingDocs.length} giấy tờ` : ""}`).join("; ")})`);
    if (missingIoT.length) parts.push(`${missingIoT.length} sản phẩm chưa gắn bằng chứng IoT (${missingIoT.slice(0, 3).map((p) => p.code).join(", ")})`);
    if (attnRuns.length) parts.push(`${attnRuns.length} mẻ nung cần lưu ý (${attnRuns.slice(0, 2).map((r) => `${r.product_code}: ${VERDICT_LABELS[r.verdict]}`).join("; ")})`);
    const msg = parts.length ? `Ưu tiên hôm nay của bạn (${liveData.username}): ${parts.join(". ")}.` : `Tuyệt vời! Hiện ${apps.length} hồ sơ và ${products.length} sản phẩm trong phạm vi của bạn không có mục tồn đọng cần xử lý gấp.`;
    const actions = [
      ...(needFixApps[0] ? [{ label: `Mở hồ sơ ${needFixApps[0].code}`, href: `/ocop/${encodeURIComponent(needFixApps[0].code)}` }] : [{ label: "Xem Hồ sơ OCOP", href: "/ocop" }]),
      ...(missingIoT[0] ? [{ label: `Cập nhật ${missingIoT[0].code}`, href: `/trace/${encodeURIComponent(missingIoT[0].code)}` }] : [{ label: "Xem Sản phẩm", href: "/trace" }]),
    ];
    return {
      answer: msg,
      highlights: [
        { label: "Hồ sơ của tôi", value: String(apps.length) },
        { label: "Cần sửa / Nháp", value: String(needFixApps.length) },
        { label: "Sản phẩm thiếu IoT", value: String(missingIoT.length) },
      ],
      actions,
      sources: [{ title: `Dữ liệu tài khoản ${liveData.username}`, ref: "cơ sở dữ liệu theo quyền" }],
    };
  }

  if (isApps) {
    if (apps.length === 0) {
      return {
        answer: "Bạn chưa có hồ sơ OCOP nào trong hệ thống. Bạn có thể tạo hồ sơ mới ngay ở mục Hồ sơ OCOP.",
        highlights: [{ label: "Hồ sơ của tôi", value: "0" }],
        actions: [{ label: "Lập hồ sơ OCOP mới", href: "/ocop" }],
        sources: [{ title: `Hồ sơ OCOP của ${liveData.username}`, ref: "cơ sở dữ liệu theo quyền" }],
      };
    }
    const details = apps.slice(0, 4).map((a) => {
      const miss = a.missingDocs?.length ? ` — thiếu giấy tờ bắt buộc: ${a.missingDocs.join(", ")}` : " — đã đủ giấy tờ bắt buộc";
      const note = a.revisionNote ? ` (lý do trả về: "${a.revisionNote}")` : "";
      return `${a.code} (${a.product_name}): ${STATE_LABELS[a.state] ?? a.state}${miss}${note}`;
    });
    return {
      answer: `Bạn hiện có ${apps.length} hồ sơ OCOP: ${details.join("; ")}.`,
      highlights: [
        { label: "Tổng hồ sơ", value: String(apps.length) },
        { label: "Cần bổ sung", value: String(apps.filter((a) => a.state === "needs_revision").length) },
        { label: "Đã công nhận", value: String(apps.filter((a) => a.state === "recognized").length) },
      ],
      actions: [{ label: `Mở ${apps[0].code}`, href: `/ocop/${encodeURIComponent(apps[0].code)}` }],
      sources: [{ title: `Hồ sơ OCOP của ${liveData.username}`, ref: "cơ sở dữ liệu theo quyền" }],
    };
  }

  if (isKiln) {
    const okCount = runs.filter((r) => r.verdict === "ok").length;
    const summaryRuns = runs.length ? `Trong ${runs.length} mẻ có cảm biến: ${okCount} đạt chuẩn, ${attnRuns.length} cần xem lại/cảnh báo.` : "Chưa có mẻ nào gắn dữ liệu cảm biến IoT.";
    const missNote = missingIoT.length ? ` Sản phẩm chưa gắn IoT: ${missingIoT.slice(0, 4).map((p) => p.code).join(", ")}.` : "";
    return {
      answer: `Trong phạm vi HTX ${liveData.coop || "(cá nhân)"} có ${products.length} sản phẩm. ${summaryRuns}${missNote}`,
      highlights: [
        { label: "Sản phẩm", value: String(products.length) },
        { label: "Mẻ đạt chuẩn", value: String(okCount) },
        { label: "Chú ý / Thiếu IoT", value: `${attnRuns.length} / ${missingIoT.length}` },
      ],
      actions: products[0] ? [{ label: `Xem ${products[0].code}`, href: `/trace/${encodeURIComponent(products[0].code)}` }] : [],
      sources: [{ title: `Mẻ sản xuất phạm vi ${liveData.coop || liveData.username}`, ref: "MinIO WORM + SQL" }],
    };
  }

  return null;
}

function summarizeForAdmin(liveData, f) {
  const ov = liveData.overview;
  const proposals = liveData.pendingProposals ?? [];
  const auditSum = liveData.auditSummary;
  const storeSum = liveData.storageSummary;
  if (isGreeting(f)) {
    const scopeText = liveData.scope === "all" ? "toàn hệ thống" : `HTX ${liveData.coop}`;
    const auditTip = liveData.canAudit ? ", hoặc tình trạng kiểm toán & kho lưu trữ" : "";
    return {
      answer: `Xin chào! Tôi là Trợ lý Quản trị & Điều hành (phạm vi ${scopeText}). Bạn có thể hỏi về tổng quan phễu OCOP, hồ sơ quá hạn sơ duyệt 15 ngày, ${proposals.length} đề xuất cảnh báo chờ duyệt, chất lượng mẻ nung 90 ngày${auditTip}.`,
      highlights: [
        { label: "Hồ sơ phạm vi", value: String(ov?.totalApps ?? 0) },
        { label: "Đề xuất chờ duyệt", value: String(proposals.length) },
      ],
      actions: [{ label: "Mở Intelligence", href: "/intelligence" }],
      sources: [{ title: "Bảng điều khiển điều hành", ref: "overview.js" }],
    };
  }
  const liveCue = hasAny(f, ["hom nay", "hien tai", "bao nhieu", "co ho so", "qua han", "sap han", "tre han", "ton dong", "cho duyet", "tinh trang", "tinh hinh", "tong quan", "bao cao", "nguyen ven", "danh sach", "nao khong", "ra sao", "the nao"]);
  if (!liveCue) return null;

  const isAuditQuery = hasAny(f, ["kiem toan", /\baudit\b/, "chuoi bam", "ban neo", "kho lanh", "lakehouse", "parquet", "luu tru"]);
  if (isAuditQuery) {
    if (!liveData.canAudit && !liveData.canArchive) {
      return {
        matched: false,
        answer: "Vai trò của bạn chưa có quyền xem nhật ký kiểm toán (audit.read) hoặc quản lý kho lưu trữ (archive.manage). Chỉ Quản trị hệ thống mới truy cập được số liệu này.",
        sources: [],
      };
    }
    const aMsg = auditSum
      ? `Nhật ký kiểm toán hiện có ${auditSum.total} bản ghi (${auditSum.unverified} yêu cầu chưa xác thực chữ ký / bị chặn ở cổng gác${auditSum.lastAt ? `, bản ghi mới nhất lúc ${new Date(auditSum.lastAt).toLocaleString("vi-VN")}` : ""}).`
      : "Không có dữ liệu kiểm toán.";
    const sMsg = storeSum ? ` Kho lưu trữ có ${storeSum.archiveRuns} lần chuyển tầng lạnh và ${storeSum.lakeRuns} lần xuất Parquet Lakehouse.` : "";
    return {
      answer: `${aMsg}${sMsg} Bạn có thể bấm "Kiểm tra chuỗi băm & bản neo WORM" tại trang Dữ liệu để đối chiếu toàn vẹn tức thì.`,
      highlights: [
        { label: "Bản ghi Audit", value: String(auditSum?.total ?? 0) },
        { label: "Bị chặn / 4xx", value: String(auditSum?.unverified ?? 0) },
        { label: "Lưu trữ / Lake", value: storeSum ? `${storeSum.archiveRuns} / ${storeSum.lakeRuns}` : "—" },
      ],
      actions: [{ label: "Mở trang Dữ liệu & Kiểm toán", href: "/data" }],
      sources: [{ title: "Sổ nhật ký kiểm toán & Lakehouse", ref: "dữ liệu quản trị" }],
    };
  }

  const isProp = hasAny(f, ["de xuat", "canh bao", "tac tu", "cho duyet", "bat thuong"]);
  if (isProp) {
    const q = ov?.quality ?? { total: 0, byVerdict: { ok: 0, warn: 0, alert: 0, insufficient: 0 } };
    const topItems = proposals.slice(0, 3).map((p) => `${p.subject} [${p.severity === "alert" ? "Cảnh báo" : "Xem lại"}]: ${p.title}`).join("; ");
    return {
      answer: proposals.length
        ? `Hiện có ${proposals.length} đề xuất cảnh báo chờ duyệt (Human-in-the-loop): ${topItems}. Trong ${q.days ?? 90} ngày qua có ${q.total} mẻ cảm biến (${q.byVerdict.ok} đạt chuẩn, ${q.byVerdict.warn} xem lại, ${q.byVerdict.alert} cảnh báo).`
        : `Không có đề xuất cảnh báo nào đang chờ duyệt. Tổng ${q.total} mẻ cảm biến trong 90 ngày gần nhất (${q.byVerdict.ok} đạt chuẩn).`,
      highlights: [
        { label: "Đề xuất chờ duyệt", value: String(proposals.length) },
        { label: "Cảnh báo (90d)", value: String(q.byVerdict.alert ?? 0) },
        { label: "Xem lại (90d)", value: String(q.byVerdict.warn ?? 0) },
      ],
      actions: [{ label: "Duyệt đề xuất ở Intelligence", href: "/intelligence" }],
      sources: [{ title: "Hàng đợi Human-in-the-loop Alerting", ref: "agent_proposals & kiln.js" }],
    };
  }

  const isDeadline = hasAny(f, ["qua han", "sap han", "tre han", "ton dong", "pheu", "gia han", "cho ket qua", "so duyet"]);
  if (isDeadline && ov) {
    const late = ov.waiting.filter((w) => w.level === "late");
    const soon = ov.waiting.filter((w) => w.level === "soon");
    const waitList = ov.waiting.slice(0, 3).map((w) => `${w.code} (${w.name}): ${w.text} (${w.days} ${w.unit})`).join("; ");
    return {
      answer: `Phạm vi ${liveData.scope === "all" ? "toàn tỉnh/hệ thống" : `HTX ${liveData.coop}`} hiện có ${ov.totalApps} hồ sơ OCOP (Chờ sơ duyệt: ${ov.funnel.in_review}, Cần bổ sung: ${ov.funnel.needs_revision}, Chờ QĐ: ${ov.funnel.awaiting_result}, Đã công nhận: ${ov.funnel.recognized}). Đang có ${late.length} hồ sơ quá hạn và ${soon.length} sắp hết hạn.${waitList ? ` Cần ưu tiên: ${waitList}.` : ""}${ov.renewals.length ? ` Có ${ov.renewals.length} kết quả đến cửa sổ gia hạn (<= ${ov.limits.renewalWindowDays} ngày).` : ""}`,
      highlights: [
        { label: "Tổng hồ sơ", value: String(ov.totalApps) },
        { label: "Quá / Sắp hạn", value: `${late.length} / ${soon.length}` },
        { label: "Sắp hết hiệu lực", value: String(ov.renewals.length) },
      ],
      actions: [{ label: "Mở Hồ sơ OCOP", href: "/ocop" }, { label: "Xem Quy trình BPMN", href: "/process" }],
      sources: [{ title: "Tổng quan điều hành OCOP", ref: "overview.js" }],
    };
  }

  if (ov) {
    const q = ov.quality;
    const lateCount = ov.waiting.filter((w) => w.level === "late").length;
    const coopNote = ov.coops ? ` Đang theo dõi ${ov.coops.length} đơn vị HTX.` : "";
    return {
      answer: `Báo cáo điều hành (${liveData.scope === "all" ? "toàn hệ thống" : `HTX ${liveData.coop}`}): Tổng ${ov.totalApps} hồ sơ OCOP (${ov.funnel.in_review} chờ sơ duyệt, ${lateCount} quá hạn); ${proposals.length} đề xuất cảnh báo chờ duyệt; 90 ngày qua có ${q.total} mẻ cảm biến (${q.byVerdict.ok} đạt chuẩn, ${q.byVerdict.warn + q.byVerdict.alert} cần lưu ý); ${ov.renewals.length} kết quả sắp hết hiệu lực.${coopNote}`,
      highlights: [
        { label: "Hồ sơ / Quá hạn", value: `${ov.totalApps} / ${lateCount}` },
        { label: "Đề xuất chờ", value: String(proposals.length) },
        { label: "Mẻ đạt chuẩn (90d)", value: `${q.byVerdict.ok}/${q.total}` },
      ],
      actions: [{ label: "Mở Intelligence", href: "/intelligence" }, { label: "Mở Hồ sơ OCOP", href: "/ocop" }],
      sources: [{ title: "Bảng điều khiển điều hành & Intelligence", ref: "overview.js & agent_proposals" }],
    };
  }

  return null;
}

/** Dựng bảng sự thật gọn đúng quyền để LLM hiểu câu hỏi tự soạn (chỉ gọi nội bộ nếu có dữ liệu Producer/Admin). */
function formatFactSheet(persona, liveData) {
  if (!liveData) return "";
  if (persona === "buyer" && liveData.product) {
    const p = liveData.product;
    const events = p.events ?? [];
    const stages = p.stages ?? [];
    const stageLabelOf = (key) => stages.find((s) => s.key === key)?.label ?? key;
    const recorded = new Set(events.map((e) => e.stage));
    const missing = stages.filter((s) => !recorded.has(s.key)).map((s) => s.label);
    const sensor = [...events].reverse().find((e) => e.iot);
    const off = p.ocop?.official;
    const stageLines = events.map((e) => `  - ${stageLabelOf(e.stage)}${e.location ? ` (${e.location})` : ""}: ${e.note || "(không ghi chú)"}`);
    const flags = sensor?.iot?.quality?.flags ?? [];
    return [
      `Sản phẩm công khai: ${p.name} (${p.code}), ngành ${p.sector_label || p.category}, làng nghề: ${p.village || "chưa rõ"}, nghệ nhân/cơ sở: ${p.artisan || "chưa rõ"}.`,
      `Công đoạn đã công bố: ${recorded.size}/${stages.length}${missing.length ? ` (chưa công bố: ${missing.join(", ")})` : " (đủ công đoạn)"}. GTIN-14: ${p.gs1?.gtin ?? "chưa có"}.`,
      ...(stageLines.length ? ["Nhật ký công đoạn & chất liệu/kích thước:", ...stageLines] : []),
      sensor
        ? `Cảm biến (${sensor.iot.deviceId}): đỉnh ${sensor.iot.max} ${sensor.iot.unit}, TB ${sensor.iot.avg} ${sensor.iot.unit}, min ${sensor.iot.min} ${sensor.iot.unit}, ${sensor.iot.samples ?? sensor.iot.curve?.length ?? 0} mẫu, kết luận ${sensor.insight ? (VERDICT_LABELS[sensor.insight.verdict] ?? sensor.insight.verdict) : "ẩn theo cấu hình"}${flags.length ? `, cờ: ${flags.join(", ")}` : ", không có cờ bất thường"}.`
        : "Chưa có dữ liệu cảm biến IoT công bố.",
      off
        ? `OCOP chính thức: ${off.stars} sao, QĐ ${off.decision_no}, cơ quan ${off.authority}, hiệu lực tới ${off.valid_until} (${off.active ? "còn hiệu lực" : "hết hiệu lực"}).`
        : p.ocop?.platform
          ? "HTX đã sơ duyệt đạt trên nền tảng, chưa có quyết định OCOP chính thức."
          : "Chưa có kết quả OCOP.",
      `Giá bán lẻ & đặt hàng: KHÔNG có trong hệ thống truy xuất nguồn gốc; người mua cần liên hệ trực tiếp ${p.artisan || "cơ sở sản xuất"} tại ${p.village || "làng nghề"} để hỏi giá, vận chuyển và mua hàng.`,
    ].join("\n");
  }
  if (persona === "producer") {
    const apps = (liveData.applications ?? []).slice(0, 8).map((a) => `${a.code} (${a.product_name}): ${STATE_LABELS[a.state] ?? a.state}${a.missingDocs?.length ? `, thiếu ${a.missingDocs.join(", ")}` : ", đủ giấy tờ"}${a.revisionNote ? `, lý do trả về: ${a.revisionNote}` : ""}`).join("; ");
    const prods = (liveData.products ?? []).slice(0, 10).map((p) => `${p.code} (${p.name}, ${p.has_iot ? "có IoT" : "chưa IoT"})`).join(", ");
    const runs = (liveData.kilnRuns ?? []).slice(0, 10).map((r) => `${r.product_code}:${VERDICT_LABELS[r.verdict] ?? r.verdict}`).join(", ");
    const ledger = liveData.ledgerSummary
      ? ` Sổ thu chi: ${liveData.ledgerSummary.entries} bút toán, thu ${liveData.ledgerSummary.incomeVnd}đ, chi ${liveData.ledgerSummary.expenseVnd}đ, công nợ còn thu ${liveData.ledgerSummary.receivableVnd}đ.`
      : "";
    return `Tài khoản ${liveData.username} (HTX ${liveData.coop || "cá nhân"}). Hồ sơ OCOP: ${apps || "chưa có"}. Sản phẩm: ${prods || "chưa có"}. Mẻ cảm biến: ${runs || "chưa có"}.${ledger}`;
  }
  if (persona === "admin" && liveData.overview) {
    const ov = liveData.overview;
    const waitText = (ov.waiting ?? []).slice(0, 6).map((w) => `${w.code} (${w.name}): ${w.text} (${w.days} ${w.unit})`).join("; ");
    const propText = (liveData.pendingProposals ?? []).slice(0, 6).map((p) => `${p.subject} [${p.severity}]: ${p.title}`).join("; ");
    const auditText = liveData.canAudit && liveData.auditSummary
      ? ` Nhật ký kiểm toán: ${liveData.auditSummary.total} bản ghi (${liveData.auditSummary.unverified} chưa xác thực/4xx).`
      : "";
    const storeText = liveData.canArchive && liveData.storageSummary
      ? ` Kho lưu trữ: ${liveData.storageSummary.archiveRuns} lần tầng lạnh, ${liveData.storageSummary.lakeRuns} lần Parquet Lakehouse.`
      : "";
    return [
      `Phạm vi ${liveData.scope === "all" ? "toàn hệ thống" : `HTX ${liveData.coop}`}.`,
      `Hồ sơ OCOP: tổng ${ov.totalApps} (nháp ${ov.funnel.draft}, chờ sơ duyệt ${ov.funnel.in_review}, cần bổ sung ${ov.funnel.needs_revision}, chờ QĐ ${ov.funnel.awaiting_result}, công nhận ${ov.funnel.recognized}); sắp/quá hạn ${ov.waiting.length}${waitText ? `: ${waitText}` : ""}.`,
      `Đề xuất cảnh báo chờ duyệt (${(liveData.pendingProposals ?? []).length}): ${propText || "không có"}.`,
      `Chất lượng 90 ngày: ${ov.quality.total} mẻ (${ov.quality.byVerdict.ok} đạt chuẩn, ${ov.quality.byVerdict.warn} xem lại, ${ov.quality.byVerdict.alert} cảnh báo). Sắp hết hiệu lực: ${(ov.renewals ?? []).length}.${auditText}${storeText}`,
    ].join(" ");
  }
  return "";
}

/** Tổng hợp dữ liệu thật đúng phạm vi quyền cho từng nhân vật (hàm thuần, không tự gọi DB). */
function synthesizeLiveContext(persona, question, liveData) {
  if (!liveData) return null;
  const f = expandFoldedText(question);
  if (persona === "buyer") {
    if (!liveData.product) return null;
    if (hasAny(f, ["kiem toan", /\baudit\b/, "kho lanh", "lakehouse", "ho so nhap", "mat khau", "phan quyen", /\botp\b/, "so thu chi", "cong no xuong"])) return null;
    return summarizeProductForBuyer(liveData.product, f);
  }
  if (persona === "producer") return summarizeForProducer(liveData, f);
  if (persona === "admin") return summarizeForAdmin(liveData, f);
  return null;
}

function buildDirectSystemPrompt(personaLabel, contextLines) {
  return [
    `Bạn là ${personaLabel ?? "trợ lý nghiệp vụ"} của nền tảng Làng Nghề Số (DX-OS).`,
    "Quy tắc bắt buộc:",
    "1. Trả lời 100% bằng tiếng Việt tự nhiên, ngắn gọn (2-5 câu), thân thiện như trợ lý chat thực thụ. KHÔNG dùng tiếng Trung hay tiếng Anh.",
    "2. TRẢ LỜI TRỰC DIỆN ĐÚNG TRỌNG TÂM CÂU HỎI HIỆN TẠI của người dùng.",
    "3. Nếu người dùng hỏi giá bán, kích thước, chất liệu, cách dùng, địa chỉ mua hay một chi tiết cụ thể: trả lời thẳng chi tiết đó trước; nếu dữ liệu xác thực không có thông tin ấy thì NÓI THẲNG là hồ sơ chưa ghi rõ và gợi ý liên hệ đúng đầu mối — TUYỆT ĐỐI không lặp lại bài tóm tắt chung chung hay tự bịa đặt số liệu.",
    "4. Chỉ dùng đúng các sự thật đã xác thực bên dưới.",
    "",
    "Dữ liệu & tài liệu xác thực:",
    contextLines,
  ].join("\n");
}

async function callOllama({ ollamaUrl, ollamaModel = "qwen2.5:1.5b", timeoutMs = 25000, fetchImpl = globalThis.fetch, personaLabel, contextLines, question, history = [] }) {
  const url = String(ollamaUrl ?? "").trim().replace(/\/+$/, "");
  if (!url || typeof fetchImpl !== "function") return null;
  const messages = [{ role: "system", content: buildDirectSystemPrompt(personaLabel, contextLines) }];
  for (const h of history) {
    messages.push({ role: "user", content: h.question });
    messages.push({ role: "assistant", content: h.answer });
  }
  messages.push({ role: "user", content: String(question ?? "").slice(0, 300) });

  try {
    const res = await fetchImpl(`${url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: ollamaModel,
        messages,
        stream: false,
        keep_alive: "15m",
        options: { temperature: 0.15, num_predict: 260, num_ctx: 2048 },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const reply = String(data?.message?.content ?? data?.response ?? "").trim();
    return reply || null;
  } catch {
    return null;
  }
}

async function callOpenAiCompatible({ llmApiUrl, llmApiKey = "", llmModel = "gpt-4o-mini", timeoutMs = 25000, fetchImpl = globalThis.fetch, personaLabel, contextLines, question, history = [], isExternal = true }) {
  const url = String(llmApiUrl ?? "").trim().replace(/\/+$/, "");
  if (!url || typeof fetchImpl !== "function") return null;
  const endpoint = url.endsWith("/chat/completions") ? url : `${url}/chat/completions`;
  const scrub = (t) => (isExternal ? sanitizeForExternalLlm(t) : String(t ?? ""));

  const systemContent = scrub(buildDirectSystemPrompt(personaLabel, contextLines));

  const messages = [{ role: "system", content: systemContent }];
  for (const h of history) {
    messages.push({ role: "user", content: scrub(h.question) });
    messages.push({ role: "assistant", content: scrub(h.answer) });
  }
  messages.push({ role: "user", content: scrub(String(question ?? "").slice(0, 300)) });

  const headers = { "content-type": "application/json" };
  if (isExternal) headers["X-No-Store"] = "true";
  if (String(llmApiKey ?? "").trim()) headers.authorization = `Bearer ${String(llmApiKey).trim()}`;

  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: llmModel || "gpt-4o-mini",
        messages,
        temperature: 0.15,
        max_tokens: 450,
        store: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const reply = String(data?.choices?.[0]?.message?.content ?? "").trim();
    return reply || null;
  } catch {
    return null;
  }
}

/** Giữ tương thích ngược 100% cho `askWithLlm(index, question, opts)` đang được test và script dùng. */
async function askWithLlm(index, question, { ollamaUrl, ollamaModel = "qwen2.5:1.5b", timeoutMs = 8000, fetchImpl = globalThis.fetch } = {}) {
  const base = ask(index, question);
  const url = String(ollamaUrl ?? "").trim();
  if (!base.matched || !url) return base;
  const contextLines = [
    `- [${base.sources[0]?.title ?? "Thông tin"}]: ${base.answer}`,
    ...(base.related ?? []).map((r) => `- [${r.title}]: ${r.text}`),
  ].join("\n");
  const reply = await callOllama({ ollamaUrl: url, ollamaModel, timeoutMs, fetchImpl, personaLabel: "trợ lý nghiệp vụ", contextLines, question });
  if (!reply) return { ...base, mode: "bm25-fallback" };
  return { ...base, mode: "llm-rag", model: ollamaModel, answer: reply };
}

/**
 * Trả lời theo nhân vật Zero-Trust + Zero-Leakage:
 *   - Kết hợp tổng hợp dữ liệu thật theo quyền, BM25 mở rộng đồng nghĩa, và lịch sử hội thoại.
 *   - Nếu cấu hình LLM bên ngoài (không thuộc mạng nội bộ): CHẶN TUYỆT ĐỐI dữ liệu nội bộ của Producer/Admin,
 *     chỉ cho phép gọi với dữ liệu công khai (Buyer / quy định công khai) kèm `store: false` + khử PII.
 */
async function answerForPersona({
  indexes,
  persona = "producer",
  roleLabel = "Người dùng",
  question,
  history = [],
  liveData = null,
  ollamaUrl,
  ollamaModel = "qwen2.5:1.5b",
  llmApiUrl,
  llmApiKey,
  llmModel,
  timeoutMs = 25000,
  fetchImpl = globalThis.fetch,
}) {
  const roleIndex = indexes?.[persona] ?? indexes?.all ?? indexes;
  const configuredPrivacy = resolvePrivacyMode({ ollamaUrl, llmApiUrl });
  const llmCfg = String(llmApiUrl ?? "").trim()
    ? { kind: "openai", url: String(llmApiUrl).trim(), apiKey: llmApiKey ?? "", model: llmModel || "gpt-4o-mini" }
    : String(ollamaUrl ?? "").trim()
      ? { kind: "ollama", url: String(ollamaUrl).trim(), model: ollamaModel || "qwen2.5:1.5b" }
      : null;
  const llmIsLocal = llmCfg ? isLocalLlmUrl(llmCfg.url) : true;
  const meta = personaMeta(persona, roleLabel, {
    llmEnabled: Boolean(llmCfg),
    canAudit: Boolean(liveData?.canAudit),
    privacyMode: configuredPrivacy,
  });

  const cleanHistory = sanitizeHistory(history);
  const rawQ = String(question ?? "").trim().slice(0, 300);
  const effectiveQ = mergeFollowupQuery(rawQ, cleanHistory);
  const effectiveFold = expandFoldedText(effectiveQ);

  // Chặn trước câu hỏi ngoài lề hoàn toàn (giá vàng, thời tiết...) hoặc câu hỏi vượt quyền bảo mật
  if (OUT_OF_DOMAIN_RE.test(fold(rawQ))) {
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      privacyMode: "local-only",
      matched: false,
      mode: "bm25",
      referral: persona !== "buyer",
      answer: persona === "buyer"
        ? "Thông tin này không nằm trong dữ liệu công khai của sản phẩm hoặc quy định tra cứu, nên tôi không tự suy đoán. Bạn hãy chọn một trong các câu hỏi gợi ý bên dưới."
        : "Tôi chưa tìm thấy thông tin phù hợp trong quy định và hướng dẫn của hệ thống nên không trả lời để tránh đoán sai. Bạn thử hỏi cách khác, hoặc hỏi trực tiếp người có thẩm quyền như gợi ý bên dưới.",
      sources: [],
      suggestions: meta.suggestions,
    };
  }

  if (persona === "buyer" && hasAny(effectiveFold, ["kiem toan", /\baudit\b/, "kho lanh", "lakehouse", "ho so nhap", "mat khau", "phan quyen", /\botp\b/])) {
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      privacyMode: "local-only",
      matched: false,
      mode: "bm25",
      referral: false,
      answer: "Thông tin quản trị nội bộ không thuộc phạm vi công khai cho Người mua. Tôi chỉ giải đáp nguồn gốc sản phẩm, bằng chứng cảm biến công bố và chứng nhận OCOP.",
      sources: [],
      suggestions: meta.suggestions,
    };
  }

  const live = synthesizeLiveContext(persona, effectiveQ, liveData);
  if (live && live.matched === false) {
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      privacyMode: "local-only",
      matched: false,
      mode: "bm25",
      answer: live.answer,
      sources: [],
      suggestions: meta.suggestions,
    };
  }

  const rawBase = ask(roleIndex, rawQ, { history: cleanHistory });
  const isRuleTopicForBuyer = persona !== "buyer" || !liveData?.product || hasAny(effectiveFold, [
    /\bocop\b/, /\bsao\b/, "quy dinh", "co quan", "tham quyen", "hieu luc", "gia han",
    "nguong", /\bgs1\b/, /\bepcis\b/, /\bqr\b/, "worm", "cam bien", "khac gi", "phan biet",
  ]);
  const base = isRuleTopicForBuyer
    ? rawBase
    : { matched: false, mode: "bm25", referral: false, answer: rawBase.answer, sources: [] };
  const softChunks = !live && !base.matched ? softTopChunks(roleIndex, effectiveQ, 3) : [];
  const canAttemptLlm = Boolean(
    llmCfg &&
      (live || base.matched || softChunks.length > 0 || Boolean(liveData)),
  );

  // CỬA CHẶN CHỐNG RÒ RỈ DỮ LIỆU NGHIỆP VỤ (Zero-Leakage Gate):
  // Nếu là API LLM bên ngoài mạng nội bộ mà nhân vật Producer/Admin đang chạm dữ liệu hoặc câu hỏi nghiệp vụ nội bộ -> CẤM GỌI RA NGOÀI!
  const touchesInternalBusiness =
    persona !== "buyer" &&
    (Boolean(live) ||
      hasAny(effectiveFold, [
        "cua toi", "ho so", "san pham", "kiem toan", /\baudit\b/, "kho lanh", "lakehouse",
        "htx", "qua han", "sap han", "tre han", "de xuat", "canh bao", "thanh vien",
        "nguon nhan", "me nung", "cam bien", "trang thai", "hom nay", "tong quan",
        "can lam gi", "bao nhieu", "danh sach",
      ]));
  const blockedExternal = Boolean(llmCfg && !llmIsLocal && touchesInternalBusiness);

  const combinedSources = [
    ...(live?.sources ?? []),
    ...(base.matched ? base.sources : softChunks.map((c) => ({ title: c.title, ref: c.ref }))),
  ].slice(0, 4);
  const related = live && base.matched
    ? [{ title: base.sources[0]?.title ?? "Quy định liên quan", text: base.answer }, ...(base.related ?? [])].slice(0, 2)
    : base.related;
  const fallbackAnswer = live ? live.answer : base.matched ? base.answer : null;
  const fallbackMode = live ? "live-data" : "bm25";

  const buyerMissingReply = () =>
    liveData?.product
      ? `Hồ sơ công khai của "${liveData.product.name}" (${liveData.product.code}) chưa ghi nhận thông tin bạn vừa hỏi nên tôi không tự suy đoán. Bạn có thể hỏi về nguồn gốc, công đoạn sản xuất, số liệu cảm biến, chứng nhận OCOP, hoặc liên hệ ${liveData.product.artisan || "cơ sở sản xuất"} tại ${liveData.product.village || "làng nghề"}.`
      : "Thông tin này không nằm trong dữ liệu công khai của sản phẩm hoặc quy định tra cứu, nên tôi không tự suy đoán. Bạn hãy chọn một trong các câu hỏi gợi ý bên dưới.";

  if (!canAttemptLlm || blockedExternal) {
    if (!fallbackAnswer) {
      return {
        persona,
        personaLabel: meta.personaLabel,
        roleLabel,
        privacyMode: "local-only",
        matched: false,
        mode: "bm25",
        referral: persona !== "buyer",
        answer: persona === "buyer" ? buyerMissingReply() : base.answer,
        sources: [],
        suggestions: meta.suggestions,
      };
    }
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      privacyMode: "local-only",
      matched: true,
      mode: fallbackMode,
      answer: fallbackAnswer,
      ...(live?.highlights?.length ? { highlights: live.highlights } : {}),
      ...(live?.actions?.length ? { actions: live.actions } : {}),
      ...(related?.length ? { related } : {}),
      sources: combinedSources,
      suggestions: meta.suggestions,
    };
  }

  const factSheet = formatFactSheet(persona, liveData);
  const docChunks = base.matched
    ? [
        `- [${base.sources[0]?.title ?? "Quy định"}]: ${base.answer}`,
        ...(base.related ?? []).map((r) => `- [${r.title}]: ${r.text}`),
      ]
    : softChunks.map((c) => `- [${c.title}]: ${c.text}`);

  const contextLines = [
    ...(live ? [`- [Tổng hợp trực tiếp theo quyền]: ${live.answer}`] : []),
    ...(factSheet ? [`- [Hồ sơ sự thật]:\n${factSheet}`] : []),
    ...docChunks,
  ].join("\n");

  const isExternal = !llmIsLocal;
  const llmReply = llmCfg.kind === "openai"
    ? await callOpenAiCompatible({
        llmApiUrl: llmCfg.url,
        llmApiKey: llmCfg.apiKey,
        llmModel: llmCfg.model,
        timeoutMs,
        fetchImpl,
        personaLabel: meta.personaLabel,
        contextLines,
        question: rawQ,
        history: isExternal ? (persona === "buyer" ? cleanHistory : []) : cleanHistory,
        isExternal,
      })
    : await callOllama({
        ollamaUrl: llmCfg.url,
        ollamaModel: llmCfg.model,
        timeoutMs,
        fetchImpl,
        personaLabel: meta.personaLabel,
        contextLines,
        question: rawQ,
        history: cleanHistory,
      });

  if (llmReply) {
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      privacyMode: isExternal ? "external-public-only" : "local-llm",
      matched: true,
      mode: "llm-rag",
      model: llmCfg.model,
      answer: llmReply,
      ...(live?.highlights?.length ? { highlights: live.highlights } : {}),
      ...(live?.actions?.length ? { actions: live.actions } : {}),
      ...(related?.length ? { related } : {}),
      sources: combinedSources,
      suggestions: meta.suggestions,
    };
  }

  if (!fallbackAnswer) {
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      privacyMode: "local-only",
      matched: false,
      mode: "bm25",
      referral: persona !== "buyer",
      answer: persona === "buyer" ? buyerMissingReply() : base.answer,
      sources: [],
      suggestions: meta.suggestions,
    };
  }

  return {
    persona,
    personaLabel: meta.personaLabel,
    roleLabel,
    privacyMode: "local-only",
    matched: true,
    mode: live ? "live-data" : "bm25-fallback",
    answer: fallbackAnswer,
    ...(live?.highlights?.length ? { highlights: live.highlights } : {}),
    ...(live?.actions?.length ? { actions: live.actions } : {}),
    ...(related?.length ? { related } : {}),
    sources: combinedSources,
    suggestions: meta.suggestions,
  };
}

function loadFaq(file) {
  const faq = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(faq.entries) || faq.entries.some((e) => !e.id || !e.title || !e.text)) throw new Error("assistant-faq.json: mỗi mục cần id, title, text");
  if (new Set(faq.entries.map((e) => e.id)).size !== faq.entries.length) throw new Error("assistant-faq.json: id bị trùng");
  for (const e of faq.entries) {
    if (e.audiences !== undefined && (!Array.isArray(e.audiences) || e.audiences.length === 0 || e.audiences.some((a) => !AUDIENCES.includes(a)))) {
      throw new Error(`assistant-faq.json: audiences không hợp lệ ở mục ${e.id}`);
    }
  }
  return faq;
}

module.exports = {
  AUDIENCES,
  fold,
  tokens,
  expandTokens,
  sanitizeHistory,
  isLocalLlmUrl,
  sanitizeForExternalLlm,
  buildKnowledge,
  buildIndex,
  buildRoleIndexes,
  resolvePersona,
  resolvePrivacyMode,
  personaMeta,
  synthesizeLiveContext,
  ask,
  askWithLlm,
  answerForPersona,
  loadFaq,
};
