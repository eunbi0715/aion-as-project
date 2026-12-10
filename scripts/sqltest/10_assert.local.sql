-- schema.sql 적용 뒤의 접근 규칙 검사 — 임시 로컬 PostgreSQL 전용.
-- 실행은 scripts/sqltest/run.sh 가 한다. 첫 관리자는 owner@example.com 으로 들어가 있다.
do $guard$
begin
  if to_regrole('supabase_admin') is not null or to_regrole('authenticator') is not null or to_regnamespace('graphql') is not null then
    raise exception '중단: 이 파일은 로컬 검증 전용입니다(scripts/sqltest/). Supabase 에서 실행하지 마세요.';
  end if;
end;
$guard$;

-- 검사 도우미(테스트 전용 스키마)
create schema if not exists t;
grant usage on schema t to anon, authenticated;
create or replace function t.as_user(p_role text, p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_email is null then '' else json_build_object('email', p_email, 'role', p_role)::text end, false);
  execute format('set role %I', p_role);
end $$;
-- 문장이 주어진 오류(sqlstate)로 실패해야 한다. 성공하거나 다른 오류면 검사 실패.
create or replace function t.must_fail(p_sql text, p_state text, p_what text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then return; end if;
    raise exception '검사 실패 [%]: 기대한 오류 % 가 아니라 % (%)', p_what, p_state, sqlstate, sqlerrm;
  end;
  raise exception '검사 실패 [%]: 막혀야 하는데 실행됐습니다', p_what;
end $$;
create or replace function t.eq(p_got bigint, p_want bigint, p_what text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception '검사 실패 [%]: % (기대 %)', p_what, p_got, p_want; end if;
end $$;
grant execute on all functions in schema t to anon, authenticated;

-- 기준 자료(표 주인 권한으로)
insert into public.ahp05_members (email, role) values ('member@example.com', 'member') on conflict do nothing;
insert into public.ahp05_items (kind, id, data, updated_by) values ('ticket', 'seed1', '{"v":"가상 자료"}', 'seed') on conflict do nothing;

-- ── 0. 구조 ──
do $$
begin
  perform t.eq((select count(*) from pg_tables where schemaname = 'public' and tablename not like 'ahp05\_%'), 0, '접두사 없는 표를 만들지 않는다');
  perform t.eq((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname not like 'ahp05\_%'), 0, '접두사 없는 함수를 만들지 않는다');
  perform t.eq((select count(*) from pg_policies where schemaname = 'public' and policyname not like 'ahp05\_%'), 0, '접두사 없는 정책을 만들지 않는다');
  perform t.eq((select count(*) from pg_tables where schemaname = 'public' and tablename like 'ahp05\_%' and not rowsecurity), 0, '모든 표에 RLS 가 켜져 있다');
  perform t.eq((select count(*) from pg_policies where tablename = 'ahp05_items' and cmd = 'DELETE'), 0, 'items 에 DELETE 정책이 없다');
  perform t.eq((select count(*) from pg_policies where tablename = 'ahp05_members' and cmd = 'UPDATE'), 0, 'members 에 UPDATE 정책이 없다');
  perform t.eq((select count(*) from pg_policies where schemaname = 'public' and (roles && array['anon'::name, 'public'::name])), 0, 'anon · public 에게 열린 정책이 없다');
  -- 함수 권한: PUBLIC(= 로 시작하는 줄)과 anon 이 남아 있으면 안 된다
  perform t.eq((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(p.proacl) a
                where n.nspname = 'public' and p.proname like 'ahp05\_%' and (a::text like '=%' or a::text like 'anon=%')), 0, '함수에 PUBLIC · anon 실행 권한이 없다');
  perform t.eq((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname like 'ahp05\_%' and not has_function_privilege('authenticated', p.oid, 'execute')), 0, '로그인한 사람은 판정 함수를 부를 수 있다');
  perform t.eq((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname like 'ahp05\_%' and (p.proconfig is null or not ('search_path=public' = any(p.proconfig)))), 0, '함수의 search_path 가 public 으로 고정돼 있다');
  perform t.eq((select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name like 'ahp05\_%' and grantee in ('anon', 'PUBLIC')), 0, 'anon · PUBLIC 에게 표 권한이 없다');
  perform t.eq((select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'ahp05_items' and grantee = 'authenticated' and privilege_type in ('DELETE', 'TRUNCATE')), 0, 'items 에 DELETE · TRUNCATE 권한이 없다');
  perform t.eq((select count(*) from public.ahp05_members where email = 'owner@example.com' and role = 'owner'), 1, '첫 관리자가 등록됐다');
end $$;

-- ── 1. 로그인하지 않은 사람(anon): 아무것도 못 한다 ──
select t.as_user('anon', null);
select t.must_fail('select 1 from public.ahp05_items', '42501', 'anon 은 items 를 조회하지 못한다');
select t.must_fail('select 1 from public.ahp05_members', '42501', 'anon 은 members 를 조회하지 못한다');
select t.must_fail($q$insert into public.ahp05_items (kind, id, data) values ('ticket', 'x', '{}')$q$, '42501', 'anon 은 items 에 쓰지 못한다');
select t.must_fail($q$update public.ahp05_items set deleted = true$q$, '42501', 'anon 은 items 를 고치지 못한다');
select t.must_fail($q$insert into public.ahp05_members (email, role) values ('x@example.com', 'owner')$q$, '42501', 'anon 은 팀원을 더하지 못한다');
select t.must_fail('select public.ahp05_is_member()', '42501', 'anon 은 판정 함수를 부르지 못한다');
select t.must_fail('select public.ahp05_whoami()', '42501', 'anon 은 whoami 를 부르지 못한다');
-- 이메일이 든 토큰을 들고 와도 anon 역할이면 같다
select t.as_user('anon', 'owner@example.com');
select t.must_fail('select 1 from public.ahp05_items', '42501', 'anon 은 owner 이메일을 들고 와도 조회하지 못한다');
reset role;

-- ── 2. 로그인했지만 목록에 없는 사람 ──
select t.as_user('authenticated', 'stranger@example.com');
select t.eq((select count(*) from public.ahp05_items), 0, '목록에 없으면 items 가 보이지 않는다');
select t.eq((select count(*) from public.ahp05_members), 0, '목록에 없으면 members 가 보이지 않는다');
select t.eq((select count(*) from (select public.ahp05_whoami() as r) x where r is not null), 0, '목록에 없으면 whoami 가 null');
select t.must_fail($q$insert into public.ahp05_items (kind, id, data) values ('ticket', 'x', '{}')$q$, '42501', '목록에 없으면 items 에 쓰지 못한다');
select t.must_fail($q$insert into public.ahp05_members (email, role) values ('stranger@example.com', 'owner')$q$, '42501', '목록에 없으면 스스로 팀원이 되지 못한다');
do $$ declare k int; begin
  update public.ahp05_items set data = '{"v":"hack"}' where kind = 'ticket'; get diagnostics k = row_count;
  perform t.eq(k, 0, '목록에 없으면 고쳐지는 줄이 0');
end $$;
reset role;
select t.eq((select count(*) from public.ahp05_items where data ->> 'v' = '가상 자료'), 1, '기준 자료가 그대로다');

-- ── 3. 팀원(member) ──
select t.as_user('authenticated', 'Member@Example.com');   -- 대문자가 섞여도 같은 사람
select t.eq((select count(*) from public.ahp05_items), 1, '팀원은 items 를 조회한다');
select t.eq((select count(*) from (select public.ahp05_whoami() as r) x where r = 'member'), 1, '팀원의 whoami 는 member');
insert into public.ahp05_items (kind, id, data, updated_by) values ('master', 'a1', '{"text":"t"}', 'member');
-- 앱이 쓰는 upsert(충돌 열 kind,id)
insert into public.ahp05_items (kind, id, data, updated_at, updated_by) values ('ticket', 'seed1', '{"v":"가상 자료 2"}', now(), 'member')
  on conflict (kind, id) do update set data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by, deleted = excluded.deleted;
update public.ahp05_items set deleted = true where kind = 'master' and id = 'a1';
select t.eq((select count(*) from public.ahp05_items where deleted), 1, '팀원은 지운 표시를 할 수 있다');
select t.eq((select count(*) from public.ahp05_items where data ->> 'v' = '가상 자료 2'), 1, '팀원의 upsert 가 반영된다');
select t.must_fail($q$delete from public.ahp05_items where kind = 'master'$q$, '42501', '팀원도 items 를 지우지 못한다');
select t.must_fail($q$insert into public.ahp05_items (kind, id, data) values ('etc', 'x', '{}')$q$, '23514', '정해진 kind 만 받는다');
-- 앱의 자료 묶음(kind)을 모두 받는다 — 'ticket', 'master', 'setting'
do $$ declare k text; begin
  foreach k in array array['ticket', 'master', 'setting'] loop
    insert into public.ahp05_items (kind, id, data, updated_by) values (k, 'kind-check', '{}', 'member');
  end loop;
  perform t.eq((select count(*) from public.ahp05_items where id = 'kind-check'), 3, '앱의 kind 를 모두 받는다');
end $$;
select t.eq((select count(*) from public.ahp05_members), 2, '팀원은 팀원 목록을 조회한다');
select t.must_fail($q$insert into public.ahp05_members (email, role) values ('friend@example.com', 'member')$q$, '42501', '팀원은 팀원을 더하지 못한다');
select t.must_fail($q$update public.ahp05_members set role = 'owner' where email = 'member@example.com'$q$, '42501', '팀원은 스스로 관리자가 되지 못한다');
do $$ declare k int; begin
  delete from public.ahp05_members where email = 'owner@example.com'; get diagnostics k = row_count;
  perform t.eq(k, 0, '팀원은 팀원을 빼지 못한다');
end $$;
reset role;

-- ── 4. 관리자(owner) ──
select t.as_user('authenticated', 'owner@example.com');
select t.eq((select count(*) from (select public.ahp05_whoami() as r) x where r = 'owner'), 1, '관리자의 whoami 는 owner');
insert into public.ahp05_members (email, role) values ('friend@example.com', 'member');
select t.eq((select count(*) from public.ahp05_members), 3, '관리자는 팀원을 더한다');
select t.must_fail($q$insert into public.ahp05_members (email, role) values ('Big@Example.com', 'member')$q$, '23514', '대문자 이메일은 받지 않는다');
select t.must_fail($q$insert into public.ahp05_members (email, role) values ('[내 이메일]', 'member')$q$, '23514', '이메일 모양이 아니면 받지 않는다');
select t.must_fail($q$insert into public.ahp05_members (email, role) values ('boss@example.com', 'admin')$q$, '23514', '정해진 역할만 받는다');
do $$ declare k int; begin
  delete from public.ahp05_members where email = 'friend@example.com'; get diagnostics k = row_count;
  perform t.eq(k, 1, '관리자는 다른 팀원을 뺀다');
  delete from public.ahp05_members where email = 'owner@example.com'; get diagnostics k = row_count;
  perform t.eq(k, 0, '관리자는 자기 자신을 빼지 못한다');
end $$;
select t.must_fail($q$delete from public.ahp05_items$q$, '42501', '관리자도 items 를 지우지 못한다');
reset role;

-- ── 5. 뺀 팀원은 바로 막힌다 ──
select t.as_user('authenticated', 'friend@example.com');
select t.eq((select count(*) from public.ahp05_items), 0, '뺀 팀원에게는 items 가 보이지 않는다');
reset role;

select '검사 통과' as result;
