#!/usr/bin/env bash
# supabase/schema.sql(수강생 본인 Supabase 프로젝트용)을 임시 로컬 PostgreSQL 에 실제로 적용해 검증한다.
#   ./scripts/sqltest/run.sh            schema.sql 검사
#   SCHEMA_SQL=<사본> ./scripts/sqltest/run.sh   일부러 깨뜨린 사본으로 검사가 잡는지 볼 때(mutants.sh 가 쓴다)
# 임시 클러스터를 만들어 쓰고 끝나면 지우므로 기존 PostgreSQL 설치에 영향이 없다.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCHEMA_SQL="${SCHEMA_SQL:-$ROOT/supabase/schema.sql}"
PGBIN="${PGBIN:-}"
if [ -z "$PGBIN" ]; then
  for c in /usr/local/opt/postgresql@17/bin /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@16/bin /opt/homebrew/opt/postgresql@16/bin; do
    [ -x "$c/initdb" ] && PGBIN="$c" && break
  done
fi
if [ -z "$PGBIN" ] && command -v initdb >/dev/null 2>&1; then PGBIN="$(dirname "$(command -v initdb)")"; fi
if [ -z "$PGBIN" ]; then echo "PostgreSQL 을 찾지 못했습니다(macOS: brew install postgresql@17)." >&2; exit 1; fi

TMP="$(mktemp -d)"; PGDATA="$TMP/data"; PGSOCK="$TMP/sock"; mkdir -p "$PGSOCK"
cleanup() { "$PGBIN/pg_ctl" -D "$PGDATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

"$PGBIN/initdb" -D "$PGDATA" -U postgres --auth=trust >/dev/null
"$PGBIN/pg_ctl" -D "$PGDATA" -o "-k $PGSOCK -h '' -c listen_addresses=''" -w start >/dev/null
"$PGBIN/createdb" -h "$PGSOCK" -U postgres sqltest
"$PGBIN/createdb" -h "$PGSOCK" -U postgres shared
export PGOPTIONS="-c client_min_messages=warning"
PSQL=("$PGBIN/psql" -h "$PGSOCK" -U postgres -d sqltest -v ON_ERROR_STOP=1 -q)
PSQL_SHARED=("$PGBIN/psql" -h "$PGSOCK" -U postgres -d shared -v ON_ERROR_STOP=1 -q)

# 첫 관리자 이메일을 넣은 사본(수강생이 맨 아래 줄을 고친 상태)
FILLED="$TMP/schema.filled.sql"
sed 's/\[내 이메일\]/Owner@Example.com/' "$SCHEMA_SQL" > "$FILLED"
grep -q "Owner@Example.com" "$FILLED" || { echo "실패: schema.sql 에 [내 이메일] 빈칸이 없습니다" >&2; exit 1; }

echo "① Supabase 환경 스텁"
"${PSQL[@]}" -f "$ROOT/scripts/sqltest/00_stub.local.sql"

echo "② [내 이메일] 을 고치지 않고 실행하면 멈춰야 한다"
if "${PSQL[@]}" -1 -f "$SCHEMA_SQL" >/dev/null 2>"$TMP/err.txt"; then echo "실패: 빈칸 그대로 실행됐습니다" >&2; exit 1; fi
grep -q "본인 이메일로 바꾼 뒤" "$TMP/err.txt" || { echo "실패: 멈춘 까닭이 빈칸 안내가 아닙니다: $(cat "$TMP/err.txt")" >&2; exit 1; }

echo "③ 이메일을 넣어 적용"
"${PSQL[@]}" -f "$FILLED"
echo "④ 다시 적용(재실행 안전한가)"
"${PSQL[@]}" -f "$FILLED"
"${PSQL[@]}" -c "insert into public.ahp05_items (kind, id, data) values ('ticket', 'keep', '{\"v\":1}')"
"${PSQL[@]}" -f "$FILLED"
[ "$("${PSQL[@]}" -At -c "select count(*) from public.ahp05_items where id = 'keep'")" = "1" ] || { echo "실패: 다시 실행하니 자료가 사라졌습니다" >&2; exit 1; }
"${PSQL[@]}" -c "delete from public.ahp05_items where id = 'keep'"
[ "$("${PSQL[@]}" -At -c "select count(*) from public.ahp05_members")" = "1" ] || { echo "실패: 관리자 등록이 한 줄이 아닙니다" >&2; exit 1; }

echo "⑤ 접근 규칙 검사"
"${PSQL[@]}" -At -f "$ROOT/scripts/sqltest/10_assert.local.sql" | grep -v "^$" | tail -1

echo "⑥ 가드: 공용 표가 있는 DB 에서는 멈추고 아무것도 만들지 않아야 한다"
"${PSQL_SHARED[@]}" -f "$ROOT/scripts/sqltest/00_stub.local.sql"
for shared in www_profiles user_profiles; do
  "${PSQL_SHARED[@]}" -c "create table public.$shared (id int)"
  if "${PSQL_SHARED[@]}" -f "$FILLED" >/dev/null 2>"$TMP/err.txt"; then echo "실패: 공용 표($shared)가 있는데 멈추지 않았습니다" >&2; exit 1; fi
  grep -q "공용 프로젝트" "$TMP/err.txt" || { echo "실패: 멈춘 까닭이 가드가 아닙니다: $(cat "$TMP/err.txt")" >&2; exit 1; }
  [ "$("${PSQL_SHARED[@]}" -At -c "select count(*) from pg_tables where schemaname='public' and tablename like 'ahp05%'")" = "0" ] || { echo "실패: 가드가 멈췄는데 표가 만들어졌습니다" >&2; exit 1; }
  "${PSQL_SHARED[@]}" -c "drop table public.$shared"
done

echo "통과"
