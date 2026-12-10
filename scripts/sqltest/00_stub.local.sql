-- 로컬 검증용 Supabase 환경 스텁 — 임시 로컬 PostgreSQL 전용. 실행은 scripts/sqltest/run.sh 가 한다.
-- 실제 Supabase 에서 실행되면 스스로 멈춘다.
do $guard$
begin
  if to_regrole('supabase_admin') is not null or to_regrole('authenticator') is not null or to_regnamespace('graphql') is not null then
    raise exception '중단: 이 파일은 로컬 검증 전용입니다(scripts/sqltest/). Supabase 에서 실행하지 마세요.';
  end if;
end;
$guard$;

create schema if not exists auth;
-- 로그인한 사람의 토큰 흉내: select set_config('request.jwt.claims', '{"email":"a@b.c"}', false)
create or replace function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

do $$ begin create role anon nologin;          exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin;  exception when duplicate_object then null; end $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.jwt() to anon, authenticated, service_role;
-- Supabase 가 실제로 걸어 두는 기본 권한 — 새 표 · 함수마다 anon 에게도 권한이 자동으로 붙는다
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
