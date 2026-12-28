// 저장된 이전 버전 데이터를 지금 판으로 옮긴다. 원칙: 이미 적혀 있는 값은 지우지 않고, 없는 칸만 채운다.
// 값의 뜻이 바뀐 것(우선순위 ‘높음’, 옛 지연 값, 기존 대장에서 가져온 건의 ‘SLA(일)’)만 규칙으로 옮기고, 무엇을 옮겼는지 글로 돌려준다.
import { assignCodes, renamePanel, withNewFamilies } from './items';
import { DEFAULT_EXPIRE_SOON, withContractDefaults } from './contract';
import { fillJudges } from './judge';
import { DATA_V, LEDGER_HEADERS, LEDGER_HEADERS_V3, DEFAULT_CHANNELS, DEFAULT_DEPTS, DEFAULT_KINDS, DEFAULT_KPI, DEFAULT_METHODS, LEDGER_DELAY, blankTicket, isYmd, ledgerVals, networkDays, slaFor, type Archive, type Customer, type Data, type Named, type Pruned, type Settings, type Ticket } from './as';

export type Migrated = { data: Data; notes: string[]; changed: boolean };

/** 1차에서 쓰던 우선순위 가운데 2차에 없는 것 → 어디로 옮길지 */
export const OLD_PRIORITY: Record<string, string> = { 높음: '긴급' };
/** 1차 앱이 내보내던 지연 값 가운데 대장에 없는 것 */
export const OLD_DELAY: Record<string, string> = { 지연: LEDGER_DELAY.full };
const IMPORTED = '기존 대장에서 가져옴';
/** 6차 이전 판이 남긴 이력 문구 — 옛 자료를 읽을 때 같은 뜻으로 본다 */
const IMPORTED_OLD = '옛 대장에서 가져옴';

/** 우선순위 ‘높음’처럼 없어진 값을 지금 값으로. 옮길 곳이 우선순위 목록에 없으면 그대로 둔다. */
export function mapPriority(name: string, s: Pick<Settings, 'priorities'>): string {
  const to = OLD_PRIORITY[name];
  return to && s.priorities.some((p) => p.name === to) ? to : name;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);
/** 기본값을 앞에 두고, 이미 쓰던 값 가운데 겹치지 않는 것을 뒤에 남긴다 */
const merge = (defaults: string[], have: string[]) => [...defaults, ...have.filter((v) => !defaults.includes(v))];

/** 이 앱의 데이터가 맞는지(모양만 본다) */
export function looksLikeData(raw: unknown): boolean {
  if (!isObj(raw) || !Array.isArray(raw.tickets) || !isObj(raw.master) || !isObj(raw.settings)) return false;
  return Array.isArray(raw.master.customers) && Array.isArray(raw.master.equips) && Array.isArray(raw.settings.priorities);
}

/**
 * 이전 버전 데이터를 지금 판으로 옮긴다. 지금 판이면 그대로 돌려준다(여러 번 불러도 같다).
 * 1차 → 2차 → 3차 → 4차 순서로 한 판씩 옮긴다. on = 옮긴 날(이력에 적는 날짜)
 */
export function migrate(raw: unknown, on: string): Migrated {
  if (!looksLikeData(raw)) throw new Error('이 앱의 데이터가 아닙니다');
  let data = raw as Data & { v?: number };
  const from = data.v ?? 1;
  if (from >= DATA_V) return { data, notes: [], changed: false };
  const notes: string[] = [];
  if (from < 2) data = toV2(data, on, notes);
  if (from < 3) data = toV3(data, notes);
  if (from < 4) data = toV4(data, notes);
  if (from < 5) data = toV5(data, notes);
  if (from < 6) data = toV6(data, notes);
  if (from < 7) data = toV7(data, notes, on);
  if (from < 8) data = toV8(data, notes);
  if (from < 9) data = toV9(data, notes);
  if (from < 10) data = toV10(data, notes);
  return { data, notes, changed: true };
}

