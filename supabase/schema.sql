-- ============================================================================
-- AS 접수 · 처리 관리 — 팀 공유 저장 (ah-project05)
--
--  무엇인가  : 앱 자료를 팀원이 함께 보고 고치기 위한 표 2개와 접근 규칙입니다.
--              앱 화면과 이 표를 잇는 일(동기화)은 다음 단계입니다. 지금 앱은 이 브라우저에만 저장합니다.
--  실행 위치 : **본인(우리 팀) Supabase 프로젝트**의 SQL Editor. 이 파일 전체를 붙여 넣고 실행합니다.
--              순서는 docs/Supabase-설정.md 에 있습니다.
--  실행 전   : 맨 아래 「첫 관리자 등록」의 [내 이메일] 을 본인 이메일로 바꿉니다. 바꾸지 않으면 멈춥니다.
--  재실행    : 안전합니다. 여러 번 실행해도 자료가 지워지지 않습니다.
--
--  만드는 것 (이름은 모두 ahp05_ 로 시작합니다. 그 밖의 것은 만들거나 고치지 않습니다)
--    표    ahp05_members   팀원 허용 목록 (이메일 · owner / member)
--          ahp05_items     앱 자료를 한 줄씩. 무엇의 자료인지는 kind 칸이 말한다(아래 표)
--    함수  ahp05_is_member() · ahp05_is_owner() · ahp05_whoami()
--    정책  ahp05_members_* · ahp05_items_*
--
--  kind (앱이 이 브라우저에 저장하는 자료 묶음과 같다. 화면에서 고른 것 · 거르기 같은 화면 상태는 올리지 않는다)
--          ticket   AS 요청 1건 — id 는 요청 id
--          master   기준 정보 한 묶음 — id 는 customers · equips · depts · people · channels · kinds · methods 가운데 하나
--          setting  설정 — id 는 'settings'
--
--  접근 규칙
--    로그인하지 않은 사람      : 아무것도 못 합니다.
--    로그인했지만 목록에 없음  : 아무것도 보이지 않고, 쓰지 못합니다.
--    팀원(member)              : 항목 조회 · 추가 · 수정. 팀원 목록은 조회만.
--    관리자(owner)             : 위에 더해 팀원 추가 · 빼기(자기 자신은 뺄 수 없습니다).
--    지우기                    : 항목은 지우지 않고 deleted 표시만 합니다(DELETE 권한 · 정책 없음).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. 실행 위치 가드 — 여러 사이트가 함께 쓰는 공용 프로젝트에서는 여기서 멈춘다
-- ----------------------------------------------------------------------------
do $guard$
begin
  if to_regclass('public.www_profiles') is not null or to_regclass('public.user_profiles') is not null then
    raise exception '여기는 공용 프로젝트입니다. 이 SQL 은 본인(우리 팀) Supabase 프로젝트에서만 실행합니다.';
  end if;
end;
$guard$;

-- ----------------------------------------------------------------------------
-- 1. 표
-- ----------------------------------------------------------------------------
create table if not exists public.ahp05_members (
  email     text primary key,
  role      text not null default 'member',
  added_at  timestamptz not null default now(),
  constraint ahp05_members_role_chk  check (role in ('owner', 'member')),
  -- 이메일은 소문자로만 저장한다(비교도 소문자로 한다)
  constraint ahp05_members_email_chk check (email = lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
);

create table if not exists public.ahp05_items (
  kind        text not null,                       -- 무엇의 자료인가(머리말의 kind 표)
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),  -- 그 항목을 고친 때(앱이 보낸다)
  updated_by  text,                                -- 고친 사람(로그인한 이메일 또는 이름)
  deleted     boolean not null default false,      -- 지운 표시(줄은 남긴다)
  primary key (kind, id),
  constraint ahp05_items_kind_chk check (kind in ('ticket', 'master', 'setting'))
);

alter table public.ahp05_items drop constraint if exists ahp05_items_kind_chk;
alter table public.ahp05_items add constraint ahp05_items_kind_chk check (kind in ('ticket', 'master', 'setting'));

alter table public.ahp05_members enable row level security;
alter table public.ahp05_items   enable row level security;

