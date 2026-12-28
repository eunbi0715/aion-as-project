// 품목 마스터 · 품목코드 · 고객사 코드 · 고객사 병합(5판).
// 원칙: 요청 기록의 장비 이름(hw · sw)과 AS대장에 나가는 값은 바꾸지 않는다. 설치장비가 품목코드를 ‘더’ 갖는 것이다.
import { isTemp, splitEquip, type Customer, type Data, type Equip, type Family, type Item, type MapReview, type Master, type Ticket, type VerChange } from './as';
import { joinSameEquip } from './places';
import { mergeDeal } from './contact';

/** 9판에서 더한 제품군 */
const FAMILIES_9: Family[] = [
  { code: 'DSP', name: '디스플레이 · 사이니지' }, { code: 'SVR', name: '운영 서버' }, { code: 'SEN', name: '센서' }, { code: 'MTG', name: '회의 장비' }, { code: 'LCK', name: '스마트 락커' }, { code: 'VIS', name: '방문자 장비' },
];
/** 처음 제품군 — 설정 > 선택 항목에서 고친다 */
export const DEFAULT_FAMILIES: Family[] = [
  { code: 'KSK', name: '키오스크' }, { code: 'PNL', name: '월패드' }, { code: 'ESL', name: '전자 명패 · ESL' }, { code: 'GW', name: '게이트웨이' },
  { code: 'WEB', name: '관리자 웹' }, { code: 'APP', name: '앱' }, { code: 'ETC', name: '기타' }, ...FAMILIES_9,
];
/** 9판의 새 제품군 가운데 없는 것만 뒤에 더한다 — 코드나 이름이 이미 있으면 그대로 두고, 사람이 지운 예전 제품군은 되살리지 않는다 */
export function withNewFamilies(list: Family[]): Family[] {
  const add = FAMILIES_9.filter((f) => !list.some((x) => x.code === f.code || normKey(x.name) === normKey(f.name)));
  return add.length ? [...list, ...add.map((f) => ({ ...f }))] : list;
}
/** 10판 — 처음 이름 그대로인 PNL ‘예약 패널’만 ‘월패드’로. 사람이 바꾼 이름은 두고, 이미 ‘월패드’가 있으면 겹치지 않게 그대로 둔다 */
export const renamePanel = (list: Family[]): Family[] =>
  list.some((f) => normKey(f.name) === '월패드') ? list : list.map((f) => (f.code === 'PNL' && f.name === '예약 패널' ? { ...f, name: '월패드' } : f));
/** 장비 이름으로 제품군을 짐작하는 낱말(변환 · 자동 연결 때만 쓴다) */
const FAMILY_HINTS: [RegExp, string][] = [[/키오스크/, 'KSK'], [/패널|월패드/, 'PNL'], [/게이트웨이/, 'GW'], [/ESL|명패/i, 'ESL'], [/웹|web/i, 'WEB'], [/앱|app/i, 'APP']];
export const FAMILY_CODE_RE = /^[A-Z]{2,4}$/;
export const KIND_CODE = { hw: 'H', sw: 'S' } as const;

/** 견주기용 — 대소문자 · 빈칸 · 하이픈 · 점 · 괄호를 뺀다 */
export const normKey = (s: string) => s.toLowerCase().replace(/[\s\-_.·()（）]/g, '');
/** 품목 표시 이름 — 품명 + 모델명 */
export const itemLabel = (it: Pick<Item, 'name' | 'model'>) => [it.name, it.model].filter(Boolean).join(' ');

