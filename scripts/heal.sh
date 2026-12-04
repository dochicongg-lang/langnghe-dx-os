#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
# Tự phục hồi một lượt: khởi động lại container của hệ thống đang dừng hoặc báo "unhealthy", và sửa lỗi 502 ở cổng gác
# (APISIX giữ địa chỉ cũ của container trace-api sau khi nó được tạo lại). Chạy lặp lại an toàn; không đụng tới dữ liệu.
#
# Dùng một lần:      bash scripts/heal.sh
# Chạy định kỳ (cron, mỗi 2 phút):   */2 * * * * cd /đường/dẫn/dự-án && bash scripts/heal.sh >> backups/heal.log 2>&1
# (Windows: Task Scheduler gọi Git Bash với lệnh trên.) Vòng lặp tự chạy: bash scripts/heal.sh --watch [giây]
set -uo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
[ -f .env ] && { set -a; . ./.env; set +a; }

container_state() {
  docker inspect --type container -f '{{.Id}}|{{index .Config.Labels "com.docker.compose.project"}}|{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}|{{.Image}}' "$1" 2>/dev/null
}

allow_heal() {
  local project=$1 locks fences
  if [[ ! "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] ||
     ! locks=$(docker ps --all --quiet --filter "label=org.dxos.restore.project=$project") ||
     ! fences=$(docker ps --all --quiet --filter "label=org.dxos.restore.activation=$project"); then
    echo "Tạm bỏ qua tự phục hồi vì chưa xác minh được khóa restore." >&2
    return 1
  fi
  if [[ -n "$locks" || -n "$fences" ]]; then
    echo "Tạm bỏ qua tự phục hồi cho $project vì còn khóa restore hoặc rào mở dịch vụ."
    return 1
  fi
}

owns_heal_lock() {
  local actual
  actual=$(docker inspect --type container --format '{{.Id}}|{{index .Config.Labels "org.dxos.heal.project"}}' "$2-restore-lock") &&
    [[ "$actual" == "$1|$2" ]]
}

heal_action() (
  local action=$1 id=$2 project=$3 image=$4 labels lock engine actual ready
  allow_heal "$project" || return 1
  engine=$(docker info --format '{{.ID}}') && [[ -n "$engine" ]] || return 1
  labels=$(docker info --format '{{range .Labels}}{{println .}}{{end}}') || return 1
  if ! grep -Fxq 'org.dxos.environment=qa' <<< "$labels"; then
    allow_heal "$project" && [[ "$(docker info --format '{{.ID}}')" == "$engine" ]] &&
      docker "$action" "$id" >/dev/null
    return
  fi

  actual=$(container_state "$id") || return 1
  if [[ "$actual" != "$id|$project|"* || "$actual" == "$id|$project|"*"||$image" ]]; then
    echo "Tạm bỏ qua tự phục hồi QA vì chưa xác minh được healthcheck của container." >&2
    return 1
  fi

  # Restore dùng cùng tên khóa. Rào riêng còn chặn heal nếu khóa restore bị mất.
  lock=$(docker create --pull=never --network none --name "${project}-restore-lock" \
    --label "org.dxos.heal.project=$project" --entrypoint /bin/true "$image") || {
    echo "Tạm bỏ qua tự phục hồi cho $project vì khóa thao tác đang bận." >&2
    return 1
  }
  [[ "$lock" =~ ^[a-f0-9]{64}$ ]] || return 1
  trap '
    if (( $? != 0 )); then
      printf "Chưa xác nhận được thao tác tự phục hồi. Giữ khóa %s.\n" "$lock" >&2
    fi
  ' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  allow_heal "$project" &&
    actual=$(container_state "$id") && [[ "$actual" == "$id|$project|"* ]] &&
    [[ "$(docker info --format '{{.ID}}')" == "$engine" ]] &&
    owns_heal_lock "$lock" "$project" &&
    docker "$action" "$id" >/dev/null || return 1

  # QA chỉ nhả khóa heal sau khi container đã qua healthcheck.
  for _ in {1..15}; do
    allow_heal "$project" && [[ "$(docker info --format '{{.ID}}')" == "$engine" ]] &&
      owns_heal_lock "$lock" "$project" && ready=$(container_state "$id") || return 1
    [[ "$ready" == "$id|$project|"* ]] || return 1
    if [[ "$ready" == "$id|$project|running|healthy|$image" ]]; then
      allow_heal "$project" && [[ "$(docker info --format '{{.ID}}')" == "$engine" ]] &&
        owns_heal_lock "$lock" "$project" && docker rm --volumes "$lock" >/dev/null
      return
    fi
    [[ "$ready" != "$id|$project|running||"* ]] || return 1
    sleep 2
  done
  return 1
)

heal_once() {
  local changed=0 paused=0 c details id project state health image action code
  for c in dxos-postgres dxos-minio dxos-keycloak dxos-flowable dxos-etcd dxos-apisix dxos-trace-api dxos-clamav; do
    details=$(container_state "$c") || continue
    IFS='|' read -r id project state health image <<< "$details"
    if [[ "$state" != running ]]; then
      action=start
    elif [[ "$health" == unhealthy ]]; then
      action=restart
    else
      continue
    fi
    if heal_action "$action" "$id" "$project" "$image"; then
      echo "$(date +%Y-%m-%dT%H:%M:%S%z) $c ($state ${health:-}), khởi động lại ($action)"
      changed=1
    else
      paused=1
    fi
  done
  # Cổng gác trả 502/503/504 cho một tuyến công khai (trả 404 là bình thường: trace-api trả lời "không có sản phẩm") => khởi động lại APISIX
  details=$(container_state dxos-apisix) || return 0
  IFS='|' read -r id project state health image <<< "$details"
  allow_heal "$project" || return 0
  code=$(curl -s -m 10 -w "%{http_code}" "http://localhost:${APISIX_GATEWAY_PORT:-9080}/api/public/trace/khong-co" | tail -c 3)
  case "$code" in
    502 | 503 | 504)
      details=$(container_state dxos-trace-api) || return 0
      local trace_project
      IFS='|' read -r _ trace_project state _ _ <<< "$details"
      if [[ "$state" == running && "$trace_project" == "$project" ]]; then
        heal_action restart "$id" "$project" "$image" || return 0
        echo "$(date +%Y-%m-%dT%H:%M:%S%z) cổng gác trả $code dù trace-api đang chạy, khởi động lại dxos-apisix"
        changed=1
      fi
      ;;
  esac
  if (( ! changed && ! paused )); then echo "$(date +%Y-%m-%dT%H:%M:%S%z) mọi thứ bình thường (cổng gác: $code)"; fi
  return 0
}

if [ "${1:-}" = "--watch" ]; then
  while true; do
    heal_once
    sleep "${2:-60}"
  done
else
  heal_once
fi
