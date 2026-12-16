# Supabase 설정 — 팀이 함께 쓰는 저장 (AS 접수 · 처리 관리 · ah-project05)

이 앱은 지금 **이 브라우저에만** 자료를 저장합니다. 팀원이 각자 자리에서 같은 자료를 보려면 팀의 Supabase 프로젝트에 표를 만들어 두어야 합니다.
이 문서는 그 표를 만드는 순서입니다. **앱 화면과 표를 잇는 일(동기화)은 다음 단계**이고, 지금은 표와 접근 규칙만 준비합니다.

- SQL 파일: `supabase/schema.sql` (이름은 모두 `ahp05_` 로 시작합니다. 그 밖의 것은 만들거나 고치지 않습니다)
- 만드는 것: 표 `ahp05_members`(팀원 허용 목록) · `ahp05_items`(앱 자료), 판정 함수 3개, 정책 6개

> **반드시 우리 팀이 새로 만든 프로젝트에서 실행합니다.** 여러 사이트가 함께 쓰는 프로젝트(`www_profiles` · `user_profiles` 표가 있는 곳)에서는 SQL 첫머리의 가드가 멈추고 아무것도 만들지 않습니다.

## 1. 프로젝트 만들기

1. <https://supabase.com> 에 로그인하고 **New project** 를 누릅니다.
2. 이름(예: `ah-project05`)과 데이터베이스 비밀번호를 정합니다. 비밀번호는 따로 적어 두고 앱이나 문서에 넣지 않습니다.
3. 지역은 **Northeast Asia (Seoul)** 을 고르고 **Create new project** 를 누릅니다. 준비되기까지 1~2분 걸립니다.

## 2. SQL 붙여 넣기

1. 왼쪽 메뉴 **SQL Editor** → **New query** 를 누릅니다.
2. `supabase/schema.sql` 을 열어 **전체**를 복사해 붙여 넣습니다.

## 3. `[내 이메일]` 바꾸고 실행하기

1. 붙여 넣은 글의 맨 아래 「첫 관리자 등록」에서 `[내 이메일]` 을 본인 이메일로 바꿉니다. 대괄호도 지웁니다.
   - 예: `lower(btrim('[내 이메일]'))` → `lower(btrim('me@example.com'))`
   - 나중에 앱에 로그인할 때 쓸 이메일과 같아야 합니다.
2. **Run** 을 누릅니다. `Success. No rows returned` 가 나오면 끝입니다.
3. 멈췄다면 메시지를 봅니다.

| 메시지 | 까닭 · 할 일 |
|---|---|
| 「여기는 공용 프로젝트입니다 …」 | 다른 프로젝트에 들어와 있습니다. 1단계의 우리 팀 프로젝트로 옮겨 실행합니다. |
| 「… [내 이메일] 을 본인 이메일로 바꾼 뒤 …」 | 3단계의 빈칸을 바꾸지 않았거나 이메일 모양이 아닙니다. |

4. 확인: 왼쪽 **Table Editor** 에 `ahp05_members` · `ahp05_items` 두 표가 보이고, `ahp05_members` 에 내 이메일이 `owner` 로 한 줄 있습니다.

여러 번 실행해도 됩니다. 표와 자료는 지워지지 않습니다.

## 4. 이메일 로그인 켜기

1. 왼쪽 **Authentication** → **Sign In / Providers**(화면 이름은 Supabase 가 바꿀 수 있습니다)에서 **Email** 이 켜져 있는지 봅니다. 새 프로젝트는 처음부터 켜져 있습니다.
2. **URL Configuration** 의 **Site URL** 에 앱 주소를 넣습니다. 로그인 메일의 링크가 이 주소로 돌아옵니다.

## 5. 주소와 공개 키 찾기

