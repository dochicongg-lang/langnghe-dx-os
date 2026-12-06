#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
# Triển khai nhanh hệ thống DX-OS Làng Nghề Số lên VPS Linux với tên miền thật & Caddy HTTPS.
#
# Cách dùng:
#   bash scripts/deploy-vps.sh <ten-mien> [--mode demo|prod] [--full] [--seed] [--no-build]
#
# Ví dụ:
#   bash scripts/deploy-vps.sh langnghe.id.vn --mode demo --seed          # VPS 4 GB RAM, giữ dữ liệu mẫu để trình diễn
#   bash scripts/deploy-vps.sh truyxuat.example.vn --mode prod --full     # VPS 8 GB RAM, vận hành thật (COMPLIANCE + ClamAV)
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/lib-env.sh

usage() {
  sed -n '4,11p' "$0"
}

DOMAIN=""
MODE="demo"
FULL=0
SEED=0
NO_BUILD=0

while [ $# -gt 0 ]; do
  case "$1" in
    --mode)
      MODE="${2:-}"
      [ -n "$MODE" ] || { echo "Thiếu giá trị cho --mode (demo hoặc prod)"; exit 1; }
      shift 2
      ;;
    --full) FULL=1; shift ;;
    --seed) SEED=1; shift ;;
    --no-build) NO_BUILD=1; shift ;;
    -h|--help) usage; exit 0 ;;
    -*)
      echo "Tùy chọn không hợp lệ: $1"
      usage
      exit 1
      ;;
    *)
      if [ -z "$DOMAIN" ]; then
        DOMAIN="$1"
        shift
      else
        echo "Tham số dư thừa: $1"
        usage
        exit 1
      fi
      ;;
  esac
done

[[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$ ]] || {
  echo "Tên miền không hợp lệ: '${DOMAIN:-trống}' (ví dụ: truyxuat.langnghe.vn, không kèm https:// hay dấu /)"
  exit 1
}
case "$MODE" in
  demo|prod) ;;
  *) echo "--mode chỉ nhận 'demo' hoặc 'prod' (nhận: $MODE)"; exit 1 ;;
esac

if [ "$MODE" = "prod" ] && [ "$FULL" = 0 ]; then
  echo "LỖI: Chế độ --mode prod bắt buộc kèm --full để bật quét mã độc ClamAV (CLAMAV_REQUIRED=true)."
  echo "Chạy lại: bash scripts/deploy-vps.sh $DOMAIN --mode prod --full"
  echo "Nếu đang dựng bản trình diễn trên VPS 4 GB RAM, hãy dùng: --mode demo"
  exit 1
fi

command -v docker >/dev/null || { echo "Chưa cài Docker Engine"; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker daemon chưa chạy"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Thiếu Docker Compose v2 (docker compose)"; exit 1; }

gen_hex48() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 24
  elif command -v node >/dev/null 2>&1; then
    node -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))"
  else
    rand_secret
  fi
}

upsert_env() {
  local key="$1" val="$2" file=".env"
  if grep -qE "^${key}=" "$file"; then
    local tmp="${file}.tmp"
    awk -v k="$key" -v v="$val" 'BEGIN{FS=OFS="="} $1==k {$0=k "=" v} {print}' "$file" > "$tmp" && mv "$tmp" "$file"
  else
    printf '%s=%s\n' "$key" "$val" >> "$file"
  fi
}

get_env() {
  local key="$1"
  grep -E "^${key}=" .env | tail -n1 | cut -d= -f2- || true
}

echo "==> [1/6] Chuẩn bị tệp .env từ .env.example"
sync_env .env.example .env >/dev/null || true

# Thay mọi mật khẩu mẫu/yếu còn sót trong .env trước lần chạy đầu tiên
replace_if_weak() {
  local key="$1" weak_re="$2" cur
  cur="$(get_env "$key")"
  if [ -z "$cur" ] || [[ "$cur" =~ $weak_re ]]; then
    upsert_env "$key" "$(gen_hex48)"
    echo "  + Đã sinh bí mật mạnh mới cho $key"
  fi
}

replace_if_weak POSTGRES_PASSWORD '^(postgres|change_me.*|secret|password|123456.*)$'
replace_if_weak MINIO_ROOT_PASSWORD '^(minioadmin123|minioadmin|change_me.*|secret|password)$'
replace_if_weak KEYCLOAK_ADMIN_PASSWORD '^(admin|change_me.*|secret|password)$'
replace_if_weak FLOWABLE_ADMIN_PASSWORD '^(rest-admin|change_me.*|secret|password)$'
replace_if_weak VIETQR_CALLBACK_PASS '^(vietqr-demo.*|change_me.*|demo.*)$'
replace_if_weak VIETQR_WEBHOOK_SECRET '^(vietqr-demo.*|change_me.*|demo.*)$'

for k in POSTGRES_PASSWORD MINIO_ROOT_PASSWORD KEYCLOAK_ADMIN_PASSWORD FLOWABLE_ADMIN_PASSWORD \
  KEYCLOAK_CLIENT_SECRET KEYCLOAK_IOT_CLIENT_SECRET TRACE_S3_PASSWORD TRACE_DOCS_PASSWORD \
  LAKE_S3_PASSWORD ANCHOR_S3_PASSWORD AUDIT_INGEST_KEY FLOWABLE_PROXY_KEY APISIX_ADMIN_KEY APISIX_VIEWER_KEY; do
  cur="$(get_env "$k")"
  if [[ "$cur" == change_me* ]]; then
    upsert_env "$k" "$(gen_hex48)"
  fi
