#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
# Nạp quy trình hỗ trợ hồ sơ OCOP qua REST nội bộ trong container Flowable.
# Idempotent: tên bản triển khai gắn mã băm nội dung tệp; chỉ nạp khi nội dung đổi (sửa BPMN thì chạy lại để có phiên bản mới).
# Dùng: bash scripts/setup-ocop-workflow.sh   (sau khi hệ thống và scripts/setup-keycloak-roles.sh đã chạy)
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

FILE="workflows/dxos-ocop-support.bpmn20.xml"
HASH=$(sha256sum "$FILE" | cut -c1-8)
NAME="dxos-ocop-support-$HASH"

: "${FLOWABLE_ADMIN_USER:?}" "${FLOWABLE_ADMIN_PASSWORD:?}"
# Container thiết lập ngắn hạn dùng loopback của Flowable, không đưa thông tin đăng nhập vào trace-api đang chạy.
docker run --rm -i --network container:dxos-flowable \
  --env FLOWABLE_ADMIN_USER --env FLOWABLE_ADMIN_PASSWORD dxos/trace-api:local node -e '
const { readFileSync } = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");
const name = process.argv[1];
const xml = readFileSync(0);
const url = "http://127.0.0.1:8080/flowable-rest/service/repository/deployments";
const { FLOWABLE_ADMIN_USER: user, FLOWABLE_ADMIN_PASSWORD: password } = process.env;
const headers = { Authorization: "Basic " + Buffer.from(`${user}:${password}`).toString("base64") };

async function deploy() {
  let exists;
  for (let attempt = 0; attempt < 20; attempt++) {
    exists = await fetch(`${url}?name=${encodeURIComponent(name)}`, { headers, signal: AbortSignal.timeout(3000) }).catch(() => null);
    if (exists && exists.status < 500) break;
    if (exists) await exists.body?.cancel();
    await delay(2000);
  }
  if (!exists?.ok) throw new Error(`Flowable không sẵn sàng để nạp quy trình (${exists?.status ?? "không kết nối được"})`);
  const deployments = await exists.json();
  if (deployments.data.some((item) => item.name === name)) {
    console.log(`OK quy trình OCOP đã có (${name})`);
    return;
  }
  const body = new FormData();
  // Flowable lấy tên triển khai từ tên tệp BPMN trong phần multipart.
  body.set("file", new Blob([xml], { type: "application/xml" }), `${name}.bpmn20.xml`);
  const response = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(30000) });
  if (response.status !== 201) throw new Error(`Nạp quy trình thất bại (HTTP ${response.status})`);
  const deployment = await response.json();
  if (deployment.name !== name) throw new Error(`Flowable lưu tên triển khai khác dự kiến (${deployment.name})`);
  console.log(`OK đã nạp quy trình OCOP (${name})`);
}

deploy().catch((error) => { console.error(error.message); process.exitCode = 1; });
' "$NAME" < "$FILE"
