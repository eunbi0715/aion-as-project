// 설치 수량 집계 — 고객사별 · 품목별로 몇 인치가 몇 대인지 센다. 수량을 모르는 줄은 0이나 1로 세지 않고 따로 알린다.
import { isTemp, type Data, type Equip, type Family, type Item, type Place } from './as';
import { dropInch, itemLabel, normKey } from './items';
import { placesOf, withPlaces, type Qty } from './places';

export { equipQty, logQty, placesOf, qtyChanged, withPlaces, type Qty } from './places';

/** 인치순 정렬용 숫자(‘7.5+2.9’ → 7.5, 없으면 맨 뒤) */
export const inchNum = (s = '') => { const n = parseFloat(s); return Number.isNaN(n) ? Infinity : n; };

/** 집계 줄에 더한다 — 임시는 0이면 칸을 만들지 않는다 */
const plus = (t: Qty, q: Qty) => { t.n += q.n; t.unknown += q.unknown; if (q.temp) t.temp = (t.temp ?? 0) + q.temp; };

export type StockRow = Qty & { item: Item; inch: string; customers: string[] };
const one = (e: Equip, q?: number | null): Qty => (q == null ? { n: 0, unknown: 1 } : isTemp(e) ? { n: 0, unknown: 0, temp: q } : { n: q, unknown: 0 });
/** H/W 설치 수량 — customer 를 주면 그 고객사만. 품목 · 인치마다 한 줄, 제품군 → 인치 순. 사용 안 함 장비는 빼고, 임시 장비의 수량은 n 이 아니라 temp 에 더한다 */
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
      plus(r, one(e, p.q));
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
    plus(t, r); out.set(r.item.family, t);
  }
  return [...out.values()];
}

// ── 표시 ─────────────────────────────────────────────────────────