/** 1차 → 2차: 대장에 나가는 값을 엑셀 대장 방식으로, 우선순위를 두 가지로 */
function toV2(old: Data & { v?: number }, on: string, notes: string[]): Data {

  // ── 설정 ──
  const os = old.settings as Settings & Record<string, unknown>;
  const hadHigh = os.priorities.some((p) => p.name in OLD_PRIORITY);
  const canMap = Object.entries(OLD_PRIORITY).every(([from, to]) => !os.priorities.some((p) => p.name === from) || os.priorities.some((p) => p.name === to));
  const priorities = canMap ? os.priorities.filter((p) => !(p.name in OLD_PRIORITY)) : os.priorities;
  const headers = strs(os.headers).length === 26 ? strs(os.headers).map((h, i) => (i === 2 && h === '요청자' ? '요청자*' : h)) : os.headers;
  const settings: Settings = {
    ...os, priorities, headers,
    holidays: strs(os.holidays),
    soon: typeof os.soon === 'number' ? os.soon : 1,
    asOf: typeof os.asOf === 'string' ? os.asOf : '',
    ledgerHolidays: typeof os.ledgerHolidays === 'boolean' ? os.ledgerHolidays : false,
    ledgerExtra: typeof os.ledgerExtra === 'boolean' ? os.ledgerExtra : false,
    kpi: { ...DEFAULT_KPI, ...(isObj(os.kpi) ? (os.kpi as Partial<typeof DEFAULT_KPI>) : {}) },
  };
  if (hadHigh && canMap) notes.push('우선순위를 ‘긴급’ · ‘일반’ 두 가지로 줄였습니다(‘높음’은 목록에서 뺐습니다).');
  if (hadHigh && !canMap) notes.push('우선순위 ‘높음’을 바꿀 ‘긴급’이 목록에 없어 그대로 두었습니다. ‘설정 · 데이터’에서 정리해 주세요.');

  // ── 요청 ──
  const moved: string[] = [];
  const reSla: string[] = [];
  const delayMapped: string[] = [];
  const tickets: Ticket[] = old.tickets.map((x) => {
    const o = x as Ticket & Record<string, unknown>;
    const t: Ticket = { ...blankTicket(''), ...o, coDepts: strs(o.coDepts), waits: Array.isArray(o.waits) ? o.waits : [], holds: Array.isArray(o.holds) ? o.holds : [], logs: Array.isArray(o.logs) ? [...o.logs] : [] };
    // 우선순위 — 목표 기한(일)은 그 건에 적혀 있던 값을 그대로 둔다(기한을 조용히 당기지 않는다)
    const pri = mapPriority(t.priority, settings);
    if (pri !== t.priority) {
      t.logs.push({ at: on, text: `우선순위 ‘${t.priority}’ → ‘${pri}’ (우선순위를 두 가지로 줄이며 옮김, 목표 기한 ${t.sla}일은 그대로)` });
      t.priority = pri;
      moved.push(t.no || t.id);
    }
    // 1차에서 기존 대장을 가져온 건 — 대장의 ‘SLA(일)’(실제 소요일)을 목표 기한 칸에 넣어 두었다
    const imported = t.logs.some((l) => l.text === IMPORTED || l.text === IMPORTED_OLD);
    if (imported) {
      const done = t.status === 'done' && isYmd(t.doneDate);
      const was = t.sla;
      if (done && networkDays(t.startDate, t.doneDate) == null && was > 0) {
        t.daysFixed = was;   // 날짜로 다시 셀 수 없는 건만 옛 값을 실제 소요일로 옮긴다
        t.logs.push({ at: on, text: `기존 대장의 ‘SLA(일)’ ${was} 을(를) 실제 소요일로 넣었습니다(처리시작일이 없어 다시 셀 수 없음 — 확인 필요)` });
      }
      t.ledgerFixed = done && (!!t.delayFixed || t.daysFixed != null || !!t.customerOk || !!t.fit);
      t.sla = slaFor(settings, t.priority);
      if (was !== t.sla) reSla.push(t.no || t.id);
    }
    if (t.delayFixed in OLD_DELAY) { t.delayFixed = OLD_DELAY[t.delayFixed]; delayMapped.push(t.no || t.id); }
    return t;
  });
  if (moved.length) notes.push(`우선순위가 ‘높음’이던 ${moved.length}건을 ‘긴급’으로 변경했습니다: ${moved.join(', ')}. 목표 기한(일)은 건마다 입력되어 있던 값 그대로입니다. ‘일반’이 맞는 건은 요청 상세에서 고쳐 주세요.`);
  if (reSla.length) notes.push(`기존 대장에서 가져온 ${reSla.length}건은 대장의 ‘SLA(일)’(실제 소요일)이 목표 기한 항목에 들어가 있어, 목표 기한을 우선순위 기준으로 다시 넣었습니다: ${reSla.join(', ')}.`);
  if (delayMapped.length) notes.push(`지연여부가 ‘지연’으로 입력되어 있던 ${delayMapped.length}건을 대장의 값 ‘완전지연’으로 변경했습니다: ${delayMapped.join(', ')}.`);

  // ── 기준 정보 — 대장에서 쓰는 값을 더한다(쓰던 값은 지우지 않는다) ──
  const om = old.master;
  const depts: Named[] = [...om.depts];
  let n = 0;
  for (const name of DEFAULT_DEPTS) if (!depts.some((d) => d.name === name || d.aliases.includes(name))) depts.push({ id: `dv2_${++n}`, name, aliases: [] });
  const master = { ...om, depts, people: Array.isArray(om.people) ? om.people : [], channels: merge(DEFAULT_CHANNELS, strs(om.channels)), kinds: merge(DEFAULT_KINDS, strs(om.kinds)), methods: strs(om.methods) };
  notes.push('‘기준 정보’에 대장에서 쓰는 값을 더했습니다 — 구분(시스템 종류 7가지), 요청 경로(전화 · 문자 · 메일 · 현장접수 · 기타), 처리담당부서 7곳. 쓰던 값은 지우지 않았으니 필요 없는 것은 ‘기준 정보’에서 지워 주세요.');
  notes.push('대장에 나가는 값이 엑셀 대장 방식으로 바뀌었습니다 — ‘SLA(일)’은 실제 소요일, ‘지연여부’ · ‘고객확인’ · ‘적합성’은 자동 판정입니다. 자세한 것은 ‘사용 안내’에 있습니다.');

  return { ...old, v: 2, tickets, master, settings };
}

