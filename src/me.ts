// 지금 쓰는 사람 — 역할과 이름. 로그인(Supabase Auth)을 붙이기 전까지는 화면 위에서 고른다.
// 로그인이 붙으면 이 모듈의 값만 로그인 정보로 바꾸면 된다(화면들은 useMe 만 쓴다).
import { useEffect, useState } from 'react';
import { load, save } from './lib/store';

export type Role = 'intake' | 'handler' | 'admin';
export const ROLE_LABEL: Record<Role, string> = { intake: '접수 담당', handler: '처리 담당', admin: '관리자' };
export const ROLES: Role[] = ['intake', 'handler', 'admin'];
export type Me = { role: Role; name: string };

let cur: Me = load<Me>('me', { role: 'admin', name: '' });
const subs = new Set<(m: Me) => void>();

export function setMe(p: Partial<Me>): void {
  cur = { ...cur, ...p };
  save('me', cur);
  subs.forEach((f) => f(cur));
}

/** 어느 화면에서 바꿔도 모든 화면이 같은 값을 본다 */
export function useMe(): Me {
  const [m, setM] = useState(cur);
  useEffect(() => { subs.add(setM); return () => { subs.delete(setM); }; }, []);
  return m;
}
