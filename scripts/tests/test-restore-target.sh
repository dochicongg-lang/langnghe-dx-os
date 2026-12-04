#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
temp_parent=$(cd "${TMPDIR:-/tmp}" && pwd -P)
work=$(mktemp -d "$temp_parent/dxos-restore-mock.XXXXXXXX")
[[ "$(cd "$work" && pwd -P)" == "$temp_parent"/dxos-restore-mock.* ]]
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/scripts" "$work/bin" "$work/fixture"
cp "$root/scripts/restore.sh" "$root/scripts/lib-restore-recovery.sh" "$work/scripts/"
cp "$root/scripts/heal.sh" "$work/scripts/"
cd "$work"

cat >.env <<'EOF'
POSTGRES_USER=qa_owner
KEYCLOAK_DB=qa_keycloak
FLOWABLE_DB=qa_flowable
TRACE_DB=qa_trace
EOF
cp .env fixture/env.backup
for file in pg-qa_keycloak.dump pg-qa_flowable.dump pg-qa_trace.dump minio-data.tar.gz; do
  printf 'text fixture, never restored\n' >"fixture/$file"
done
sum=sha256sum
command -v "$sum" >/dev/null || sum='shasum'
if [[ "$sum" == shasum ]]; then
  (cd fixture && shasum -a 256 env.backup pg-*.dump minio-data.tar.gz >SHA256SUMS)
else
  (cd fixture && sha256sum env.backup pg-*.dump minio-data.tar.gz >SHA256SUMS)
fi

cat >bin/docker <<'EOF'
#!/usr/bin/env bash
# Never delegates to a real daemon, including for an unexpected command.
set -euo pipefail
printf '%s\n' "$*" >>"$MOCK_CALLS"
printf -v lock '%064x' 3
printf -v fence '%064x' 5
if [[ "$1" != --context ]]; then
  case "$1" in
    inspect)
      case "${@: -1}" in
        dxos-full-qa-restore-lock) [[ -f "$MOCK_STATE/mutex/heal" ]] || exit 1; printf '%s|dxos-full-qa\n' "$lock" ;;
        dxos-minio|id-minio)
          state=exited; health=unhealthy
          if [[ -f "$MOCK_STATE/healed" ]]; then state=running; health=healthy; fi
          case "$MOCK_CASE" in
            rec05-06) state=running; health=starting ;;
            rec05-07|rec05-07b|rec05-08|rec05-08b|rec05-10) state=running; health=healthy ;;
          esac
          printf 'id-minio|dxos-full-qa|%s|%s|sha256:fixture\n' "$state" "$health" ;;
        dxos-trace-api)
          case "$MOCK_CASE" in
            rec05-05) printf 'id-api|dxos-full-qa|running|unhealthy|sha256:fixture\n' ;;
            rec05-06|rec05-07|rec05-07b) printf 'id-api|dxos-full-qa|exited|unhealthy|sha256:fixture\n' ;;
            *) exit 1 ;;
          esac ;;
        dxos-keycloak)
          case "$MOCK_CASE" in rec05-08|rec05-08b|rec05-10) ;; *) exit 1 ;; esac
          printf 'id-kc|dxos-full-qa|exited|unhealthy|sha256:fixture\n' ;;
        *) exit 1 ;;
      esac ;;
    ps)
      case "${@: -1}" in
        label=org.dxos.restore.project=dxos-full-qa) if [[ -f "$MOCK_STATE/mutex/restore" ]]; then printf '%s\n' "$lock"; fi ;;
        label=org.dxos.restore.activation=dxos-full-qa) if [[ -f "$MOCK_STATE/activation" ]]; then printf '%s\n' "$fence"; fi ;;
        *) exit 95 ;;
      esac ;;
    info) if [[ "$3" == *'.ID'* ]]; then echo engine-qa; else echo 'org.dxos.environment=qa'; fi ;;
    create)
      [[ "$*" == *'--name dxos-full-qa-restore-lock --label org.dxos.heal.project=dxos-full-qa'* ]] || exit 95
      mkdir "$MOCK_STATE/mutex" || exit 1
      touch "$MOCK_STATE/mutex/heal"
      printf '%s\n' "$lock" ;;
    start)
      [[ "$2" == id-minio && -f "$MOCK_STATE/mutex/heal" ]] || exit 95
      if [[ "$MOCK_CASE" == integration-restore-during-heal ]]; then
        if bash scripts/restore.sh --context qa-context --engine-id engine-qa --project dxos-full-qa fixture --yes >"$MOCK_STATE/blocked-restore" 2>&1; then exit 95; fi
        grep -Fq 'Không lấy được khóa restore QA' "$MOCK_STATE/blocked-restore" || exit 95
      fi
      touch "$MOCK_STATE/healed"
      echo 'heal-start' >>"$MOCK_WRITES" ;;
    rm)
      [[ "$*" == "rm --volumes $lock" && -f "$MOCK_STATE/mutex/heal" ]] || exit 95
      rm -f "$MOCK_STATE/mutex/heal"
      rmdir "$MOCK_STATE/mutex" ;;
    *) exit 95 ;;
  esac
  exit 0
