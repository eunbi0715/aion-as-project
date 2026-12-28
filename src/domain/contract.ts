// 유지보수 계약 · 계약 상태 · 사업장(6판). 계약 상태는 저장하지 않고 기준일로 그때그때 계산한다.
// AS대장 · KPI 계산과는 아무 상관이 없다(요청 기록을 읽지도 고치지도 않는다).
import { addDays, parseYmd } from '../lib/io';
import { DEFAULT_CONTRACT_TYPES, isTemp, isYmd, splitEquip, type Contract, type Customer, type Data, type Equip, type Master, type Site } from './as';
import { nextCode, withMasterDefaults } from './items';

export type CStatus = 'active' | 'soon' | 'planned' | 'warranty' | 'expired' | 'none';
export const CSTATUS_LABEL: Record<CStatus, string> = { active: '유지보수 중', soon: '만료 임박', planned: '시작 예정', warranty: '하자보수만', expired: '만료', none: '계약 없음' };
export const CSTATUS_TONE: Record<CStatus, 'ok' | 'warn' | 'bad' | 'mute'> = { active: 'ok', soon: 'warn', planned: 'mute', warranty: 'mute', expired: 'bad', none: 'mute' };
export const SCOPE_LABEL = { hw: 'H/W', sw: 'S/W' } as const;
/** 자동 계산한 무상 하자보수의 번호 자리 표시 */
export const AUTO_NO = '하자보수(자동)';
export const DEFAULT_EXPIRE_SOON = 30;

/** 6판 기준 정보 칸이 없으면 채운다 */
export function withContractDefaults(m: Master): Master {
  const x = withMasterDefaults(m) as Master & Partial<Pick<Master, 'contracts' | 'contractTypes'>>;
  return { ...x, contracts: Array.isArray(x.contracts) ? x.contracts : [], contractTypes: Array.isArray(x.contractTypes) && x.contractTypes.length ? x.contractTypes : [...DEFAULT_CONTRACT_TYPES] };
}

