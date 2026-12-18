// 기존 AS 대장(엑셀)과 같은 26개 항목으로 내보내고, 대장에서 복사한 줄을 읽어 들인다. 이름이 조금씩 다른 고객사 · 부서 · 장비는 기준 정보에 맞춘다.
// 대장에 나가는 값은 엑셀 대장의 방식 그대로다(as.ts 의 ledgerVals). 앱 안의 목표 기한은 대장에 나가지 않는다.
import { parseTsv } from '../lib/io';
import { HW_NONE, LEDGER_HEADERS, LEDGER_HEADERS_V3, LEDGER_STATUS, REQUIRED_HEADS, REQUIRED_MARK, blankTicket, isYmd, joinEquip, ledgerVals, slaFor, slaOf, splitEquip, startOf, type Data, type Equip, type Named, type Settings, type Status, type Ticket } from './as';
import { mapPriority } from './migrate';
import { serialToYmd } from './xlsx';

// AS대장 26개 항목의 제목 행 이름은 as.ts 에 둔다(옮기기 규칙 migrate.ts 도 쓰는데, 이 파일이 migrate.ts 를 불러 쓰므로 서로 물리지 않게)
export { LEDGER_HEADERS, LEDGER_HEADERS_V3, REQUIRED_HEADS, REQUIRED_MARK };
/** 대장에는 없는 접수번호 — 26개 항목 뒤 추가 항목의 첫 칸으로 나가고, 파일에 이 이름의 칸이 있으면 접수번호로 읽는다 */
export const NO_HEADER = '접수번호';
/** AS대장 26개 항목 뒤에 붙일 수 있는 추가 항목(대장에는 자리가 없는 값). ‘기한 멈춤(일)’은 고객 대기 · 보류로 목표 기한에서 뺀 날 */
export const LEDGER_EXTRA = [NO_HEADER, '담당자', '협업 부서', '처리 공수(시간)', '고객사 귀책', '기한 멈춤(일)'];
/** 가져올 때 읽는 추가 항목(접수번호는 따로 읽고, ‘기한 멈춤(일)’은 구간 기록에서 다시 계산하므로 읽지 않는다) */
const EXTRA_READ = ['담당자', '협업 부서', '처리 공수(시간)', '고객사 귀책'];

export const headersOf = (s: Settings) => (s.headers.length === LEDGER_HEADERS.length ? s.headers : LEDGER_HEADERS);
/** 내보내는 제목 행 — 26개 항목, 붙이기를 켜면 32개 항목 */
export const ledgerHead = (s: Settings, extra = s.ledgerExtra) => (extra ? [...headersOf(s), ...LEDGER_EXTRA] : headersOf(s));

/**
 * 대장 한 줄(26개 항목, 대장과 같은 순서). extra 가 참이면 앱 전용 여섯 칸(접수번호부터)을 뒤에 붙인다.
 * ‘H/W’ · ‘S/W’는 여러 개면 쉼표로 이어 한 칸에, ‘처리시작일’은 비어 있으면 접수일로 나간다(대장은 접수일을 자동으로 넣는다).
 */
export function ledgerRow(t: Ticket, s: Settings, asOf: string, extra = false): string[] {
  const v = ledgerVals(t, s);
  const row = [
    t.date, t.customer, t.requester, t.content, t.location, t.detail, t.channel, t.kind, t.hw, t.sw, t.type, t.priority, t.dept, t.receiver, t.transferer,
    LEDGER_STATUS[t.status], startOf(t), t.doneDate, t.method, v.days == null ? '' : String(v.days), v.delay, t.result, t.checker, v.ok, t.prevent, v.fit,
  ];
  if (!extra) return row;
  return [...row, t.no, t.assignee, t.coDepts.join(', '), t.hours ? String(t.hours) : '', t.fault ? t.faultNote.trim() || FAULT_YES : '', String(slaOf(t, s, asOf).waited)];
}
/** 귀책 사유를 적지 않은 고객사 귀책 건에 적는 글 */
export const FAULT_YES = '해당';

export function ledgerRows(data: Data, asOf: string, from = '', to = '', extra = false): string[][] {
  return [...data.tickets]
    .filter((t) => (!from || t.date >= from) && (!to || t.date <= to))
    .sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no))
    .map((t) => ledgerRow(t, data.settings, asOf, extra));
}