/**
 * 2차 → 3차: 요청자가 답한 것만 옮긴다. 요청 기록은 한 칸도 고치지 않는다.
 * - ‘처리방법’ 선택 항목에 대장의 네 가지(방문 · 원격 · 유선 · 메일회신)가 없으면 더한다.
 * - 처리시작일이 빈 끝난 건은 접수일부터 세므로 ‘SLA(일)’이 새로 채워진다 — 어느 건인지 알린다.
 */
function toV3(old: Data, notes: string[]): Data {
  const have = strs(old.master.methods);
  const added = DEFAULT_METHODS.filter((x) => !have.includes(x));
  const master = { ...old.master, methods: merge(DEFAULT_METHODS, have) };
  if (added.length) notes.push(`‘기준 정보’의 ‘처리방법’에 대장의 값 ${added.map((x) => `‘${x}’`).join(' · ')}을(를) 더했습니다. 쓰던 값은 그대로 있습니다.`);
  const recount = old.tickets.filter((t) => isYmd(t.doneDate) && !isYmd(t.startDate) && isYmd(t.date) && !(t.ledgerFixed && t.daysFixed != null) && ledgerVals(t, old.settings).days != null);
  if (recount.length) notes.push(`처리시작일이 빈 끝난 건 ${recount.length}건은 대장처럼 접수일부터 세어 ‘SLA(일)’ · ‘지연여부’를 채웠습니다: ${recount.slice(0, 20).map((t) => t.no || t.id).join(', ')}${recount.length > 20 ? ' 외' : ''}. 실제 시작한 날이 다르면 요청 상세에서 처리시작일을 입력해 주세요.`);
  if (old.settings.ledgerHolidays) notes.push('‘SLA(일)’을 셀 때 쉬는 날도 빼도록 켜져 있습니다. 대장은 주말만 빼므로 켜 둔 동안에는 대장과 값이 달라집니다. ‘설정 > AS대장 계산’에서 끌 수 있습니다(끄는 것이 기본값입니다).');
  notes.push('3차 버전으로 바뀌었습니다 — H/W 를 여러 대 선택할 수 있고(AS대장에는 쉼표로 이어 한 항목에 나갑니다), ‘설정 > 데이터 관리 > 기존 대장 가져오기’에서 엑셀 파일(.xlsx)을 올려 기존 대장을 한 번에 가져올 수 있습니다.');
  return { ...old, v: 3, master };
}

