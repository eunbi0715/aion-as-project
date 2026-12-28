// 버전마다 품목이 따로 있는 S/W — 품명 묶음 · 버전 확인 · 기존 대장 이름(다른 이름) 연결.
// 품목 목록은 엑셀로 올린다. 여기에는 기존 대장에 적히던 이름만 둔다.
import { isTemp, type Data, type Equip, type Item, type VerChange } from './as';
import { byVer, hasVer, itemLabel, normKey } from './items';
import { rename } from './master';

/** 품명 → 기존 대장에 적히던 이름. 그 품명의 장비를 등록하면 ‘다른 이름’에 넣는다 */
const OLD_NAMES: Record<string, string[]> = {
  'SO': ['스마트오피스'],
  '회의실예약시스템': ['회의실예약시스템', '회의실 예약시스템'],
  '좌석예약시스템': ['좌석예약시스템', '자율좌석예약시스템'],
  'SOR-i APP': ['SORI APP', 'SOR-I 앱'],
};
export const oldNamesOf = (item?: Pick<Item, 'kind' | 'name'>): string[] => (item?.kind === 'sw' ? Object.entries(OLD_NAMES).find(([k]) => normKey(k) === normKey(item.name))?.[1] ?? [] : []);

export type SwUse = { item: Item; customers: string[]; temps: string[] };   // temps = 확인 상태가 ‘임시’인 고객사
export type SwGroup = { name: string; versions: SwUse[] };
/** 그 품목을 쓰는(사용 중) 고객사 */
export function swUse(data: Data, item: Item): SwUse {
  const eqs = data.master.equips.filter((e) => e.item === item.code && e.active !== false);
  const names = (l: Equip[]) => [...new Set(l.map((e) => e.customer))].sort((a, b) => a.localeCompare(b));
  return { item, customers: names(eqs), temps: names(eqs.filter((e) => isTemp(e))) };
}
/** 품명이 같은 S/W 묶음 — 모델명에 버전이 있는 품목만, 버전 순 */
export function swGroups(data: Data, items: Item[]): SwGroup[] {
  const out = new Map<string, Item[]>();
  for (const it of items) if (hasVer(it)) out.set(it.name, [...(out.get(it.name) ?? []), it]);
  return [...out].map(([name, l]) => ({ name, versions: l.sort(byVer).map((it) => swUse(data, it)) }));
}
/** 같은 품명의 버전들(사용 중인 품목과 지금 품목), 버전 순 */
export const versionsOf = (items: Item[], cur: Item): Item[] => items.filter((it) => hasVer(it) && it.name === cur.name && (it.active || it.code === cur.code)).sort(byVer);

/** 그 고객사에서 사용 중인 같은 품명의 S/W 장비 */
export function siblings(data: Data, customer: string, item: Item, except = ''): Equip[] {
  const codes = new Set(data.master.items.filter((x) => x.kind === 'sw' && normKey(x.name) === normKey(item.name)).map((x) => x.code));
  return data.master.equips.filter((e) => e.customer === customer && e.id !== except && e.active !== false && codes.has(e.item));
}
/** 자동으로 넣을 다른 이름 — 같은 품명의 버전이 이미 사용 중이면 넣지 않는다(사람이 고른다). 그 고객사의 다른 장비가 쓰는 이름도 뺀다 */
export function autoNames(data: Data, customer: string, item?: Item, except = ''): string[] {
  if (!item || siblings(data, customer, item, except).length) return [];
  const taken = new Set(data.master.equips.filter((e) => e.customer === customer && e.kind === 'sw' && e.id !== except).flatMap((e) => [e.name, ...e.aliases]).map(normKey));
  return oldNamesOf(item).filter((n) => !taken.has(normKey(n)));
}
/** 기존 대장 이름을 그 장비에 연결한다 — 같은 품명의 다른 버전에서는 뗀다. 요청에 적힌 글자는 바꾸지 않는다 */
export function linkOldNames(data: Data, equipId: string): Data {
  const m = data.master;
  const e = m.equips.find((x) => x.id === equipId);
  const item = m.items.find((x) => x.code === e?.item);
  const old = oldNamesOf(item);
  if (!e || !item || !old.length) return data;
  const sib = new Set(siblings(data, e.customer, item, e.id).map((x) => x.id));
  const taken = new Set(m.equips.filter((x) => x.customer === e.customer && x.kind === 'sw' && x.id !== e.id && !sib.has(x.id)).flatMap((x) => [x.name, ...x.aliases]).map(normKey));
  const mine = old.filter((n) => !taken.has(normKey(n))), keys = new Set(mine.map(normKey));
  return { ...data, master: { ...m, equips: m.equips.map((x) => (x.id === e.id ? { ...x, aliases: [...x.aliases.filter((a) => !mine.includes(a)), ...mine] }
    : sib.has(x.id) ? { ...x, aliases: x.aliases.filter((a) => !keys.has(normKey(a))) } : x)) } };
}

/** 버전 확인 — 임시로 등록한 장비의 품목과 이름만 바꾸고 임시를 뗀다(새 장비를 만들지 않는다). 지난 요청의 이름도 함께 바뀐다(rename) */
export function confirmSw(data: Data, equipId: string, toItem: string, at: string, note: string): { ok: true; data: Data } | { ok: false; why: string } {
  const m = data.master;
  const e = m.equips.find((x) => x.id === equipId);
  const from = m.items.find((x) => x.code === e?.item);
  const to = m.items.find((x) => x.code === toItem);
  if (!e || !from || !to || e.kind !== 'sw' || to.kind !== 'sw') return { ok: false, why: '확인할 S/W를 찾을 수 없습니다.' };
  if (!isTemp(e)) return { ok: false, why: '이미 버전을 확인한 장비입니다.' };
  if (from.name !== to.name) return { ok: false, why: '같은 S/W의 버전만 선택할 수 있습니다.' };
  const log: VerChange = { at, from: itemLabel(from), to: itemLabel(to), note: note.trim() || '버전 확인' };
  const { check: _c, version: _v, ...rest } = e;
  const next: Equip = { ...rest, item: to.code, ...(from.code === to.code ? {} : { verLogs: [...(e.verLogs ?? []), log] }) };
  const d = { ...data, master: { ...m, equips: m.equips.map((x) => (x.id === e.id ? next : x)) } };
  return from.code === to.code ? { ok: true, data: d } : rename(d, 'equip', e.id, itemLabel(to));
}
