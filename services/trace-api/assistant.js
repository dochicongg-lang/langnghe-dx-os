// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Trợ lý hỏi đáp Hybrid Zero-Trust RAG theo 3 nhân vật (Người mua công khai / Chủ thể sản xuất / Quản trị & Cán bộ):
 *   1. Chỉ truy xuất tri thức và dữ liệu thật nằm trong ĐÚNG phạm vi quyền của nhân vật đó.
 *   2. Luôn trả lời có căn cứ và nguồn trích dẫn; ngoài phạm vi hoặc không đủ tin cậy thì từ chối rõ ràng, không đoán.
 *   3. Chạy ngay với 0 API key (BM25 + tổng hợp dữ liệu thật), tự nâng cấp thành RAG tự nhiên khi bật Ollama cục bộ (--profile ai).
 */
const fs = require("node:fs");

const AUDIENCES = ["buyer", "producer", "admin"];
const STOP = new Set(
  "la va cua cho co cac mot nhung duoc bao nhieu gi the nao toi ban phai khi nhu o tai de hay thi se da dang voi trong ra vao lam hoi xin vui long ma neu thay".split(" "),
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

/** Bỏ dấu tiếng Việt và đưa về chữ thường để so khớp không phụ thuộc cách gõ. */
const fold = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
const tokens = (s) => fold(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));
const hasAny = (folded, patterns) => patterns.some((p) => (p instanceof RegExp ? p.test(folded) : folded.includes(p)));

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
    if (def.alias) continue; // bí danh tạm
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