/**
 * 3차 → 4차: 요청 기록은 한 칸도 고치지 않는다. 설정에 없는 칸(보관 기록)만 채우고, 제목 행은 3차의 처음 이름 그대로인 칸만 새 이름으로 옮긴다.
 * - 필수 7칸의 머리글에 모두 표시(*)를 붙인다 — 사람이 고쳐 둔 항목명은 건드리지 않는다.
 * - S/W 를 여러 개 고를 수 있게 되어 쉼표가 ‘여러 개를 잇는 표시’가 됐다 — 이름에 쉼표가 든 S/W 가 있으면 알린다(고치지는 않는다).
 * - 보류 중에도 목표 기한이 멈춘다 — 계산이 달라지는 건이 몇 건인지 알린다.
 */
function toV4(old: Data, notes: string[]): Data {
  const os = old.settings as Settings & Record<string, unknown>;
  const cur = strs(os.headers);
  let starred = 0;
  const headers = cur.length === LEDGER_HEADERS.length
    ? cur.map((h, i) => { if (h === LEDGER_HEADERS_V3[i] && h !== LEDGER_HEADERS[i]) { starred++; return LEDGER_HEADERS[i]; } return h; })
    : os.headers;
  const settings: Settings = {
    ...os, headers,
    archives: Array.isArray(os.archives) ? (os.archives as Archive[]) : [],
    pruned: Array.isArray(os.pruned) ? (os.pruned as Pruned[]) : [],
  };
  if (starred) notes.push(`대장 제목 행의 필수 항목 ${starred}개에 표시(*)를 붙였습니다 — 원래 대장처럼 접수일 · 고객사 · 요청자 · 요청내용 · 요청유형 · 접수자 · 이관자 일곱 항목 모두에 붙습니다. 직접 고쳐 둔 항목명은 그대로 두었습니다.`);
  const commaSw = old.master.equips.filter((e) => e.kind === 'sw' && /[,，]/.test(e.name));
  if (commaSw.length) notes.push(`S/W 를 여러 개 선택할 수 있게 되면서 쉼표가 ‘여러 개를 잇는 표시’가 됐습니다. 이름에 쉼표가 든 S/W ${commaSw.length}개(${commaSw.slice(0, 5).map((e) => `‘${e.name}’`).join(' · ')}${commaSw.length > 5 ? ' 외' : ''})는 여러 S/W 로 읽힙니다. ‘기준 정보’에서 쉼표 없는 이름으로 고쳐 주세요. 요청에 입력된 글은 고치지 않았습니다.`);
  const held = old.tickets.filter((t) => Array.isArray(t.holds) && t.holds.length > 0);
  const heldOpen = held.filter((t) => t.status !== 'done').length;
  if (held.length) notes.push(`보류로 둔 기간도 목표 기한에서 빼도록 바뀌었습니다(고객 대기와 같은 방식). 보류 기록이 있는 ${held.length}건(진행 ${heldOpen}건 · 끝난 ${held.length - heldOpen}건)의 남은 날 · ‘기한 넘김’ 표시가 달라질 수 있습니다: ${held.slice(0, 20).map((t) => t.no || t.id).join(', ')}${held.length > 20 ? ' 외' : ''}. 요청 기록과 대장에 나가는 값은 바뀌지 않습니다.`);
  notes.push('4차 버전으로 바뀌었습니다 — S/W 도 여러 개 선택할 수 있고, ‘기준 정보 > 엑셀로 일괄 등록’에서 양식 파일로 고객사 · 설치장비를 한 번에 등록할 수 있습니다. 접수번호는 AS대장 26개 항목 뒤 추가 항목의 첫 열로 나가고, ‘설정 > 데이터 관리 > 연도별 보관 · 정리’에서 오래된 끝난 건을 연도별 대장 파일로 보관한 뒤 정리할 수 있습니다.');
  return { ...old, v: 4, settings };
}

