#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
# Áp dụng theme đăng nhập "dxos" (keycloak/themes/dxos, gắn vào container qua docker-compose.yml) và các tính năng đăng nhập
# cho realm ĐANG CHẠY. Idempotent. Gồm: giao diện tiếng Việt (chỉ một ngôn ngữ nên không hiện hộp chọn ngôn ngữ và không phụ thuộc ngôn ngữ trình duyệt), "ghi nhớ đăng nhập", và chống dò mật khẩu
# (nhập sai 10 lần trong 15 phút thì khóa tạm, tăng dần 1 phút mỗi lần, tối đa 5 phút; KHÔNG khóa vĩnh viễn nên không gây kẹt demo).
# Dùng: bash scripts/setup-keycloak-login.sh [--mailpit]   (sau khi Keycloak chạy)
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
. scripts/lib-keycloak.sh

case "${1:-}" in
  "") ;;
  --mailpit)
    export KEYCLOAK_SMTP_HOST=mailpit KEYCLOAK_SMTP_PORT=1025 KEYCLOAK_SMTP_FROM=dxos@example.test
    export KEYCLOAK_SMTP_USER= KEYCLOAK_SMTP_PASSWORD= KEYCLOAK_SMTP_STARTTLS=false KEYCLOAK_SMTP_SSL=false
    ;;
  *) echo "Dùng: bash scripts/setup-keycloak-login.sh [--mailpit]" >&2; exit 2 ;;
esac

if [ -n "${KEYCLOAK_SMTP_HOST:-}" ]; then
  smtp_server=$(node -e '
    const {
      KEYCLOAK_SMTP_HOST: host, KEYCLOAK_SMTP_PORT: port = "587", KEYCLOAK_SMTP_FROM: from,
      KEYCLOAK_SMTP_USER: user = "", KEYCLOAK_SMTP_PASSWORD: password = "",
      KEYCLOAK_SMTP_STARTTLS: starttls = "true", KEYCLOAK_SMTP_SSL: ssl = "false",
    } = process.env;
    function fail(message) { console.error(message); process.exit(2); }
    if (!/^[^\s@]+@[^\s@]+$/.test(from ?? "")) fail("Cần KEYCLOAK_SMTP_FROM hợp lệ.");
    if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) fail("Cổng SMTP không hợp lệ.");
    if (![starttls, ssl].every((v) => /^(true|false)$/.test(v)) || (starttls === "true" && ssl === "true")) {
      fail("Chọn một chế độ TLS SMTP hoặc đặt cả hai thành false.");
    }
    if (Boolean(user) !== Boolean(password)) fail("Cần cả tên đăng nhập và mật khẩu SMTP.");
    if (user && starttls !== "true" && ssl !== "true") fail("Cần TLS khi dùng thông tin đăng nhập SMTP.");
    console.log(JSON.stringify({ host, port, from, starttls, ssl, auth: String(Boolean(user)), user, password }));
  ')
fi

kc_login
kc update "realms/$R" \
  -s loginTheme=dxos \
  -s displayName="Làng Nghề Số" \
  -s internationalizationEnabled=true \
  -s 'supportedLocales=["vi"]' \
  -s defaultLocale=vi \
  -s registrationAllowed=false \
  -s rememberMe=true \
  -s bruteForceProtected=true \
  -s permanentLockout=false \
  -s failureFactor=10 \
  -s maxDeltaTimeSeconds=900 \
  -s waitIncrementSeconds=60 \
  -s maxFailureWaitSeconds=300 >/dev/null
echo "OK: realm $R dùng theme đăng nhập dxos (tiếng Việt, ghi nhớ đăng nhập, khóa tạm khi nhập sai nhiều lần)"

if [ -n "${smtp_server:-}" ]; then
  reset_flow=dxos-password-reset
  current_flow=$(kc get "realms/$R" --fields resetCredentialsFlow | node -e 'console.log(JSON.parse(require("node:fs").readFileSync(0)).resetCredentialsFlow)')
  if [ "$current_flow" = "reset credentials" ] || [ "$current_flow" = "$reset_flow" ]; then
    flows=$(kc get authentication/flows -r "$R" --fields alias)
    if ! printf '%s' "$flows" | node -e 'process.exit(JSON.parse(require("node:fs").readFileSync(0)).some((f) => f.alias === process.argv[1]) ? 0 : 1)' "$reset_flow"; then
      kc create authentication/flows/reset%20credentials/copy -r "$R" -s "newName=$reset_flow"
    fi
    otp_execution=$(kc get "authentication/flows/$reset_flow/executions" -r "$R" | node -e '
      const executions = JSON.parse(require("node:fs").readFileSync(0));
      const otp = executions.find((e) => e.authenticationFlow && e.displayName.endsWith("Reset - Conditional OTP"));
      if (!otp) throw new Error("Không tìm thấy bước đặt lại OTP trong luồng khôi phục.");
      console.log(JSON.stringify({ id: otp.id, requirement: "DISABLED" }));
    ')
    kc update "authentication/flows/$reset_flow/executions" -r "$R" -n -b "$otp_execution"
    current_flow=$reset_flow
  fi
  printf '%s' "$smtp_server" | node -e '
    const smtpServer = JSON.parse(require("node:fs").readFileSync(0));
    console.log(JSON.stringify({ smtpServer, resetCredentialsFlow: process.argv[1], resetPasswordAllowed: true, verifyEmail: true }));
  ' "$current_flow" | docker exec -i dxos-keycloak /opt/keycloak/bin/kcadm.sh update "realms/$R" -f - >/dev/null
  echo "OK: đã bật xác minh email và quên mật khẩu cho realm $R."
fi
