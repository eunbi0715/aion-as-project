// 제목 행 오른쪽 — 지금 쓰는 사람(역할 · 이름). 로그인을 붙이기 전 임시로 고른다.
import { ROLES, ROLE_LABEL, setMe, useMe, type Role } from '../me';
import { useData } from '../useData';

export function UserBar() {
  const { data } = useData();   // 사람 목록만 읽는다(쓰지 않는다)
  const me = useMe();
  const people = data.master.people;
  return (
    <div className="userbar" title="로그인을 붙이기 전까지 임시로 고르는 사용자입니다">
      <select className="userbar__sel" value={me.role} aria-label="역할" onChange={(e) => setMe({ role: e.target.value as Role })}>
        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
      </select>
      <select className="userbar__sel" value={me.name} aria-label="사용자" onChange={(e) => setMe({ name: e.target.value })}>
        <option value="">사용자 선택</option>
        {people.map((p) => <option key={p.id} value={p.name}>{p.name} · {p.dept}</option>)}
      </select>
    </div>
  );
}
