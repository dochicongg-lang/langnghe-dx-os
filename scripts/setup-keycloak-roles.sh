#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
# Áp dụng mô hình vai trò mới cho realm Keycloak ĐANG CHẠY (realm chỉ được import khi chưa tồn tại,
# nên sửa keycloak/dxos-realm.json không tự cập nhật realm cũ). Chạy lặp lại an toàn.
#
#   editor     nhân viên: tạo/sửa dữ liệu ứng dụng; MinIO đọc/ghi nhưng KHÔNG ghi/xóa trong iot/
#   readonly   chỉ xem
#   iot-writer thiết bị: chỉ ghi vào thư mục riêng của gateway trong iot/ (client riêng, mặc định `dxos-iot`),
#              không đọc, không gọi API nghiệp vụ. Thêm gateway khác: bash scripts/add-iot-gateway.sh <client>
#
# Dùng: bash scripts/setup-keycloak-roles.sh   (sau `docker compose up -d`)
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
. scripts/lib-keycloak.sh

kc_login

# Vai trò: NGUỒN DUY NHẤT là config/access.json (sinh danh sách bằng scripts/gen-access.js)
while IFS='|' read -r role_name role_desc; do
  ensure_role "$role_name" "$role_desc"
done < <(node scripts/gen-access.js roles)

# Thuộc tính "coop" (mã HTX) của người dùng -> claim "coop" trong JWT
enable_unmanaged_attributes
ensure_coop_mapper

# Gateway IoT mặc định (service account, không đăng nhập bằng người dùng)
ensure_iot_client "$KEYCLOAK_IOT_CLIENT_ID" "$KEYCLOAK_IOT_CLIENT_SECRET"
ensure_members_client "${KC_MEMBERS_CLIENT:-dxos-members}" "${KC_MEMBERS_SECRET:?thiếu KC_MEMBERS_SECRET trong .env (chạy bash scripts/upgrade.sh để tự bổ sung)}" # tính năng mời thành viên

# OTP (xác thực hai yếu tố) cho các vai trò có "mfa": true trong config/access.json (hiện: coop-officer), khi đăng nhập bằng trình duyệt
node scripts/setup-keycloak-mfa.js

# Xóa vai trò cũ cũng loại bỏ các ánh xạ còn lại của vai trò đó.
kc delete roles/readwrite -r "$R" >/dev/null 2>&1 || true

echo "OK: realm $R có vai trò từ config/access.json, claim coop, MFA và các client dịch vụ."
