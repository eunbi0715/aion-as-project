// 기준 정보(고객사 · 설치장비)를 엑셀에서 정리한 표로 한꺼번에 올린다(4차).
// 읽기(planBulk)와 넣기(applyBulk)를 나눈다 — 읽기만으로는 데이터가 바뀌지 않고, 미리 본 뒤에 넣는다.
import { type Data, type Equip, type Named } from './as';
import { normName, resolve } from './ledger';
import { COMMA_WHY, hasComma } from './master';

export type BulkAction = 'customer' | 'equip' | 'exists' | 'skip';
export type BulkRow = {
  line: number;
  action: BulkAction;          // customer = 고객사만 새로 / equip = 장비 새로 / exists = 이미 있음 / skip = 건너뜀
  customer: string;            // 넣을 고객사의 기준 이름
  newCustomer: boolean;        // 이 줄에서 고객사를 새로 올린다
  kind: 'hw' | 'sw';
  name: string;
  location: string;
  detail: string;
  aliases: string[];
  why: string;                 // 이미 있음 · 건너뜀의 사유
};
export type BulkPlan = {
  rows: BulkRow[];
  headerFound: boolean;
  headerLine: number;
  total: number;               // 제목 행 아래에서 읽은 줄 수
  newCustomers: string[];      // 새로 올릴 고객사(겹치지 않게)
  newEquips: number;
  exists: number;
  skipped: number;
  kindGuessed: number;         // 종류 칸이 비어 H/W 로 읽은 줄
};

/** 표의 항목명 — 여러 표기를 같은 칸으로 읽는다 */
const COLS: Record<'customer' | 'kind' | 'name' | 'location' | 'detail' | 'aliases', string[]> = {
  customer: ['고객사', '고객사명', '고객', '거래처'],
  kind: ['종류', '구분', '장비종류', 'hw/sw', 'h/w·s/w', '분류'],
  name: ['장비', '장비명', '장비이름', '설치장비', '이름', '품명', '제품명'],
  location: ['위치', '설치위치'],
  detail: ['상세위치', '상세'],
  aliases: ['다른이름', '별칭', '다른표기'],
};
export const normHead = (s: string) => s.toLowerCase().replace(/[\s*＊()]/g, '');
const KIND_IN: Record<string, 'hw' | 'sw'> = { 'h/w': 'hw', hw: 'hw', 하드웨어: 'hw', 장비: 'hw', 's/w': 'sw', sw: 'sw', 소프트웨어: 'sw', 프로그램: 'sw' };
const kindFrom = (raw: string): 'hw' | 'sw' | null => KIND_IN[raw.toLowerCase().replace(/\s/g, '')] ?? null;
/** 제목 행을 찾아볼 줄 수 */
const HEAD_SCAN = 10;
/** 제목 행이 없을 때의 칸 순서 */
export const BULK_ORDER = ['고객사', '종류', '장비 이름', '위치', '상세위치', '다른 이름'];
export const KIND_NAME: Record<'hw' | 'sw', string> = { hw: 'H/W', sw: 'S/W' };

export type BulkOpts = { lines?: number[] };