const MODEL_RE = /^(.*\S)\s+([A-Za-z]{1,4}-?\d+[A-Za-z0-9-]*)$/;
const VER_RE = /^(.*\S)\s+v?(\d+(?:\.\d+)+)$/i;
const NEWVER_RE = /^(.*\S)\s+새 버전(?:\s+\d+)?$/;
/** 기존 장비 이름을 품명 · 모델명(H/W) 또는 품명 · 버전(S/W)으로 나눈다 */
export function splitName(kind: 'hw' | 'sw', name: string): { name: string; model: string; version: string } {
  const n = name.trim();
  if (kind === 'hw') { const m = MODEL_RE.exec(n); return m ? { name: m[1], model: m[2], version: '' } : { name: n, model: '', version: '' }; }
  const nv = NEWVER_RE.exec(n);
  if (nv) return { name: nv[1], model: '', version: '' };
  const v = VER_RE.exec(n);
  return v ? { name: v[1], model: '', version: v[2] } : { name: n, model: '', version: '' };
}
/** 모델 표시(K-200 · K200 → k200). 없으면 빈 글 */
const modelOf = (kind: 'hw' | 'sw', s: string) => normKey(splitName(kind, s).model);

/** 제품군 짐작 — 목록에 있는 코드만, 없으면 ‘기타’(ETC) */
export function guessFamily(kind: 'hw' | 'sw', name: string, families: Family[]): string {
  const hit = FAMILY_HINTS.find(([re, code]) => re.test(name) && families.some((f) => f.code === code) && (kind === 'sw') === (code === 'WEB' || code === 'APP'));
  return hit ? hit[1] : (families.find((f) => f.code === 'ETC')?.code ?? families[0]?.code ?? 'ETC');
}

/** 다음 코드. seq 는 고쳐서 돌려준다(지운 코드를 다시 쓰지 않게 마지막 번호를 기억한다) */
export function nextCode(seq: Record<string, number>, prefix: string, width: number, existing: string[]): { code: string; seq: Record<string, number> } {
  const used = existing.filter((c) => c.startsWith(prefix + '-')).map((c) => Number(c.slice(prefix.length + 1)) || 0);
  const n = Math.max(seq[prefix] ?? 0, ...used, 0) + 1;
  return { code: `${prefix}-${String(n).padStart(width, '0')}`, seq: { ...seq, [prefix]: n } };
}
export const itemPrefix = (kind: 'hw' | 'sw', family: string) => `${KIND_CODE[kind]}-${family}`;

/** 기준 정보에 5판 칸이 없으면 채운다(값이 있으면 그대로) */
export function withMasterDefaults(m: Master): Master {
  const x = m as Partial<Master> & Master;
  return {
    ...m,
    items: Array.isArray(x.items) ? x.items : [],
    families: Array.isArray(x.families) && x.families.length ? x.families : DEFAULT_FAMILIES.map((f) => ({ ...f })),
    seq: x.seq && typeof x.seq === 'object' ? x.seq : {},
    mapReview: Array.isArray(x.mapReview) ? x.mapReview : [],
  };
}