/** 갱신 필요 건의 사유(1안 5.1) */
export const STALE_WHY = { done: '기간 중 처리완료', moved: '기간 중 상태 변경' } as const;
export type Stale = { ticket: Ticket; reason: (typeof STALE_WHY)[keyof typeof STALE_WHY]; row: string[] };
/** move() 가 남기는 상태 변경 이력의 머리 */
const STATUS_LOG = '상태: ';

/**
 * 갱신 필요 건(1안 5.1, 누적 붙여넣기 방식에서만 쓴다) — 접수일이 기간 시작일보다 앞서 지난번에 이미 대장에 나갔지만,
 * 기간 안에 대장 값이 바뀌었을 수 있는 건. 처리완료일이 기간 안이면 ‘기간 중 처리완료’, 아니고 이력에 기간 안 날짜의
 * 상태 변경 기록이 있으면 ‘기간 중 상태 변경’. row 는 지금 기준 대장 행(26개 항목)이다(지난 시점의 대장 값은 다시 만들지 않는다).
 */
export function staleRows(data: Data, from: string, to: string, asOf: string): Stale[] {
  if (!isYmd(from)) return [];
  const end = isYmd(to) ? to : asOf;
  const inP = (d: string) => isYmd(d) && d >= from && d <= end;
  return [...data.tickets]
    .filter((t) => isYmd(t.date) && t.date < from)
    .sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no))
    .flatMap((t) => {
      const reason = inP(t.doneDate) ? STALE_WHY.done : t.logs.some((l) => inP(l.at) && l.text.startsWith(STATUS_LOG)) ? STALE_WHY.moved : null;
      return reason ? [{ ticket: t, reason, row: ledgerRow(t, data.settings, asOf) }] : [];
    });
}

/** 엑셀에 바로 붙여 넣을 글(탭으로 나눔). 칸 안의 줄바꿈 · 탭은 따옴표로 묶는다. */
export function toTsv(rows: string[][]): string {
  const esc = (v: string) => (/["\t\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return rows.map((r) => r.map(esc).join('\t')).join('\n') + '\n';
}

// ── 이름 맞추기 ──────────────────────────────────────────────────

/** 띄어쓰기 · 괄호 · (주) 같은 꾸밈을 걷어 낸 비교용 글 */
export const normName = (s: string) => s.toLowerCase().replace(/주식회사|\(주\)|㈜|\(유\)|유한회사/g, '').replace(/[\s._\-·,/()[\]]/g, '');

/** 기준 정보의 이름이나 다른 이름과 같으면 기준 이름을 돌려준다 */
export function resolve(name: string, list: { name: string; aliases: string[] }[]): string | null {
  const n = normName(name);
  if (!n) return null;
  for (const x of list) if (normName(x.name) === n || x.aliases.some((a) => normName(a) === n)) return x.name;
  return null;
}

const bigrams = (s: string) => { const out: string[] = []; for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2)); return out; };
/** 두 이름이 얼마나 닮았는지 0~1 */
export function similarity(a: string, b: string): number {
  const x = normName(a), y = normName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x))) return 0.8;
  const A = bigrams(x), B = bigrams(y);
  if (!A.length || !B.length) return 0;
  const pool = [...B];
  let hit = 0;
  for (const g of A) { const i = pool.indexOf(g); if (i >= 0) { hit++; pool.splice(i, 1); } }
  return (2 * hit) / (A.length + B.length);
}

/** 기준 정보에 없는 이름에 가장 닮은 기준 이름을 권한다(닮은 것이 없으면 null) */
export function suggest(name: string, names: string[], min = 0.5): string | null {
  let best: string | null = null;
  let top = 0;
  for (const n of names) { const s = similarity(name, n); if (s > top) { top = s; best = n; } }
  return top >= min ? best : null;
}

// ── 대장 읽기 ────────────────────────────────────────────────────