/** Mô tả giao diện và câu hỏi gợi ý riêng cho từng nhân vật. */
function personaMeta(persona, roleLabel, { llmEnabled = false, canAudit = false } = {}) {
  const common = { persona, roleLabel, llmEnabled };
  if (persona === "buyer") {
    return {
      ...common,
      personaLabel: "Trợ lý Người mua (Công khai)",
      subtitle: "Giải đáp minh bạch về nguồn gốc, đường cong cảm biến lò và chứng nhận OCOP của sản phẩm đang xem — không cần đăng nhập.",
      capabilities: ["Tóm tắt độ tin cậy 3 lớp", "Đọc hiểu biểu đồ nhiệt & cờ chống gian lận", "Phân biệt OCOP chính thức & xác nhận HTX"],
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
      capabilities: ["Tổng quan điều hành theo phạm vi", "Theo dõi hồ sơ sắp/quá hạn 15 ngày", "Rà soát đề xuất cảnh báo & kiểm toán WORM"],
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
    subtitle: "Theo dõi hồ sơ OCOP của riêng bạn, kiểm tra giấy tờ còn thiếu, trạng thái bằng chứng IoT lò nung và giải đáp quy định.",
    capabilities: ["Kiểm tra giấy tờ thiếu trong hồ sơ của tôi", "Theo dõi mẻ nung chưa gắn cảm biến", "Tra cứu điểm sao & quy trình bổ sung"],
    suggestions: [
      "Hôm nay tôi cần làm gì cho hồ sơ và sản phẩm của mình?",
      "Hồ sơ của tôi hiện đang thiếu giấy tờ gì?",
      "Mẻ nung sản phẩm của tôi có đạt chuẩn không?",
      "Hồ sơ OCOP nhóm hàng thủ công mỹ nghệ cần giấy tờ gì?",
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

function ask(index, question) {
  const q = String(question ?? "").slice(0, 300);
  const qt = [...new Set(tokens(q))];
  if (qt.length === 0) return { matched: false, mode: "bm25", answer: "Bạn hãy nêu rõ hơn câu hỏi (ví dụ: \"hồ sơ OCOP nhóm thủ công cần giấy tờ gì\").", sources: [] };
  const ranked = index.docs
    .map((d) => ({ d, ...score(index, d, qt) }))
    .filter((x) => x.coverage >= 0.5)
    .sort((a, b) => b.s - a.s);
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
  const missingLabels = (product.stages ?? []).filter((s) => !recordedStages.has(s.key)).map((s) => s.label);
  const sensorEv = [...events].reverse().find((e) => e.iot);
  const off = product.ocop?.official ?? null;
  const plat = product.ocop?.platform ?? null;

  const isOcop = hasAny(f, [/\bocop\b/, /\bsao\b/, "chung nhan", "hieu luc", "xac nhan", "quyet dinh"]);
  const isKiln = hasAny(f, ["nung", "nhuom", "nhiet", /\blo\b/, "cam bien", "gian lan", "replay", /\bdtw\b/, "heat", "dat chuan", "qua nhiet", "duong cong", "bao nhieu do"]);
  const isOrigin = hasAny(f, ["cong doan", "hanh trinh", "nguon goc", "nghe nhan", "lang nghe", "thieu", "xuat xu", /\bgs1\b/, /\bgtin\b/, "epcis", /\bbuoc\b/]);
  const isExplicitSummary = hasAny(f, ["tom tat", "tong quan", "dang tin", "tin cay", "danh gia", "that gia"]);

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

  if (isExplicitSummary || hasAny(f, ["san pham nay", "kiem tra"])) {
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
  const personalCue = hasAny(f, ["cua toi", "toi dang", /\bminh\b/, "trang thai", "tien do", "bo sung", "hien tai", "can lam gi", "hom nay", "bao nhieu", "chua gan", "danh sach", "tom tat", "viec cua", "ho so nao", "san pham nao", /\bocop-[a-z0-9-]+\b/, /\b(gom|lua)-[a-z0-9-]+\b/]);
  if (!personalCue) return null;

  const isTodo = hasAny(f, ["can lam gi", "hom nay", "viec cua", "tom tat", "tong quan"]);
  const isApps = hasAny(f, ["ho so", "giay to", "thieu", "bo sung", "nop", "tien do", "trang thai"]);
  const isKiln = hasAny(f, ["me nung", "san pham", "chua gan", "cam bien", "lo nung", "dat chuan", "can xem lai", "canh bao"]);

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
  const liveCue = hasAny(f, ["hom nay", "hien tai", "bao nhieu", "co ho so", "qua han", "sap han", "ton dong", "cho duyet", "tinh trang", "tinh hinh", "tong quan", "bao cao", "nguyen ven", "danh sach", "nao khong", "ra sao", "the nao"]);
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

  const isDeadline = hasAny(f, ["qua han", "sap han", "ton dong", "pheu", "gia han", "cho ket qua", "so duyet"]);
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

/** Tổng hợp dữ liệu thật đúng phạm vi quyền cho từng nhân vật (hàm thuần, không tự gọi DB). */
function synthesizeLiveContext(persona, question, liveData) {
  if (!liveData) return null;
  const f = fold(question);
  if (persona === "buyer") {
    if (!liveData.product) return null;
    if (hasAny(f, ["kiem toan", /\baudit\b/, "kho lanh", "lakehouse", "ho so nhap", "mat khau", "phan quyen", /\botp\b/])) return null;
    return summarizeProductForBuyer(liveData.product, f);
  }
  if (persona === "producer") return summarizeForProducer(liveData, f);
  if (persona === "admin") return summarizeForAdmin(liveData, f);
  return null;
}

async function callOllama({ ollamaUrl, ollamaModel = "qwen2.5:3b", timeoutMs = 8000, fetchImpl = globalThis.fetch, personaLabel, contextLines, question }) {
  const url = String(ollamaUrl ?? "").trim().replace(/\/+$/, "");
  if (!url || typeof fetchImpl !== "function") return null;
  const prompt = [
    `Bạn là ${personaLabel ?? "trợ lý nghiệp vụ"} của hệ thống Làng Nghề Số (DX-OS).`,
    "Chỉ trả lời bằng tiếng Việt ngắn gọn, rõ ràng, CHỈ dựa trên các thông tin đã xác thực dưới đây. Không tự suy diễn thêm số liệu, tên riêng hay kết quả ngoài tài liệu.",
    "",
    "Dữ liệu & tài liệu xác thực:",
    contextLines,
    "",
    `Câu hỏi: ${String(question ?? "").slice(0, 300)}`,
  ].join("\n");

  try {
    const res = await fetchImpl(`${url}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: ollamaModel, prompt, stream: false }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const reply = String(data?.response ?? "").trim();
    return reply || null;
  } catch {
    return null;
  }
}

/**
 * Giữ tương thích ngược 100% cho `askWithLlm(index, question, opts)` đang được test và script dùng.
 */
async function askWithLlm(index, question, { ollamaUrl, ollamaModel = "qwen2.5:3b", timeoutMs = 8000, fetchImpl = globalThis.fetch } = {}) {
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
 * Trả lời theo nhân vật Zero-Trust: dùng đúng chỉ mục tri thức của nhân vật + dữ liệu thật theo quyền + tùy chọn Ollama RAG.
 */
async function answerForPersona({ indexes, persona = "producer", roleLabel = "Người dùng", question, liveData = null, ollamaUrl, ollamaModel = "qwen2.5:3b", timeoutMs = 8000, fetchImpl = globalThis.fetch }) {
  const roleIndex = indexes?.[persona] ?? indexes?.all ?? indexes;
  const meta = personaMeta(persona, roleLabel, { llmEnabled: Boolean(String(ollamaUrl ?? "").trim()), canAudit: Boolean(liveData?.canAudit) });
  const live = synthesizeLiveContext(persona, question, liveData);

  if (live && live.matched === false) {
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      matched: false,
      mode: "bm25",
      answer: live.answer,
      sources: [],
      suggestions: meta.suggestions,
    };
  }

  const base = ask(roleIndex, question);
  if (!live && !base.matched) {
    const noHitMsg = persona === "buyer"
      ? "Thông tin này không nằm trong dữ liệu công khai của sản phẩm hoặc quy định tra cứu, nên tôi không tự suy đoán. Bạn hãy chọn một trong các câu hỏi gợi ý bên dưới."
      : base.answer;
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      matched: false,
      mode: "bm25",
      referral: persona !== "buyer" ? base.referral : false,
      answer: noHitMsg,
      sources: [],
      suggestions: meta.suggestions,
    };
  }

  const combinedSources = [
    ...(live?.sources ?? []),
    ...(base.matched ? base.sources : []),
  ].slice(0, 4);
  const related = live && base.matched
    ? [{ title: base.sources[0]?.title ?? "Quy định liên quan", text: base.answer }, ...(base.related ?? [])].slice(0, 2)
    : base.related;
  const fallbackAnswer = live ? live.answer : base.answer;
  const baseMode = live ? "live-data" : "bm25";

  const url = String(ollamaUrl ?? "").trim();
  if (!url) {
    return {
      persona,
      personaLabel: meta.personaLabel,
      roleLabel,
      matched: true,
      mode: baseMode,
      answer: fallbackAnswer,
      ...(live?.highlights?.length ? { highlights: live.highlights } : {}),
      ...(live?.actions?.length ? { actions: live.actions } : {}),
      ...(related?.length ? { related } : {}),
      sources: combinedSources,
      suggestions: meta.suggestions,
    };
  }

  const contextLines = [
    ...(live ? [`- [Dữ liệu hệ thống theo quyền]: ${live.answer}`] : []),
    ...(base.matched ? [`- [${base.sources[0]?.title ?? "Quy định"}]: ${base.answer}`] : []),
    ...(base.related ?? []).map((r) => `- [${r.title}]: ${r.text}`),
  ].join("\n");

  const llmReply = await callOllama({ ollamaUrl: url, ollamaModel, timeoutMs, fetchImpl, personaLabel: meta.personaLabel, contextLines, question });
  return {
    persona,
    personaLabel: meta.personaLabel,
    roleLabel,
    matched: true,
    mode: llmReply ? "llm-rag" : (live ? "live-data" : "bm25-fallback"),
    ...(llmReply ? { model: ollamaModel } : {}),
    answer: llmReply ?? fallbackAnswer,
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
  buildKnowledge,
  buildIndex,
  buildRoleIndexes,
  resolvePersona,
  personaMeta,
  synthesizeLiveContext,
  ask,
  askWithLlm,
  answerForPersona,
  loadFaq,
};
