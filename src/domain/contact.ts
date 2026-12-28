// 유지보수 계약 담당자(10판) — 고객사마다 한 사람. 다섯 칸(이름 · 부서 · 직함 · 전화 · 이메일)은 한 사람의 정보라 다른 사람의 값과 섞지 않는다.
// 이름 · 연락처를 저장하는 것은 계약 담당자뿐이다. 실무 창구는 부서 · 직함만 둔다. AS대장 · 주간 보고 · 설치 현황 · AI 요청문 · 만료 임박 메시지에는 내보내지 않는다.
import type { Customer } from './as';
import { normName } from './ledger';

export const DEAL_KEYS = ['dealName', 'dealDept', 'dealTitle', 'dealPhone', 'dealEmail'] as const;
export type DealKey = (typeof DEAL_KEYS)[number];
export type Deal = Record<DealKey, string>;
export const DEAL_LABEL: Record<DealKey, string> = { dealName: '계약 담당자', dealDept: '계약 창구 부서', dealTitle: '계약 창구 직함', dealPhone: '계약 담당자 전화', dealEmail: '계약 담당자 이메일' };
export const PHONE_WHY = '전화는 숫자 9~11자리로 적습니다(예: 010-0000-0000, 02-000-0000)';
export const EMAIL_WHY = '이메일 형식이 아닙니다(예: name@example.com)';

/** 전화 — 저장할 모양으로. 빈 글은 빈 글, 읽을 수 없으면 null. 10 으로 시작하는 10자리는 엑셀이 앞의 0 을 뗀 휴대전화다 */
export function phoneOf(v: string): string | null {
  const t = v.trim();
  if (!t) return '';
  if (!/^[\d\s-]+$/.test(t)) return null;
  let n = t.replace(/\D/g, '');
  if (/^10\d{8}$/.test(n)) n = '0' + n;
  const m = /^(02)(\d{3,4})(\d{4})$/.exec(n) ?? /^(010)(\d{4})(\d{4})$/.exec(n) ?? /^(0(?!2|10)\d{2})(\d{3,4})(\d{4})$/.exec(n);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
/** 이메일 — 빈 글은 빈 글, 형식이 아니면 null */
export const emailOf = (v: string): string | null => { const t = v.trim(); return !t || /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(t) ? t : null; };

/** 백업 받기 단추 옆에 늘 보이는 글 */
export const BACKUP_NOTE = '고객사 담당자 연락처가 들어 있습니다. 사내 공유 폴더에만 보관해 주세요.';

export const dealOf = (c: Partial<Deal>): Deal => Object.fromEntries(DEAL_KEYS.map((k) => [k, c[k]?.trim() ?? ''])) as Deal;
export const hasDeal = (c: Partial<Deal>) => DEAL_KEYS.some((k) => !!c[k]?.trim());
/** 다섯 칸을 통째로 놓는다 — 빈 값은 칸을 만들지 않는다 */
export function withDeal<T extends Partial<Customer>>(c: T, deal: Deal): T {
  const o = { ...c };
  for (const k of DEAL_KEYS) { if (deal[k].trim()) o[k] = deal[k].trim(); else delete o[k]; }
  return o;
}
const same = (k: DealKey, a: string, b: string) => (k === 'dealPhone' ? a.replace(/\D/g, '') === b.replace(/\D/g, '') : normName(a) === normName(b));
/**
 * 등록된 담당자에 파일의 담당자를 놓으면 — 부딪히는 값이 없으면 빈 칸만 채운다(change = false).
 * 이름이 다르면 다른 사람이므로 다섯 칸을 통째로 바꾼다(파일의 빈칸은 비운다). 같은 사람의 값만 다르면 적힌 값만 바꾼다.
 */
export function planDeal(have: Deal, file: Deal): { next: Deal; change: boolean } {
  const differs = (k: DealKey) => !!have[k] && !!file[k] && !same(k, have[k], file[k]);
  const change = DEAL_KEYS.some(differs);
  // 등록된 이름이 비어 있는데 다른 값이 부딪히면 같은 사람이라고 볼 수 없다 — 이때도 통째로 바꾼다
  if (change && file.dealName && (!have.dealName || differs('dealName'))) return { next: { ...file }, change };
  return { next: Object.fromEntries(DEAL_KEYS.map((k) => [k, !have[k] || differs(k) ? file[k] : have[k]])) as Deal, change };
}
/** 병합 — 대표의 담당자를 둔다. 대표의 다섯 칸이 모두 비었을 때만 다른 고객사 한 곳의 다섯 칸을 통째로 가져온다 */
export const mergeDeal = <T extends Partial<Customer>>(rep: T, gone: Partial<Customer>[]): T => {
  const from = hasDeal(rep) ? undefined : gone.find(hasDeal);
  return from ? withDeal(rep, dealOf(from)) : rep;
};