fi
[[ "$1" == --context && "$2" == qa-context ]] || exit 91
shift 2
printf -v pg '%064d' 1
printf -v minio '%064d' 2
if [[ "$MOCK_CASE" == rec05-03 && $(cat "$MOCK_STATE/postgres") == new ]]; then printf -v pg '%064d' 4; fi
case "$1" in
  info)
    case "$3" in
      *'.ID'*)
        [[ "$MOCK_CASE" != engine-unavailable ]] || exit 1
        if [[ -f "$MOCK_STATE/engine-changed" || "$MOCK_CASE" == wrong-engine ]] ||
           [[ "$MOCK_CASE" == engine-changed-after-swap && $(cat "$MOCK_STATE/postgres") == new ]] ||
           [[ "$MOCK_CASE" == engine-changed && "$(grep -Fc '{{.ID}}' "$MOCK_CALLS")" -gt 1 ]]; then
          echo other-engine
        else
          echo engine-qa
        fi ;;
      *)
        case "$MOCK_CASE" in
          unlabeled-engine) echo 'other.label=qa' ;;
          production-engine) echo 'org.dxos.environment=production' ;;
          *) echo 'org.dxos.environment=qa' ;;
        esac ;;
    esac ;;
  ps)
    [[ "$MOCK_CASE" != project-list-fails ]] || exit 1
    if [[ "$*" == *'label=org.dxos.restore.activation='* ]]; then
      if [[ -f "$MOCK_STATE/activation" ]]; then printf '%s\n' "$fence"; fi
      exit 0
    fi
    if [[ "$*" == *'label=org.dxos.restore.project='* ]]; then
      if [[ "$MOCK_CASE" == recovery-other-lock ]]; then printf 'abcdef123456 dxos-full-qa-restore-lock\n'; fi
      exit 0
    fi
    if [[ "$*" == *'volume='* ]]; then
      if [[ "$MOCK_CASE" == recovery-volume-busy || "$MOCK_CASE" == live-volume-still-used ]]; then echo "$minio"; fi
      exit 0
    fi
    echo dxos-full-qa
    if [[ "$MOCK_CASE" == production-present || "$MOCK_CASE" == recovery-protected-engine ]]; then echo dxos-tier1; fi ;;
  inspect)
    if [[ "$2" == -f ]]; then echo 'running|healthy'; exit 0; fi
    case "${@: -1}" in
      dxos-full-qa-restore-lock)
        [[ -f "$MOCK_STATE/mutex/restore" ]] || exit 1
        printf '%s|dxos-full-qa|\n' "$lock" ;;
      dxos-full-qa-restore-activation)
        [[ -f "$MOCK_STATE/activation" ]] || exit 1
        printf '%s|dxos-full-qa|%s|%s\n' "$fence" "$lock" "$(cat "$MOCK_STATE/activation")" ;;
      dxos-postgres)
        project=dxos-full-qa
        environment=qa
        if [[ "$MOCK_CASE" == wrong-container-project ]]; then project=another-qa; fi
        if [[ "$MOCK_CASE" == missing-container-label ]]; then environment=''; fi
        printf '%s|%s|postgres|%s|volume:pg-qa-volume\n' "$pg" "$project" "$environment" ;;
      dxos-minio)
        [[ "$MOCK_CASE" != missing-minio ]] || exit 1
        mount=volume:minio-qa-volume
        if [[ "$MOCK_CASE" == bind-mount ]]; then mount=bind:; fi
        if [[ "$MOCK_CASE" == minio-changed-after-swap && $(cat "$MOCK_STATE/postgres") == new ]]; then
          mount=volume:replacement-volume
        fi
        if [[ -f "$MOCK_STATE/volume-changed" ]]; then mount=volume:replacement-volume; fi
        printf '%s|dxos-full-qa|minio|qa|%s\n' "$minio" "$mount" ;;
      *) exit 92 ;;
    esac ;;
  volume)
    if [[ "$2" == create ]]; then echo "$*" >>"$MOCK_WRITES"; exit 0; fi
    if [[ "$*" == *'{{.Mountpoint}}'* ]]; then
      [[ "$MOCK_CASE" != recovery-custom-driver ]] || { echo 'custom|0|/fake/path'; exit 0; }
      printf 'local|0|/var/lib/docker/volumes/%s/_data\n' "${@: -1}"
      exit 0
    fi
    case "${@: -1}" in
      pg-qa-volume) echo 'dxos-full-qa|postgres-data' ;;
      minio-qa-volume|replacement-volume)
        if [[ "$MOCK_CASE" == foreign-volume ]]; then echo 'other-qa|minio-data'
        else echo 'dxos-full-qa|minio-data'; fi
        if [[ $(cat "$MOCK_STATE/postgres" 2>/dev/null || true) == new ]]; then
          case "$MOCK_CASE" in
            rec05-01) touch "$MOCK_STATE/engine-changed" ;;
            rec05-02) touch "$MOCK_STATE/volume-changed" ;;
            rec05-04) mv "$MOCK_STATE/mutex/restore" "$MOCK_STATE/mutex/foreign" ;;
            rec05-09)
              bash scripts/heal.sh >"$MOCK_STATE/final-heal" &&
                grep -Fq 'rào mở dịch vụ' "$MOCK_STATE/final-heal" || exit 95 ;;
          esac
        fi ;;
      dxos-full-qa-restore-old-000000000000)
        [[ "$MOCK_CASE" != recovery-no-old-volume ]] || exit 2
        echo 'dxos-full-qa' ;;
      dxos-full-qa-restore-new-000000000000) echo 'dxos-full-qa' ;;
      *) exit 92 ;;
    esac ;;
  compose)
    [[ "$2" == --project-name && "$3" == dxos-full-qa ]] || exit 93
    case "$4" in
      ps)
        if [[ "$5" == --status ]]; then
          if [[ "$MOCK_CASE" != recovery-* || "$MOCK_CASE" == recovery-service-running ]]; then
            printf '%s\n' trace-api apisix keycloak flowable minio iot-mqtt-bridge
          fi
        elif [[ "$5" == --all && "$6" == --services ]]; then
          printf '%s\n' trace-api apisix keycloak flowable minio iot-mqtt-bridge
        elif [[ "${@: -1}" == postgres && "$MOCK_CASE" != different-compose-id ]]; then echo "$pg"
        else echo "$minio"; fi ;;
      stop) echo "$*" >>"$MOCK_WRITES" ;;
      start) echo "$*" >>"$MOCK_WRITES"; exit 95 ;;
      *) exit 92 ;;
    esac ;;
  create)
    if [[ "$*" == *'--name dxos-full-qa-restore-activation '* ]]; then
      [[ ! -e "$MOCK_STATE/activation" && -f "$MOCK_STATE/mutex/restore" ]] || exit 1
      printf '%s|pg-qa-volume|%s|minio-qa-volume\n' "$pg" "$minio" >"$MOCK_STATE/activation"
      echo "$*" >>"$MOCK_WRITES"
      echo "$fence"
      exit 0
    fi
    [[ "$*" == *'--name dxos-full-qa-restore-lock'* ]] || exit 95
    mkdir "$MOCK_STATE/mutex" || exit 1
    touch "$MOCK_STATE/mutex/restore"
    echo "$*" >>"$MOCK_WRITES"
    echo "$lock" ;;
  rm)
    [[ "$2" == "$lock" && -f "$MOCK_STATE/mutex/restore" ]] || exit 95
    rm -f "$MOCK_STATE/mutex/restore"
    rmdir "$MOCK_STATE/mutex"
    echo "$*" >>"$MOCK_WRITES" ;;
  start) echo "$*" >>"$MOCK_WRITES"; exit 95 ;;
  exec)
    if [[ "$*" == *'psql -X -Atq '* ]]; then
      sql=$(cat)
      [[ "$sql" == 'BEGIN READ ONLY;'*'ROLLBACK;' && "$sql" == *'FROM pg_database'* ]] || exit 94
      case "$MOCK_CASE" in
        recovery-committed*) printf '3|0|3|0\n' ;;
        recovery-pg-unknown) printf '1|2|3|0\n' ;;
        recovery-pg-unreachable) exit 2 ;;
        recovery-pg-client) printf '0|3|3|1\n' ;;
        recovery-state-changed)
          if [[ "$(grep -c 'psql -X -Atq' "$MOCK_CALLS")" -gt 1 ]]; then printf '3|0|3|0\n'
          else printf '0|3|3|0\n'; fi ;;
        *) printf '0|3|3|0\n' ;;
      esac
      exit 0
    fi
    echo "$*" >>"$MOCK_WRITES"
    [[ "$2" == -i && "$3" == "$pg" ]] || exit 94
    if [[ "$4" == pg_restore ]]; then
      [[ "$8" == dxos_restore_new_* ]] || exit 94
      [[ "$MOCK_CASE" != pg-stage-error || "$8" != *_1 ]] || exit 2
    elif [[ "$*" == *'--single-transaction'* ]]; then
      cat > "$MOCK_STATE/swap.sql"
      [[ "$(grep -c '^ALTER DATABASE ' "$MOCK_STATE/swap.sql")" == 6 ]] || exit 94
      grep -Fq 'pg_advisory_xact_lock' "$MOCK_STATE/swap.sql" || exit 94
      case "$MOCK_CASE" in
        pg-swap-error|pg-minio-rollback-error|pg-catalog-busy) exit 3 ;;
        pg-commit-unknown|rec05-07) echo new >"$MOCK_STATE/postgres"; exit 2 ;;
      esac
      echo new >"$MOCK_STATE/postgres"
      if [[ "$MOCK_CASE" == rec05-10 ]]; then
        [[ "$RESTORE_FIXTURE_PID" =~ ^[1-9][0-9]*$ ]] || exit 95
        kill -TERM "$RESTORE_FIXTURE_PID" || exit 95
      fi
    elif [[ "$*" == *'FROM pg_database'* ]]; then
      [[ "$*" == *'READ COMMITTED READ ONLY'*'pg_advisory_xact_lock'*'FROM pg_database'* ]] || exit 94
      if [[ "$MOCK_CASE" == pg-catalog-busy ]]; then exit 3; fi
      printf '\n0|3|3\n'
    else
      [[ "$*" == *'CREATE DATABASE "dxos_restore_new_'* ]] || exit 94
    fi ;;
  run)
    if [[ "$*" == *'--read-only'* ]]; then
      [[ "$2" == --rm && "$3" == --pull=never && "$4" == --network && "$5" == none &&
         "$*" == *'type=bind,src=/var/lib/docker/volumes/'*'/_data,dst=/data,readonly'* ]] || exit 95
      [[ "$MOCK_CASE" != recovery-hash-error ]] || exit 2
      if [[ "$MOCK_CASE" == recovery-tree-* ]]; then
        helper=${@: -1}
        helper=${helper/cd \/data/}
        case "$*" in
          *'/dxos-full-qa-restore-old-000000000000/_data,'*) cd "$MOCK_STATE/old-tree" ;;
          *'/minio-qa-volume/_data,'*) cd "$MOCK_STATE/live-tree" ;;
          *) exit 95 ;;
        esac
        sh -ec "$helper"
        exit
      fi
      case "$*" in
        *'/dxos-full-qa-restore-old-000000000000/_data,'*) printf '%064d\n' 1 ;;
        *'/dxos-full-qa-restore-new-000000000000/_data,'*) printf '%064d\n' 2 ;;
        *'/minio-qa-volume/_data,'*)
          case "$MOCK_CASE" in
            recovery-changed-files|recovery-committed-good) printf '%064d\n' 2 ;;
            *) printf '%064d\n' 1 ;;
          esac ;;
        *) exit 95 ;;
      esac
      exit 0
    fi
    echo "$*" >>"$MOCK_WRITES"
    case "$*" in
      *'tar xzf'*) [[ "$MOCK_CASE" != minio-stage-error ]] || exit 2 ;;
      *'cp -a /live/. /previous/'*) cp "$MOCK_STATE/minio" "$MOCK_STATE/minio-snapshot" ;;
      *'replace /incoming'*)
        echo partial >"$MOCK_STATE/minio"
        case "$MOCK_CASE" in
          integration-heal-during-copy)
            bash scripts/heal.sh >"$MOCK_STATE/heal-output"
            grep -Fq 'còn khóa restore' "$MOCK_STATE/heal-output" || exit 95
            exit 11 ;;
          minio-copy-error) cp "$MOCK_STATE/minio-snapshot" "$MOCK_STATE/minio"; exit 10 ;;
          minio-rollback-error) exit 11 ;;
        esac
        echo new >"$MOCK_STATE/minio" ;;
      *'cp -a /previous/. /data/'*)
        [[ "$MOCK_CASE" != pg-minio-rollback-error ]] || exit 2
        cp "$MOCK_STATE/minio-snapshot" "$MOCK_STATE/minio" ;;
      *) exit 94 ;;
    esac ;;
  *) exit 92 ;;
