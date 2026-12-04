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
      qa-project-restore-lock)
        [[ -d "$MOCK_DIR/mutex" ]] || exit 1
        if [[ "$SCENARIO" == own-lock-changed && -f "$MOCK_DIR/started-dxos-minio" ]]; then
          printf '%064d|qa-project\n' 2
        else printf '%064d|qa-project\n' 1; fi
        exit 0 ;;
      id-*) container=${container#id-} ;;
    esac
    case "$container" in
      dxos-minio|dxos-keycloak|dxos-apisix|dxos-trace-api) ;;
      *) exit 1 ;;
    esac
    state=running
    health=healthy
    if [[ "$SCENARIO" != gateway && "$SCENARIO" != lock-during-probe ]]; then
      if [[ "$container" == dxos-minio ]]; then state=exited; health=unhealthy; fi
      if [[ "$container" == dxos-keycloak ]]; then health=unhealthy; fi
    fi
    if [[ -f "$MOCK_DIR/started-$container" ]]; then state=running; health=healthy; fi
    if [[ "$SCENARIO" == health-stuck && "$container" == dxos-minio && "$state" == running ]]; then health=starting; fi
    printf 'id-%s|qa-project|%s|%s|sha256:fixture\n' "$container" "$state" "$health" ;;
  ps)
    if [[ "$*" == 'ps --all --quiet --filter label=org.dxos.restore.activation=qa-project' ]]; then
      case "$SCENARIO" in
        fence-without-lock) printf 'activation-id\n' ;;
        fence-unavailable) exit 1 ;;
      esac
      exit 0
    fi
    [[ "$*" == 'ps --all --quiet --filter label=org.dxos.restore.project=qa-project' ]] || exit 99
    [[ "$SCENARIO" != unknown ]] || exit 1
    if [[ "$SCENARIO" == locked || -e "$MOCK_DIR/lock-during-probe" ]]; then
      printf 'restore-lock-id\n'
    fi ;;
  info)
    if [[ "$3" == *'.ID'* ]]; then
      if [[ "$SCENARIO" == engine-changed && -f "$MOCK_DIR/started-dxos-minio" ]]; then echo engine-other
      else echo engine-qa; fi
    else printf 'org.dxos.environment=qa\n'; fi ;;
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
    [[ "$SCENARIO" != unknown-action ]] || exit 1
    touch "$MOCK_DIR/started-${2#id-}" ;;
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
printf '#!/usr/bin/env bash\nexit 0\n' >"$work/bin/sleep"
chmod +x "$work/bin/docker" "$work/bin/curl" "$work/bin/sleep"
export PATH="$work/bin:$PATH" MOCK_DIR="$work"
[[ "$(command -v docker)" == "$work/bin/docker" && "$(command -v curl)" == "$work/bin/curl" ]]

check() {
  local scenario=$1 expected_actions=$2 expected_message=$3
  : >"$work/actions"
  rm -f -- "$work"/started-*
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
check fence-without-lock '' 'rào mở dịch vụ'
check fence-unavailable '' 'chưa xác minh được khóa restore'
for scenario in health-stuck own-lock-changed engine-changed; do
  check "$scenario" $'start id-dxos-minio\nprobe' 'Giữ khóa'
  [[ -d "$work/mutex" ]]
  rmdir "$work/mutex"
done
check unknown-action $'start id-dxos-minio\nprobe' 'Chưa xác nhận được thao tác tự phục hồi. Giữ khóa'
[[ -d "$work/mutex" ]]
