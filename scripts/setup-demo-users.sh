#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
# Tạo tài khoản demo trong realm đã thiết lập. --full thêm tài khoản dành cho kiểm thử tích hợp.
# --rotate cập nhật mật khẩu tài khoản demo đã có. --disable-extra tắt hai tài khoản dành riêng cho kiểm thử.
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/lib-env.sh

FULL=0; ROTATE=0; DISABLE_EXTRA=0
for arg in "$@"; do
  case "$arg" in
    --full) FULL=1 ;;
    --rotate) ROTATE=1 ;;
    --disable-extra) DISABLE_EXTRA=1 ;;
    *) echo "Dùng: bash scripts/setup-demo-users.sh [--full] [--rotate] [--disable-extra]" >&2; exit 2 ;;
  esac
done
if [ "$FULL" = 1 ] && [ "$DISABLE_EXTRA" = 1 ]; then
  echo "Chọn một trong hai tùy chọn --full hoặc --disable-extra." >&2
  exit 2
fi

[ -f .env ] || { echo "Thiếu .env. Chạy bash scripts/upgrade.sh trước." >&2; exit 1; }
sync_env .env.example .env >/dev/null
set -a; . ./.env; set +a
. scripts/lib-keycloak.sh

rows=$(node -e 'for(const u of require("./scripts/demo-users.json")) console.log([u.username,u.role,u.coop??"",u.testOnly?"1":"0"].join("|"))')
while IFS='|' read -r username role coop test_only; do
  if [ "$test_only" = 1 ] && [ "$FULL" = 0 ] && { [ "$DISABLE_EXTRA" = 0 ] || [ "$ROTATE" = 0 ]; }; then continue; fi
  node -e 'require("./scripts/lib-demo").demoPassword(process.argv[1])' "$username"
done <<< "$rows"

kc_login
while IFS='|' read -r username role coop test_only; do
  if [ "$test_only" = 1 ] && [ "$FULL" = 0 ] && [ "$DISABLE_EXTRA" = 0 ]; then continue; fi
  email="$username@dxos.local"
  user=$(kc get users -r "$R" -q "username=$username" -q exact=true --fields id,email,enabled)
  account=$(node -e '
    const [user] = JSON.parse(process.argv[1]);
    if (!user) process.exit(0);
    if (user.email !== process.argv[2]) throw new Error(`Email không khớp tài khoản demo ${process.argv[2]}`);
    console.log(`${user.id}|${user.enabled}`);
  ' "$user" "$email")
  IFS='|' read -r id enabled <<< "$account"
  password_name="${username//-/_}"
  password_key="DXOS_DEMO_${password_name^^}_PASSWORD"

  if [ "$test_only" = 1 ] && [ "$DISABLE_EXTRA" = 1 ]; then
    if [ -n "$id" ]; then
      kc update "users/$id" -r "$R" -s enabled=false
      if [ "$ROTATE" = 1 ]; then kc set-password -r "$R" --username "$username" --new-password "${!password_key}"; fi
    fi
    continue
  fi

  if [ -z "$id" ]; then
    id=$(kc create users -i -r "$R" -s "username=$username" -s enabled=false -s emailVerified=true -s "email=$email" \
      -s "firstName=$username" -s lastName=- | tr -d '\r')
    enabled=false
  fi

  if [ "$enabled" = false ] || [ "$ROTATE" = 1 ]; then
    kc set-password -r "$R" --username "$username" --new-password "${!password_key}"
  fi
  kc add-roles -r "$R" --uusername "$username" --rolename "$role"
  if [ -n "$coop" ]; then kc update "users/$id" -r "$R" -s "attributes.coop=[\"$coop\"]"; fi
  kc update "users/$id" -r "$R" -s enabled=true -s "firstName=$username" -s lastName=-
done <<< "$rows"

echo "OK: đã cấu hình tài khoản demo cho realm $R. Mật khẩu đọc từ .env."