esac
EOF
chmod +x bin/docker
printf '#!/usr/bin/env bash\nexit 95\n' > bin/curl
chmod +x bin/curl
export PATH="$work/bin:$PATH" MOCK_CALLS="$work/calls" MOCK_WRITES="$work/writes" MOCK_STATE="$work/state"
mkdir "$MOCK_STATE"
[[ "$(command -v docker)" == "$work/bin/docker" && "$(command -v curl)" == "$work/bin/curl" ]]

opts=(--context qa-context --engine-id engine-qa --project dxos-full-qa)
reject() {
  local scenario=$1 expected=$2
  shift 2
  : > "$MOCK_CALLS"
  : > "$MOCK_WRITES"
  if MOCK_CASE="$scenario" bash scripts/restore.sh "$@" >result 2>&1; then
    echo "FAIL: $scenario không bị chặn"; exit 1
  fi
  grep -Fq -- "$expected" result || { cat result; exit 1; }
  [[ ! -s "$MOCK_WRITES" ]] || { cat "$MOCK_WRITES"; exit 1; }
  printf 'PASS: %s bị chặn trước mọi lệnh ghi\n' "$scenario"
}

reject missing-options '--context' fixture --yes
reject needs-confirmation '--yes' "${opts[@]}" fixture
reject protected-project 'Project được bảo vệ' --context qa-context --engine-id engine-qa --project dxos-tier1 fixture --yes
[[ ! -s "$MOCK_CALLS" ]]
reject wrong-engine 'Engine ID không khớp' "${opts[@]}" fixture --yes
reject engine-unavailable 'Không đọc được Engine ID' "${opts[@]}" fixture --yes
reject unlabeled-engine 'Engine phải có nhãn' "${opts[@]}" fixture --yes
reject production-engine 'Engine phải có nhãn' "${opts[@]}" fixture --yes
reject production-present 'Engine có project được bảo vệ' "${opts[@]}" fixture --yes
reject project-list-fails 'Không kiểm tra được danh sách project' "${opts[@]}" fixture --yes
reject wrong-container-project 'không thuộc service QA' "${opts[@]}" fixture --yes
reject missing-container-label 'không thuộc service QA' "${opts[@]}" fixture --yes
reject different-compose-id 'không chọn cùng container' "${opts[@]}" fixture --yes
reject missing-minio 'Không xác minh được container dxos-minio' "${opts[@]}" fixture --yes
reject bind-mount 'Không xác minh được volume' "${opts[@]}" fixture --yes
reject foreign-volume 'không thuộc project hoặc sai vai trò' "${opts[@]}" fixture --yes