1. 왼쪽 아래 **Project Settings** → **API Keys**(또는 **Data API**)를 엽니다.
2. 앱에 넣을 값은 둘입니다.
   - **Project URL** — `https://<영문 글자>.supabase.co`
   - **Publishable key**(`sb_publishable_` 로 시작) — 예전 프로젝트는 **anon public** 키
3. 이 둘은 브라우저에 드러나도 되는 값입니다. 누가 무엇을 볼 수 있는지는 3단계에서 만든 접근 규칙(RLS)이 정합니다.

> **service_role · secret 키는 앱에 넣지 않는다.** 이 키는 접근 규칙을 건너뛰어 모든 자료를 읽고 지울 수 있습니다. 브라우저 앱에 넣으면 누구나 꺼내 볼 수 있습니다. 채팅 · 문서 · 깃허브에도 붙여 넣지 않습니다.

## 6. 팀원 더하기 · 빼기

SQL Editor 에서 실행합니다. 이메일은 **소문자**로 적습니다.

```sql
-- 더하기
insert into public.ahp05_members (email, role) values ('teammate@example.com', 'member')
on conflict (email) do nothing;

-- 빼기
delete from public.ahp05_members where email = 'teammate@example.com';
```

| 누구 | 할 수 있는 것 |
|---|---|
| 로그인하지 않은 사람 | 아무것도 못 합니다 |
| 로그인했지만 목록에 없는 사람 | 아무것도 보이지 않고 쓰지 못합니다 |
| 팀원(`member`) | 자료 조회 · 추가 · 수정, 팀원 목록 조회 |
| 관리자(`owner`) | 위에 더해 팀원 추가 · 빼기(자기 자신은 뺄 수 없습니다) |

자료는 지우지 않고 `deleted` 표시만 합니다(지우기 권한이 없습니다).

## 7. 표에 들어갈 자료(kind)

`ahp05_items` 의 한 줄 = 자료 한 건입니다. `kind` 는 앱이 이 브라우저에 저장하는 자료 묶음과 같습니다. 아래에 없는 kind 는 받지 않습니다.

| kind | 들어갈 것 |
|---|---|
| `ticket` | AS 요청 1건 — id 는 요청 id |
| `master` | 기준 정보 한 묶음 — id 는 customers · equips · depts · people · channels · kinds · methods 가운데 하나 |
| `setting` | 설정 — id 는 'settings' |

올리지 않고 이 브라우저에 두는 것(그 자리에서만 쓰는 화면 상태): `sel` · `filter`(요청 관리에서 고른 것 · 거르기) · `draft`(신규 접수에 입력하다 만 글) · `notes`(옮긴 내용 안내) · `data_v1`~`_v3`(옛 판 사본).

## 8. 다음 단계 — 앱 화면 연결(동기화)

아직 하지 않았습니다. 앱이 위 표를 읽고 쓰게 하려면 다음이 필요합니다.

- 앱에 Project URL · Publishable key 를 넣는 칸과 이메일 로그인
- 이 브라우저의 자료를 kind 별로 나눠 올리고, 받은 자료를 합치는 규칙(같은 줄을 두 사람이 고쳤을 때 `updated_at` 이 늦은 쪽)
- 지운 표시(`deleted`)를 화면에서 숨기기

## 개발자용 — SQL 로컬 검사

실제 Supabase 에 올리기 전에, 임시 로컬 PostgreSQL 에 적용해 접근 규칙을 검사합니다(PostgreSQL 16 · 17 필요, macOS 는 `brew install postgresql@17`).

```sh
bash scripts/sqltest/run.sh       # 빈칸 그대로면 멈추는지 · 재실행 안전 · 접근 규칙 · 공용 프로젝트 가드
bash scripts/sqltest/mutants.sh   # schema.sql 을 한 군데씩 깨뜨린 사본을 모두 잡는지
```

`scripts/sqltest/*.local.sql` 은 로컬 검사 전용입니다. Supabase SQL Editor 에서 실행하지 않습니다(실행하면 스스로 멈춥니다).