const num = (n: number) => n.toLocaleString('ko-KR');
/** ‘260대’, 모르는 줄이 있으면 ‘260대 · 미확인 2’, 모두 모르면 ‘미확인 2’ */
export const qtyText = (q: Qty) => [q.n ? `${q.temp ? '확정 ' : ''}${num(q.n)}대` : '', q.temp ? `임시 ${num(q.temp)}대` : '', q.unknown ? `미확인 ${q.unknown}` : ''].filter(Boolean).join(' · ') || '—';
/** 인치 칸 — 단위 글자를 떼고 숫자만. 읽을 수 없으면 null */
export const inchIn = (v: string): string | null => { const x = v.replace(/인치|inch(es)?|["”″]|\s/gi, '').replace(/[∼～]/g, '~'); return !x || /^\d[\d.+~/-]*$/.test(x) ? x : null; };
export const INCH_WHY = '인치는 숫자로 적습니다(예: 4.2, 43, 7.5+2.9)';
/** 품목의 인치가 정해져 있는가 — 비었거나 범위(21~32)면 설치 위치마다 인치를 적는다 */
export const fixedInch = (it?: Pick<Item, 'inch'>) => !!it?.inch && !it.inch.includes('~');
/** 제품군의 짧은 이름 — ‘전자 명패 · ESL’ → ‘ESL’, ‘디스플레이 · 사이니지’ → ‘디스플레이’ */
export function famLabel(families: Family[], code: string): string {
  const parts = (families.find((f) => f.code === code)?.name ?? code).split('·').map((x) => x.trim()).filter(Boolean);
  return parts.find((x) => x.toUpperCase() === code) ?? parts[0] ?? code;
}
const byInch = (a: string, b: string) => inchNum(a) - inchNum(b) || a.localeCompare(b);
/** 대수가 많은 순, 수량을 모르는 것만 있으면 뒤 */
const byCount = (a: Qty, b: Qty) => b.n - a.n || b.unknown - a.unknown;

/** 품목 정렬 — 제품군(설정 순서) → 인치 숫자 순 → 이름 */
export function sortItems(items: Item[], families: Family[]): Item[] {
  const order = (c: string) => { const i = families.findIndex((f) => f.code === c); return i < 0 ? families.length : i; };
  return [...items].sort((a, b) => order(a.family) - order(b.family) || byInch(a.inch ?? '', b.inch ?? '') || itemLabel(a).localeCompare(itemLabel(b)) || a.code.localeCompare(b.code));
}
/** 품목코드 → 설치 수량과 설치된 인치 */
export function itemStock(data: Data): Map<string, Qty & { inches: string[] }> {
  const out = new Map<string, Qty & { inches: string[] }>();
  for (const r of hwStock(data)) {
    const t = out.get(r.item.code) ?? { n: 0, unknown: 0, inches: [] };
    plus(t, r); if (r.inch) t.inches = [...t.inches, r.inch];
    out.set(r.item.code, t);
  }
  return out;
}
/** 그 품목의 인치들 — 품목에 적힌 것과 실제 설치된 것 */
export const inchesOfItem = (it: Item, stock?: { inches: string[] }) => [...new Set([...(it.inch ? [it.inch] : []), ...(stock?.inches ?? [])])].sort(byInch);
/** 한 품목의 고객사별 수량 — 고객사 · 인치 · 용도마다 한 줄 */
export function itemByCustomer(data: Data, code: string): (Qty & { customer: string; inch: string; usage: string })[] {
  const item = data.master.items.find((x) => x.code === code);
  const out = new Map<string, Qty & { customer: string; inch: string; usage: string }>();
  for (const e of data.master.equips) {
    if (e.item !== code || e.kind !== 'hw' || e.active === false) continue;
    for (const p of placesOf(e)) {
      const inch = p.inch || item?.inch || '';
      const key = [e.customer, inch, p.usage].join('|');
      const r = out.get(key) ?? { customer: e.customer, inch, usage: p.usage, n: 0, unknown: 0 };
      plus(r, one(e, p.qty)); out.set(key, r);
    }
  }
  return [...out.values()].sort((a, b) => a.customer.localeCompare(b.customer) || byInch(a.inch, b.inch) || a.usage.localeCompare(b.usage));
}

/** 고객사 목록의 설치장비 — ‘ESL 200 · 키오스크 2’. 두 제품군까지, 나머지는 ‘외 n종’ */
export function custStock(data: Data, customer: string): { text: string; unknown: number; temp?: number } {
  const temp = familyTotals(data, customer).reduce((n, t) => n + (t.temp ?? 0), 0);
  const all = familyTotals(data, customer).sort(byCount);
  const parts = all.slice(0, 2).map((t) => `${famLabel(data.master.families, t.family)} ${t.n ? num(t.n) : t.temp ? `임시 ${num(t.temp)}` : '미확인'}`);
  return { text: (parts.join(' · ') || '—') + (all.length > 2 ? ` 외 ${all.length - 2}종` : ''), unknown: all.reduce((n, t) => n + t.unknown, 0), ...(temp ? { temp } : {}) };
}
/** 고객사 상세의 요약 — ‘ESL 200대 (4.2인치 200)’, ‘키오스크 2대 (스탠드형 43인치 2)’(모양은 품명이나 모델명에서), ‘월패드 수량 미확인’ */
export function custSummary(data: Data, customer: string): string[] {
  const rows = hwStock(data, customer);
  return familyTotals(data, customer).sort(byCount).map((t) => {
    const label = famLabel(data.master.families, t.family);
    if (!t.n) return t.temp ? `${label} ${qtyText(t)}` : `${label} 수량 미확인`;
    const parts = new Map<string, number>();
    for (const r of rows) {
      if (r.item.family !== t.family || !r.n) continue;
      const name = dropInch(r.item.name, r.inch, r.item.inch);
      const rest = normKey(name) === normKey(label) ? '' : name.replace(label, '').replace(/[(（]\s*[)）]/g, '').replace(/\s+/g, ' ').trim();   // 제품군 이름은 앞에 있으니 뺀다(남은 빈 괄호도)
      const shape = /매립형|스탠드형/.exec(r.item.model)?.[0] ?? '';
      const k = [rest, !rest.includes(shape) && shape, r.inch && `${r.inch}인치`].filter(Boolean).join(' ');
      if (k) parts.set(k, (parts.get(k) ?? 0) + r.n);
    }
    const inside = [...[...parts].map(([k, n]) => `${k} ${num(n)}`), ...(t.temp ? [`임시 ${num(t.temp)}`] : []), ...(t.unknown ? [`미확인 ${t.unknown}`] : [])];
    return `${label} ${t.temp ? '확정 ' : ''}${num(t.n)}대${inside.length ? ` (${inside.join(', ')})` : ''}`;
  });
}

// ── 설치 현황(고객사 × 제품군별 인치) ─────────────────────────────

export type StockCol = { key: string; family: string; label: string; inch: string };
export type StockLine = { customer: string; cells: Record<string, number>; temps?: Record<string, number>; total: number; temp?: number; unknown: number };   // cells · total = 확정, temps · temp = 임시
export type StockTable = { cols: StockCol[]; rows: StockLine[]; sum: StockLine };
/** 열은 보이는 고객사에 수량이 있는 것만. family = 제품군 하나만, hit = 고객사 거르기, unknownOnly = 수량 미확인이 있는 고객사만 */
export function stockTable(data: Data, opt: { family?: string; hit?: (customer: string) => boolean; unknownOnly?: boolean } = {}): StockTable {
  const names = [...new Set(data.master.equips.map((e) => e.customer))].filter((n) => !opt.hit || opt.hit(n)).sort((a, b) => a.localeCompare(b));
  const cols: StockCol[] = [];
  const add = (l: StockLine, key: string, r: Qty) => {
    if (r.n) l.cells[key] = (l.cells[key] ?? 0) + r.n;
    if (r.temp) { l.temps = { ...l.temps, [key]: (l.temps?.[key] ?? 0) + r.temp }; l.temp = (l.temp ?? 0) + r.temp; }
    l.total += r.n;
  };
  const sum: StockLine = { customer: '합계', cells: {}, total: 0, unknown: 0 };
  const rows: StockLine[] = [];
  for (const customer of names) {
    const line: StockLine = { customer, cells: {}, total: 0, unknown: 0 };
    const list = hwStock(data, customer).filter((r) => !opt.family || r.item.family === opt.family);
    if (!list.length || (opt.unknownOnly && !list.some((r) => r.unknown))) continue;
    for (const r of list) {
      line.unknown += r.unknown; sum.unknown += r.unknown;
      if (!r.n && !r.temp) continue;
      const key = r.item.family + '|' + r.inch;
      if (!cols.some((c) => c.key === key)) cols.push({ key, family: r.item.family, label: famLabel(data.master.families, r.item.family), inch: r.inch });
      add(line, key, r); add(sum, key, r);
    }
    rows.push(line);
  }
  const order = (c: string) => data.master.families.findIndex((f) => f.code === c);
  cols.sort((a, b) => order(a.family) - order(b.family) || byInch(a.inch, b.inch));
  return { cols, rows, sum };
}
/** 설치 현황 엑셀의 줄 — 첫 줄 제목, 마지막 줄 합계. 수량이 없는 칸은 비운다. 임시 수량이 있으면 맨 뒤에 ‘임시 수량’ 열이 붙는다 */
export const stockSheet = (t: StockTable): string[][] => [
  ['고객사', ...t.cols.map((c) => (c.inch ? `${c.label} ${c.inch}인치` : `${c.label} (인치 없음)`)), '합계', '수량 미확인', ...(t.sum.temp ? ['임시 수량'] : [])],
  ...[...t.rows, t.sum].map((r) => [r.customer, ...t.cols.map((c) => String(r.cells[c.key] ?? '')), String(r.total), String(r.unknown || ''), ...(t.sum.temp ? [String(r.temp || '')] : [])]),
];

// ── 설치 위치 · 수량 변경 ─────────────────────────────────────────

/** 팝업에서 고친 설치 위치를 저장 — 처음부터 places 가 없던 장비는 한 줄이고 용도 · 인치가 없으면 전처럼 qty 한 칸으로 둔다 */
export function savePlaces(e: Equip, places: Place[]): Equip {
  const [p] = places;
  if (e.places?.length || places.length > 1 || p.usage || p.inch) return withPlaces(e, places);
  const { site: _s, ...rest } = e;
  return { ...rest, location: p.location, detail: p.detail, qty: p.qty, ...(p.site ? { site: p.site } : {}) };
}
/** 같은 설치 위치가 두 줄인가(수량만 다른 줄) */
export function samePlace(places: Place[]): boolean {
  const keys = places.map((p) => JSON.stringify([p.site, p.usage, normKey(p.location), normKey(p.detail), p.inch ?? '']));
  return new Set(keys).size < keys.length;
}
