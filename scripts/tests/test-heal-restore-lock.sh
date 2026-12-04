#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
parent=$(cd "${TMPDIR:-/tmp}" && pwd -P)
work=$(mktemp -d "$parent/dxos-heal-mock.XXXXXXXX")
[[ "$(cd "$work" && pwd -P)" == "$parent"/dxos-heal-mock.* ]]
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/bin" "$work/scripts"
cp "$root/scripts/heal.sh" "$work/scripts/"

cat >"$work/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$1" in
  inspect)
    container=${@: -1}
    case "$container" in
      dxos-minio|dxos-keycloak|dxos-apisix|dxos-trace-api) ;;
      *) exit 1 ;;
    esac
    state=running
    health=healthy
    if [[ "$SCENARIO" == normal || "$SCENARIO" == locked || "$SCENARIO" == unknown || "$SCENARIO" == lock-after-check || "$SCENARIO" == unknown-action ]]; then
      if [[ "$container" == dxos-minio ]]; then state=exited; fi
      if [[ "$container" == dxos-keycloak ]]; then health=unhealthy; fi
    fi
    printf 'id-%s|qa-project|%s|%s|sha256:fixture\n' "$container" "$state" "$health" ;;
  ps)
    [[ "$*" == 'ps --all --quiet --filter label=org.dxos.restore.project=qa-project' ]] || exit 99
    [[ "$SCENARIO" != unknown ]] || exit 1
    if [[ "$SCENARIO" == locked || -e "$MOCK_DIR/lock-during-probe" ]]; then
      printf 'restore-lock-id\n'
    fi ;;
  info) printf 'org.dxos.environment=qa\n' ;;
  create)
    [[ "$*" == *'--name qa-project-restore-lock --label org.dxos.heal.project=qa-project'* ]] || exit 99
    [[ "$SCENARIO" != lock-after-check ]] || exit 1
    mkdir "$MOCK_DIR/mutex" || exit 99
    printf '%064d\n' 1 ;;
  rm)
    [[ "$*" == "rm --volumes $(printf '%064d' 1)" ]] || exit 99
    rmdir "$MOCK_DIR/mutex" ;;
  start|restart)
    [[ -d "$MOCK_DIR/mutex" ]] || exit 99
    printf '%s\n' "$*" >>"$MOCK_DIR/actions"
    [[ "$SCENARIO" != unknown-action ]] || exit 1 ;;
  *) exit 99 ;;
esac
MOCK
cat >"$work/bin/curl" <<'MOCK'
#!/usr/bin/env bash
set -eu
echo probe >>"$MOCK_DIR/actions"
case "$SCENARIO" in
  lock-during-probe) : >"$MOCK_DIR/lock-during-probe"; printf 502 ;;
  gateway) printf 502 ;;
  *) printf 404 ;;
esac
MOCK
chmod +x "$work/bin/docker" "$work/bin/curl"
export PATH="$work/bin:$PATH" MOCK_DIR="$work"
[[ "$(command -v docker)" == "$work/bin/docker" && "$(command -v curl)" == "$work/bin/curl" ]]

check() {
  local scenario=$1 expected_actions=$2 expected_message=$3
  : >"$work/actions"
  SCENARIO="$scenario" bash "$work/scripts/heal.sh" >"$work/output" 2>&1
  [[ "$(cat "$work/actions")" == "$expected_actions" ]] || { cat "$work/actions"; exit 1; }
  grep -Fq -- "$expected_message" "$work/output" || { cat "$work/output"; exit 1; }
  printf 'PASS: %s\n' "$scenario"
}

check normal $'start id-dxos-minio\nrestart id-dxos-keycloak\nprobe' 'unhealthy'
check locked '' 'còn khóa restore'
check unknown '' 'chưa xác minh được khóa restore'
check lock-after-check 'probe' 'khóa thao tác đang bận'
check gateway $'probe\nrestart id-dxos-apisix' 'cổng gác trả 502'
check lock-during-probe 'probe' 'còn khóa restore'
rm -f -- "$work/lock-during-probe"
check unknown-action $'start id-dxos-minio\nprobe' 'Chưa xác nhận được thao tác tự phục hồi. Giữ khóa'
[[ -d "$work/mutex" ]]