printf '\n# differing environment\n' >>.env
reject backup-environment 'Cấu hình hiện tại không khớp' "${opts[@]}" fixture --yes
cp fixture/env.backup .env
printf 'modified fixture\n' >>fixture/pg-qa_trace.dump
reject corrupt-backup 'bản sao lưu hỏng hoặc bị sửa' "${opts[@]}" fixture --yes
printf 'text fixture, never restored\n' >fixture/pg-qa_trace.dump
reject engine-changed 'Engine ID không khớp' "${opts[@]}" fixture --yes

: > "$MOCK_WRITES"
MOCK_CASE=ok bash scripts/restore.sh "${opts[@]}" --check-target
[[ ! -s "$MOCK_WRITES" ]]
echo "PASS: preflight hợp lệ chỉ đọc"

reset_data() {
  : > "$MOCK_WRITES"
  echo old >"$MOCK_STATE/postgres"
  echo old >"$MOCK_STATE/minio"
  rm -f -- "$MOCK_STATE/minio-snapshot" "$MOCK_STATE/swap.sql" "$MOCK_STATE/activation" \
    "$MOCK_STATE/engine-changed" "$MOCK_STATE/volume-changed" "$MOCK_STATE/healed"
  if [[ -d "$MOCK_STATE/mutex" ]]; then
    rm -f -- "$MOCK_STATE/mutex/restore" "$MOCK_STATE/mutex/heal" "$MOCK_STATE/mutex/foreign"
    rmdir "$MOCK_STATE/mutex"
  fi
}