done

echo "==> [2/6] Ghi cấu hình tên miền & profile triển khai (${MODE}, full=${FULL})"
upsert_env CADDY_DOMAIN "$DOMAIN"
upsert_env FRONTEND_ORIGIN "https://$DOMAIN"
upsert_env KC_HOSTNAME_URL "https://$DOMAIN"
upsert_env COMPOSE_FILE "docker-compose.yml:docker-compose.prod.yml"
if [ "$FULL" = 1 ]; then
  upsert_env COMPOSE_PROFILES "full"
else
  upsert_env COMPOSE_PROFILES "prod"
fi

if [ "$MODE" = "prod" ]; then
  upsert_env IOT_LOCK_MODE "COMPLIANCE"
  upsert_env IOT_LOCK_CONFIRM_COMPLIANCE "yes"
  upsert_env CLAMAV_REQUIRED "true"
  if [ "$(get_env KEYCLOAK_ADMIN)" = "admin" ]; then
    upsert_env KEYCLOAK_ADMIN "dxos-admin"
    echo "  + Đã đổi KEYCLOAK_ADMIN mặc định thành dxos-admin"
  fi
else
  upsert_env IOT_LOCK_MODE "GOVERNANCE"
  if [ "$FULL" = 1 ]; then
    upsert_env CLAMAV_REQUIRED "true"
  else
    upsert_env CLAMAV_REQUIRED "false"
  fi
fi

chmod 600 .env 2>/dev/null || true

if [ "$FULL" = 1 ] && [ -r /proc/meminfo ]; then
  mem_kb=$(awk '/^MemTotal:/{print $2}' /proc/meminfo)
  swap_kb=$(awk '/^SwapTotal:/{print $2}' /proc/meminfo)
  if [ "${mem_kb:-0}" -le 4800000 ] && [ "${swap_kb:-0}" -lt 1000000 ]; then
    echo "CẢNH BÁO: Máy chỉ có ~$((mem_kb / 1024)) MB RAM và ít swap ($((swap_kb / 1024)) MB)."
    echo "  Nên tạo trước 4 GB swap (sudo fallocate -l 4G /swapfile ...) để ClamAV chạy ổn định trên VPS 4 GB."
  fi
fi

UPGRADE_ARGS=(--skip-check)
[ "$MODE" = "demo" ] && UPGRADE_ARGS+=(--demo)

if [ "$FULL" = 1 ] && [ "$NO_BUILD" = 0 ]; then
  echo "==> [2b/6] Dựng sẵn image trước khi bật ClamAV (tiết kiệm RAM trên VPS 4 GB)"
  set -a; . ./.env; set +a
  docker compose stop clamav >/dev/null 2>&1 || true
  docker compose --profile full build trace-api frontend iot-mqtt-bridge
  UPGRADE_ARGS+=(--no-build)
elif [ "$NO_BUILD" = 1 ]; then
  UPGRADE_ARGS+=(--no-build)
fi

echo "==> [3/6] Dựng dịch vụ và thiết lập Keycloak / APISIX / Flowable"
bash scripts/upgrade.sh "${UPGRADE_ARGS[@]}"

echo "==> [4/6] Cập nhật URL công khai HTTPS & CORS cho $DOMAIN"
bash scripts/set-public-urls.sh "https://$DOMAIN"
bash scripts/setup-apisix-routes.sh >/dev/null
docker compose up -d caddy >/dev/null

if [ "$FULL" = 1 ]; then
  echo "  chờ dxos-clamav nạp cơ sở dữ liệu mẫu virus (tối đa ~5 phút lần đầu)..."
  for i in $(seq 1 60); do
    cs=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' dxos-clamav 2>/dev/null || echo none)
    [ "$cs" = "healthy" ] && { echo "  dxos-clamav sẵn sàng (healthy)"; break; }
    [ "$i" = 60 ] && { echo "CẢNH BÁO: dxos-clamav chưa healthy (trạng thái: $cs); xem docker logs dxos-clamav"; }
    sleep 5
  done
fi

if [ "$MODE" = "demo" ] && [ "$SEED" = 1 ]; then
  echo "==> [5/6] Nạp dữ liệu trình diễn mẫu (seed-demo.js)"
  node scripts/seed-demo.js
else
  echo "==> [5/6] Bỏ qua seed-demo.js (MODE=$MODE, SEED=$SEED)"
fi

echo "==> [6/6] Rà soát cấu hình bằng scripts/prod-check.js"
if [ "$MODE" = "prod" ]; then
  node scripts/prod-check.js --env .env
else
  node scripts/prod-check.js --env .env || echo "Lưu ý: Chế độ demo giữ GOVERNANCE/tài khoản trình diễn để kiểm thử."
fi

echo
echo "HOÀN TẤT TRIỂN KHAI HTTPS:"
echo "  - Trang công khai:  https://$DOMAIN/gioi-thieu"
echo "  - Danh mục SP:      https://$DOMAIN/san-pham"
echo "  - Tra cứu QR mẫu:   https://$DOMAIN/verify/GOM-BT-0001"
echo "  - Đăng nhập SSO:    https://$DOMAIN"