/** 달력 날 수 b − a */
export const daysBetween = (a: string, b: string) => Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86400000);
/** n 개월 뒤 같은 날(그 달에 없는 날이면 그 달 마지막 날) */
export function addMonths(d: string, n: number): string {
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1 + n, day = Number(d.slice(8, 10));
  const ty = y + Math.floor(m / 12), tm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
/** 기간 안인가(양 끝 포함) */
export const inPeriod = (c: Pick<Contract, 'start' | 'end'>, d: string) => c.start <= d && d <= c.end;

/** 설치일 + 품목 무상보증 개월로 계산한 무상 하자보수(사용 중인 설치장비마다 하나). 저장하지 않는다 */
export function autoWarranties(data: Data, customerId: string): Contract[] {
  const m = withContractDefaults(data.master);
  const c = m.customers.find((x) => x.id === customerId);
  if (!c) return [];
  const out: Contract[] = [];
  for (const e of m.equips) {
    if (e.customer !== c.name || e.active === false || !e.installed || !isYmd(e.installed)) continue;
    const it = m.items.find((x) => x.code === e.item);
    if (!it || !(it.warranty > 0)) continue;
    out.push({ id: 'auto-' + e.id, no: AUTO_NO, customer: c.id, type: m.contractTypes[0] ?? DEFAULT_CONTRACT_TYPES[0], start: e.installed, end: addDays(addMonths(e.installed, it.warranty), -1), scope: [e.kind], equips: [e.id], methods: [], visits: `${e.name} 설치일 + 무상보증 ${it.warranty}개월`, consumables: false, autoRenew: false, file: '', auto: true, ...(isTemp(e) ? { check: 'temp' as const } : {}) });
  }
  return out;
}
/** 그 고객사의 계약(등록한 계약 + 자동 하자보수), 시작일이 늦은 것부터 */
export function contractsOf(data: Data, customerId: string): Contract[] {
  const m = withContractDefaults(data.master);
  return [...m.contracts.filter((x) => x.customer === customerId), ...autoWarranties(data, customerId)].sort((a, b) => b.start.localeCompare(a.start) || b.end.localeCompare(a.end));
}

/** 건건이 비용을 받는 계약 유형 — 유지보수 상태 · 무상 판정에 넣지 않는다 */
export const PER_CALL_TYPES = ['건별 유상'];
export const isPerCall = (c: Pick<Contract, 'type'>) => PER_CALL_TYPES.includes(c.type);
/** 등록한 유지보수 계약(자동 하자보수 · 건별 유상 제외) */
const isMain = (c: Contract) => !c.auto && !isPerCall(c);

/** 그 범위의 유효 계약과, 이어지는 갱신 계약까지 더한 실제 종료일. 앞 계약 종료 다음 날까지 시작하면 이어진 것으로 본다 */
export function coverEnd(list: Contract[], k: 'hw' | 'sw', asOf: string): { contract: Contract; end: string; renewed: boolean } | null {
  const own = list.filter((c) => isMain(c) && c.scope.includes(k)).sort((a, b) => b.end.localeCompare(a.end));
  const now = own.find((c) => inPeriod(c, asOf));
  if (!now) return null;
  let end = now.end;
  for (let n; (n = own.find((c) => c.start <= addDays(end, 1) && c.end > end)); ) end = n.end;
  return { contract: now, end, renewed: end > now.end };
}
/** 종료일이 지난 자동갱신 계약(뒤이은 계약이 없을 때만). 자동으로 기간을 늘리지 않고 사람이 확인한다 */
export function lapsedAutoRenew(list: Contract[], asOf: string): Contract | null {
  const last = list.filter(isMain).sort((a, b) => b.end.localeCompare(a.end))[0];
  return last && last.autoRenew && last.end < asOf ? last : null;
}

export type CustState = {
  status: CStatus;
  current: Contract | null;      // 화면에 보일 계약(유효하면 가장 먼저 끝나는 범위의 계약)
  active: Contract[];            // 기준일에 유효한 계약 전부(건별 유상 제외, 자동 하자보수 포함)
  end: string;                   // 갱신 계약까지 이은 종료일
  dday: number | null;           // end 까지 남은 날(유효할 때만)
  renewed: boolean;              // 뒤이은 계약이 이미 등록됨
  scope: ('hw' | 'sw')[];
};
/** 계약 상태 — H/W · S/W 가운데 먼저 끝나는 쪽을 기준으로 본다 */
export function custState(data: Data, customerId: string, asOf: string): CustState {
  const list = contractsOf(data, customerId);
  const soon = data.settings.expireSoon ?? DEFAULT_EXPIRE_SOON;
  const active = list.filter((c) => inPeriod(c, asOf) && !isPerCall(c));
  const scope = (['hw', 'sw'] as const).filter((k) => active.some((c) => c.scope.includes(k)));
  const out = (status: CStatus, current: Contract | null, p: Partial<CustState> = {}): CustState => ({ status, current, active, end: current?.end ?? '', dday: null, renewed: false, scope, ...p });
  const covers = (['hw', 'sw'] as const).map((k) => coverEnd(list, k, asOf)).filter((x) => x !== null).sort((a, b) => a.end.localeCompare(b.end));
  if (covers.length) {
    const first = covers[0];
    const dday = daysBetween(asOf, first.end);
    return out(dday <= soon ? 'soon' : 'active', first.contract, { end: first.end, dday, renewed: first.renewed });
  }
  const main = list.filter(isMain);
  const next = main.filter((c) => c.start > asOf).sort((a, b) => a.start.localeCompare(b.start))[0];
  if (next) return out('planned', next);
  if (active.length) return out('warranty', active[0]);
  const past = main.filter((c) => c.end < asOf).sort((a, b) => b.end.localeCompare(a.end))[0] ?? list.find((c) => c.auto && c.end < asOf);
  return past ? out('expired', past) : out('none', null);
}
/** D-day 글 — 종료일 당일 D-0 */
export const ddayText = (n: number | null) => (n == null ? '' : n >= 0 ? `D-${n}` : `D+${-n}`);

/** 그 설치장비가 그 계약의 대상인가 — 범위(H/W · S/W)에 들고, 대상 장비가 비었거나 그 장비가 들어 있다 */
export const covers = (c: Contract, e: Pick<Equip, 'id' | 'kind'>) => c.scope.includes(e.kind) && (!c.equips.length || c.equips.includes(e.id));
/** 기준일에 그 설치장비를 덮는 유효 계약 */
export function coverOf(data: Data, customerId: string, e: Equip, asOf: string): Contract | null {
  return custState(data, customerId, asOf).active.filter((c) => covers(c, e)).sort((a, b) => b.end.localeCompare(a.end))[0] ?? null;
}

/** 아직 시작하지 않은 유지보수 계약 — 상태가 시작 예정일 때만, 먼저 시작하는 것부터 */
export const plannedOf = (data: Data, customerId: string, asOf: string, s: CustState): Contract[] =>
  s.status === 'planned' ? contractsOf(data, customerId).filter((c) => isMain(c) && c.start > asOf).sort((a, b) => a.start.localeCompare(b.start)) : [];
/** 예정 계약이 덮을 범위 가운데 지금 유효하지 않은 것(화면에 흐린 배지로) */
export const plannedScope = (list: Contract[], s: CustState) => (['hw', 'sw'] as const).filter((k) => !s.scope.includes(k) && list.some((c) => c.scope.includes(k)));

/** 같은 고객사의 등록 계약 가운데 기간이 겹치는 것(자기 자신 · 자동 하자보수는 빼고) */
export function overlapping(m: Master, d: Pick<Contract, 'customer' | 'start' | 'end'>, exceptId = ''): Contract[] {
  return withContractDefaults(m).contracts.filter((c) => c.customer === d.customer && c.id !== exceptId && c.start <= d.end && d.start <= c.end);
}

export type ContractDraft = Omit<Contract, 'id' | 'no' | 'auto'>;
export const blankContract = (customer: string, start: string, type: string): ContractDraft => ({ customer, type, start, end: addDays(addMonths(start, 12), -1), scope: ['hw', 'sw'], equips: [], methods: [], visits: '', consumables: false, autoRenew: false, file: '' });
/** 8판에 더한 선택 칸 — 빈 값이면 저장하지 않는다 */
export const CONTRACT_EXTRA = ['title', 'deal', 'prev', 'party', 'site', 'swCycle', 'hwCycle', 'swWay', 'hwWay', 'parts', 'freeLimit', 'response', 'billing', 'tasks', 'paidItems', 'note'] as const satisfies readonly (keyof ContractDraft)[];
const dropEmpty = <T extends Partial<ContractDraft>>(d: T): T => {
  const o = { ...d };
  for (const k of CONTRACT_EXTRA) if (!o[k]?.trim()) delete o[k];
  return o;
};
/** 저장된 계약 → 편집 초안. 칸을 하나씩 옮겨 적지 않고 번호표만 떼어, 나중에 칸이 늘어도 빠지지 않는다 */
export function draftOf(c: Contract): ContractDraft {
  const { id: _id, no: _no, auto: _auto, ...d } = c;
  return d;
}
/** 이 계약을 ‘이전 계약’으로 연결한 계약들 — 있으면 지우지 않는다(연결이 끊긴다) */
export const linkedFrom = (m: Master, id: string): Contract[] => withContractDefaults(m).contracts.filter((c) => c.prev === id);
/** ‘이전 계약’으로 고를 수 있는 계약 — 같은 고객사에서 이 계약보다 먼저 시작한 것, 늦게 끝난 것부터 */
export const prevChoices = (m: Master, d: Pick<Contract, 'customer' | 'start'>, exceptId = ''): Contract[] =>
  withContractDefaults(m).contracts.filter((c) => c.customer === d.customer && c.id !== exceptId && c.start < d.start).sort((a, b) => b.end.localeCompare(a.end));
/** 갱신 계약 초안 — 앞 계약이 끝난 다음 날부터 같은 개월 수(달로 떨어지지 않으면 같은 날 수). 조건은 복사하고 첨부 파일명은 비운다 */
export function renewalDraft(c: Contract): ContractDraft {
  const start = addDays(c.end, 1);
  const n = (Number(start.slice(0, 4)) - Number(c.start.slice(0, 4))) * 12 + Number(start.slice(5, 7)) - Number(c.start.slice(5, 7));
  const whole = n > 0 && addMonths(c.start, n) === start;
  return { ...draftOf(c), start, end: whole ? addDays(addMonths(start, n), -1) : addDays(start, daysBetween(c.start, c.end)), file: '', deal: '갱신', prev: c.id };
}
/** 이 계약을 판정 근거로 남긴 요청 수(접수 때의 스냅샷) */
export const judgedBy = (data: Data, id: string): number => data.tickets.filter((t) => t.judge?.contract === id).length;
/** 계약을 지울 수 없는 까닭 — 빈 글이면 지울 수 있다 */
export function removeProblem(data: Data, id: string): string {
  const n = judgedBy(data, id);
  if (n) return `요청 ${n}건의 판정 근거라 삭제할 수 없습니다`;
  const next = linkedFrom(data.master, id);
  return next.length ? `${next.map((x) => x.no).join(', ')}의 이전 계약이라 삭제할 수 없습니다. 그 계약에서 연결을 먼저 해제합니다` : '';
}
/** 계약 지우기 — 화면이 아니라 여기서 막는다 */
export function removeContract(data: Data, id: string): { ok: true; data: Data } | { ok: false; why: string } {
  const why = removeProblem(data, id);
  if (why) return { ok: false, why };
  const m = withContractDefaults(data.master);
  return { ok: true, data: { ...data, master: { ...m, contracts: m.contracts.filter((x) => x.id !== id) } } };
}
/** 화면에 보일 순서 — 진행 중(먼저 끝나는 것부터) · 예정(먼저 시작하는 것부터) / 지난 계약(늦게 끝난 것부터) */
export function splitContracts(list: Contract[], asOf: string): { now: Contract[]; past: Contract[] } {
  const on = list.filter((x) => inPeriod(x, asOf)).sort((a, b) => a.end.localeCompare(b.end));
  const next = list.filter((x) => x.start > asOf).sort((a, b) => a.start.localeCompare(b.start));
  return { now: [...on, ...next], past: list.filter((x) => x.end < asOf).sort((a, b) => b.end.localeCompare(a.end)) };
}

// ── 고객사 목록의 상태 카드 · 정렬 ────────────────────────────────

export const CUST_CARDS = ['active', 'soon', 'planned', 'expired', 'none'] as const;
export type CustCard = (typeof CUST_CARDS)[number];
/** 어느 카드에 드는가 — 하자보수만은 ‘계약 없음’에 넣고 배지로 가른다 */
export const cardOf = (s: CStatus): CustCard => (s === 'warranty' ? 'none' : s);
export type CustSort = { key: 'name' | 'end' | 'open'; desc: boolean } | null;
/** 정렬 — 고르지 않으면 만료 임박을 위로(남은 날 적은 순), 나머지는 등록 순. 종료일이 없는 곳은 어느 방향이든 맨 뒤 */
export function sortCustomers<T extends { c: Pick<Customer, 'name'>; s: Pick<CustState, 'status' | 'dday' | 'end'>; open: number }>(rows: T[], by: CustSort): T[] {
  const soon = (r: T) => (r.s.status === 'soon' ? r.s.dday ?? 0 : Infinity);
  if (!by) return [...rows].sort((a, b) => (soon(a) === soon(b) ? 0 : soon(a) - soon(b)));
  const d = by.desc ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (by.key === 'open') return (a.open - b.open) * d || a.c.name.localeCompare(b.c.name, 'ko');
    if (by.key === 'name') return a.c.name.localeCompare(b.c.name, 'ko') * d;
    if (!a.s.end || !b.s.end) return Number(!a.s.end) - Number(!b.s.end);
    return a.s.end.localeCompare(b.s.end) * d || a.c.name.localeCompare(b.c.name, 'ko');
  });
}