assert_absent() {
  if grep "$@"; then echo "FAIL: tìm thấy thao tác không mong đợi"; exit 1; fi
}

reset_data
MOCK_CASE=ok bash scripts/restore.sh "${opts[@]}" fixture --yes >result
grep -Fq 'ĐÃ NẠP DỮ LIỆU' result
assert_absent -Eq '^(compose .* )?start |^rm ' "$MOCK_WRITES"
[[ -f "$MOCK_STATE/mutex/restore" && -f "$MOCK_STATE/activation" ]]
grep -Fxq 'compose --project-name dxos-full-qa stop trace-api apisix keycloak flowable minio iot-mqtt-bridge' "$MOCK_WRITES"
grep -Fq -- '-v minio-qa-volume:/data' "$MOCK_WRITES"
printf -v pg '%064d' 1
[[ "$(grep -c "^exec -i $pg pg_restore" "$MOCK_WRITES")" == 3 ]]
[[ "$(cat "$MOCK_STATE/postgres")" == new && "$(cat "$MOCK_STATE/minio")" == new ]]
[[ "$(cat "$MOCK_STATE/minio-snapshot")" == old ]]
echo "PASS: restore mô phỏng chỉ dùng đúng project, container PostgreSQL và volume MinIO"

fail_restore() {
  local scenario=$1 expected=$2
  reset_data
  if MOCK_CASE="$scenario" bash scripts/restore.sh "${opts[@]}" fixture --yes >result 2>&1; then
    echo "FAIL: $scenario trả thành công"; exit 1
  fi
  grep -Fq -- "$expected" result || { cat result; exit 1; }
  assert_absent -Fq 'ĐÃ NẠP DỮ LIỆU' result
}