/** 품목 이름에 이미 적힌 인치를 뺀다 — ‘ESL 4.2인치’ → ‘ESL’. 다른 숫자의 일부(14.2)는 건드리지 않는다 */
export const dropInch = (name: string, ...inches: (string | undefined)[]) => inches.filter(Boolean).reduce<string>((s, x) => s.replace(new RegExp(`(^|[^\\d.])${x!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d.])\\s*(인치|형|")?`, 'g'), '$1'), name).replace(/\(\s*\)/g, '');
/** 품목 고르는 목록의 글 — 이름에 인치가 없을 때만 (4.2인치)를 붙인다 */
export const itemInchLabel = (it: Item) => { const l = itemLabel(it); return it.inch && dropInch(l, it.inch) === l ? `${l} (${it.inch}인치)` : l; };
/** 모델명에 버전이 적힌 S/W 품목인가 — ‘2.2v’ · ‘v3.0’ · ‘1.6’. 버전마다 품목이 따로 있는 S/W */
export const hasVer = (it?: Pick<Item, 'kind' | 'model'>) => !!it && it.kind === 'sw' && /^v?\d+(\.\d+)*v?$/i.test(it.model.trim());
/** 버전 순서 — 1.6v → 2.2v → 3.0v → 10.0v(숫자로 견준다) */
export function byVer(a: Pick<Item, 'model'>, b: Pick<Item, 'model'>): number {
  const n = (s: string) => (s.match(/\d+/g) ?? []).map(Number);
  const x = n(a.model), y = n(b.model);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return a.model.localeCompare(b.model);
}
/** 품명+모델에 인치를 붙인 글 — ‘ESL 4.2인치’ */
const withInch = (it: Item) => (it.inch ? `${itemLabel(it)} ${it.inch}인치` : itemLabel(it));
/** 품목을 골랐을 때 채우는 장비 이름 — 품명+모델이 같고 인치만 다른 품목이 또 있으면 인치를 붙인다(한 고객사에서 장비 이름이 겹치지 않게) */
export const equipNameOf = (items: Item[], it: Item) => (items.some((x) => x.code !== it.code && x.kind === it.kind && normKey(itemLabel(x)) === normKey(itemLabel(it))) ? withInch(it) : itemLabel(it));
/** 품목 이름 → 품목들. 품명+모델이 같은 것이 먼저이고, 없으면 인치까지 적은 이름(‘ESL 4.2인치’ · ‘ESL 4.2’)을 본다 */
export function itemsNamed(items: Item[], v: string): Item[] {
  const k = normKey(v);
  const same = items.filter((it) => normKey(itemLabel(it)) === k);
  return same.length ? same : items.filter((it) => it.inch && [withInch(it), `${itemLabel(it)} ${it.inch}`].some((x) => normKey(x) === k));
}
/** 그 품목을 찾는 열쇠들 — 품명 · 품명+모델(+인치) · 연결된 장비 이름 · 다른 이름 */
const keysOf = (it: Item) => new Set([it.name, itemLabel(it), withInch(it), ...it.aliases].map(normKey).filter(Boolean));
const equipKeys = (e: Equip) => {
  const sp = splitName(e.kind, e.name);
  return [e.name, itemLabel(sp), sp.name + (sp.model ? ' ' + sp.model : ''), ...e.aliases].map(normKey).filter(Boolean);
};
/** 이름이 정확히 같지는 않지만 같은 품목일 수 있는 것 — 모델 표시가 같거나, 한쪽 이름이 다른 쪽을 품는다(모델이 둘 다 있는데 다르면 다른 품목) */
function maybeSame(e: Equip, it: Item): string {
  const em = modelOf(e.kind, e.name);
  const im = normKey(it.model);
  if (em && im) return em === im ? `모델 표시(${it.model})가 같습니다` : '';
  const a = normKey(e.name), b = normKey(itemLabel(it));
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return `이름이 비슷합니다(‘${e.name}’ · ‘${itemLabel(it)}’)`;
  return '';
}