/** 표를 읽어 무엇을 올릴지 정한다. 데이터는 바꾸지 않는다. */
export function planBulk(table: string[][], data: Data, opts: BulkOpts = {}): BulkPlan {
  const lineOf = (i: number) => opts.lines?.[i] ?? i + 1;
  const keys = Object.keys(COLS) as (keyof typeof COLS)[];
  // 제목 행 — 처음 몇 줄 가운데 ‘고객사’ 칸이 있는 첫 줄
  let hi = -1;
  for (let i = 0; i < Math.min(table.length, HEAD_SCAN); i++) if (table[i].some((c) => COLS.customer.includes(normHead(c)))) { hi = i; break; }
  const headerFound = hi >= 0;
  const first = headerFound ? table[hi].map(normHead) : [];
  const col = Object.fromEntries(keys.map((k, i) => [k, headerFound ? first.findIndex((c) => COLS[k].includes(c)) : i])) as Record<keyof typeof COLS, number>;
  const from = headerFound ? hi + 1 : 0;

  const customers: Named[] = data.master.customers.map((c) => ({ ...c }));
  const equips: Pick<Equip, 'customer' | 'kind' | 'name' | 'aliases'>[] = data.master.equips.map((e) => ({ customer: e.customer, kind: e.kind, name: e.name, aliases: e.aliases }));
  const added = new Set<string>();          // 이 표에서 새로 올리기로 한 고객사
  const addedEquip = new Set<string>();     // 이 표에서 새로 올리기로 한 장비
  const rows: BulkRow[] = [];
  let kindGuessed = 0;
  for (let k = from; k < table.length; k++) {
    const r = table[k];
    const v = (key: keyof typeof COLS) => (col[key] >= 0 ? (r[col[key]] ?? '').trim() : '');
    if (r.every((c) => !c.trim())) continue;
    const line = lineOf(k);
    const rawCustomer = v('customer');
    const name = v('name');
    const base = { line, kind: 'hw' as 'hw' | 'sw', name, location: v('location'), detail: v('detail'), aliases: v('aliases').split(/[,，]/).map((x) => x.trim()).filter(Boolean) };
    const skip = (why: string) => rows.push({ ...base, action: 'skip', customer: rawCustomer, newCustomer: false, why });
    if (!rawCustomer) { skip('고객사가 비어 있습니다'); continue; }
    // 고객사 — 기준 이름(또는 다른 이름)과 같으면 그 고객사, 아니면 새로 올린다
    const known = resolve(rawCustomer, customers);
    const customer = known ?? rawCustomer;
    const isNew = !known;
    if (!name) {
      if (isNew) { customers.push({ id: '', name: customer, aliases: [] }); added.add(customer); rows.push({ ...base, action: 'customer', customer, newCustomer: true, why: '' }); }
      else rows.push({ ...base, action: 'exists', customer, newCustomer: false, why: added.has(customer) ? '이 표의 앞 줄에 이미 있는 고객사입니다' : known === rawCustomer ? '이미 있는 고객사입니다' : `이미 있는 고객사 ‘${known}’과(와) 같은 이름으로 읽었습니다` });
      continue;
    }
    const rawKind = v('kind');
    const kind = rawKind ? kindFrom(rawKind) : 'hw';
    if (!kind) { skip(`종류를 읽을 수 없습니다(‘${rawKind}’) — H/W 또는 S/W 로 입력해 주세요`); continue; }
    if (hasComma(name)) { skip(`장비 이름에 쉼표가 있습니다(‘${name}’) — ${COMMA_WHY}`); continue; }
    if (!rawKind) kindGuessed++;
    const mine = equips.filter((e) => e.kind === kind && e.customer === customer);
    const same = resolve(name, mine);
    if (same) {
      // 장비는 이미 있어도, 고객사는 이 줄에서 처음 나왔을 수 없다(장비가 있으려면 고객사가 있어야 한다)
      rows.push({ ...base, kind, action: 'exists', customer, newCustomer: false, why: addedEquip.has([customer, kind, same].join('\u0001')) ? '이 표의 앞 줄에 이미 있는 장비입니다' : normName(same) === normName(name) ? `그 고객사에 이미 있는 ${KIND_NAME[kind]} 입니다` : `그 고객사의 ‘${same}’의 다른 이름입니다` });
      continue;
    }
    if (isNew) { customers.push({ id: '', name: customer, aliases: [] }); added.add(customer); }
    equips.push({ customer, kind, name, aliases: base.aliases });
    addedEquip.add([customer, kind, name].join('\u0001'));
    rows.push({ ...base, kind, action: 'equip', customer, newCustomer: isNew, why: '' });
  }
  const count = (a: BulkAction) => rows.filter((x) => x.action === a).length;
  return { rows, headerFound, headerLine: headerFound ? lineOf(hi) : 0, total: rows.length, newCustomers: [...added], newEquips: count('equip'), exists: count('exists'), skipped: count('skip'), kindGuessed };
}

/** 미리 본 대로 기준 정보에 올린다. 있던 값은 한 칸도 바꾸지 않고 뒤에 더하기만 한다. */
export function applyBulk(data: Data, plan: BulkPlan, uid: () => string): Data {
  const customers = [...data.master.customers];
  const equips = [...data.master.equips];
  for (const r of plan.rows) {
    if (r.action !== 'customer' && r.action !== 'equip') continue;
    if (!customers.some((c) => c.name === r.customer)) customers.push({ id: uid(), name: r.customer, aliases: [] });
    if (r.action !== 'equip') continue;
    // 미리 본 뒤 데이터가 바뀌었을 수 있다 — 넣는 순간에도 겹치는지 다시 본다
    if (resolve(r.name, equips.filter((e) => e.kind === r.kind && e.customer === r.customer))) continue;
    equips.push({ id: uid(), customer: r.customer, kind: r.kind, name: r.name, location: r.location, detail: r.detail, aliases: r.aliases.filter((a) => normName(a) !== normName(r.name)), item: '' });   // 품목은 부른 쪽이 withCodes 로 붙인다(5판)
  }
  return { ...data, master: { ...data.master, customers, equips } };
}
