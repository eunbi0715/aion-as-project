#!/usr/bin/env bash
# 검사가 실제로 잡는지 확인한다 — schema.sql 을 한 군데씩 일부러 깨뜨린 사본을 만들어 run.sh 에 넣고,
# 모두 「실패」로 끝나야 통과다. (통과만 확인한 검사는 통과해도 의미가 없다)
#   ./scripts/sqltest/mutants.sh
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SRC="$ROOT/supabase/schema.sql"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# 이름 | 바꿀 글(정규식 아님) | 바꿔 넣을 글
python3 - "$SRC" "$TMP" <<'PY'
import sys
src, tmp = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf-8').read()
M = [
  ('items-select-open', "  for select to authenticated\n  using (public.ahp05_is_member());\n\ndrop policy if exists ahp05_items_insert", "  for select to authenticated\n  using (true);\n\ndrop policy if exists ahp05_items_insert"),
  ('items-insert-open', "  for insert to authenticated\n  with check (public.ahp05_is_member());", "  for insert to authenticated\n  with check (true);"),
  ('items-anon-grant', "revoke all on table public.ahp05_items   from public, anon, authenticated;", ""),
  ('members-anon-grant', "revoke all on table public.ahp05_members from public, anon, authenticated;", "revoke all on table public.ahp05_members from public, authenticated;"),
  ('items-delete-grant', "grant select, insert, update on table public.ahp05_items   to authenticated;", "grant select, insert, update, delete on table public.ahp05_items to authenticated;"),
  ('fn-anon-exec', "revoke all on function public.ahp05_is_member() from public, anon;", "revoke all on function public.ahp05_is_member() from public;"),
  ('fn-public-exec', "revoke all on function public.ahp05_whoami()    from public, anon;", "revoke all on function public.ahp05_whoami()    from anon;"),
  ('members-insert-by-member', "  with check (public.ahp05_is_owner());", "  with check (public.ahp05_is_member());"),
  ('members-delete-self', "  using (public.ahp05_is_owner() and email <> lower(coalesce(auth.jwt() ->> 'email', '')));", "  using (public.ahp05_is_owner());"),
  ('members-delete-by-member', "  using (public.ahp05_is_owner() and email <> lower(coalesce(auth.jwt() ->> 'email', '')));", "  using (public.ahp05_is_member() and email <> lower(coalesce(auth.jwt() ->> 'email', '')));"),
  ('guard-off', "if to_regclass('public.www_profiles') is not null or to_regclass('public.user_profiles') is not null then", "if false then"),
  ('guard-half', "if to_regclass('public.www_profiles') is not null or to_regclass('public.user_profiles') is not null then", "if to_regclass('public.www_profiles') is not null then"),
  ('placeholder-guard-off', "if position('[' in v_email) > 0 or v_email !~", "if false and v_email !~"),
  ('no-rls', "alter table public.ahp05_items   enable row level security;", ""),
  ('email-case', "    where m.email = lower(coalesce(auth.jwt() ->> 'email', ''))\n  );\n$fn$;\n\ncreate or replace function public.ahp05_is_owner()", "    where m.email = coalesce(auth.jwt() ->> 'email', '')\n  );\n$fn$;\n\ncreate or replace function public.ahp05_is_owner()"),
  ('search-path', "language sql stable security definer\nset search_path = public\nas $fn$\n  select m.role", "language sql stable security definer\nas $fn$\n  select m.role"),
  ('kind-narrow', "add constraint ahp05_items_kind_chk check (kind in ('ticket', 'master', 'setting'));", "add constraint ahp05_items_kind_chk check (kind in ('ticket', 'master'));"),
  ('unprefixed-fn', "create or replace function public.ahp05_whoami()", "create or replace function public.is_admin() returns boolean language sql as $x$ select true $x$;\ncreate or replace function public.ahp05_whoami()"),
]
names = []
for name, a, b in M:
    if s.count(a) != 1:
        print(f'바꿀 글을 찾지 못했습니다: {name} ({s.count(a)}곳)', file=sys.stderr); sys.exit(2)
    open(f'{tmp}/{name}.sql', 'w', encoding='utf-8').write(s.replace(a, b))
    names.append(name)
open(f'{tmp}/names.txt', 'w').write('\n'.join(names) + '\n')
PY
[ $? -eq 0 ] || exit 2

caught=0; missed=0
while read -r name; do
  if SCHEMA_SQL="$TMP/$name.sql" "$ROOT/scripts/sqltest/run.sh" >"$TMP/out.txt" 2>&1; then
    echo "놓침  $name"; missed=$((missed + 1))
  else
    echo "잡음  $name — $(grep -E '실패|검사 실패|ERROR|오류' "$TMP/out.txt" | head -1 | cut -c1-110)"; caught=$((caught + 1))
  fi
done < "$TMP/names.txt"
echo "깨뜨린 사본 $((caught + missed))개 가운데 ${caught}개를 잡았습니다."
[ "$missed" -eq 0 ]