for scenario in engine-changed-after-swap minio-changed-after-swap; do
  if [[ "$scenario" == engine-changed-after-swap ]]; then expected='Engine ID không khớp'
  else expected='Đích MinIO đã thay đổi'; fi
  fail_restore "$scenario" "$expected"
  [[ "$(cat "$MOCK_STATE/postgres")" == new && "$(cat "$MOCK_STATE/minio")" == new ]]
  [[ -f "$MOCK_STATE/mutex/restore" ]]
  assert_absent -Eq '^compose .* start |^rm ' "$MOCK_WRITES"
  echo "PASS: $scenario giữ khóa và chặn mở dịch vụ khi đích thay đổi"
done

for scenario in pg-stage-error minio-stage-error; do
  fail_restore "$scenario" 'đang dùng vẫn nguyên vẹn'
  [[ "$(cat "$MOCK_STATE/postgres")" == old && "$(cat "$MOCK_STATE/minio")" == old ]]
  assert_absent -Eq ' stop |minio-qa-volume:/data|--single-transaction' "$MOCK_WRITES"
  echo "PASS: $scenario chỉ chạm vùng tạm, giữ nguyên cả hai kho"
done

check_recovery_case() {
  local scenario=$1 wanted=$2
  shift 2
  local status=0 expected
  : > "$MOCK_CALLS"
  : > "$MOCK_WRITES"
  MOCK_CASE="$scenario" bash scripts/restore.sh "${opts[@]}" --check-recovery --run-id 000000000000 >result 2>&1 || status=$?
  [[ "$status" == "$wanted" && ! -s "$MOCK_WRITES" ]] || { cat result; cat "$MOCK_WRITES"; exit 1; }
  for expected in "$@"; do grep -Fq -- "$expected" result || { cat result; exit 1; }; done
  printf 'PASS: %s báo đúng trạng thái và không có lệnh ghi\n' "$scenario"
}

