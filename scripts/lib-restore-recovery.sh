#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
# Được gọi sau khi restore.sh đã xác minh Engine, project, container và volume QA.

recovery_blocked() {
  printf 'MỞ LẠI DỊCH VỤ: CHƯA ĐỦ ĐIỀU KIỆN. %s\n' "$*" >&2
  return 1
}

# Chỉ đọc bốn tên, không thực thi .env hoặc lấy các giá trị bí mật vào shell.
recovery_env_name() {
  local name=$1 value
  value=$(awk -v name="$name" '
    $0 ~ ("^[[:space:]]*(export[[:space:]]+)?" name "[[:space:]]*=") {
      sub(/^[^=]*=[[:space:]]*/, "")
      sub(/[[:space:]]+#.*$/, "")
      sub(/[[:space:]]+$/, "")
      print
    }' .env) || return 1
  if [[ "$value" == \"*\" || "$value" == \'*\' ]]; then value=${value:1:${#value}-2}; fi
  [[ "$value" =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ ]] || return 1
  printf '%s\n' "$value"
}

recovery_catalog() {
  local user=$1 kc_db=$2 flow_db=$3 trace_db=$4
  local old="dxos_restore_old_$recovery_id" new="dxos_restore_new_$recovery_id"
  target_docker exec -i "$postgres_id" psql -X -Atq -v ON_ERROR_STOP=1 -U "$user" -d postgres <<SQL
BEGIN READ ONLY;
SELECT count(*) FILTER (WHERE datname IN ('${old}_0','${old}_1','${old}_2')),
       count(*) FILTER (WHERE datname IN ('${new}_0','${new}_1','${new}_2')),
       count(*) FILTER (WHERE datname IN ('$kc_db','$flow_db','$trace_db')),
       (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid())
FROM pg_database;
ROLLBACK;
SQL
}

recovery_quiet_volumes() {
  local volume active services
  services=$(target_compose ps --status running --services) || return 1
  if grep -Eq '^(trace-api|apisix|keycloak|flowable|minio|iot-mqtt-bridge)$' <<< "$services"; then return 1; fi
  for volume in "$@"; do
    active=$(target_docker ps -q --filter "volume=$volume") || return 1
    [[ -z "$active" ]] || return 1
  done
}

recovery_volume_hash() {
  local volume=$1 info mountpoint
  info=$(target_docker volume inspect --format '{{.Driver}}|{{len .Options}}|{{.Mountpoint}}' "$volume") || return 1
  [[ "$info" == 'local|0|/'* ]] || return 1
  mountpoint=${info#local|0|}
  [[ "$mountpoint" != / && "$mountpoint" != *','* && "$mountpoint" != *'"'* &&
     "$mountpoint" != *'|'* && "$mountpoint" != *$'\n'* ]] || return 1
  # Bind the existing path on the daemon. A missing path fails instead of creating an empty volume.
  target_docker run --rm --pull=never --network none --read-only --security-opt no-new-privileges --mount "type=bind,src=$mountpoint,dst=/data,readonly" alpine sh -ec '
      set -o pipefail
      cd /data
      test -n "$(find . -mindepth 1 -print -quit)"
      find . -print0 | LC_ALL=C sort -z | xargs -0 sh -ec '"'"'
        set -o pipefail
        for entry do
          metadata=$(stat -c "%f:%u:%g" "$entry")
          if [ -L "$entry" ]; then
            content=$(readlink -n "$entry" | sha256sum)
          elif [ -f "$entry" ]; then
            content=$(sha256sum <"$entry")
          elif [ -d "$entry" ]; then
            content=directory
          else
            exit 1
          fi
          printf "%s\000%s\000%s\000" "$entry" "$metadata" "$content"
        done
      '"'"' sh | sha256sum | cut -d " " -f 1
    '
}

check_recovery() {
  local user kc_db flow_db trace_db catalog before again lock owner state volume
  local old_volume="${project}-restore-old-$recovery_id"
  local new_volume="${project}-restore-new-$recovery_id"
  local old_hash live_hash new_hash
  if ! user=$(recovery_env_name POSTGRES_USER) || ! kc_db=$(recovery_env_name KEYCLOAK_DB) ||
     ! flow_db=$(recovery_env_name FLOWABLE_DB) || ! trace_db=$(recovery_env_name TRACE_DB); then
    recovery_blocked "Không đọc được bốn tên PostgreSQL hợp lệ từ .env."; return 1
  fi
  if [[ "$kc_db" == "$flow_db" || "$kc_db" == "$trace_db" || "$flow_db" == "$trace_db" ]]; then
    recovery_blocked "Ba tên CSDL đích phải khác nhau."; return 1
  fi

  # A different restore lock means another run may be changing the same target.
  if ! lock=$(target_docker ps -a --filter "label=org.dxos.restore.project=$project" --format '{{.ID}} {{.Names}}' --no-trunc); then
    recovery_blocked "Không đọc được khóa restore."; return 1
  fi
  if [[ -n "$lock" && ( "$lock" != "$recovery_id"*' '"$project-restore-lock" || "$lock" == *$'\n'* ) ]]; then
    recovery_blocked "Có khóa thuộc lần restore khác."; return 1
  fi
  if ! catalog=$(recovery_catalog "$user" "$kc_db" "$flow_db" "$trace_db"); then
    echo 'POSTGRESQL=NOT_VERIFIED'
    recovery_blocked "Không đọc được catalog PostgreSQL."; return 1
  fi
  state=NOT_VERIFIED
  if [[ "$catalog" =~ ^0\|3\|3\|[0-9]+$ ]]; then
    state=NOT_COMMITTED
  elif [[ "$catalog" =~ ^3\|0\|3\|[0-9]+$ ]]; then
    state=COMMITTED
  fi
  printf 'POSTGRESQL=%s (bản cũ|bản tạm|tên đích|phiên khác: %s)\n' "$state" "$catalog"
  if [[ "$state" == NOT_VERIFIED || ! "$catalog" =~ \|0$ ]]; then
    recovery_blocked "Catalog chưa đủ bằng chứng hoặc PostgreSQL còn phiên khác."; return 1
  fi
  before=("$minio_volume" "$old_volume")
  if [[ "$state" == COMMITTED ]]; then before+=("$new_volume"); fi
  for volume in "${before[@]:1}"; do
    if ! owner=$(target_docker volume inspect --format '{{index .Labels "org.dxos.restore.project"}}' "$volume") ||
       [[ "$owner" != "$project" || "$volume" == "$minio_volume" ]]; then
      echo 'MINIO=NOT_VERIFIED'
      recovery_blocked "Volume phục hồi không tồn tại hoặc không thuộc project QA: $volume."; return 1
    fi
  done
  if ! recovery_quiet_volumes "${before[@]}"; then
    recovery_blocked "Còn dịch vụ hoặc container đang dùng volume, hoặc không xác minh được trạng thái dừng."; return 1
  fi
  if ! old_hash=$(recovery_volume_hash "$old_volume") || ! live_hash=$(recovery_volume_hash "$minio_volume") ||
     [[ ! "$old_hash" =~ ^[a-f0-9]{64}$ || ! "$live_hash" =~ ^[a-f0-9]{64}$ ]]; then
    echo 'MINIO=NOT_VERIFIED'
    recovery_blocked "Không đọc được bản MinIO cũ hoặc volume đang gắn."; return 1
  fi
  if [[ "$live_hash" == "$old_hash" ]]; then echo 'MINIO_AGAINST_OLD=MATCH'; else echo 'MINIO_AGAINST_OLD=DIFFERENT'; fi
  if [[ "$state" == NOT_COMMITTED && "$live_hash" != "$old_hash" ]]; then
    recovery_blocked "PostgreSQL còn bản cũ nhưng MinIO không khớp bản cũ."; return 1
  fi
  if [[ "$state" == COMMITTED ]]; then
    if ! new_hash=$(recovery_volume_hash "$new_volume") || [[ ! "$new_hash" =~ ^[a-f0-9]{64}$ ]]; then
      echo 'MINIO_AGAINST_STAGED=NOT_VERIFIED'
      recovery_blocked "Không đối chiếu được volume MinIO đã nạp."; return 1
    fi
    if [[ "$live_hash" != "$new_hash" ]]; then
      echo 'MINIO_AGAINST_STAGED=DIFFERENT'
      recovery_blocked "PostgreSQL đã đổi tên nhưng MinIO không khớp bản đã nạp."; return 1
    fi
    echo 'MINIO_AGAINST_STAGED=MATCH'
  fi
  if ! (verify_engine) ||
     [[ "$(verify_storage postgres /var/lib/postgresql/data postgres-data)" != "$postgres_target" ||
        "$(verify_storage minio /data minio-data)" != "$minio_target" ]] ||
     ! recovery_quiet_volumes "${before[@]}" ||
     ! again=$(recovery_catalog "$user" "$kc_db" "$flow_db" "$trace_db") || [[ "$again" != "$catalog" ]]; then
    recovery_blocked "Trạng thái đã thay đổi trong lúc kiểm tra."; return 1
  fi
  echo 'KIỂM TRA CHỈ ĐỌC: ĐỦ ĐIỀU KIỆN HẬU KIỂM QA.'
  echo 'MỞ LẠI DỊCH VỤ: CHƯA PHÊ DUYỆT. Cần đối chiếu fixture, hậu kiểm và xác nhận của người phụ trách.'
}