/** 2026-12-01 · 2026.12.1 · 2026/12/01 · 12/1/2026 · 26.12.01 을 YYYY-MM-DD 로(뒤에 붙은 시각은 버린다). 읽을 수 없으면 빈 글. */
export function normDate(raw: string): string {
  const s = raw.trim().replace(/[T\s]+(?:(?:오전|오후|AM|PM)\s*)?\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:\s*(?:AM|PM))?$/i, '').replace(/\s/g, '').replace(/[.]$/, '');
  if (!s) return '';
  const pad = (n: string) => n.padStart(2, '0');
  let m = s.match(/^(\d{4})[-./년](\d{1,2})[-./월](\d{1,2})일?$/);
  let out = '';
  if (m) out = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) out = `${m[3]}-${pad(m[1])}-${pad(m[2])}`;
  else if ((m = s.match(/^(\d{2})[-./](\d{1,2})[-./](\d{1,2})$/))) out = `20${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  return isYmd(out) ? out : '';
}

/** 날짜 칸에 엑셀의 날짜 일련번호(46000 같은 수)가 그대로 들어 있을 때 — 1982~2119년 범위의 수만 날짜로 본다 */
const SERIAL_MIN = 30000;
const SERIAL_MAX = 80000;
export function dateIn(raw: string, date1904 = false): string {
  const d = normDate(raw);
  if (d) return d;
  const s = raw.trim();
  if (!/^\d{5}(\.\d+)?$/.test(s)) return '';
  const n = Number(s);
  return n >= SERIAL_MIN && n <= SERIAL_MAX ? serialToYmd(n, date1904) : '';
}

/** 대장의 ‘상태’ 네 가지(접수 · 진행중 · 처리완료 · 보류)와, 1차 앱이 내보내던 이름을 앱의 상태로 */
const STATUS_IN: Record<string, Status> = {
  접수: 'received', 진행중: 'working', 처리완료: 'done', 보류: 'held',
  담당배정: 'assigned', 처리중: 'working', 고객대기: 'waiting', 완료: 'done', 처리: 'working', 진행: 'working',
};
export const statusFrom = (raw: string): Status | null => STATUS_IN[raw.replace(/\s/g, '')] ?? null;

/** ‘5’ · ‘5일’ → 5. 1차 앱이 내보내던 ‘2D’(목표 기한)는 실제 소요일이 아니므로 읽지 않는다. */
const daysFrom = (raw: string): number | null => { const m = raw.replace(/\s/g, '').match(/^(\d+(?:\.\d+)?)일?$/); return m ? Number(m[1]) : null; };
const NO_WORDS = ['', '-', 'n', 'x', '아니오', '없음', '해당없음'];

/** 이 앱이 붙이는 접수번호의 모양(AS-연월-번호) */
const NO_PATTERN = /^(AS-\d{4}-)(\d+)$/;

export type UnknownKind = 'customer' | 'dept' | 'hw' | 'sw';
export type Unknown = { key: string; kind: UnknownKind; name: string; scope: string; suggest: string | null; options: string[]; count: number };
export type SkipKind = 'date' | 'customer' | 'content' | 'done' | 'dup' | 'same';
export type Skipped = { line: number; why: string; kind: SkipKind };
export type ParsedLedger = {
  rows: Ticket[];
  skipped: Skipped[];
  unknown: Unknown[];
  headerFound: boolean;
  headerLine: number;                          // 제목 행이 있던 줄(없으면 0)
  total: number;                               // 제목 행 아래에서 읽은 줄 수(넣을 수 있는 줄 + 건너뛴 줄)
  renumbered: { line: number; no: string }[];  // 파일에 적힌 접수번호가 이미 있거나 파일 안에서 겹쳐, 새 번호를 붙일 건
  startFilled: number;                         // 처리시작일이 비어 있어 접수일로 넣은 건
};
export const NEW = '+new';
export const KIND_LABEL: Record<UnknownKind, string> = { customer: '고객사', dept: '부서', hw: 'H/W', sw: 'S/W' };
export const SKIP_LABEL: Record<SkipKind, string> = { date: '접수일을 읽을 수 없음', customer: '고객사가 빈 줄', content: '요청내용이 빈 줄', done: '처리완료인데 처리완료일이 없음', dup: '이미 같은 요청이 있음', same: '이미 같은 접수번호의 요청이 있음' };
/** 제목 행을 찾아볼 줄 수 — 대장 위에 제목 · 안내 줄이 있어도 찾는다 */
export const HEAD_SCAN = 20;

const dupKey = (t: Pick<Ticket, 'date' | 'customer' | 'requester' | 'content'>) => [t.date, normName(t.customer), normName(t.requester), t.content.replace(/\s/g, '')].join('|');

/** 대장에서 복사한 글을 읽는다. 아직 데이터에 넣지는 않는다. */
export const parseLedger = (text: string, data: Data): ParsedLedger => parseLedgerTable(parseTsv(text), data);

export type TableOpts = {
  lines?: number[];      // table[i] 가 원래 몇 번째 줄이었는지(엑셀 파일에서 빈 줄을 뺐을 때). 없으면 i + 1
  date1904?: boolean;    // 엑셀 파일의 날짜 체계
};

/** 줄 · 칸으로 나뉜 대장을 읽는다(붙여 넣은 글과 엑셀 파일이 같은 규칙을 쓴다). 아직 데이터에 넣지는 않는다. */
export function parseLedgerTable(table: string[][], data: Data, opts: TableOpts = {}): ParsedLedger {
  const H = headersOf(data.settings);
  const skipped: Skipped[] = [];
  const renumbered: { line: number; no: string }[] = [];
  const empty: ParsedLedger = { rows: [], skipped, unknown: [], headerFound: false, headerLine: 0, total: 0, renumbered, startFilled: 0 };
  if (!table.length) return empty;
  const norm = (s: string) => s.replace(/[\s*＊]/g, '');
  const lineOf = (i: number) => opts.lines?.[i] ?? i + 1;
  // 제목 행 — 처음 몇 줄 가운데 대장의 항목명이 네 개 이상 든 첫 줄
  const known = new Set([...H, ...LEDGER_HEADERS].map(norm));
  let hi = -1;
  for (let i = 0; i < Math.min(table.length, HEAD_SCAN); i++) if (table[i].map(norm).filter((c) => known.has(c)).length >= 4) { hi = i; break; }
  const headerFound = hi >= 0;
  const first = headerFound ? table[hi].map(norm) : [];
  // 제목 행이 있으면 항목명으로, 없으면 대장 순서대로 읽는다
  const col = (i: number) => {
    if (!headerFound) return i;
    const a = first.indexOf(norm(H[i]));
    return a >= 0 ? a : first.indexOf(norm(LEDGER_HEADERS[i]));
  };
  const idx = LEDGER_HEADERS.map((_, i) => col(i));
  // 추가 항목 — 제목 행이 있으면 이름으로 읽는다. 제목 행이 없으면 26개 항목 바로 뒤 자리로 읽는데,
  // 27번째 칸이 접수번호 모양이면 4차 판(접수번호가 맨 앞), 아니면 3차 판(담당자가 맨 앞)이 내보낸 줄로 본다.
  const N = LEDGER_HEADERS.length;
  const xdxHead = EXTRA_READ.map((h) => first.indexOf(norm(h)));
  const noColHead = headerFound ? first.indexOf(NO_HEADER) : -1;
  const have = new Set(data.tickets.map(dupKey));
  const nos = new Set(data.tickets.map((t) => t.no).filter(Boolean));
  // 접수번호 → 접수일. 같은 번호 · 같은 접수일이면 이 앱이 내보낸 그 건이다(요청내용을 고친 뒤 다시 올려도 두 건이 되지 않게)
  // 접수번호로 같은 건을 알아볼 때 쓰는 값: 번호 → 그 건. 번호 · 접수일 · 고객사가 모두 같아야 같은 건으로 본다(다른 자리에서 따로 쓰던 대장은 같은 날 같은 번호가 나올 수 있다).
  const byNo = new Map(data.tickets.filter((t) => t.no).map((t) => [t.no, t] as const));
  const custKey = (name: string) => normName(resolve(name, data.master.customers) ?? name);
  const rows: Ticket[] = [];
  let startFilled = 0;
  const day = (raw: string) => dateIn(raw, opts.date1904);
  const from = headerFound ? hi + 1 : 0;
  for (let k = from; k < table.length; k++) {
    const r = table[k];
    const line = lineOf(k);
    const v = (i: number) => (idx[i] >= 0 ? (r[idx[i]] ?? '').trim() : '');
    const hasNoFirst = !headerFound && NO_PATTERN.test((r[N] ?? '').trim());
    const xcol = (i: number) => (headerFound ? xdxHead[i] : N + i + (hasNoFirst ? 1 : 0));
    const x = (i: number) => (xcol(i) >= 0 ? (r[xcol(i)] ?? '').trim() : '');
    const noCol = headerFound ? noColHead : hasNoFirst ? N : -1;
    const date = day(v(0));
    if (!date) { skipped.push({ line, kind: 'date', why: `접수일을 읽을 수 없습니다(‘${v(0)}’)` }); continue; }
    if (!v(1)) { skipped.push({ line, kind: 'customer', why: '고객사가 비어 있습니다' }); continue; }
    if (!v(3)) { skipped.push({ line, kind: 'content', why: '요청내용이 비어 있습니다' }); continue; }
    const status = statusFrom(v(15));
    const priority = mapPriority(v(11), data.settings);
    const doneDate = day(v(17));
    const rawStart = day(v(16));
    const t: Ticket = {
      ...blankTicket(date),
      customer: v(1), requester: v(2), content: v(3), location: v(4), detail: v(5), channel: v(6), kind: v(7), hw: joinEquip([v(8)]), sw: joinEquip([v(9)]), type: v(10), priority,
      dept: v(12), receiver: v(13), transferer: v(14), status: status ?? 'received',
      startDate: rawStart || date,   // 대장은 처리시작일에 접수일을 자동으로 넣는다 — 미입력 항목이면 접수일
      doneDate, method: v(18), result: v(21), checker: v(22), prevent: v(24),
      sla: slaFor(data.settings, priority),   // 목표 기한은 대장에 없다 — 우선순위의 값으로 넣는다
      assignee: x(0), coDepts: x(1).split(',').map((d) => d.trim()).filter(Boolean),
      hours: Math.max(0, Number(x(2).replace(/[^\d.]/g, '')) || 0),
      fault: !NO_WORDS.includes(x(3).toLowerCase().replace(/\s/g, '')), faultNote: x(3) === FAULT_YES ? '' : x(3),
    };
    if (!t.fault) t.faultNote = '';
    if (t.status === 'done' && !t.doneDate) { skipped.push({ line, kind: 'done', why: '상태는 처리완료인데 처리완료일이 없습니다' }); continue; }
    // 끝난 건은 대장에 적혀 있던 네 값(SLA(일) · 지연여부 · 고객확인 · 적합성)을 그대로 둔다. 끝나지 않은 건은 끝날 때 앱이 정한다.
    if (t.status === 'done') { t.ledgerFixed = true; t.daysFixed = daysFrom(v(19)); t.delayFixed = v(20); t.customerOk = v(23); t.fit = v(25); }
    else if (t.doneDate) t.logs = [{ at: date, text: `대장의 상태는 ‘${v(15) || '미입력 항목'}’인데 처리완료일 ${t.doneDate} 이(가) 입력되어 있습니다 — 확인 필요` }];
    // 대장에는 고객 대기 · 보류 구간이 없다. 접수일부터 걸린 것으로 넣고, 시작일을 사람이 고치게 한다.
    const stage: Status = rawStart ? 'working' : 'received';
    if (t.status === 'waiting') { t.prev = stage; t.waits = [{ from: date, to: '', note: '대장에서 가져옴 — 대기 시작일 확인 필요' }]; }
    if (t.status === 'held') { t.holdPrev = stage; t.holds = [{ from: date, to: '', note: '대장에서 가져옴 — 보류 시작일 확인 필요' }]; }
    if (!status && v(15)) t.logs = [...t.logs, { at: date, text: `대장의 상태 ‘${v(15)}’을(를) 알 수 없어 ‘접수’로 넣었습니다` }];
    if (priority !== v(11)) t.logs = [...t.logs, { at: date, text: `대장의 우선순위 ‘${v(11)}’ → ‘${priority}’` }];
    // 파일의 접수번호가 이미 있는 건의 번호이고 접수일 · 고객사도 같으면 같은 건이다 — 다시 넣지 않고, 파일에서 고친 내용으로 덮어쓰지도 않는다
    const no = noCol >= 0 ? (r[noCol] ?? '').trim() : '';
    const twin = no ? byNo.get(no) : undefined;
    if (twin && twin.date === date && custKey(twin.customer) === custKey(t.customer)) {
      const edited = twin.content.replace(/\s/g, '') !== t.content.replace(/\s/g, '');
      skipped.push({ line, kind: 'same', why: `이미 같은 접수번호의 요청이 있습니다(${no}) — 파일의 내용으로 덮어쓰지 않습니다` + (edited ? '. 요청내용이 지금 데이터와 다릅니다 — 다른 건이라면 파일의 접수번호 열을 비우고 다시 올려 주세요' : '') });
      continue;
    }
    const key = dupKey(t);
    if (have.has(key)) { skipped.push({ line, kind: 'dup', why: '이미 같은 요청이 있습니다(접수일 · 고객사 · 요청자 · 요청내용이 같음)' }); continue; }
    have.add(key);
    if (!rawStart) startFilled++;
    // 파일에 접수번호 칸이 있으면 그 번호를 쓴다. 이미 있는 번호(접수일이나 고객사가 다른 건)면 넣을 때 새 번호를 붙인다.
    if (no) { if (nos.has(no)) renumbered.push({ line, no }); else { nos.add(no); t.no = no; } }
    rows.push(t);
  }

  // 기준 정보에 없는 이름을 모은다
  const m = data.master;
  const un = new Map<string, Unknown>();
  const add = (kind: UnknownKind, name: string, scope: string, options: () => string[]) => {
    const key = [kind, normName(scope), normName(name)].join('|');
    const u = un.get(key);
    if (u) u.count++;
    else { const o = options(); un.set(key, { key, kind, name, scope, suggest: suggest(name, o), options: o, count: 1 }); }
  };
  const custNames = m.customers.map((c) => c.name);
  const deptNames = m.depts.map((d) => d.name);
  const custOf = cached((raw) => resolve(raw, m.customers));
  const ownerOf = cached((raw) => custOf(raw) ?? suggest(raw, custNames) ?? '');
  const deptOf = cached((raw) => resolve(raw, m.depts));
  for (const t of rows) {
    if (!custOf(t.customer)) add('customer', t.customer, '', () => custNames);
    if (t.dept && !deptOf(t.dept)) add('dept', t.dept, '', () => deptNames);
    const owner = ownerOf(t.customer);
    for (const kind of ['hw', 'sw'] as const) {
      const names = splitEquip(kind === 'hw' ? t.hw : t.sw);
      if (!names.length) continue;
      const mine = m.equips.filter((e) => e.kind === kind && e.customer === owner);
      for (const name of names) if (name !== HW_NONE && !resolve(name, mine)) add(kind, name, t.customer, () => mine.map((e) => e.name));
    }
  }
  return { rows, skipped, unknown: [...un.values()], headerFound, headerLine: headerFound ? lineOf(hi) : 0, total: table.length - from, renumbered, startFilled };
}

/** 같은 글을 여러 번 물어도 한 번만 계산한다(줄이 많을 때 이름 맞추기가 느려지지 않게) */
function cached<T>(fn: (raw: string) => T): (raw: string) => T {
  const memo = new Map<string, T>();
  return (raw) => { if (!memo.has(raw)) memo.set(raw, fn(raw)); return memo.get(raw) as T; };
}

export const unknownKey = (kind: UnknownKind, name: string, scope = '') => [kind, normName(scope), normName(name)].join('|');

/** 달마다 001 부터 붙이는 접수번호를, 건마다 목록을 다시 훑지 않고 이어서 붙인다(as.ts 의 nextNo 와 같은 번호가 나온다) */
export function numberer(tickets: Pick<Ticket, 'no'>[]): { next: (date: string) => string; take: (no: string) => boolean } {
  const max = new Map<string, number>();
  const used = new Set<string>();
  const note = (no: string) => { used.add(no); const m = no.match(NO_PATTERN); if (m) max.set(m[1], Math.max(max.get(m[1]) ?? 0, Number(m[2]))); };
  for (const t of tickets) if (t.no) note(t.no);
  return {
    next: (date) => { const head = `AS-${date.slice(2, 4)}${date.slice(5, 7)}-`; const no = head + String((max.get(head) ?? 0) + 1).padStart(3, '0'); note(no); return no; },
    take: (no) => { if (used.has(no)) return false; note(no); return true; },
  };
}

/**
 * 읽은 줄을 데이터에 넣는다. choice[키] 가 기준 이름이면 그 이름으로 맞추고(다른 이름으로 기억), NEW 이면 기준 정보에 새로 올린다.
 * 고르지 않은 이름은 권한 이름이 있으면 그것으로, 없으면 새로 올린다.
 */
export function applyLedger(data: Data, parsed: ParsedLedger, choice: Record<string, string>, uid: () => string): Data {
  const customers: Named[] = data.master.customers.map((c) => ({ ...c, aliases: [...c.aliases] }));
  const depts: Named[] = data.master.depts.map((c) => ({ ...c, aliases: [...c.aliases] }));
  const equips: Equip[] = data.master.equips.map((c) => ({ ...c, aliases: [...c.aliases] }));
  const pick = (u: Unknown | undefined) => (u ? choice[u.key] ?? u.suggest ?? NEW : NEW);
  const byKey = new Map(parsed.unknown.map((u) => [u.key, u]));

  // 같은 이름을 줄마다 다시 맞추지 않는다 — 한 번 정한 답을 기억해 둔다(목록이 바뀌어도 그 이름의 답은 그대로다)
  const fixNamed = (kind: 'customer' | 'dept', list: Named[]) => cached((raw: string): string => {
    const hit = resolve(raw, list);
    if (hit) return hit;
    const to = pick(byKey.get(unknownKey(kind, raw)));
    const target = to === NEW ? null : list.find((x) => x.name === to);
    if (target) { target.aliases.push(raw); return target.name; }
    list.push({ id: uid(), name: raw, aliases: [] });
    return raw;
  });
  const fixCustomer = fixNamed('customer', customers);
  const fixDept = fixNamed('dept', depts);
  const deptOf = (raw: string) => resolve(raw, depts) ?? raw;
  // 장비는 고객사마다 따로 둔다
  const equipMemo = new Map<string, string>();
  const fixEquip = (kind: 'hw' | 'sw', raw: string, customer: string, rawCustomer: string, t: Ticket): string => {
    const memoKey = [kind, customer, raw].join('\u0001');
    const done = equipMemo.get(memoKey);
    if (done != null) return done;
    if (raw === HW_NONE) return raw;   // 6차: ‘해당 없음’은 장비 이름이 아니다
    const mine = equips.filter((e) => e.kind === kind && e.customer === customer);
    let name = resolve(raw, mine);
    if (!name) {
      const to = pick(byKey.get(unknownKey(kind, raw, rawCustomer)));
      const target = to === NEW ? null : mine.find((e) => e.name === to);
      if (target) { target.aliases.push(raw); name = target.name; }
      else { equips.push({ id: uid(), customer, kind, name: raw, location: t.location, detail: t.detail, aliases: [], item: '' }); name = raw; }   // 품목은 부른 쪽이 withCodes 로 붙인다(5판)
    }
    equipMemo.set(memoKey, name);
    return name;
  };

  const tickets = [...data.tickets];
  const num = numberer(tickets);
  // 파일에 적힌 접수번호를 먼저 잡아 둔다 — 새로 붙이는 번호가 뒤에 나올 줄의 번호를 차지하지 않게
  const keepNo = new Set(parsed.rows.filter((r) => r.no && num.take(r.no)));
  for (const row of parsed.rows) {
    const t = { ...row };
    const rawCustomer = t.customer;
    t.customer = fixCustomer(rawCustomer);
    if (t.dept) t.dept = fixDept(t.dept);
    t.coDepts = t.coDepts.map((d) => deptOf(d)).filter((d) => d !== t.dept);
    t.hw = joinEquip(splitEquip(t.hw).map((raw) => fixEquip('hw', raw, t.customer, rawCustomer, t)));
    t.sw = joinEquip(splitEquip(t.sw).map((raw) => fixEquip('sw', raw, t.customer, rawCustomer, t)));
    t.id = uid();
    t.no = keepNo.has(row) ? row.no : num.next(t.date);
    t.logs = [...t.logs, { at: t.date, text: '기존 대장에서 가져옴' }];
    tickets.push(t);
  }
  return { ...data, tickets, master: { ...data.master, customers, depts, equips } };
}