/**
 * 4차 → 5판: 요청 기록은 한 칸도 고치지 않는다(장비 이름 · AS대장 값 그대로).
 * - 설치장비마다 품목을 만들거나 찾아 품목코드로 연결한다(이름 · 다른 이름이 같으면 한 품목). 비슷하기만 한 것은 ‘매핑 확인 필요’로 남긴다.
 * - 고객사에 고객사 코드(C-0001)를 붙인다.
 */
function toV5(old: Data, notes: string[]): Data {
  const r = assignCodes(old);
  const m = r.data.master;
  notes.push(`5판으로 바뀌었습니다 — 설치장비 ${m.equips.length}개를 품목 ${m.items.length}개에 연결하고, 고객사 ${m.customers.length}곳에 고객사 코드를 붙였습니다. 요청 기록과 AS대장 값은 바뀌지 않습니다. 품목은 ‘장비 관리’에서 확인합니다.`);
  if (r.review.length) notes.push(`품목 연결이 확실하지 않은 설치장비 ${r.review.length}개가 있습니다. ‘장비 관리 > 매핑 확인 필요’에서 같은 품목인지 선택해 주세요.`);
  if (m.items.some((it) => it.family === 'ETC')) notes.push('제품군을 짐작하지 못한 품목은 ‘기타’로 두었습니다. 품목코드는 바뀌지 않으니, 새로 등록할 품목부터 맞는 제품군을 선택해 주세요.');
  return { ...r.data, v: 5 };
}

/**
 * 5판 → 6판: 요청 · 설치장비 · 고객사는 한 칸도 고치지 않는다. 계약 목록(빈 목록) · 계약 유형 · 만료 임박 기준일만 채운다.
 * 고객사의 사업장 · 사업자번호 · 영업담당 · 고객 창구 · 메모와 설치장비의 사업장은 선택 칸이라 옮길 것이 없다.
 */
function toV6(old: Data, notes: string[]): Data {
  const os = old.settings as Settings & Partial<Pick<Settings, 'expireSoon'>>;
  const settings: Settings = { ...os, expireSoon: typeof os.expireSoon === 'number' ? os.expireSoon : DEFAULT_EXPIRE_SOON };
  notes.push('6판으로 바뀌었습니다 — ‘고객사 관리’ 메뉴에서 고객사별 유지보수 계약 · 사업장 · 설치장비를 관리합니다. 고객사 · 설치장비 등록은 기준 정보에서 고객사 관리로 옮겼습니다. 등록된 계약이 없어 모든 고객사가 ‘계약 없음’으로 보입니다.');
  return { ...old, v: 6, master: withContractDefaults(old.master), settings };
}

/**
 * 6판 → 7판: 요청의 기존 값은 한 칸도 고치지 않는다. 판정(judge)이 없는 요청에만 접수일 기준으로 한 번 판정을 채운다
 * (계약 정보가 없는 고객사는 ‘확인 필요’). 기준 정보에 신규 고객사 등록 요청 목록(빈 목록)을 더한다.
 */
