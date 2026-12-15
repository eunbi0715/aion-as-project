// 사이드바 아래 사용자 영역 — 지금 쓰는 사람(이름 · 역할 · 부서). 로그인을 붙이기 전 임시로 선택한다.
import { ROLES, ROLE_LABEL, setMe, useMe, type Role } from '../me';
import { useData } from '../useData';

export function UserBar() {
  const { data } = useData();   // 사람 목록만 읽는다(쓰지 않는다)
  const me = useMe();
  const people = data.master.people;
  const p = people.find((x) => x.name === me.name);
  return (
    <details className="user">
      <summary className="user__card" title="로그인을 붙이기 전까지 임시로 선택하는 사용자입니다">
        <span className="user__avatar" aria-hidden="true">{(me.name || ROLE_LABEL[me.role]).slice(0, 1)}</span>
        <span className="user__text">
          <strong>{me.name || '사용자 선택'}</strong>
          <span>{ROLE_LABEL[me.role]}{p?.dept ? ` · ${p.dept}` : ''}</span>
        </span>
      </summary>
      <div className="user__pick">
        <select className="input" value={me.role} aria-label="역할" onChange={(e) => setMe({ role: e.target.value as Role })}>
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        <select className="input" value={me.name} aria-label="사용자" onChange={(e) => setMe({ name: e.target.value })}>
          <option value="">사용자 선택</option>
          {people.map((x) => <option key={x.id} value={x.name}>{x.name} · {x.dept}</option>)}
        </select>
      </div>
    </details>
  );
}
