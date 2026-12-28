// 장비 한 건의 설치 위치와 수량 — 집계(stock.ts)와 고객사 병합(items.ts)이 함께 쓴다(서로 불러 쓰면 모듈이 물려 따로 둔다).
import type { Equip, Place } from './as';

export type Qty = { n: number; unknown: number; temp?: number };   // n = 확정 수량, unknown = 수량을 모르는 줄 수, temp = 집계에서 확인 상태가 임시인 장비의 수량(n 에 넣지 않는다)
/** 장비 한 건의 수량. 설치 위치(places)가 있으면 위치별 수량을 더한다 */
export function equipQty(e: Pick<Equip, 'qty' | 'places'>): Qty {
  const list = e.places?.length ? e.places.map((p) => p.qty) : [e.qty];
  return { n: list.reduce<number>((a, q) => a + (q ?? 0), 0), unknown: list.filter((q) => q == null).length };
}
/** 장비의 설치 위치 — places 가 없으면 장비에 적힌 사업장 · 위치 · 수량을 한 줄로 */
export const placesOf = (e: Pick<Equip, 'places' | 'site' | 'location' | 'detail' | 'qty'>): Place[] =>
  (e.places?.length ? e.places : [{ site: e.site ?? '', usage: '', location: e.location, detail: e.detail, qty: e.qty ?? null }]);
/** 설치 위치를 넣은 장비 — qty 는 쓰지 않으므로 뺀다. 장비의 사업장 · 위치 · 상세위치는 모든 위치가 같을 때만 남긴다 */
export function withPlaces(e: Equip, places: Place[]): Equip {
  const same = (k: 'site' | 'location' | 'detail') => (places.every((x) => x[k] === places[0][k]) ? places[0][k] : '');
  const { qty: _q, site: _s, ...rest } = e;
  return { ...rest, location: same('location'), detail: same('detail'), ...(same('site') ? { site: same('site') } : {}), places };
}
/** 합계나 미확인 수가 바뀌었으면 이력 한 줄을 남긴다. 위치끼리 옮겨 합계가 같으면 남기지 않는다 */
export const qtyChanged = (a: Pick<Equip, 'qty' | 'places'>, b: Pick<Equip, 'qty' | 'places'>) => { const x = equipQty(a), y = equipQty(b); return x.n !== y.n || x.unknown !== y.unknown; };
export function logQty(before: Equip, after: Equip, at: string, reason = ''): Equip {
  return qtyChanged(before, after) ? { ...after, qtyLogs: [...(before.qtyLogs ?? []), { at, from: equipQty(before), to: equipQty(after), reason }] } : after;
}

/**
 * 고객사 병합에서 만난 같은 장비 둘을 하나로 — 대표(a)의 값을 두고 빈 칸은 b 로 채운다. 설치 위치는 이어 붙이고 수량 이력에 남긴다.
 * 위치가 모두 같고 수량을 둘 다 아는 줄만 한 줄로 더한다(모르는 줄은 합치면 미확인 수가 줄어 따로 둔다).
 * S/W 는 사업장 · 위치가 둘 다 같으면 한 번 설치한 것으로 보고 수량을 더하지 않는다.
 */
export function joinSameEquip(a: Equip, b: Equip, at: string): Equip {
  const pa = placesOf(a), pb = placesOf(b);
  const key = (p: Place) => JSON.stringify([p.site, p.usage, p.location.trim(), p.detail.trim(), p.inch ?? '']);
  const once = a.kind === 'sw' && !a.places?.length && !b.places?.length && key(pa[0]) === key(pb[0]);
  const all = pa.map((p) => ({ ...p }));
  for (const p of pb) {
    const hit = all.find((x) => key(x) === key(p) && x.qty != null && p.qty != null);
    if (hit) hit.qty = hit.qty! + p.qty!; else all.push({ ...p });
  }
  const byDate = <T extends { at: string }>(x: T[] = [], y: T[] = []) => [...x, ...y].sort((m, n) => m.at.localeCompare(n.at));
  const serial = [...new Set([a.serial, b.serial].map((x) => x?.trim()).filter(Boolean))].join(', ');
  const verLogs = byDate(a.verLogs, b.verLogs), qtyLogs = byDate(a.qtyLogs, b.qtyLogs);
  const base: Equip = { ...a, aliases: [...new Set([...a.aliases, ...b.aliases])], ...(serial ? { serial } : {}), ...(a.installed || b.installed ? { installed: a.installed || b.installed } : {}),
    ...(a.version || b.version ? { version: a.version || b.version } : {}), ...(verLogs.length ? { verLogs } : {}), ...(qtyLogs.length ? { qtyLogs } : {}) };
  return once ? { ...base, qty: a.qty ?? b.qty ?? null } : logQty(base, withPlaces(base, all), at, '고객사 병합');
}
