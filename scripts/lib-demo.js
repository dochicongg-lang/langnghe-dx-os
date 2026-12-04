// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

function demoPassword(username, env) {
  const key = `DXOS_DEMO_${username.toUpperCase().replaceAll("-", "_")}_PASSWORD`;
  const password = process.env[key] ?? env?.[key] ?? readFileSync(join(__dirname, "..", ".env"), "utf8")
    .split(/\r?\n/).find((line) => line.startsWith(`${key}=`))?.slice(key.length + 1);
  if (!password || password.startsWith("change_me")) {
    throw new Error(`Thiếu mật khẩu demo hợp lệ cho ${username} (${key}). Chạy bash scripts/setup-demo-users.sh.`);
  }
  return password;
}

module.exports = { demoPassword };
