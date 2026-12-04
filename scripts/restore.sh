#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
# Nạp bản sao lưu vào vùng tạm trước khi thay dữ liệu đang phục vụ. Giữ bản cũ để phục hồi nếu chuyển đổi lỗi.
#
# Chỉ dùng trên Engine QA riêng, với nhãn org.dxos.environment=qa ở daemon, PostgreSQL và MinIO.
# Dùng: bash scripts/restore.sh <backup> --context <context> --engine-id <ID> --project <project> --yes
# Kiểm tra chỉ đọc: thay <backup> và --yes bằng --check-target.
# Kiểm tra sau lỗi: thay <backup> và --yes bằng --check-recovery --run-id <12 ký tự hex>.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
SUM="sha256sum"; command -v sha256sum >/dev/null 2>&1 || SUM="shasum -a 256" # macOS không có sha256sum

fail() { printf 'LỖI: %s\n' "$*" >&2; exit 1; }

SRC=""
YES=0
CHECK_TARGET=0
CHECK_RECOVERY=0
recovery_id=""
context=""
engine_id=""
project=""
while (( $# )); do
  case "$1" in
    --yes) YES=1 ;;
    --check-target) CHECK_TARGET=1 ;;
    --check-recovery) CHECK_RECOVERY=1 ;;
    --context|--engine-id|--project|--run-id)
      (( $# >= 2 )) && [[ "$2" != -* ]] || fail "Thiếu giá trị cho $1."
      case "$1" in
        --context) [[ -z "$context" ]] || fail "Context bị lặp."; context=$2 ;;
        --engine-id) [[ -z "$engine_id" ]] || fail "Engine ID bị lặp."; engine_id=$2 ;;
        --project) [[ -z "$project" ]] || fail "Project bị lặp."; project=$2 ;;
        --run-id) [[ -z "$recovery_id" ]] || fail "Run ID bị lặp."; recovery_id=$2 ;;
      esac
      shift ;;
    -*) fail "Tùy chọn không hợp lệ: $1." ;;
    *) [[ -z "$SRC" ]] || fail "Chỉ nhận một thư mục sao lưu."; SRC=$1 ;;
  esac
  shift
