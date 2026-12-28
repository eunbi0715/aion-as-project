// 설치 수량 집계 — 고객사별 · 품목별로 몇 인치가 몇 대인지 센다. 수량을 모르는 줄은 0이나 1로 세지 않고 따로 알린다.
import type { Data, Equip, Item } from './as';
import { itemLabel } from './items';

export type Qty = { n: number; unknown: number };          // n = 확인된 수량, unknown = 수량을 모르는 줄 수
/** 장비 한 건의 수량. 설치 위치(places)가 있으면 위치별 수량을 더한다 */
export function equipQty(e: Pick<Equip, 'qty' | 'places'>): Qty {
  const list = e.places?.length ? e.places.map((p) => p.qty) : [e.qty];
  return { n: list.reduce<number>((a, q) => a + (q ?? 0), 0), unknown: list.filter((q) => q == null).length };
}
/** 인치순 정렬용 숫자(‘7.5+2.9’ → 7.5, 없으면 맨 뒤) */
export const inchNum = (s = '') => { const n = parseFloat(s); return Number.isNaN(n) ? Infinity : n; };

export type StockRow = Qty & { item: Item; inch: string; customers: string[] };
/** H/W 설치 수량 — customer 를 주면 그 고객사만. 품목 · 인치마다 한 줄, 제품군 → 인치 순. 사용 안 함 장비는 뺀다 */
export function hwStock(data: Data, customer = ''): StockRow[] {
  const m = data.master;
  const out = new Map<string, StockRow>();
  for (const e of m.equips) {
    if (e.kind !== 'hw' || e.active === false || (customer && e.customer !== customer)) continue;
    const item = m.items.find((x) => x.code === e.item);
    if (!item) continue;
    const parts = e.places?.length ? e.places.map((p) => ({ inch: p.inch, q: p.qty })) : [{ inch: undefined, q: e.qty }];
    for (const p of parts) {
      const inch = p.inch || item.inch || '';
      const key = item.code + '|' + inch;
      const r = out.get(key) ?? { item, inch, n: 0, unknown: 0, customers: [] };
      if (p.q == null) r.unknown++; else r.n += p.q;
      if (!r.customers.includes(e.customer)) r.customers.push(e.customer);
      out.set(key, r);
    }
  }
  const order = (c: string) => m.families.findIndex((f) => f.code === c);
  return [...out.values()].sort((a, b) => order(a.item.family) - order(b.item.family) || inchNum(a.inch) - inchNum(b.inch) || itemLabel(a.item).localeCompare(itemLabel(b.item)));
}
/** 제품군 합계 — 고객사 목록의 ‘ESL 120 · 키오스크 3’ */
export function familyTotals(data: Data, customer = ''): (Qty & { family: string })[] {
  const out = new Map<string, Qty & { family: string }>();
  for (const r of hwStock(data, customer)) {
    const t = out.get(r.item.family) ?? { family: r.item.family, n: 0, unknown: 0 };
    t.n += r.n; t.unknown += r.unknown; out.set(r.item.family, t);
  }
  return [...out.values()];
}