-- ----------------------------------------------------------------------------
-- 2. 판정 함수 — 로그인한 사람의 이메일이 팀원 목록에 있는가
--    security definer: 정책 안에서 팀원 목록을 읽어야 해서 표 주인 권한으로 돈다.
-- ----------------------------------------------------------------------------
create or replace function public.ahp05_is_member()
returns boolean
language sql stable security definer
set search_path = public
as $fn$
  select exists (
    select 1 from public.ahp05_members m
    where m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$fn$;

create or replace function public.ahp05_is_owner()
returns boolean
language sql stable security definer
set search_path = public
as $fn$
  select exists (
    select 1 from public.ahp05_members m
    where m.email = lower(coalesce(auth.jwt() ->> 'email', '')) and m.role = 'owner'
  );
$fn$;

-- 앱이 「허용 목록에 없음」과 「아직 자료가 없음」을 구분하려고 부른다. 목록에 없으면 null.
create or replace function public.ahp05_whoami()
returns text
language sql stable security definer
set search_path = public
as $fn$
  select m.role from public.ahp05_members m
  where m.email = lower(coalesce(auth.jwt() ->> 'email', ''));
$fn$;

-- 함수 실행 권한: 로그인한 사람만. (PUBLIC 과 anon 을 둘 다 끊어야 비로그인 호출이 막힌다)
revoke all on function public.ahp05_is_member() from public, anon;
revoke all on function public.ahp05_is_owner()  from public, anon;
revoke all on function public.ahp05_whoami()    from public, anon;
grant execute on function public.ahp05_is_member() to authenticated;
grant execute on function public.ahp05_is_owner()  to authenticated;
grant execute on function public.ahp05_whoami()    to authenticated;

-- ----------------------------------------------------------------------------
-- 3. 표 권한 — 로그인하지 않은 사람(anon)에게는 아무 권한도 주지 않는다
-- ----------------------------------------------------------------------------
revoke all on table public.ahp05_members from public, anon, authenticated;
revoke all on table public.ahp05_items   from public, anon, authenticated;
grant select, insert, delete on table public.ahp05_members to authenticated;
grant select, insert, update on table public.ahp05_items   to authenticated;   -- delete 없음

-- ----------------------------------------------------------------------------
-- 4. 정책
-- ----------------------------------------------------------------------------
drop policy if exists ahp05_members_select on public.ahp05_members;
create policy ahp05_members_select on public.ahp05_members
  for select to authenticated
  using (public.ahp05_is_member());

drop policy if exists ahp05_members_insert on public.ahp05_members;
create policy ahp05_members_insert on public.ahp05_members
  for insert to authenticated
  with check (public.ahp05_is_owner());

-- 관리자는 다른 팀원만 뺄 수 있다(자기 자신을 빼서 관리자가 없어지는 일을 막는다)
drop policy if exists ahp05_members_delete on public.ahp05_members;
create policy ahp05_members_delete on public.ahp05_members
  for delete to authenticated
  using (public.ahp05_is_owner() and email <> lower(coalesce(auth.jwt() ->> 'email', '')));

drop policy if exists ahp05_items_select on public.ahp05_items;
create policy ahp05_items_select on public.ahp05_items
  for select to authenticated
  using (public.ahp05_is_member());

drop policy if exists ahp05_items_insert on public.ahp05_items;
create policy ahp05_items_insert on public.ahp05_items
  for insert to authenticated
  with check (public.ahp05_is_member());

drop policy if exists ahp05_items_update on public.ahp05_items;
create policy ahp05_items_update on public.ahp05_items
  for update to authenticated
  using (public.ahp05_is_member())
  with check (public.ahp05_is_member());

-- (ahp05_items 에는 delete 정책을 두지 않는다 — 지우기는 deleted = true 로 표시한다)

-- ----------------------------------------------------------------------------
-- 5. 첫 관리자 등록 — 아래 [내 이메일] 을 본인 이메일로 바꾼 뒤 실행합니다
--    (앱에 로그인할 때 쓸 이메일과 같아야 합니다. 팀원을 더하는 법은 docs/Supabase-설정.md 6단계.)
-- ----------------------------------------------------------------------------
do $owner$
declare
  v_email text := lower(btrim('159qkrdmsql@atensys.co.kr'));
begin
  if position('[' in v_email) > 0 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception '맨 아래 「첫 관리자 등록」의 [내 이메일] 을 본인 이메일로 바꾼 뒤, 전체를 다시 실행해 주세요. (여러 번 실행해도 됩니다)';
  end if;
  insert into public.ahp05_members (email, role) values (v_email, 'owner')
  on conflict (email) do nothing;
end;
$owner$;
