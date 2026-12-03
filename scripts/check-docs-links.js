#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
"use strict";
/**
 * Kiểm tra mọi liên kết tương đối và ảnh nhúng trong các tệp Markdown được git theo dõi
 * không trỏ vào tệp/thư mục không tồn tại. Không phụ thuộc thư viện ngoài.
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");

function auditDocsLinks(root = ROOT) {
  const files = execFileSync("git", ["ls-files", "*.md"], { cwd: root })
    .toString("utf8")
    .split(/\r?\n/)
    .filter(Boolean);

  const broken = [];
  const linkRe = /!?\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g;

  for (const rel of files) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) continue;
    const rawText = fs.readFileSync(abs, "utf8");
    const cleanText = rawText
      .replace(/```[\s\S]*?```/g, "")
      .replace(/`[^`\n]*`/g, "");

    let match;
    while ((match = linkRe.exec(cleanText))) {
      const targetRaw = (match[1] ?? match[2] ?? "").trim();
      if (!targetRaw || /^(https?:|mailto:|#)/i.test(targetRaw)) continue;
      const withoutHash = targetRaw.split("#")[0].split("?")[0];
      if (!withoutHash) continue;

      let decoded = withoutHash;
      try {
        decoded = decodeURIComponent(withoutHash);
      } catch {
        // giữ nguyên nếu không phải chuỗi percent-encoded
      }

      const resolved = decoded.startsWith("/")
        ? path.join(root, decoded.slice(1))
        : path.resolve(path.dirname(abs), decoded);

      if (!fs.existsSync(resolved)) {
        broken.push(`${rel} -> ${targetRaw}`);
      }
    }
  }

  return { ok: broken.length === 0, checked: files.length, broken };
}

module.exports = { auditDocsLinks };

if (require.main === module) {
  const res = auditDocsLinks(ROOT);
  if (!res.ok) {
    console.error("KHÔNG ĐẠT kiểm tra liên kết Markdown:");
    for (const item of res.broken) console.error(`  - ${item}`);
    process.exit(1);
  }
  console.log(`OK: Đã kiểm tra ${res.checked} tệp Markdown, không có liên kết nội bộ bị gãy.`);
}