/** 그 장비 이름이 적힌 지난 요청에서 가장 많이 쓴 ‘구분’ — master.ts 의 guessKind 와 같은 규칙(서로 불러 쓰면 모듈이 물려 여기 따로 둔다) */
function solutionOf(data: Data, name: string): string {
  const n = new Map<string, number>();
  for (const t of data.tickets) if (t.kind.trim() && (splitEquip(t.hw).includes(name) || splitEquip(t.sw).includes(name))) n.set(t.kind, (n.get(t.kind) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export type Assigned = { data: Data; items: number; linked: number; review: MapReview[]; customers: number };

/**
 * 코드가 없는 고객사에 고객사 코드를, 품목에 연결되지 않은 설치장비에 품목을 붙인다.
 * - 이름 · 다른 이름이 기존 품목과 같으면 그 품목으로(확실).
 * - 비슷하기만 하면 새 품목을 만들고 ‘매핑 확인 필요’에 올린다(관리자가 고른다).
 * - 바꿀 것이 없으면 같은 data 를 그대로 돌려준다.
 * 요청 기록은 한 칸도 바꾸지 않는다.
 */
export function assignCodes(data: Data): Assigned {
  let m = withMasterDefaults(data.master);
  const raw = data.master as Partial<Master>;
  const touched = !Array.isArray(raw.items) || !Array.isArray(raw.families) || !raw.families.length || !raw.seq || !Array.isArray(raw.mapReview);
  let seq = { ...m.seq };
  let nCust = 0;
  const customers = m.customers.map((c): Customer => {
    if (c.code) return c;
    const r = nextCode(seq, 'C', 4, m.customers.map((x) => x.code ?? ''));
    seq = r.seq; nCust++;
    return { ...c, code: r.code };
  });
  const items = [...m.items];
  const review: MapReview[] = [];
  let made = 0, linked = 0;
  const equips = m.equips.map((e0): Equip => {
    const e = { ...e0 } as Equip;
    if (typeof e.item !== 'string') e.item = '';
    if (e.item) return e;
    linked++;
    const keys = equipKeys(e);
    const hits = items.filter((it) => it.kind === e.kind && keys.some((k) => keysOf(it).has(k)));
    const exact = hits.filter((it) => keysOf(it).has(normKey(e.name)));
    // 인치만 다른 H/W, 버전만 다른 S/W 품목이 여럿 걸리면 이름만으로는 정할 수 없다 — 아래에서 ‘매핑 확인 필요’에 올린다
    const same2 = (x: Item, y: Item) => (hasVer(x) && hasVer(y) ? normKey(x.name) === normKey(y.name) : normKey(itemLabel(x)) === normKey(itemLabel(y)));   // S/W 는 버전만 다른 품목도 이름만으로 못 정한다
    const twins = (l: Item[]) => l.filter((it) => same2(it, l[0]));
    const unsure = exact.length !== 1 && hits.length > 1 && twins(hits).length > 1 ? twins(hits) : [];
    const same = unsure.length ? undefined : hits.length > 1 && exact.length === 1 && twins(hits).length > 1 ? exact[0] : hits[0];
    const sp = splitName(e.kind, e.name);
    if (same) {
      const al = [...new Set([...same.aliases, e.name, ...e.aliases])];
      items[items.indexOf(same)] = { ...same, aliases: al, versions: sp.version && !same.versions.some((v) => v.version === sp.version) ? [...same.versions, { version: sp.version, date: '', note: '기존 장비 이름에서 읽음' }] : same.versions };
      return { ...e, item: same.code, version: e.version ?? sp.version, qty: e.qty ?? 1, active: e.active ?? true };
    }
    const near = unsure.length ? unsure.map((it) => ({ it, why: `이름이 같고 ${e.kind === 'sw' ? '버전이' : '인치가'} 다른 품목이 ${unsure.length}개입니다` })) : items.filter((it) => it.kind === e.kind).map((it) => ({ it, why: maybeSame(e, it) })).filter((x) => x.why);
    const family = unsure[0]?.family ?? guessFamily(e.kind, e.name, m.families);
    const r = nextCode(seq, itemPrefix(e.kind, family), 3, items.map((x) => x.code));
    seq = r.seq; made++;
    const it: Item = {
      code: r.code, kind: e.kind, family, solution: solutionOf(data, e.name), name: sp.name, model: sp.model, maker: '',
      versions: sp.version ? [{ version: sp.version, date: '', note: '기존 장비 이름에서 읽음' }] : [], warranty: 0, active: true,
      aliases: [...new Set([e.name, ...e.aliases])],
    };
    items.push(it);
    if (near.length) review.push({ equip: e.id, item: it.code, options: near.map((x) => x.it.code), why: near[0].why });
    return { ...e, item: it.code, version: e.version ?? sp.version, qty: e.qty ?? 1, active: e.active ?? true };
  });
  if (!nCust && !linked && !touched) return { data, items: 0, linked: 0, review: [], customers: 0 };
  m = { ...m, customers, equips, items, seq, mapReview: [...m.mapReview, ...review] };
  return { data: { ...data, master: m }, items: made, linked, review, customers: nCust };
}
/** assignCodes 의 data 만 */
export const withCodes = (d: Data): Data => assignCodes(d).data;

/**
 * ‘매핑 확인 필요’ 한 줄을 정한다. to = 연결할 품목코드(지금 품목 그대로면 ‘따로 둔다’).
 * 옮겨서 아무 장비도 쓰지 않게 된 품목(변환 때 만든 것)은 지운다 — 쓰는 곳이 없으니 지워도 잃는 것이 없다.
 */
export function resolveReview(data: Data, equipId: string, to: string): Data {
  const m = data.master;
  const rv = m.mapReview.find((r) => r.equip === equipId);
  if (!rv) return data;
  const mapReview = m.mapReview.filter((r) => r.equip !== equipId);
  if (to === rv.item) return { ...data, master: { ...m, mapReview } };
  const eq = m.equips.find((e) => e.id === equipId);
  const equips = m.equips.map((e) => (e.id === equipId ? { ...e, item: to } : e));
  let items = m.items.map((it) => (it.code === to && eq ? { ...it, aliases: [...new Set([...it.aliases, eq.name, ...eq.aliases])] } : it));
  if (!equips.some((e) => e.item === rv.item)) items = items.filter((it) => it.code !== rv.item);
  return { ...data, master: { ...m, equips, items, mapReview } };
}

/** 그 설치장비를 쓴 요청 수 — 고객사가 같고 H/W · S/W 칸에 그 이름이 있는 요청 */
const ticketUses = (t: Ticket, e: Equip) => t.customer === e.customer && splitEquip(t[e.kind]).includes(e.name);

export type ItemStat = { customers: number; equips: number; tickets: number };
/** 품목별 설치 고객사 수 · 설치장비 수 · 요청 건수(요청 하나에 같은 품목 장비가 둘이어도 1건) */
export function itemStats(data: Data): Map<string, ItemStat> {
  const out = new Map<string, ItemStat>();
  const m = data.master;
  for (const it of m.items) {
    const eqs = m.equips.filter((e) => e.item === it.code);
    const custs = new Set(eqs.filter((e) => e.active !== false).map((e) => e.customer));
    const n = data.tickets.filter((t) => eqs.some((e) => ticketUses(t, e))).length;
    out.set(it.code, { customers: custs.size, equips: eqs.length, tickets: n });
  }
  return out;
}

export type ItemDraft = Omit<Item, 'code' | 'aliases'> & { aliases?: string[] };
/** 품목 추가 — 코드를 붙여 돌려준다. 같은 품목(sameItem)이 있으면 막는다 */
export function addItem(data: Data, d: ItemDraft): { ok: true; data: Data; code: string } | { ok: false; why: string } {
  const m = withMasterDefaults(data.master);
  if (!d.name.trim()) return { ok: false, why: '품명을 입력해 주세요.' };
  if (!m.families.some((f) => f.code === d.family)) return { ok: false, why: '제품군을 선택해 주세요.' };
  const dup = sameItem(m.items, d);
  if (dup) return { ok: false, why: dupWhy(dup, d) };
  const r = nextCode(m.seq, itemPrefix(d.kind, d.family), 3, m.items.map((x) => x.code));
  const it: Item = { ...d, name: d.name.trim(), model: d.model.trim(), maker: d.maker.trim(), code: r.code, aliases: d.aliases ?? [] };
  return { ok: true, code: r.code, data: { ...data, master: { ...m, items: [...m.items, it], seq: r.seq } } };
}
type SameKey = Pick<Item, 'kind' | 'name' | 'model' | 'inch'>;
/** 인치로 갈리는 품목인가 — H/W 이고 둘 다 인치가 있으며 서로 다를 때만. 한쪽이 비어 있으면 구분할 수 없다 */
export const otherInch = (a: Pick<Item, 'kind' | 'inch'>, b: Pick<Item, 'kind' | 'inch'>) => a.kind === 'hw' && b.kind === 'hw' && !!a.inch && !!b.inch && a.inch !== b.inch;
/** 같은 구분 · 같은 품명+모델(빈칸 · 대소문자 무시)인 다른 품목. 인치만 다르면 다른 품목이다 */
export const sameItem = (items: Item[], d: SameKey, except = '') =>
  items.find((it) => it.code !== except && it.kind === d.kind && normKey(itemLabel(it)) === normKey(itemLabel(d)) && !otherInch(it, d)) ?? null;
export const dupWhy = (dup: Item, d: Pick<Item, 'kind' | 'inch'>) =>
  `같은 품목이 이미 있습니다(${dup.code} ${itemInchLabel(dup)}).${d.kind === 'hw' && !!dup.inch !== !!d.inch ? ' 인치가 다른 품목이면 두 품목 모두 인치를 입력합니다.' : ''}`;

/** 품목 고치기 — 코드 · 구분 · 제품군은 바꾸지 않는다(코드에 들어 있으므로) */
export function updateItem(data: Data, code: string, p: Partial<Omit<Item, 'code' | 'kind' | 'family'>>): { ok: true; data: Data } | { ok: false; why: string } {
  const m = data.master;
  const cur = m.items.find((x) => x.code === code);
  if (!cur) return { ok: false, why: '품목을 찾을 수 없습니다.' };
  const next = { ...cur, ...p, code: cur.code, kind: cur.kind, family: cur.family };   // 화면이 보내도 코드 · 구분 · 제품군은 그대로
  if (!next.name.trim()) return { ok: false, why: '품명을 입력해 주세요.' };
  const dup = sameItem(m.items, next, code);
  if (dup) return { ok: false, why: dupWhy(dup, next) };
  return { ok: true, data: { ...data, master: { ...m, items: m.items.map((x) => (x.code === code ? next : x)) } } };
}
/** 품목 지우기 — 설치장비가 하나라도 연결되어 있으면 지우지 않는다(사용 안 함으로 숨긴다) */
export function removeItem(data: Data, code: string): Data | null {
  const m = data.master;
  if (m.equips.some((e) => e.item === code)) return null;
  return { ...data, master: { ...m, items: m.items.filter((x) => x.code !== code), mapReview: m.mapReview.filter((r) => r.item !== code) } };
}

/** 설치 버전 변경(S/W) — 이름은 바꾸지 않는다(지난 요청 · 대장 값이 그대로 남게). 이력에 남긴다 */
export function changeVersion(data: Data, equipId: string, to: string, at: string, note: string): Data | null {
  const m = data.master;
  const e = m.equips.find((x) => x.id === equipId);
  const v = to.trim();
  if (!e || !v || v === (e.version ?? '')) return null;
  const log: VerChange = { at, from: e.version ?? '', to: v, note: note.trim() };
  return { ...data, master: { ...m, equips: m.equips.map((x) => (x.id === equipId ? { ...x, version: v, verLogs: [...(x.verLogs ?? []), log] } : x)) } };
}

// ── 고객사 중복 · 병합 ───────────────────────────────────────────

/** 고객사 이름 견주기 — (주) · 주식회사 · ㈜ · 빈칸 · 영문 대소문자를 뺀다 */
export const normCustomer = (s: string) => s.replace(/\(\s*주\s*\)|㈜|주식회사|\(\s*유\s*\)|유한회사/g, '').replace(/\s+/g, '').toLowerCase();
/** 이미 등록된 고객사일 수 있는 것 — 견주기 이름이 같거나 한쪽이 다른 쪽을 품는다(이름 · 다른 이름 모두) */
export function similarCustomers(name: string, customers: Customer[], exceptId = ''): Customer[] {
  const a = normCustomer(name);
  if (a.length < 2) return [];
  return customers.filter((c) => c.id !== exceptId && [c.name, ...c.aliases].some((x) => { const b = normCustomer(x); return b.length >= 2 && (a === b || a.includes(b) || b.includes(a)); }));
}

/** 병합할 때 같은 장비로 보는가 — 종류 · 이름 · 품목 · 사용여부 · 확인 상태가 같고 S/W 버전이 어긋나지 않는다(임시 수량이 확정 수량에 섞이지 않게) */
const sameEquip = (a: Equip, b: Equip) => a.kind === b.kind && normKey(a.name) === normKey(b.name) && (!a.item || !b.item || a.item === b.item) && (a.active !== false) === (b.active !== false) && (!a.version || !b.version || a.version === b.version) && isTemp(a) === isTemp(b);
/** 병합 뒤 이름이 겹친 채 둘 다 남는 장비 이름 — 화면이 미리 알린다 */
export function mergeClash(data: Data, repId: string, ids: string[]): string[] {
  const m = data.master;
  const names = new Set(m.customers.filter((c) => c.id === repId || ids.includes(c.id)).map((c) => c.name));
  const all = m.equips.filter((e) => names.has(e.customer));
  return [...new Set(all.filter((a) => all.some((b) => b.customer !== a.customer && b.kind === a.kind && normKey(b.name) === normKey(a.name) && !sameEquip(a, b))).map((e) => e.name))];
}
export type MergeImpact = { tickets: number; equips: number; contracts: number; names: string[] };
/** 병합하면 옮겨지는 요청 · 설치장비 수와, 대표의 다른 이름으로 남을 이름들 */
export function mergeImpact(data: Data, repId: string, ids: string[]): MergeImpact {
  const m = data.master;
  const rep = m.customers.find((c) => c.id === repId);
  const gone = m.customers.filter((c) => ids.includes(c.id) && c.id !== repId);
  const names = new Set(gone.map((c) => c.name));
  const aliasNames = [...new Set(gone.flatMap((c) => [c.name, ...c.aliases]))].filter((n) => n !== rep?.name && !rep?.aliases.includes(n));
  const ids6 = new Set(gone.map((c) => c.id));
  return { tickets: data.tickets.filter((t) => names.has(t.customer)).length, equips: m.equips.filter((e) => names.has(e.customer)).length, contracts: (m.contracts ?? []).filter((x) => ids6.has(x.customer)).length, names: aliasNames };
}
/**
 * 고객사 병합(관리자) — 고른 고객사의 요청 · 설치장비를 대표 고객사로 옮기고, 없어지는 이름은 대표의 다른 이름으로 남긴다.
 * 옮겨진 요청의 고객사 값은 대표 이름이 된다(AS대장의 고객사 항목도 그 이름으로 나간다). 이력에 한 줄 남긴다.
 * 이름 · 품목이 같은 장비는 하나로 합치고 설치 위치 · 수량을 이어 붙인다(joinSameEquip). 이름만 같고 품목 · 사용여부 · S/W 버전이 다르면 둘 다 남긴다.
 */
export function mergeCustomers(data: Data, repId: string, ids: string[], on: string): Data | null {
  const m = data.master;
  const rep = m.customers.find((c) => c.id === repId);
  const gone = m.customers.filter((c) => ids.includes(c.id) && c.id !== repId);
  if (!rep || !gone.length) return null;
  const names = new Set(gone.map((c) => c.name));
  const aliases = [...new Set([...rep.aliases, ...mergeImpact(data, repId, ids).names])];
  const sites = [...(rep.sites ?? []), ...gone.flatMap((c) => c.sites ?? [])];   // 6판: 사업장도 대표로(id 가 그대로라 장비의 사업장이 맞는다)
  const repNew: Customer = { ...mergeDeal(rep, gone), aliases, ...(sites.length ? { sites } : {}) };
  // 대표의 장비를 먼저 두고, 옮겨 온 장비를 하나씩 합치거나 더한다(없어지는 고객사끼리 같은 장비도 합쳐진다)
  let equips: Equip[] = m.equips.filter((e) => !names.has(e.customer));
  const twinOf = new Map<string, string>();
  for (const e of m.equips) {
    if (!names.has(e.customer)) continue;
    const own = equips.filter((x) => x.customer === rep.name && x.kind === e.kind);
    const twin = own.find((x) => sameEquip(x, e));
    if (twin) { twinOf.set(e.id, twin.id); equips = equips.map((x) => (x === twin ? joinSameEquip(twin, e, on) : x)); continue; }
    // 다른 이름은 한 고객사에서 한 장비만 갖는다 — 대표의 장비가 이미 쓰는 것은 뺀다
    const taken = new Set(own.flatMap((x) => [x.name, ...x.aliases]).map(normKey));
    equips.push({ ...e, customer: rep.name, aliases: e.aliases.filter((a) => !taken.has(normKey(a))) });
  }
  const tickets = data.tickets.map((t) => (names.has(t.customer) ? { ...t, customer: rep.name, logs: [...t.logs, { at: on, text: `고객사 병합: ‘${t.customer}’ → ‘${rep.name}’` }] } : t));
  const customers = m.customers.filter((c) => !gone.includes(c)).map((c) => (c.id === repId ? repNew : c));
  const goneIds = new Set(gone.map((c) => c.id));
  const contracts = (m.contracts ?? []).map((x) => (goneIds.has(x.customer) ? { ...x, customer: rep.id, equips: [...new Set(x.equips.map((id) => twinOf.get(id) ?? id))] } : x));
  return { ...data, tickets, master: { ...m, customers, equips, contracts } };
}

/** 그 고객사가 쓰는 요청 수(병합 · 숨기기 화면에서) */
export const ticketsOf = (data: Data, name: string) => data.tickets.filter((t) => t.customer === name).length;
/** 제품군 글 읽기 — ‘키오스크(KSK), 월패드(PNL)’. 코드는 영문 2~4자(대문자로), 겹친 코드 · 형식이 틀린 조각은 bad */
export function parseFamilies(text: string): { list: Family[]; bad: string[] } {
  const list: Family[] = []; const bad: string[] = [];
  for (const part of text.split(/[,，]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(.+?)\s*[(（]\s*([A-Za-z]{2,4})\s*[)）]$/.exec(part);
    if (!m) { bad.push(part); continue; }
    const code = m[2].toUpperCase();
    if (list.some((f) => f.code === code)) { bad.push(part); continue; }
    list.push({ name: m[1].trim(), code });
  }
  return { list, bad };
}

/** S/W 버전 올리기 — 이전 장비는 사용 안 함으로 남기고 새 버전 품목의 장비를 만든다. 지난 요청의 S/W 이름은 바뀌지 않는다.
 *  계약의 대상 장비에 이전 장비가 있으면 새 장비도 넣는다. 다른 이름(예: 스마트오피스)은 새 장비로 옮긴다 */
export function upgradeSw(data: Data, equipId: string, toItem: string, at: string, note: string, newId: string): { ok: true; data: Data } | { ok: false; why: string } {
  const m = data.master;
  const e = m.equips.find((x) => x.id === equipId);
  const from = m.items.find((x) => x.code === e?.item);
  const to = m.items.find((x) => x.code === toItem);
  if (!e || !from || !to || e.kind !== 'sw' || to.kind !== 'sw') return { ok: false, why: '바꿀 S/W를 찾을 수 없습니다.' };
  if (from.code === to.code) return { ok: false, why: '지금과 같은 버전입니다.' };
  if (from.name !== to.name) return { ok: false, why: '같은 S/W의 다른 버전만 선택할 수 있습니다.' };
  const name = itemLabel(to);
  if (m.equips.some((x) => x.customer === e.customer && x.kind === 'sw' && x.active !== false && x.id !== e.id && normKey(x.name) === normKey(name))) return { ok: false, why: `${name}이(가) 이미 등록되어 있습니다.` };
  const log: VerChange = { at, from: itemLabel(from), to: name, note: note.trim() };
  const next: Equip = { ...e, id: newId, item: to.code, name, installed: at, active: true, verLogs: [...(e.verLogs ?? []), log] };
  delete next.version;
  return { ok: true, data: { ...data, master: { ...m,
    equips: [...m.equips.map((x) => (x.id === e.id ? { ...x, aliases: [], active: false } : x)), next],
    contracts: (m.contracts ?? []).map((c) => (c.equips.includes(e.id) ? { ...c, equips: [...c.equips, newId] } : c)) } } };
}
