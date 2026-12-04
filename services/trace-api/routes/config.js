// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { HttpError, send, sendText, readJson, getUser } = require("../http-util");

function findOpenApiFile() {
  const candidates = [
    process.env.OPENAPI_FILE,
    path.join(__dirname, "..", "openapi.yaml"),
    path.join(__dirname, "..", "..", "..", "openapi.yaml"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

const DOCS_HTML = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Làng Nghề Số · DX-OS OpenAPI 3.1</title>
  </head>
  <body>
    <script id="api-reference" data-url="./openapi.yaml"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>
`;

const TRUST_BADGE_JS = `/* SPDX-License-Identifier: Apache-2.0 */
(function(){
  if (customElements.get("dxos-trust-badge")) return;
  class DxosTrustBadge extends HTMLElement {
    connectedCallback() {
      const code = (this.getAttribute("code") || "").trim();
      const base = (this.getAttribute("api-base") || "").replace(/\\/+$/, "");
      const inline = this.hasAttribute("inline");
      const root = this.attachShadow({ mode: "open" });
      if (!code) { root.innerHTML = "<p>Thiếu mã sản phẩm</p>"; return; }
      root.innerHTML = '<div style="font-family:system-ui,sans-serif;border:1px solid #e7e5e4;border-radius:12px;padding:12px;background:#faf8f5;font-size:13px;color:#292524">Đang xác thực từ DX-OS...</div>';
      fetch(base + "/api/public/trace/" + encodeURIComponent(code))
        .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function(d){
          var p = d.product || d || {};
          var ocop = d.ocop && d.ocop.official ? d.ocop.official : null;
          var fire = (d.events || []).slice().reverse().find(function(e){ return e.insight; });
          var v = fire && fire.insight ? fire.insight.verdict : "none";
          var vText = v === "ok" ? "Đạt chuẩn cảm biến IoT" : v === "warn" ? "Cần xem lại số liệu" : v === "alert" ? "Cảnh báo bất thường" : "Chưa có dữ liệu IoT";
          var vBg = v === "ok" ? "#ecfdf5;color:#065f46" : v === "warn" ? "#fffbeb;color:#92400e" : v === "alert" ? "#fef2f2;color:#991b1b" : "#f5f5f4;color:#44403c";
          var esc = function(s){ return String(s || "").replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); };
          var boxStyle = inline
            ? "font-family:system-ui,sans-serif;border-top:1px solid #e7e5e4;padding-top:12px;color:#1c1917;line-height:1.45"
            : "font-family:system-ui,sans-serif;border:1px solid #d6d3d1;border-radius:12px;padding:14px;background:#fff;color:#1c1917;line-height:1.45";
          root.innerHTML =
            '<div style="' + boxStyle + '">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">' +
                '<span style="font-size:11px;font-weight:700;letter-spacing:.03em;color:#c04a1f;text-transform:uppercase">Xác thực Làng Nghề Số</span>' +
                '<span style="font-size:11px;font-family:monospace;color:#57534e">' + esc(p.code || code) + '</span>' +
              '</div>' +
              '<div style="font-weight:600;font-size:14px;margin-bottom:4px">' + esc(p.name) + '</div>' +
              '<div style="font-size:12px;color:#57534e;margin-bottom:10px">' + esc(p.artisan || p.village) + '</div>' +
              '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">' +
                '<span style="font-size:11px;font-weight:600;padding:3px 8px;border-radius:999px;background:' + vBg + '">' + esc(vText) + '</span>' +
                (ocop ? '<span style="font-size:11px;font-weight:600;padding:3px 8px;border-radius:999px;background:#fef3c7;color:#92400e">★ OCOP ' + esc(ocop.stars) + ' sao</span>' : '') +
              '</div>' +
              '<div style="display:flex;gap:10px;font-size:12px">' +
                '<a href="' + base + '/verify/' + encodeURIComponent(p.code || code) + '" target="_blank" style="color:#c04a1f;font-weight:600;text-decoration:none">Xem truy xuất →</a>' +
                (p.gs1 && p.gs1.epcis_url ? '<a href="' + esc(p.gs1.epcis_url) + '" target="_blank" style="color:#57534e;text-decoration:none">EPCIS JSON-LD</a>' : '') +
              '</div>' +
            '</div>';
        })
        .catch(function(){
          root.innerHTML = '<div style="font-family:system-ui,sans-serif;border:1px solid #fecaca;border-radius:12px;padding:12px;background:#fef2f2;font-size:12px;color:#991b1b">Không xác thực được mã ' + code + '</div>';
        });
    }
  }
  customElements.define("dxos-trust-badge", DxosTrustBadge);
})();
`;

function sandboxScenario(scenario) {
  const now = Date.now();
  const baseCurve = Array.from({ length: 24 }, (_, i) => {
    const t = now - (24 - i) * 1800_000;
    const temp = i < 12 ? 120 + i * 85 : i < 18 ? 1140 + (i % 2) * 12 : 1140 - (i - 18) * 110;
    return [t, temp];
  });
  const makeIot = (curve, max, flags = []) => ({
    count: curve.length,
    max,
    curve,
    quality: { coverage: 1, flags },
  });
  if (scenario === "curve-replay") {
    return { iot: makeIot(baseCurve, 1152), opts: { peerCurves: [baseCurve], checkSynthetic: true } };
  }
  if (scenario === "synthetic-smooth") {
    const smooth = Array.from({ length: 24 }, (_, i) => [now - (24 - i) * 1800_000, 150 + i * 42]);
    return { iot: makeIot(smooth, 1116), opts: { peerCurves: [], checkSynthetic: true } };
  }
  if (scenario === "overheat") {
    const hot = baseCurve.map(([t, v], i) => [t, i >= 12 && i < 18 ? v + 220 : v]);
    return { iot: makeIot(hot, 1372), opts: { peerCurves: [], checkSynthetic: true } };
  }
  return { iot: makeIot(baseCurve, 1152), opts: { peerCurves: [], checkSynthetic: true } };
}

/** Tuyến hệ thống, cấu hình ngành, OpenAPI/Scalar docs, hồ sơ bản thân và trợ lý AI theo vai trò. */
function createConfigRoutes(ctx) {
  const { access, ACCESS, SECTORS, sectors, assistant, ASSISTANT, ASSISTANT_INDEXES, assistantContext, kiln, KILN } = ctx;

  return async function handleConfig(req, res, parts, _url, m) {
    if (m === "GET" && parts[0] === "healthz") {
      send(res, 200, { status: "ok" });
      return true;
    }

    if (m === "GET" && ((parts.length === 1 && parts[0] === "openapi.yaml") || (parts.length === 2 && parts[0] === "public" && parts[1] === "openapi.yaml"))) {
      const file = findOpenApiFile();
      if (!file) throw new HttpError(404, "Chưa tìm thấy đặc tả openapi.yaml");
      sendText(res, 200, fs.readFileSync(file, "utf8"), "application/yaml; charset=utf-8");
      return true;
    }

    if (m === "GET" && ((parts.length === 1 && parts[0] === "docs") || (parts.length === 2 && parts[0] === "public" && parts[1] === "docs"))) {
      sendText(res, 200, DOCS_HTML, "text/html; charset=utf-8");
      return true;
    }

    if (m === "GET" && ((parts.length === 1 && parts[0] === "trust-badge.js") || (parts.length === 2 && parts[0] === "public" && parts[1] === "trust-badge.js"))) {
      sendText(res, 200, TRUST_BADGE_JS, "application/javascript; charset=utf-8");
      return true;
    }

    if ((m === "GET" || m === "POST") && parts.length === 3 && parts[0] === "public" && parts[1] === "sandbox" && parts[2] === "anti-fraud") {
      if (!kiln || !KILN) throw new HttpError(503, "Chưa cấu hình bộ phân tích lò nung");
      const body = m === "POST" ? await readJson(req) : {};
      const scenario = String(_url.searchParams.get("scenario") ?? body?.scenario ?? "ok");
      const profile = kiln.pickProfile(KILN, "Gốm sứ");
      const { iot, opts } = sandboxScenario(scenario);
      const result = kiln.analyze(iot, profile, opts);
      send(res, 200, { scenario, profile: profile.name, ...result });
      return true;
    }

    if (parts[0] === "me" && parts.length === 1 && m === "GET") {
      const user = getUser(req);
      if (!access.canApi(ACCESS, user.roles)) throw new HttpError(403, "Vai trò của bạn không dùng được API này");
      send(res, 200, {
        username: user.name,
        roles: user.roles,
        coop: user.coop,
        permissions: access.permissionsOf(ACCESS, user.roles),
        pages: access.pagesOf(ACCESS, user.roles),
      });
      return true;
    }

    if (parts[0] === "sectors" && parts.length === 1 && m === "GET") {
      const user = getUser(req);
      if (!access.canApi(ACCESS, user.roles)) throw new HttpError(403, "Vai trò của bạn không dùng được API này");
      send(res, 200, sectors.publicView(SECTORS));
      return true;
    }

    if (parts[0] === "assistant" && parts[1] === "meta" && parts.length === 2 && m === "GET") {
      const user = getUser(req);
      if (!access.canApi(ACCESS, user.roles)) throw new HttpError(403, "Vai trò của bạn không dùng được API này");
      const { persona, roleLabel } = assistant.resolvePersona(access, ACCESS, user);
      const canAudit = Boolean(access.scopeFor(ACCESS, user.roles, "audit.read"));
      const llmEnabled = Boolean(String(process.env.OLLAMA_URL ?? "").trim() || String(process.env.LLM_API_URL ?? "").trim());
      const privacyMode = assistant.resolvePrivacyMode({
        ollamaUrl: process.env.OLLAMA_URL,
        llmApiUrl: process.env.LLM_API_URL,
      });
      send(res, 200, assistant.personaMeta(persona, roleLabel, { llmEnabled, canAudit, privacyMode }));
      return true;
    }

    if (parts[0] === "assistant" && parts[1] === "ask" && parts.length === 2 && m === "POST") {
      const user = getUser(req);
      if (!access.canApi(ACCESS, user.roles)) throw new HttpError(403, "Vai trò của bạn không dùng được API này");
      const body = await readJson(req);
      const { persona, roleLabel } = assistant.resolvePersona(access, ACCESS, user);
      let liveData = null;
      if (assistantContext) {
        try {
          liveData = persona === "admin"
            ? await assistantContext.loadAdminContext(user)
            : await assistantContext.loadProducerContext(user);
        } catch (e) {
          console.error("[trace-api] lỗi nạp ngữ cảnh trợ lý:", e.message);
        }
      }
      const reply = await assistant.answerForPersona({
        indexes: ASSISTANT_INDEXES ?? { all: ASSISTANT },
        persona,
        roleLabel,
        question: body?.question,
        history: body?.history,
        liveData,
        timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 25000),
        ollamaUrl: process.env.OLLAMA_URL,
        ollamaModel: process.env.OLLAMA_MODEL,
        llmApiUrl: process.env.LLM_API_URL,
        llmApiKey: process.env.LLM_API_KEY,
        llmModel: process.env.LLM_MODEL,
      });
      send(res, 200, reply);
      return true;
    }

    if (parts[0] === "public" && parts[1] === "assistant" && parts[2] === "ask" && parts.length === 3 && m === "POST") {
      const body = await readJson(req);
      let liveData = { product: null };
      if (assistantContext && body?.productCode) {
        try {
          liveData = await assistantContext.loadBuyerContext(body.productCode);
        } catch (e) {
          console.error("[trace-api] lỗi nạp ngữ cảnh người mua:", e.message);
        }
      }
      const reply = await assistant.answerForPersona({
        indexes: ASSISTANT_INDEXES ?? { all: ASSISTANT },
        persona: "buyer",
        roleLabel: "Người mua",
        question: body?.question,
        history: body?.history,
        liveData,
        timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 25000),
        ollamaUrl: process.env.OLLAMA_URL,
        ollamaModel: process.env.OLLAMA_MODEL,
        llmApiUrl: process.env.LLM_API_URL,
        llmApiKey: process.env.LLM_API_KEY,
        llmModel: process.env.LLM_MODEL,
      });
      send(res, 200, reply);
      return true;
    }

    return false;
  };
}

module.exports = { createConfigRoutes };