done
[[ "$context" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] || fail "Cần --context hợp lệ."
[[ "$engine_id" =~ ^[a-zA-Z0-9][a-zA-Z0-9:_-]*$ ]] || fail "Cần --engine-id hợp lệ."
[[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || fail "Cần --project hợp lệ."
protected_project='(^|[-_])(prod|production|tier1)([-_]|$)'
[[ ! "$project" =~ $protected_project ]] || fail "Project được bảo vệ: $project."
if (( CHECK_RECOVERY )); then
  [[ "$CHECK_TARGET" == 0 && -z "$SRC" && "$YES" == 0 ]] ||
    fail "--check-recovery không nhận backup, --yes hoặc --check-target."
  [[ "$recovery_id" =~ ^[a-f0-9]{12}$ ]] || fail "Cần --run-id gồm 12 ký tự hex."
else
  [[ -z "$recovery_id" ]] || fail "--run-id chỉ dùng với --check-recovery."
  if (( CHECK_TARGET )); then
    [[ -z "$SRC" && "$YES" == 0 ]] || fail "--check-target không nhận backup hoặc --yes."
  else
    [[ -n "$SRC" && -d "$SRC" ]] || fail "Cần thư mục sao lưu hợp lệ."
    (( YES )) || fail "Cần --yes để xác nhận ghi đè dữ liệu."
  fi
fi
readonly context engine_id project protected_project SRC recovery_id

target_docker() { command docker --context "$context" "$@"; }
target_compose() { target_docker compose --project-name "$project" "$@"; }

verify_engine() {
  local actual labels projects existing
  actual=$(target_docker info --format '{{.ID}}') || fail "Không đọc được Engine ID."
  [[ "$actual" == "$engine_id" ]] || fail "Engine ID không khớp với đích đã chọn."
  labels=$(target_docker info --format '{{range .Labels}}{{println .}}{{end}}') || fail "Không đọc được nhãn Engine."
  [[ "$(printf '%s\n' "$labels" | awk -F= '$1 == "org.dxos.environment"')" == 'org.dxos.environment=qa' ]] ||
    fail "Engine phải có nhãn org.dxos.environment=qa."
  projects=$(target_docker ps -a --format '{{.Label "com.docker.compose.project"}}') ||
    fail "Không kiểm tra được danh sách project trên Engine."
  while IFS= read -r existing; do
    [[ ! "$existing" =~ $protected_project ]] || fail "Engine có project được bảo vệ: $existing."
  done <<< "$projects"
}

verify_storage() {
  local service=$1 mountpoint=$2 volume_key=$3
  local info id owner role environment mount volume owner_labels compose_id
  info=$(target_docker inspect --type container --format "{{.Id}}|{{index .Config.Labels \"com.docker.compose.project\"}}|{{index .Config.Labels \"com.docker.compose.service\"}}|{{index .Config.Labels \"org.dxos.environment\"}}|{{range .Mounts}}{{if eq .Destination \"$mountpoint\"}}{{.Type}}:{{.Name}}{{end}}{{end}}" "dxos-$service") ||
    fail "Không xác minh được container dxos-$service."
  IFS='|' read -r id owner role environment mount <<< "$info"
  [[ "$id" =~ ^[a-f0-9]{64}$ && "$owner" == "$project" && "$role" == "$service" && "$environment" == qa ]] ||
    fail "Container dxos-$service không thuộc service QA của project đã chọn."
  compose_id=$(target_compose ps --all --quiet --no-trunc "$service") || fail "Không xác minh được service Compose $service."
  [[ "$compose_id" == "$id" ]] || fail "Compose và Docker không chọn cùng container $service."
  [[ "$mount" =~ ^volume:[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] || fail "Không xác minh được volume tại $mountpoint của $service."
  volume=${mount#volume:}
  owner_labels=$(target_docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}|{{index .Labels "com.docker.compose.volume"}}' "$volume") ||
    fail "Không đọc được nhãn volume của $service."
  [[ "$owner_labels" == "$project|$volume_key" ]] || fail "Volume $service không thuộc project hoặc sai vai trò."
  printf '%s|%s\n' "$id" "$volume"
}

verify_engine
postgres_target=$(verify_storage postgres /var/lib/postgresql/data postgres-data)
minio_target=$(verify_storage minio /data minio-data)
postgres_id=${postgres_target%%|*}
minio_volume=${minio_target#*|}
readonly postgres_target minio_target postgres_id minio_volume
printf 'Đích QA đã xác minh: context=%s engine=%s project=%s\n' "$context" "$engine_id" "$project"
(( ! CHECK_TARGET )) || exit 0
if (( CHECK_RECOVERY )); then
  . ./scripts/lib-restore-recovery.sh
  check_recovery
  exit
fi

ABS=$(cd "$SRC" && (pwd -W 2>/dev/null || pwd))

echo "==> [1/5] Kiểm tra nguyên vẹn bản sao lưu"
(cd "$SRC" && $SUM -c SHA256SUMS --quiet) || { echo "LỖI: bản sao lưu hỏng hoặc bị sửa, dừng (chưa đụng tới dữ liệu hiện tại)."; exit 1; }
diff -q .env "$SRC/env.backup" >/dev/null 2>&1 || fail "Cấu hình hiện tại không khớp với bản sao lưu."
set -a
. ./.env
set +a
[[ -s "$SRC/minio-data.tar.gz" ]] || fail "Thiếu archive MinIO."
[[ "${POSTGRES_USER:-}" =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ ]] || fail "POSTGRES_USER không hợp lệ."
for DB in "${KEYCLOAK_DB:?}" "${FLOWABLE_DB:?}" "${TRACE_DB:?}"; do
  [[ "$DB" =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ && "$DB" != postgres && "$DB" != template0 && "$DB" != template1 ]] ||
    fail "Tên CSDL không hợp lệ hoặc được bảo vệ."
  [[ -s "$SRC/pg-$DB.dump" ]] || fail "Thiếu dump PostgreSQL cho $DB."
done
[[ "$KEYCLOAK_DB" != "$FLOWABLE_DB" && "$KEYCLOAK_DB" != "$TRACE_DB" && "$FLOWABLE_DB" != "$TRACE_DB" ]] ||
  fail "Ba CSDL đích phải có tên khác nhau."
verify_engine
[[ "$(verify_storage postgres /var/lib/postgresql/data postgres-data)" == "$postgres_target" ]] ||
  fail "Đích PostgreSQL thay đổi sau bước xác minh."
[[ "$(verify_storage minio /data minio-data)" == "$minio_target" ]] ||
  fail "Đích MinIO thay đổi sau bước xác minh."

# Docker bảo đảm tên container duy nhất trên Engine, kể cả khi có hai phiên quản trị.
lock=$(target_docker create --name "${project}-restore-lock" --label "org.dxos.restore.project=$project" alpine true) ||
  fail "Không lấy được khóa restore QA. Kiểm tra lần chạy trước trước khi thử lại."
[[ "$lock" =~ ^[a-f0-9]{64}$ ]] || fail "Không xác minh được ID khóa restore."
run_id=${lock:0:12}
incoming_volume="${project}-restore-new-$run_id"
previous_volume="${project}-restore-old-$run_id"
databases=("$KEYCLOAK_DB" "$FLOWABLE_DB" "$TRACE_DB")
staged=()
previous=()
stopped_services=()
resume_safe=1

resume_services() {
  if (( ${#stopped_services[@]} )); then
    target_compose start "${stopped_services[@]}" >/dev/null || return
    stopped_services=()
  fi
}

finish_restore() {
  local result=$?
  trap - EXIT
  if (( ! resume_safe )); then
    printf 'Chưa thể xác nhận dữ liệu nhất quán. Giữ dịch vụ đã dừng, khóa %s và volume phục hồi %s.\n' "$lock" "$previous_volume" >&2
    exit 1
  fi
  if ! (verify_engine && resume_services); then
    printf 'Không thể khởi động lại an toàn. Giữ khóa %s để kiểm tra.\n' "$lock" >&2
    exit 1
  fi
  target_docker rm "$lock" >/dev/null || exit 1
  exit "$result"
}
trap finish_restore EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

admin_psql() {
  target_docker exec -i "$postgres_id" psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres "$@"
}

echo "==> [2/5] Nạp PostgreSQL và MinIO vào vùng tạm ($run_id)"
target_docker start "$postgres_id" >/dev/null
ready=0
for _ in $(seq 1 30); do
  if [[ "$(target_docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$postgres_id")" == healthy ]]; then
    ready=1
    break
  fi
  sleep 2
done
(( ready )) || fail "PostgreSQL không sẵn sàng, chưa ghi đè CSDL."

for i in "${!databases[@]}"; do
  db=${databases[$i]}
  staged[$i]="dxos_restore_new_${run_id}_$i"
  previous[$i]="dxos_restore_old_${run_id}_$i"
  admin_psql -qc "CREATE DATABASE \"${staged[$i]}\" OWNER \"$POSTGRES_USER\" TEMPLATE template0" ||
    fail "Không tạo được CSDL tạm, CSDL đang dùng vẫn nguyên vẹn."
  target_docker exec -i "$postgres_id" pg_restore -U "$POSTGRES_USER" -d "${staged[$i]}" --no-owner --exit-on-error < "$SRC/pg-$db.dump" ||
    fail "Không nạp được dump $db vào CSDL tạm, CSDL đang dùng vẫn nguyên vẹn."
  printf 'PostgreSQL: %s → %s (bản cũ sẽ giữ ở %s)\n' "$db" "${staged[$i]}" "${previous[$i]}"
done

target_docker volume create --label "org.dxos.restore.project=$project" "$incoming_volume" >/dev/null
target_docker run --rm -v "$incoming_volume":/incoming -v "$ABS":/backup:ro alpine sh -ec 'tar xzf /backup/minio-data.tar.gz -C /incoming' ||
  fail "Không giải nén được MinIO vào volume tạm, volume đang dùng vẫn nguyên vẹn."

echo "==> [3/5] Dừng các dịch vụ đang chạy và sao lưu volume MinIO hiện tại"
verify_engine
[[ "$(verify_storage postgres /var/lib/postgresql/data postgres-data)" == "$postgres_target" &&
   "$(verify_storage minio /data minio-data)" == "$minio_target" ]] || fail "Đích lưu trữ thay đổi trước khi chuyển đổi."
running=$(target_compose ps --status running --services) || fail "Không xác định được dịch vụ đang chạy."
all_services=$(target_compose ps --all --services) || fail "Không xác định được các dịch vụ cần dừng."
writers=()
while IFS= read -r service; do
  case "$service" in
    trace-api|apisix|keycloak|flowable|minio|iot-mqtt-bridge)
      writers+=("$service")
      if grep -Fxq "$service" <<< "$running"; then stopped_services+=("$service"); fi
      ;;
  esac
done <<< "$all_services"
if (( ${#writers[@]} )); then
  target_compose stop "${writers[@]}"
fi
mounted_by=$(target_docker ps --quiet --filter "volume=$minio_volume") || fail "Không xác minh được volume MinIO đã ngừng sử dụng."
[[ -z "$mounted_by" ]] || fail "Volume MinIO vẫn có container đang dùng, chưa chuyển đổi dữ liệu."
target_docker volume create --label "org.dxos.restore.project=$project" "$previous_volume" >/dev/null
target_docker run --rm -v "$minio_volume":/live:ro -v "$previous_volume":/previous alpine sh -ec 'cp -a /live/. /previous/' ||
  fail "Không sao lưu được volume MinIO hiện tại, chưa ghi đè dữ liệu đang dùng."
echo "Giữ bản MinIO cũ tại volume $previous_volume."

echo "==> [4/5] Chuyển đổi MinIO rồi PostgreSQL"
resume_safe=0
copy_result=0
# Khôi phục MinIO ngay trong cùng helper khi copy lỗi để không chạy hai writer cùng lúc.
target_docker run --rm -v "$minio_volume":/data -v "$incoming_volume":/incoming:ro -v "$previous_volume":/previous:ro alpine sh -c '
  replace() { find /data -mindepth 1 -delete && cp -a "$1/." /data/; }
  if replace /incoming; then exit 0; fi
  if replace /previous; then exit 10; fi
  exit 11
' || copy_result=$?
case "$copy_result" in
  0) ;;
  10) resume_safe=1; fail "Không thay được MinIO, đã khôi phục dữ liệu cũ." ;;
  *) fail "Không xác nhận được việc thay hoặc khôi phục MinIO. Bản cũ nằm ở $previous_volume." ;;
esac

# Khóa giao dịch cũng được dùng khi đọc lại catalog, tránh đọc trạng thái giữa hai lượt commit.
cutover_lock="SELECT pg_advisory_xact_lock(hashtextextended('org.dxos.restore.cutover', 0))"
swap_status=0
{
  printf "SET LOCAL lock_timeout = '5s';\n"
  printf '%s;\n' "$cutover_lock"
  for i in "${!databases[@]}"; do
    printf 'ALTER DATABASE "%s" RENAME TO "%s";\n' "${databases[$i]}" "${previous[$i]}"
    printf 'ALTER DATABASE "%s" RENAME TO "%s";\n' "${staged[$i]}" "${databases[$i]}"
  done
} | admin_psql --single-transaction -f - || swap_status=$?
if (( swap_status )); then
  # psql trả 3 cho lỗi SQL khi bật ON_ERROR_STOP. Lỗi kết nối hoặc mất phản hồi phải giữ nguyên hiện trạng.
  (( swap_status == 3 )) || fail "Không xác định được kết quả giao dịch chuyển đổi PostgreSQL."
  catalog_sql="SELECT count(*) FILTER (WHERE datname IN ('${previous[0]}','${previous[1]}','${previous[2]}')), count(*) FILTER (WHERE datname IN ('${staged[0]}','${staged[1]}','${staged[2]}')), count(*) FILTER (WHERE datname IN ('${databases[0]}','${databases[1]}','${databases[2]}')) FROM pg_database"
  catalog=$(admin_psql -Atq -c 'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY' -c "SET LOCAL lock_timeout = '5s'" \
    -c "$cutover_lock" -c "$catalog_sql" -c 'ROLLBACK' | sed '/^$/d') ||
    fail "Không xác định được kết quả giao dịch chuyển đổi PostgreSQL."
  [[ "$catalog" == '0|3|3' ]] || fail "Không xác nhận được PostgreSQL giữ tên cũ. Giữ bản sao và dịch vụ đã dừng."
  target_docker run --rm -v "$minio_volume":/data -v "$previous_volume":/previous:ro alpine sh -ec 'find /data -mindepth 1 -delete && cp -a /previous/. /data/' ||
    fail "PostgreSQL đã giữ dữ liệu cũ, chưa trả lại được MinIO từ $previous_volume."
  resume_safe=1
  fail "Chuyển đổi PostgreSQL thất bại. CSDL cũ giữ nguyên và MinIO đã được trả lại."
fi

resume_safe=1
echo "==> [5/5] Khởi động lại các dịch vụ đã dừng"
resume_services
echo "XONG. Đã nạp dữ liệu từ $SRC vào project QA $project. Giữ các CSDL cũ và volume $previous_volume để hậu kiểm."