reset_data
check_recovery_case recovery-old-good 0 'POSTGRESQL=NOT_COMMITTED' 'MINIO_AGAINST_OLD=MATCH' 'MỞ LẠI DỊCH VỤ: CHƯA PHÊ DUYỆT'
check_recovery_case recovery-committed-good 0 'POSTGRESQL=COMMITTED' 'MINIO_AGAINST_OLD=DIFFERENT' 'MINIO_AGAINST_STAGED=MATCH'
check_recovery_case recovery-committed-old-minio 1 'POSTGRESQL=COMMITTED' 'MINIO_AGAINST_STAGED=DIFFERENT'
check_recovery_case recovery-changed-files 1 'POSTGRESQL=NOT_COMMITTED' 'MINIO_AGAINST_OLD=DIFFERENT'
check_recovery_case recovery-no-old-volume 1 'MINIO=NOT_VERIFIED' 'Volume phục hồi không tồn tại'
check_recovery_case recovery-pg-unknown 1 'POSTGRESQL=NOT_VERIFIED' 'CHƯA ĐỦ ĐIỀU KIỆN'
check_recovery_case recovery-pg-unreachable 1 'POSTGRESQL=NOT_VERIFIED' 'Không đọc được catalog'
check_recovery_case recovery-pg-client 1 'PostgreSQL còn phiên khác'
check_recovery_case recovery-service-running 1 'Còn dịch vụ hoặc container đang dùng volume'
check_recovery_case recovery-volume-busy 1 'Còn dịch vụ hoặc container đang dùng volume'
check_recovery_case recovery-hash-error 1 'MINIO=NOT_VERIFIED'
check_recovery_case recovery-custom-driver 1 'MINIO=NOT_VERIFIED'
check_recovery_case recovery-other-lock 1 'Có khóa thuộc lần restore khác'
check_recovery_case recovery-state-changed 1 'Trạng thái đã thay đổi trong lúc kiểm tra'
mkdir -p "$MOCK_STATE/old-tree/.minio.sys" "$MOCK_STATE/live-tree/.minio.sys"
printf 'fixture bytes\n' >"$MOCK_STATE/old-tree/.minio.sys/object with spaces"
cp -p "$MOCK_STATE/old-tree/.minio.sys/object with spaces" "$MOCK_STATE/live-tree/.minio.sys/object with spaces"
check_recovery_case recovery-tree-identical 0 'MINIO_AGAINST_OLD=MATCH'
printf 'different bytes\n' >"$MOCK_STATE/live-tree/.minio.sys/object with spaces"
check_recovery_case recovery-tree-changed 1 'MINIO_AGAINST_OLD=DIFFERENT'
reject recovery-invalid-id '12 ký tự hex' "${opts[@]}" --check-recovery --run-id invalid
reject recovery-protected-engine 'Engine có project được bảo vệ' "${opts[@]}" --check-recovery --run-id 000000000000

for scenario in minio-copy-error pg-swap-error; do
  if [[ "$scenario" == minio-copy-error ]]; then
    fail_restore "$scenario" 'đã khôi phục dữ liệu cũ'
  else
    fail_restore "$scenario" 'CSDL cũ giữ nguyên và MinIO đã được trả lại'
  fi
  [[ "$(cat "$MOCK_STATE/postgres")" == old && "$(cat "$MOCK_STATE/minio")" == old ]]
  [[ "$(cat "$MOCK_STATE/minio-snapshot")" == old ]]
  assert_absent -Eq '^(compose .* )?start |^rm ' "$MOCK_WRITES"
  [[ -f "$MOCK_STATE/activation" ]]
  if [[ "$scenario" == minio-copy-error ]]; then
    assert_absent -q -- '--single-transaction' "$MOCK_WRITES"
  fi
  echo "PASS: $scenario trả lại dữ liệu cũ của cả hai kho và giữ rào mở dịch vụ"
done