/** 선택 항목 가운데 적힌 것만 [이름, 값] 으로 — 이름은 일괄 등록 양식의 열 이름과 같다 */
export function contractDetails(m: Master, x: Contract): [string, string][] {
  const p = x.prev ? withContractDefaults(m).contracts.find((c) => c.id === x.prev) : undefined;
  const check = (a?: string, b?: string) => [a, b].filter(Boolean).join(' · ');
  const rows: [string, string | undefined][] = [
    ['계약구분', x.deal], ['이전 계약', p ? [p.no, p.title].filter(Boolean).join(' · ') : x.prev && '(없는 계약)'], ['계약 상대', x.party],
    ['사업장', x.site && (siteName(m.customers.find((c) => c.id === x.customer), x.site) || '(없는 사업장)')],
    ['S/W 점검', check(x.swCycle, x.swWay)], ['H/W 점검', check(x.hwCycle, x.hwWay)], ['부품비', x.parts], ['무상 지원 한도', x.freeLimit], ['장애 대응', x.response],
    ['청구 방식', x.billing], ['과업 범위', x.tasks], ['별도 청구 항목', x.paidItems], ['비고', x.note],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}
/** 계약을 읽을 수 있는가 — 빈 글이면 괜찮다 */
export function contractProblem(d: ContractDraft): string {
  if (!d.type.trim()) return '계약 유형을 선택해 주세요.';
  if (!isYmd(d.start) || !isYmd(d.end)) return '시작일과 종료일을 입력해 주세요.';
  if (d.end < d.start) return '종료일이 시작일보다 앞섭니다.';
  if (!d.scope.length) return '범위(H/W · S/W)를 하나 이상 선택해 주세요.';
  return '';
}
/** 계약 추가 — 계약번호 MA-[시작 연도]-NNN 을 붙인다(지운 번호는 다시 쓰지 않는다). 겹치는 기간은 막지 않는다(화면이 알린다) */
export function addContract(data: Data, d: ContractDraft, id: string): { ok: true; data: Data; no: string } | { ok: false; why: string } {
  const why = contractProblem(d);
  if (why) return { ok: false, why };
  const m = withContractDefaults(data.master);
  if (!m.customers.some((c) => c.id === d.customer)) return { ok: false, why: '고객사를 찾을 수 없습니다.' };
  const r = nextCode(m.seq, `MA-${d.start.slice(0, 4)}`, 3, m.contracts.map((c) => c.no));
  return { ok: true, no: r.code, data: { ...data, master: { ...m, contracts: [...m.contracts, { ...dropEmpty(d), id, no: r.code }], seq: r.seq } } };
}
/** 계약 고치기 — 번호 · 고객사는 그대로. 초안에 없는 칸은 있던 값을 남기고, 빈 글로 온 선택 칸은 지운다 */
export function updateContract(data: Data, id: string, d: ContractDraft): { ok: true; data: Data } | { ok: false; why: string } {
  const why = contractProblem(d);
  if (why) return { ok: false, why };
  const m = withContractDefaults(data.master);
  const cur = m.contracts.find((c) => c.id === id);
  if (!cur) return { ok: false, why: '계약을 찾을 수 없습니다.' };
  return { ok: true, data: { ...data, master: { ...m, contracts: m.contracts.map((c) => (c.id === id ? { ...dropEmpty({ ...cur, ...d }), id, no: cur.no, customer: cur.customer } : c)) } } };
}

// ── 고객사 ─────────────────────────────────────────────────────────

/** 그 고객사를 쓰는 곳 — 요청 · 설치장비 · 계약. 하나라도 있으면 지우지 않고 ‘사용 안 함’으로 숨긴다 */
export function customerUse(data: Data, c: Customer): { tickets: number; equips: number; contracts: number } {
  const m = withContractDefaults(data.master);
  return { tickets: data.tickets.filter((t) => t.customer === c.name).length, equips: m.equips.filter((e) => e.customer === c.name).length, contracts: m.contracts.filter((x) => x.customer === c.id).length };
}
/** 사업장 이름(없으면 빈 글) */
/** 그 사업장에 설치된 장비인가 — 설치 위치(places)가 있으면 위치 하나라도 그 사업장이거나 사업장 미지정이면 그렇다 */
export const atSite = (e: Pick<Equip, 'site' | 'places'>, site: string) => (e.places?.length ? e.places.map((p) => p.site) : [e.site]).some((s) => !s || s === site);
export const siteName = (c: Customer | undefined, id = '') => (id && c?.sites?.find((s) => s.id === id)?.name) || '';
/** 사업장 고치기 — 쓰는 장비나 계약이 있는 사업장은 지우지 않는다 */
export function setSites(data: Data, customerId: string, sites: Site[]): { ok: true; data: Data } | { ok: false; why: string } {
  const m = data.master;
  const c = m.customers.find((x) => x.id === customerId);
  if (!c) return { ok: false, why: '고객사를 찾을 수 없습니다.' };
  const names = sites.map((s) => s.name.trim());
  if (names.some((n) => !n)) return { ok: false, why: '사업장 이름을 입력해 주세요.' };
  if (new Set(names).size !== names.length) return { ok: false, why: '사업장 이름이 겹칩니다.' };
  const gone = (c.sites ?? []).filter((s) => !sites.some((x) => x.id === s.id));
  const used = gone.filter((s) => m.equips.some((e) => e.customer === c.name && (e.site === s.id || e.places?.some((p) => p.site === s.id))));
  if (used.length) return { ok: false, why: `설치장비가 있는 사업장은 뺄 수 없습니다: ${used.map((s) => s.name).join(', ')}` };
  const inContract = gone.filter((s) => withContractDefaults(m).contracts.some((x) => x.customer === customerId && x.site === s.id));
  if (inContract.length) return { ok: false, why: `계약에 지정된 사업장은 뺄 수 없습니다: ${inContract.map((s) => s.name).join(', ')}` };
  return { ok: true, data: { ...data, master: { ...m, customers: m.customers.map((x) => (x.id === customerId ? { ...x, sites: sites.map((s) => ({ ...s, name: s.name.trim(), address: s.address.trim() })) } : x)) } } };
}

export type CustHistory = { years: { year: string; n: number }[]; top: { name: string; n: number }[]; open: number };
/** 최근 요청 — 접수일(같으면 접수번호)이 늦은 것부터 */
export const recentTickets = (data: Data, name: string, n = 10) =>
  data.tickets.filter((t) => t.customer === name).sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no)).slice(0, n);
/** 요청 이력 — 연도별 접수 건수, 많이 나온 장비 3개(H/W · S/W 이름), 진행 중 건수 */
export function historyOf(data: Data, name: string): CustHistory {
  const ts = data.tickets.filter((t) => t.customer === name);
  const y = new Map<string, number>();
  const eq = new Map<string, number>();
  for (const t of ts) {
    y.set(t.date.slice(0, 4), (y.get(t.date.slice(0, 4)) ?? 0) + 1);
    for (const n of [...splitEquip(t.hw), ...splitEquip(t.sw)]) if (n !== '해당 없음') eq.set(n, (eq.get(n) ?? 0) + 1);
  }
  return {
    years: [...y.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([year, n]) => ({ year, n })),
    top: [...eq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([name, n]) => ({ name, n })),
    open: ts.filter((t) => t.status !== 'done').length,
  };
}