function toV7(old: Data, notes: string[], at: string): Data {
  const filled = fillJudges(old, at);
  const n = filled.tickets.filter((t, i) => t.judge && !old.tickets[i]?.judge);
  const by = (v: string) => n.filter((t) => t.judge!.v === v).length;
  if (n.length) notes.push(`7판으로 바뀌었습니다 — 요청 ${n.length}건에 접수일 기준 유지보수 판정을 채웠습니다(무상 ${by('free')} · 유상 ${by('paidScope') + by('paidPeriod')} · 확인 필요 ${by('check')}). 계약 정보가 없는 고객사의 요청은 ‘확인 필요’입니다. AS대장 값은 바뀌지 않습니다.`);
  return { ...filled, v: 7, master: { ...filled.master, custReqs: filled.master.custReqs ?? [] } };
}

/** 7판 → 8판: 판 번호만 올린다. 계약 · 고객사에 더한 칸은 모두 선택 칸이라 옮길 것이 없다(요청의 판정도 다시 계산하지 않는다) */
function toV8(old: Data, notes: string[]): Data {
  notes.push('8판으로 바뀌었습니다 — 계약과 고객사에 선택 항목을 더했습니다. 기존 데이터와 요청의 판정은 바뀌지 않습니다.');
  return { ...old, v: 8 };
}

/** 8판 → 9판: 없는 제품군만 더한다. 기존 제품군 · 품목코드 · 설치장비 수량은 바꾸지 않는다(설치 위치 · 인치는 선택 칸) */
function toV9(old: Data, notes: string[]): Data {
  const families = withNewFamilies(old.master.families);
  const added = families.slice(old.master.families.length).map((f) => f.name);
  notes.push(`9판으로 바뀌었습니다 — 설치장비에 설치 위치별 수량과 인치를 저장할 수 있습니다.${added.length ? ` 제품군 ${added.length}개를 추가했습니다: ${added.join(', ')}.` : ''} 기존 장비의 수량과 품목코드는 바뀌지 않습니다.`);
  return { ...old, v: 9, master: { ...old.master, families } };
}

/** 9판 → 10판: 고객사의 메일 도메인(domains)을 지우고, 처음 이름 그대로인 제품군 ‘예약 패널’(PNL)의 이름만 바꾼다. 다른 값은 한 칸도 바꾸지 않는다 */
function toV10(old: Data, notes: string[]): Data {
  const had = old.master.customers.filter((c) => 'domains' in c).length;
  const customers = old.master.customers.map((c) => { const { domains: _d, ...r } = c as Customer & { domains?: string[] }; return r; });
  const families = renamePanel(old.master.families);
  const named = families.some((f, i) => f.name !== old.master.families[i].name);
  notes.push(`10판으로 바뀌었습니다 — 고객사에 유지보수 계약 담당자의 이름 · 전화 · 이메일을 저장할 수 있습니다. 메일 도메인 항목은 없앴습니다${had ? `(고객사 ${had}곳의 값을 지웠습니다)` : ''}.${named ? ' 제품군 ‘예약 패널’의 이름을 ‘월패드’로 바꿨습니다(코드 PNL은 그대로).' : ''} 요청 기록과 AS대장 값은 바뀌지 않습니다.`);
  return { ...old, v: 10, master: { ...old.master, customers, families } };
}

/** 접수 칸에 적다 만 초안도 지금 모양으로 */
export function fixDraft(raw: unknown, s: Pick<Settings, 'priorities'>, date: string): Ticket {
  const o = isObj(raw) ? (raw as Partial<Ticket>) : {};
  const t: Ticket = { ...blankTicket(date), ...o, coDepts: strs(o.coDepts), waits: [], holds: [], logs: [] };
  return { ...t, priority: mapPriority(t.priority, s) };
}
