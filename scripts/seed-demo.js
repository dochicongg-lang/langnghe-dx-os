// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
// Nạp dữ liệu MẪU cho buổi trình diễn, chạy lặp lại an toàn (cái nào đã có thì bỏ qua):
//   - GOM-BT-0001: đã có mẻ nung chuẩn (đường cong thật + kết luận "đạt chuẩn"), hồ sơ OCOP đã đi hết quy trình (4 sao) kèm ảnh sản phẩm
//     => trang công khai /verify/GOM-BT-0001 là "đích" của câu chuyện quét QR.
//   - GOM-BT-0002: mẻ nung QUÁ NHIỆT (cảnh báo); GOM-BT-0003: gia nhiệt QUÁ NHANH (cần xem lại) => trang Intelligence có đủ ba mức.
// KHÔNG tạo sẵn hồ sơ OCOP để người dùng tự thử trên giao diện (chị Hoa lập, anh Tuấn duyệt, cán bộ đầu mối ghi kết quả).
// Số liệu OCOP (số quyết định, điểm) là MINH HỌA. Dữ liệu cảm biến ghi vào bucket có Object Lock (Governance, giữ lâu) nên khi cần dọn phải xóa bằng quyền bypass của quản trị MinIO (`mc rm --recursive --versions --force --bypass`).
// Chạy: node scripts/seed-demo.js   (sau bash scripts/upgrade.sh --demo)
const { demoPassword } = require("./lib-demo");
const fs = require("fs");
const zlib = require("zlib");
const { execFileSync } = require("child_process");
const env = Object.fromEntries(fs.readFileSync(".env", "utf8").split(/\r?\n/).map((l) => l.match(/^([A-Za-z_]\w*)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const GW = `http://localhost:${env.APISIX_GATEWAY_PORT ?? 9080}`;
const KC = `http://localhost:8080/realms/${env.KEYCLOAK_REALM ?? "dxos"}/protocol/openid-connect/token`;

const token = async (user) => {
  const r = await fetch(KC, { method: "POST", body: new URLSearchParams({ grant_type: "password", client_id: env.KEYCLOAK_CLIENT_ID, client_secret: env.KEYCLOAK_CLIENT_SECRET, username: user, password: demoPassword(user, env) }) });
  const j = await r.json();
  if (!j.access_token) throw new Error(`không lấy được token của ${user}. Kiểm tra mật khẩu demo và trạng thái OTP.`);
  return j.access_token;
};
const api = async (tok, method, path, body, headers = {}) => {
  const r = await fetch(`${GW}${path}`, { method, headers: { authorization: `Bearer ${tok}`, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(buf.toString("utf8"));
  } catch {
    /* không có thân JSON */
  }
  return { status: r.status, json };
};
const must = (r, what) => {
  if (r.status >= 300) throw new Error(`${what} thất bại (HTTP ${r.status}): ${r.json?.error ?? ""}`);
  return r.json;
};
const log = (m) => console.log(m);

/** Chạy một câu SQL trên CSDL truy xuất (dữ liệu mẫu). */
function sql(q) {
  return execFileSync("docker", ["exec", "dxos-postgres", "psql", "-U", env.POSTGRES_USER ?? "postgres", "-d", env.TRACE_DB ?? "traceability", "-tAc", q], { stdio: "pipe" }).toString().trim();
}

/**
 * Căn mốc thời gian các công đoạn của sản phẩm mẫu theo cửa sổ đo của cảm biến: công đoạn có cảm biến diễn ra ngay SAU khi mẻ đo kết thúc (1 giờ),
 * các công đoạn khác cách nhau 12 giờ theo thứ tự cũ. Nhờ vậy ngày trên trang công khai khớp với ngày của số liệu cảm biến. Chạy lặp lại vẫn cho cùng kết quả.
 */
function alignEvents(code) {
  const q = `WITH r AS (SELECT id, iot, row_number() OVER (ORDER BY created_at, id) AS rn FROM trace_events WHERE product_id = (SELECT id FROM products WHERE code = '${code}')),
    k AS (SELECT (iot->>'to')::timestamptz AS ts, rn AS krn FROM r WHERE iot IS NOT NULL ORDER BY rn LIMIT 1)
    UPDATE trace_events e SET created_at = k.ts + interval '1 hour' + (r.rn - k.krn) * interval '12 hours' FROM r, k WHERE e.id = r.id`;
  try {
    sql(q);
  } catch (e) {
    log(`  (không căn được thời gian của ${code}: ${String(e.message).slice(0, 80)})`);
  }
}

/** Đặt mốc thời gian của công đoạn nung có cảm biến ngay sau công đoạn nung cũ (dữ liệu mẫu), để dòng thời gian đúng thứ tự trên trang công khai. */
function orderKilnEvent(code) {
  const sql = `UPDATE trace_events SET created_at = (SELECT created_at FROM trace_events o WHERE o.product_id = trace_events.product_id AND o.stage = 'nung-hoan-thien' AND o.iot IS NULL ORDER BY o.id LIMIT 1) + interval '12 hours' WHERE iot IS NOT NULL AND product_id = (SELECT id FROM products WHERE code = '${code}') AND EXISTS (SELECT 1 FROM trace_events o WHERE o.product_id = trace_events.product_id AND o.stage = 'nung-hoan-thien' AND o.iot IS NULL)`;
  try {
    execFileSync("docker", ["exec", "dxos-postgres", "psql", "-U", env.POSTGRES_USER ?? "postgres", "-d", env.TRACE_DB ?? "traceability", "-tAc", sql], { stdio: "pipe" });
  } catch (e) {
    log(`  (không chỉnh được thứ tự thời gian của ${code}: ${String(e.message).slice(0, 80)})`);
  }
}

/** Ảnh PNG đơn sắc (đất nung) tạo trực tiếp bằng zlib, không cần thư viện ảnh. */
function png(w, h, [r, g, b]) {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, c]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const shade = 1 - (y / h) * 0.25; // chuyển sắc nhẹ cho đỡ phẳng
      raw.set([Math.round(r * shade), Math.round(g * shade), Math.round(b * shade)], y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const SAMPLES = [
  { code: "GOM-BT-0001", scenario: "firing", daysAgo: 40, note: "Nung 1.150 °C, giữ 2 giờ, làm nguội tự nhiên (số liệu cảm biến lò)" },
  { code: "GOM-BT-0002", scenario: "overheat", daysAgo: 41, name: "Bình gốm men lam Bát Tràng (mẻ quá nhiệt)", stages: [["nguyen-lieu", "Đất sét trắng Yên Bái", "Kho đất sét Bát Tràng"], ["tao-hinh", "Vuốt tay trên bàn xoay", "Xưởng tạo hình"]], note: "Mẻ nung có sự cố quá nhiệt" },
  { code: "GOM-BT-0004", scenario: "firing", daysAgo: 46, name: "Bình gốm men rạn Bát Tràng (mẻ 2)", stages: [["nguyen-lieu", "Đất sét trắng Yên Bái", "Kho đất sét Bát Tràng"], ["tao-hinh", "Vuốt tay trên bàn xoay", "Xưởng tạo hình"]], note: "Nung 1.150 °C, giữ 2 giờ, làm nguội tự nhiên (số liệu cảm biến lò)" },
  { code: "GOM-BT-0005", scenario: "firing", daysAgo: 47, name: "Lọ gốm men rạn Bát Tràng", stages: [["nguyen-lieu", "Đất sét trắng Yên Bái", "Kho đất sét Bát Tràng"], ["tao-hinh", "Vuốt tay trên bàn xoay", "Xưởng tạo hình"]], note: "Nung 1.150 °C, giữ 2 giờ, làm nguội tự nhiên (số liệu cảm biến lò)" },
  { code: "GOM-BT-0006", scenario: "firing", daysAgo: 48, name: "Chum gốm men rạn Bát Tràng", stages: [["nguyen-lieu", "Đất sét trắng Yên Bái", "Kho đất sét Bát Tràng"], ["tao-hinh", "Đắp nặn thủ công", "Xưởng tạo hình"]], note: "Nung 1.150 °C, giữ 2 giờ, làm nguội tự nhiên (số liệu cảm biến lò)" },
  { code: "GOM-BT-0003", scenario: "fast-ramp", daysAgo: 42, name: "Đĩa gốm men ngọc Bát Tràng (gia nhiệt nhanh)", stages: [["nguyen-lieu", "Đất sét trắng Yên Bái", "Kho đất sét Bát Tràng"], ["tao-hinh", "Ép khuôn thủ công", "Xưởng tạo hình"]], note: "Mẻ nung tăng nhiệt quá nhanh" },
];

(async () => {
  const [tester, hoa, tuan, ocop, lua] = await Promise.all(["admin", "gom", "htx", "ocop", "lua"].map(token));

  // ---- Sản phẩm và mẻ nung có bằng chứng IoT ----
  for (const s of SAMPLES) {
    let detail = await api(tester, "GET", `/api/trace/products/${s.code}`);
    if (detail.status === 404) {
      must(await api(tester, "POST", "/api/trace/products", { code: s.code, name: s.name, category: "Gốm sứ", village: "Làng gốm Bát Tràng, Hà Nội", artisan: "Nghệ nhân Nguyễn Văn Hà", coop: "htx-demo" }), `tạo ${s.code}`);
      for (const [stage, note, location] of s.stages ?? []) must(await api(tester, "POST", `/api/trace/products/${s.code}/events`, { stage, note, location }), `công đoạn ${stage} của ${s.code}`);
      detail = await api(tester, "GET", `/api/trace/products/${s.code}`);
      log(`+ tạo sản phẩm ${s.code}`);
    }
    if (detail.json.events.some((e) => e.iot)) {
      log(`= ${s.code}: đã có bằng chứng nung, bỏ qua`);
      continue;
    }
    // chạy simulator ghi mẻ nung lùi về quá khứ (qua Keycloak, STS, cổng gác, Object Lock) rồi gắn vào công đoạn nung
    const out = execFileSync("node", ["backend/simulate-iot.js", "--post", "--scenario", s.scenario, "--days-ago", String(s.daysAgo)], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim().split("\n").pop();
    const win = JSON.parse(out);
    const r = must(await api(tester, "POST", `/api/trace/products/${s.code}/events`, { stage: "nung-hoan-thien", note: s.note, location: "Lò nung số 1", iot: { deviceId: win.deviceId, from: win.from, to: win.to } }), `gắn mẻ nung ${s.scenario}`);
    if (s.code === "GOM-BT-0001") orderKilnEvent(s.code); // sản phẩm mẫu đã có công đoạn nung bằng chữ: xếp mẻ có cảm biến ngay sau đó
    log(`+ ${s.code}: mẻ nung "${s.scenario}" -> ${r.events.find((e) => e.iot)?.insight?.verdict}`);
  }

  // ---- Ngành lụa: cùng nền tảng, chuỗi công đoạn riêng. Làng Vạn Phúc chủ yếu DỆT: tơ nhập từ nơi nuôi tằm (Bảo Lộc...), nên
  // nuôi tằm và ươm tơ nằm ở khâu nguyên liệu. Mẻ nhuộm có cảm biến bể nhuộm (dye-01) như gốm có cảm biến lò. ----
  const COMMON = [
    ["nguyen-lieu", "Tơ tằm nhập từ Bảo Lộc (Lâm Đồng), kiểm tra độ đều và độ bóng của sợi", "Kho tơ Vạn Phúc"],
    ["so-che", "Đánh ống, se sợi và mắc sợi chuẩn bị lên khung", "Xưởng chuẩn bị sợi"],
  ];
  const SILK = [
    {
      code: "LUA-VP-0008",
      name: "Khăn lụa tơ tằm nhuộm axit",
      scenario: "dye-ok",
      daysAgo: 43,
      before: [...COMMON, ["tao-hinh", "Dệt trên khung cửi, hoa văn đối xứng", "Xưởng dệt Vạn Phúc"]],
      dyeNote: "Chuội keo rồi nhuộm bằng thuốc nhuộm axit, nâng nhiệt từ từ, giữ khoảng 88 °C (số liệu cảm biến bể nhuộm)",
      after: [
        ["kiem-dinh", "Đạt chuẩn: thử giặt và ủi không phai màu", "Tổ kiểm định HTX"],
        ["dong-goi", "Gấp, ủi phẳng và đóng hộp giấy", "Kho đóng gói"],
      ],
    },
    {
      code: "LUA-VP-0011",
      name: "Khăn lụa tơ tằm họa tiết trúc",
      scenario: "dye-ok",
      daysAgo: 49,
      before: [...COMMON, ["tao-hinh", "Dệt họa tiết trúc trên khung cửi", "Xưởng dệt Vạn Phúc"]],
      dyeNote: "Chuội keo rồi nhuộm bằng thuốc nhuộm axit, nâng nhiệt từ từ, giữ khoảng 88 °C (số liệu cảm biến bể nhuộm)",
      after: [["kiem-dinh", "Đạt chuẩn: thử giặt và ủi không phai màu", "Tổ kiểm định HTX"]],
    },
    {
      code: "LUA-VP-0012",
      name: "Khăn lụa tơ tằm họa tiết cúc",
      scenario: "dye-ok",
      daysAgo: 50,
      before: [...COMMON, ["tao-hinh", "Dệt họa tiết cúc trên khung cửi", "Xưởng dệt Vạn Phúc"]],
      dyeNote: "Chuội keo rồi nhuộm bằng thuốc nhuộm axit, nâng nhiệt từ từ, giữ khoảng 88 °C (số liệu cảm biến bể nhuộm)",
      after: [["kiem-dinh", "Đạt chuẩn: thử giặt và ủi không phai màu", "Tổ kiểm định HTX"]],
    },
    {
      code: "LUA-VP-0013",
      name: "Khăn lụa tơ tằm trơn",
      scenario: "dye-ok",
      daysAgo: 51,
      before: [...COMMON, ["tao-hinh", "Dệt trơn trên khung cửi", "Xưởng dệt Vạn Phúc"]],
      dyeNote: "Chuội keo rồi nhuộm bằng thuốc nhuộm axit, nâng nhiệt từ từ, giữ khoảng 88 °C (số liệu cảm biến bể nhuộm)",
      after: [["kiem-dinh", "Đạt chuẩn: thử giặt và ủi không phai màu", "Tổ kiểm định HTX"]],
    },
    {
      code: "LUA-VP-0009",
      name: "Áo dài lụa Hà Đông họa tiết sen (nâng nhiệt nhanh)",
      scenario: "dye-fast",
      daysAgo: 44,
      before: [...COMMON, ["tao-hinh", "Dệt họa tiết sen trên khung, đường nét đối xứng", "Xưởng dệt Vạn Phúc"]],
      dyeNote: "Mẻ nhuộm nâng nhiệt quá nhanh",
      after: [],
    },
    {
      code: "LUA-VP-0010",
      name: "Lụa vân Hà Đông (mẻ nhuộm để sôi)",
      scenario: "dye-boil",
      daysAgo: 45,
      before: [...COMMON, ["tao-hinh", "Dệt lụa vân trên khung cơ khí", "Xưởng dệt Vạn Phúc"]],
      dyeNote: "Mẻ nhuộm có sự cố để nước sôi",
      after: [],
    },
  ];
  for (const s of SILK) {
    let d = await api(tester, "GET", `/api/trace/products/${s.code}`);
    if (d.status === 404) {
      must(await api(tester, "POST", "/api/trace/products", { code: s.code, name: s.name, category: "Lụa và dệt", village: "Làng lụa Vạn Phúc, Hà Đông", artisan: "Hợp tác xã lụa Vạn Phúc", coop: "htx-lua" }), `tạo ${s.code}`);
      for (const [stage, note, location] of s.before) must(await api(tester, "POST", `/api/trace/products/${s.code}/events`, { stage, note, location }), `công đoạn ${stage} của ${s.code}`);
      d = await api(tester, "GET", `/api/trace/products/${s.code}`);
      log(`+ tạo sản phẩm lụa ${s.code}`);
    }
    if (!d.json.events.some((e) => e.iot)) {
      const out = execFileSync("node", ["backend/simulate-iot.js", "--post", "--scenario", s.scenario, "--days-ago", String(s.daysAgo)], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim().split("\n").pop();
      const win = JSON.parse(out);
      const r = must(await api(tester, "POST", `/api/trace/products/${s.code}/events`, { stage: "nhuom-hoan-thien", note: s.dyeNote, location: "Bể nhuộm số 1", iot: { deviceId: win.deviceId, from: win.from, to: win.to } }), `gắn mẻ nhuộm ${s.scenario}`);
      for (const [stage, note, location] of s.after) must(await api(tester, "POST", `/api/trace/products/${s.code}/events`, { stage, note, location }), `công đoạn ${stage} của ${s.code}`);
      log(`+ ${s.code}: mẻ nhuộm "${s.scenario}" -> ${r.events.find((e) => e.iot)?.insight?.verdict}`);
    } else {
      log(`= ${s.code}: đã có bằng chứng nhuộm, bỏ qua`);
    }
  }

  // ---- Hồ sơ OCOP đã đi hết quy trình cho GOM-BT-0001 ----
  const apps = must(await api(ocop, "GET", "/api/trace/applications"), "đọc hồ sơ").applications;
  if (apps.some((a) => a.product_code === "GOM-BT-0001" || (a.product_name === "Bình gốm men rạn Bát Tràng" && a.state === "recognized"))) {
    log("= hồ sơ OCOP mẫu của GOM-BT-0001 đã có, bỏ qua");
  } else {
    const DOCS = ["phieu-dang-ky", "bao-cao-tu-danh-gia", "giay-phep-kinh-doanh", "anh-san-pham", "san-pham-mau"];
    const app = must(await api(hoa, "POST", "/api/trace/applications", { product_name: "Bình gốm men rạn Bát Tràng", product_group: "thu-cong-my-nghe", product_code: "GOM-BT-0001", description: "Bình gốm men rạn vuốt tay, nung 1.150 °C.", self_score: { A: 30, B: 20, C: 25 }, documents: DOCS }), "lập hồ sơ");
    const code = app.code;
    const img = await fetch(`${GW}/api/trace/applications/${code}/attachments?doc=anh-san-pham&name=${encodeURIComponent("anh-binh-gom.png")}`, { method: "POST", headers: { authorization: `Bearer ${hoa}`, "content-type": "image/png" }, body: png(480, 360, [192, 74, 31]) });
    if (img.status !== 201) throw new Error(`tải ảnh mẫu thất bại (HTTP ${img.status})`);
    must(await api(hoa, "POST", `/api/trace/applications/${code}/actions`, { action: "submit" }), "nộp hồ sơ");
    must(await api(tuan, "POST", `/api/trace/applications/${code}/actions`, { action: "approve", note: "Hồ sơ đầy đủ, đạt sơ duyệt." }), "sơ duyệt");
    must(await api(ocop, "POST", `/api/trace/applications/${code}/actions`, { action: "result", score: 75, decision_no: "Số 4325/QĐ-UBND", decided_at: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10) }), "ghi kết quả");
    log(`+ hồ sơ OCOP ${code}: nộp, sơ duyệt đạt, kết quả 4 sao (minh họa)`);
  }

  // ---- Hồ sơ OCOP cho một sản phẩm lụa (HTX lụa): nghệ nhân lua lập và nộp, quản trị sơ duyệt, cán bộ OCOP ghi kết quả ----
  const silkApps = must(await api(ocop, "GET", "/api/trace/applications"), "đọc hồ sơ lụa").applications;
  if (silkApps.some((a) => a.product_code === "LUA-VP-0008")) {
    log("= hồ sơ OCOP mẫu của LUA-VP-0008 đã có, bỏ qua");
  } else {
    const DOCS = ["phieu-dang-ky", "bao-cao-tu-danh-gia", "giay-phep-kinh-doanh", "anh-san-pham", "san-pham-mau"];
    const app = must(await api(lua, "POST", "/api/trace/applications", { product_name: "Khăn lụa tơ tằm nhuộm axit", product_group: "thu-cong-my-nghe", product_code: "LUA-VP-0008", description: "Khăn lụa dệt tay trên khung cửi, nhuộm tơ bằng thuốc nhuộm axit.", self_score: { A: 28, B: 20, C: 24 }, documents: DOCS }), "lập hồ sơ lụa");
    const code = app.code;
    const img = await fetch(`${GW}/api/trace/applications/${code}/attachments?doc=anh-san-pham&name=${encodeURIComponent("anh-khan-lua.png")}`, { method: "POST", headers: { authorization: `Bearer ${lua}`, "content-type": "image/png" }, body: png(480, 360, [150, 60, 90]) });
    if (img.status !== 201) throw new Error(`tải ảnh mẫu lụa thất bại (HTTP ${img.status})`);
    must(await api(lua, "POST", `/api/trace/applications/${code}/actions`, { action: "submit" }), "nộp hồ sơ lụa");
    must(await api(tester, "POST", `/api/trace/applications/${code}/actions`, { action: "approve", note: "Hồ sơ đầy đủ, đạt sơ duyệt." }), "sơ duyệt hồ sơ lụa");
    must(await api(ocop, "POST", `/api/trace/applications/${code}/actions`, { action: "result", score: 72, decision_no: "Số 4326/QĐ-UBND", decided_at: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10) }), "ghi kết quả lụa");
    log(`+ hồ sơ OCOP ${code}: nộp, sơ duyệt đạt, kết quả 4 sao (minh họa, ngành lụa)`);
  }

  // Căn ngày các công đoạn theo ngày đo của cảm biến (dữ liệu mẫu), chạy lặp lại an toàn
  for (const c of ["GOM-BT-0001", "GOM-BT-0002", "GOM-BT-0003", "GOM-BT-0004", "GOM-BT-0005", "GOM-BT-0006", "LUA-VP-0008", "LUA-VP-0009", "LUA-VP-0010", "LUA-VP-0011", "LUA-VP-0012", "LUA-VP-0013"]) alignEvents(c);

  // Sản phẩm mẫu thuộc về nghệ nhân của từng làng (do tester tạo nên mặc định thuộc tester): nhờ vậy hoa và lua tự thêm công đoạn,
  // in mã QR được trên chính sản phẩm của mình khi thử bằng tài khoản nghệ nhân (nghệ nhân chỉ sửa được sản phẩm của chính mình).
  try {
    sql("UPDATE products SET owner_username = 'gom' WHERE code LIKE 'GOM-BT-%' AND owner_username = 'admin'");
    sql("UPDATE products SET owner_username = 'lua' WHERE code LIKE 'LUA-VP-%' AND owner_username = 'admin'");
  } catch (e) {
    log(`  (không gán được chủ sở hữu sản phẩm mẫu: ${String(e.message).slice(0, 80)})`);
  }

  // ---- Sản phẩm & Hồ sơ OCOP mẫu cho tính năng Sổ thu chi không nhập tay (GOM-BT-2026) ----
  let demoProd = await api(hoa, "GET", "/api/trace/products/GOM-BT-2026");
  if (demoProd.status === 404) {
    must(
      await api(hoa, "POST", "/api/trace/products", {
        code: "GOM-BT-2026",
        name: "Bộ trà men lam vẽ tay Bát Tràng (Mẫu Sổ xưởng)",
        category: "Gốm sứ",
        village: "Làng gốm Bát Tràng, Hà Nội",
        artisan: "Chị Hoa (nghệ nhân gốm Bát Tràng)",
      }),
      "tạo sản phẩm mẫu GOM-BT-2026",
    );
    const stages2026 = [
      ["nguyen-lieu", "Đất sét trắng và cao lanh tinh luyện", "Kho nguyên liệu xưởng Hoa"],
      ["so-che", "Lọc, khử sắt và ủ đất 21 ngày", "Xưởng sơ chế"],
      ["tao-hinh", "Vuốt tay và vẽ hoa văn men lam cổ", "Xưởng tạo hình"],
      ["nung-hoan-thien", "Nung lò gas 1.180 °C giữ men trong và bóng", "Lò nung số 1"],
      ["kiem-dinh", "Kiểm định độ khít nắp ấm và độ đồng đều màu men", "Tổ kiểm định"],
      ["dong-goi", "Đóng hộp gỗ lót lụa, dán tem QR truy xuất", "Khu đóng gói"],
    ];
    for (const [stage, note, location] of stages2026) {
      must(await api(hoa, "POST", "/api/trace/products/GOM-BT-2026/events", { stage, note, location }), `công đoạn ${stage} GOM-BT-2026`);
    }
    log("+ tạo sản phẩm mẫu GOM-BT-2026 cho Sổ thu chi xưởng");
  } else {
    log("= GOM-BT-2026: đã có, bỏ qua");
  }

  const hoaEntries = must(await api(hoa, "GET", "/api/trace/v1/ledger/entries?product_code=GOM-BT-2026"), "đọc sổ GOM-BT-2026").entries;
  if (hoaEntries.length === 0) {
    // 1. Cách 4: Nạp hóa đơn điện tử XML QĐ 1450
    const xmlPrev = must(await api(hoa, "POST", "/api/trace/v1/ledger/import/preview", { mode: "einvoice_xml", sector: "gom", sample: true }), "preview XML mẫu");
    const xmlRows = xmlPrev.rows.map((r) => ({ ...r, product_code: "GOM-BT-2026", product_category: "Gốm sứ" }));
    must(await api(hoa, "POST", "/api/trace/v1/ledger/import/commit", { source_kind: "einvoice_xml", rows: xmlRows }), "commit XML mẫu");

    // 2. Cách 5: Quét/chọn QR lô hàng giao đại lý (ghi công đoạn phân phối + công nợ kèm reconcile_code)
    const disp = must(
      await api(hoa, "POST", "/api/trace/v1/ledger/dispatch-sale", {
        product_code: "GOM-BT-2026",
        quantity: 6,
        amount_vnd: 9_000_000,
        paid_amount_vnd: 4_000_000,
        counterparty_name: "Đại lý Gốm Việt Hà Nội",
        due_date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
        location: "Xuất kho Bát Tràng",
      }),
      "dispatch-sale GOM-BT-2026",
    );

    // 3. Cách 4: Nạp sao kê CSV (tự gạch nợ đại lý theo reconcile_code + tách phí sàn Shopee)
    const csvPrev = must(await api(hoa, "POST", "/api/trace/v1/ledger/import/preview", { mode: "bank_csv", sector: "gom", sample: true }), "preview CSV mẫu");
    must(await api(hoa, "POST", "/api/trace/v1/ledger/import/commit", { source_kind: "bank_csv", rows: csvPrev.rows }), "commit CSV mẫu");

    // 4. Cách 2: Tạo VietQR & ghi thu kênh Hội chợ OCOP (profile hanoi-langnghe-2026)
    const vqr = must(
      await api(hoa, "POST", "/api/trace/v1/ledger/vietqr", {
        bank_bin: "970436",
        account_no: "1012345678",
        amount_vnd: 2_800_000,
        product_code: "GOM-BT-2026",
        note: "Hoi cho OCOP Ha Noi",
      }),
      "vietqr GOM-BT-2026",
    );
    must(
      await api(hoa, "POST", "/api/trace/v1/ledger/entries", {
        profile: "hanoi-langnghe-2026",
        entry_type: "income",
        product_code: "GOM-BT-2026",
        channel: "hoi-cho-ocop",
        quantity: 2,
        unit_price_vnd: 1_400_000,
        amount_vnd: 2_800_000,
        paid_amount_vnd: 2_800_000,
        payment_method: "bank_transfer",
        note: `VietQR ${vqr.reconcile_code} tại Hội chợ OCOP Hà Nội`,
      }),
      "ghi thu VietQR hoi-cho-ocop",
    );
    log(`+ đã nạp 4 nguồn sổ tự động cho GOM-BT-2026 (mã đối soát ${disp.reconcile_code})`);
  } else {
    log("= dữ liệu sổ mẫu GOM-BT-2026 đã có, bỏ qua");
  }

  const hoaApps = must(await api(hoa, "GET", "/api/trace/applications"), "đọc hồ sơ của hoa").applications;
  if (!hoaApps.some((a) => a.product_code === "GOM-BT-2026")) {
    const DOCS_DRAFT = ["phieu-dang-ky", "bao-cao-tu-danh-gia", "giay-phep-kinh-doanh", "anh-san-pham", "san-pham-mau"];
    const draftApp = must(
      await api(hoa, "POST", "/api/trace/applications", {
        product_name: "Bộ trà men lam vẽ tay Bát Tràng (Mẫu Sổ xưởng)",
        product_group: "thu-cong-my-nghe",
        product_code: "GOM-BT-2026",
        description: "Hồ sơ mẫu đã đính kèm sẵn PDF tổng hợp doanh thu S1a-HKD (có SHA-256) xuất từ Sổ thu chi xưởng để người dùng thử nghiệm quy trình nộp & sơ duyệt.",
        self_score: { A: 32, B: 21, C: 26 },
        documents: DOCS_DRAFT,
      }),
      "tạo hồ sơ OCOP nháp mẫu GOM-BT-2026",
    );
    const imgUp = await fetch(`${GW}/api/trace/applications/${draftApp.code}/attachments?doc=anh-san-pham&name=${encodeURIComponent("anh-bo-tra-men-lam.png")}`, {
      method: "POST",
      headers: { authorization: `Bearer ${hoa}`, "content-type": "image/png" },
      body: png(480, 360, [36, 92, 138]),
    });
    if (imgUp.status !== 201) throw new Error(`tải ảnh mẫu GOM-BT-2026 thất bại (HTTP ${imgUp.status})`);
    const attOcop = must(
      await api(hoa, "POST", "/api/trace/v1/ledger/attach-ocop", {
        application_code: draftApp.code,
        doc_key: "minh-chung-khac",
        hide_counterparties: true,
      }),
      "đính kèm PDF doanh thu vào hồ sơ mẫu GOM-BT-2026",
    );
    log(`+ hồ sơ OCOP nháp mẫu ${draftApp.code} (GOM-BT-2026) đã đính kèm sẵn PDF doanh thu SHA-256 (${String(attOcop.sha256).slice(0, 12)}…)`);
  } else {
    log("= hồ sơ OCOP mẫu GOM-BT-2026 đã có, bỏ qua");
  }

  // Kiểm tra sổ thu chi xưởng & kích hoạt xuất Lakehouse (kể cả 2 dataset xu hướng ẩn danh)
  const hoaLedger = await api(hoa, "GET", "/api/trace/ledger/summary");
  if (hoaLedger.status === 200) {
    log(`= sổ thu chi mẫu của gom: ${hoaLedger.json.summary.entries_count} bút toán, doanh thu ${hoaLedger.json.summary.total_income_vnd.toLocaleString("en-US")} đ`);
  }
  const lakeExp = await api(tester, "POST", "/api/trace/lake/export");
  if (lakeExp.status === 200) {
    log(`+ đã xuất Lakehouse Parquet (${lakeExp.json.exported?.length ?? 0} bộ dữ liệu, gồm market_sales_weekly & qr_engagement_weekly)`);
  }

  log("\nXONG. Xem thử:");
  log("  Trang công khai (quét QR): http://localhost:3000/verify/GOM-BT-0001");
  log("  Sổ thu chi xưởng (tài khoản gom): http://localhost:3000/thu-nhap");
  log("  Trang Intelligence (xu hướng & lò nung): http://localhost:3000/intelligence");
})().catch((e) => {
  console.error("LỖI:", e.message);
  process.exit(1);
});