for scenario in minio-rollback-error pg-minio-rollback-error pg-commit-unknown pg-catalog-busy; do
  fail_restore "$scenario" 'REC-05: giữ khóa'
  [[ "$(cat "$MOCK_STATE/minio-snapshot")" == old ]]
  assert_absent -Eq '^compose --project-name dxos-full-qa start |^rm ' "$MOCK_WRITES"
  echo "PASS: $scenario giữ bản cũ, giữ khóa và để dịch vụ dừng"
done

fail_restore integration-heal-during-copy 'REC-05: giữ khóa'
MOCK_CASE=integration-heal-during-copy bash scripts/heal.sh >result
grep -Fq 'còn khóa restore' result
assert_absent -Eq '^heal-start|^compose .* start |^rm ' "$MOCK_WRITES"
[[ "$(cat "$MOCK_STATE/minio")" == partial && -f "$MOCK_STATE/mutex/restore" ]]
echo 'PASS: heal bị chặn cả lúc MinIO đang chuyển và sau khi restore giữ khóa'

fail_restore live-volume-still-used 'Volume MinIO vẫn có container đang dùng'
[[ "$(cat "$MOCK_STATE/postgres")" == old && "$(cat "$MOCK_STATE/minio")" == old ]]
assert_absent -Eq 'minio-qa-volume:/data|--single-transaction' "$MOCK_WRITES"
echo 'PASS: restore không đổi dữ liệu nếu MinIO vẫn có tiến trình dùng volume'

reset_data
MOCK_CASE=integration-restore-during-heal bash scripts/heal.sh >result
grep -Fxq 'heal-start' "$MOCK_WRITES"
[[ "$(wc -l <"$MOCK_WRITES")" -eq 1 && ! -d "$MOCK_STATE/mutex" ]]
echo 'PASS: restore dừng trước khi ghi nếu heal đã giữ cùng khóa'

# Restore chỉ bàn giao hậu kiểm. Kể cả khi fixture báo dịch vụ running/healthy,
# heal không được lách rào để tự mở phần còn lại hoặc nhả khóa.
for scenario in rec05-01 rec05-02 rec05-03 rec05-04 rec05-05 rec05-06 rec05-07 rec05-07b rec05-08 rec05-08b rec05-09 rec05-10; do
  reset_data
  status=0
  MOCK_CASE="$scenario" bash -c 'export RESTORE_FIXTURE_PID=$$; exec bash scripts/restore.sh "$@"' _ "${opts[@]}" fixture --yes >result 2>&1 || status=$?
  case "$scenario" in
    rec05-01) [[ "$status" == 1 && -f "$MOCK_STATE/engine-changed" ]]; grep -Fq 'Engine ID không khớp' result ;;
    rec05-02)
      [[ "$status" == 0 && -f "$MOCK_STATE/volume-changed" ]]
      recovery_status=0
      MOCK_CASE=recovery-committed-good bash scripts/restore.sh "${opts[@]}" --check-recovery --run-id 000000000000 >recovery-result 2>&1 || recovery_status=$?
      [[ "$recovery_status" == 1 ]]
      grep -Fq 'đích lưu trữ vừa xác minh' recovery-result ;;
    rec05-03) [[ "$status" == 1 ]]; grep -Fq 'Đích PostgreSQL đã thay đổi' result ;;
    rec05-04) [[ "$status" == 1 && -f "$MOCK_STATE/mutex/foreign" ]]; grep -Fq 'Khóa restore không còn thuộc' result ;;
    rec05-07) [[ "$status" == 1 ]]; grep -Fq 'Không xác định được kết quả giao dịch' result ;;
    rec05-10) [[ "$status" == 143 ]] ;;
    *) [[ "$status" == 0 ]]; grep -Fq 'ĐÃ NẠP DỮ LIỆU' result ;;
  esac
  [[ -f "$MOCK_STATE/activation" ]]
  MOCK_CASE="$scenario" bash scripts/heal.sh >"$MOCK_STATE/heal-check"
  if [[ "$scenario" == rec05-09 ]]; then grep -Fq 'rào mở dịch vụ' "$MOCK_STATE/final-heal"; fi
  grep -Fq 'rào mở dịch vụ' "$MOCK_STATE/heal-check" || { cat result "$MOCK_STATE/heal-check"; exit 1; }
  assert_absent -Eq '^(compose .* )?start |^heal-start|^rm ' "$MOCK_WRITES"
  echo "PASS: $scenario rc=$status, không mở dịch vụ, giữ rào và heal bị chặn"
done
