// 임시값(확인 상태 = 임시) — 고객사별 건수, 확정본에 없는 임시 장비 정리, 메모의 임시 안내 문장.
import { isTemp, splitEquip, type Contract, type Data, type Equip } from './as';
import { withContractDefaults } from './contract';
import { resolve } from './ledger';

/** 그 고객사의 임시 설치장비(사용 중) · 임시 계약 */
export function tempsOf(data: Data, customerId: string): { equips: Equip[]; contracts: Contract[]; n: number } {
  const m = withContractDefaults(data.master);
  const c = m.customers.find((x) => x.id === customerId);
  const equips = m.equips.filter((e) => e.customer === c?.name && e.active !== false && isTemp(e));
  const contracts = m.contracts.filter((x) => x.customer === customerId && isTemp(x));
  return { equips, contracts, n: equips.length + contracts.length };
}

/** 그 장비가 적힌 요청 수 — 다른 이름으로 적힌 것과 판정 근거(자동 하자보수)까지 센다 */
export function equipTickets(data: Data, e: Equip): number {
  const names = new Set([e.name, ...e.aliases]);
  return data.tickets.filter((t) => t.judge?.contract === 'auto-' + e.id
    || ((resolve(t.customer, data.master.customers) ?? t.customer) === e.customer && splitEquip(t[e.kind]).some((n) => names.has(n)))).length;
}
/** 지우지 않고 ‘사용 안 함’으로 숨겨야 하는 까닭 — 빈 글이면 지울 수 있다 */
export function keepWhy(data: Data, e: Equip): string {
  const n = equipTickets(data, e);
  if (n) return `요청 ${n}건에 쓰인 장비`;
  // 대상 장비가 이것 하나뿐인 계약에서 빼면 빈 목록 = 전체 장비가 되어 범위가 넓어진다
  const k = withContractDefaults(data.master).contracts.find((c) => c.equips.length === 1 && c.equips[0] === e.id);
  return k ? `${k.no}의 유일한 대상 장비` : '';
}
/** 확정본에 없는 임시 장비 정리 — 쓰인 장비는 사용 안 함, 아니면 삭제. 임시 장비만 다룬다 */
export function dropTemp(data: Data, id: string): Data {
  const m = withContractDefaults(data.master);
  const e = m.equips.find((x) => x.id === id);
  if (!e || !isTemp(e)) return data;
  if (keepWhy(data, e)) return { ...data, master: { ...m, equips: m.equips.map((x) => (x.id === id ? { ...x, active: false } : x)) } };
  return { ...data, master: { ...m, equips: m.equips.filter((x) => x.id !== id), mapReview: m.mapReview.filter((r) => r.equip !== id),
    contracts: m.contracts.map((c) => (c.equips.includes(id) ? { ...c, equips: c.equips.filter((x) => x !== id) } : c)) } };
}

/** 메모 맨 앞의 ‘[임시] …값입니다.’ 문장 */
const MEMO = /^\s*\[임시\][^\n]*?값입니다\.\s*/;
/** 임시값이 모두 확정됐는데 메모에 임시 안내가 남아 있는가 */
export const staleMemo = (data: Data, customerId: string): boolean => MEMO.test(data.master.customers.find((c) => c.id === customerId)?.memo ?? '') && !tempsOf(data, customerId).n;
/** 그 문장만 지운다 — 뒤에 적힌 메모는 남긴다 */
export function clearTempMemo(data: Data, customerId: string): Data {
  return { ...data, master: { ...data.master, customers: data.master.customers.map((c) => {
    if (c.id !== customerId || !c.memo) return c;
    const { memo, ...rest } = c;
    const left = memo.replace(MEMO, '');
    return left ? { ...rest, memo: left } : rest;
  }) } };
}
