import type { Judgement } from './judge';
// AS 요청 한 건의 모양, 상태 흐름, 날 세기. 같은 데이터면 늘 같은 답이 나와야 하는 일은 모두 여기에 둔다.
// 날 세기는 두 가지다 — ① 대장에 나가는 값(엑셀 대장과 같은 방식) ② 앱 안에서만 쓰는 목표 기한(고객 대기 · 보류 기간을 뺀다). 둘을 섞지 않는다.
import { addDays, parseYmd } from '../lib/io';

/** 저장 데이터의 판 번호. 모양이 바뀌면 올리고 `migrate.ts` 에 옮기는 규칙을 더한다. */
export const DATA_V = 9;

export type Status = 'received' | 'assigned' | 'working' | 'waiting' | 'held' | 'done';
export type Stage = 'received' | 'assigned' | 'working' | 'done';
export const STATUSES: Status[] = ['received', 'assigned', 'working', 'waiting', 'held', 'done'];
export const STATUS_LABEL: Record<Status, string> = { received: '접수', assigned: '담당 배정', working: '처리 중', waiting: '고객 대기', held: '보류', done: '처리완료' };
/** 대장의 ‘상태’ 칸에 적는 값은 네 가지다 — 앱의 여섯 상태를 여기에 맞춰 내보낸다 */
export const LEDGER_STATUS: Record<Status, string> = { received: '접수', assigned: '접수', working: '진행중', waiting: '진행중', held: '보류', done: '처리완료' };
export const TYPES = ['문의', '요청', '오류', '개선'];
/** 6차: 완료할 때 재발방지를 꼭 적어야 하는 요청유형 */
export const PREVENT_TYPE = '오류';
/** 6차: 장비와 상관없는 요청의 H/W 값 — 완료 게이트에서 ‘비어 있음’과 구별한다. 대장 H/W 칸에도 이 글자가 나간다 */
export const HW_NONE = '해당 없음';
/** 6차: 재발방지 문구 틀 — 선택하면 칸에 들어가고, 이어서 고쳐 쓴다 */
export const PREVENT_TEMPLATES = ['정기 점검 항목에 추가', '고객사 사용 안내(매뉴얼) 보완', '배포 전 시험 항목 추가', '소모품 교체 주기 안내', '설정값 표준화·문서화'];

// 기준 정보의 기본값(요청자가 알려 준 대장의 값). ‘기준 정보’에서 고칠 수 있다.
export const DEFAULT_KINDS = ['스마트오피스', '좌석예약시스템', '회의실예약시스템', '방문자예약시스템', '팀즈포탈', 'ESL시스템', '기타'];
export const DEFAULT_CHANNELS = ['전화', '문자', '메일', '현장접수', '기타'];
export const DEFAULT_DEPTS = ['사업수행팀', 'SI개발팀', 'SO개발팀', 'SO사업팀', 'UI/UX디자인팀', '경영지원팀', '기술지원팀'];
/** 대장의 ‘처리방법’ 네 가지(3차 확정) */
export const DEFAULT_METHODS = ['방문', '원격', '유선', '메일회신'];

// ── AS대장 26개 항목의 제목 행 ──
/** 대장에서 꼭 적는 칸의 머리글 끝에 붙는 표시 */
export const REQUIRED_MARK = '*';
/** 대장의 필수 7칸 — 머리글에 모두 같은 표시(*)가 붙는다(4차, 요청자 확인: 3차까지는 ‘요청자’에만 붙어 있었다) */
export const REQUIRED_HEADS = ['접수일', '고객사', '요청자', '요청내용', '요청유형', '접수자', '이관자'];
const PLAIN_HEADERS = ['접수일', '고객사', '요청자', '요청내용', '위치', '상세위치', '요청 경로', '구분', 'H/W', 'S/W', '요청유형', '우선순위', '처리담당부서', '접수자', '이관자', '상태', '처리시작일', '처리완료일', '처리방법', 'SLA(일)', '지연여부', '처리결과', '확인자', '고객확인', '재발방지', '적합성'];
export const LEDGER_HEADERS = PLAIN_HEADERS.map((h) => (REQUIRED_HEADS.includes(h) ? h + REQUIRED_MARK : h));
/** 3차까지 쓰던 제목 행(‘요청자’에만 표시) — 저장된 제목 행이 이것과 같은 칸만 새 이름으로 옮긴다 */
export const LEDGER_HEADERS_V3 = PLAIN_HEADERS.map((h) => (h === '요청자' ? h + REQUIRED_MARK : h));

/** 고객 대기 · 보류 구간. to 가 빈 글이면 아직 그 상태다. */
export type Wait = { from: string; to: string; note: string };
export type Log = { at: string; text: string };

export type Ticket = {
  id: string;
  no: string;            // 접수번호 AS-2612-001
  date: string;          // 접수일
  customer: string;      // 고객사(기준 정보의 이름)
  requester: string;     // 요청자
  content: string;       // 요청내용
  location: string;      // 위치
  detail: string;        // 상세위치
  channel: string;       // 요청 경로
  kind: string;          // 구분(시스템 종류)
  hw: string;            // H/W — 장비가 여러 대면 대장처럼 쉼표로 이어 한 칸에 둔다(‘키오스크, 월패드’). 나눠 볼 때는 splitEquip
  sw: string;            // S/W — H/W 와 같이 여러 개면 쉼표로 이어 한 칸에 둔다(4차). 옛 데이터의 이름 하나는 한 개짜리 목록으로 읽힌다
  type: string;          // 요청유형
  priority: string;      // 우선순위
  sla: number;           // 목표 기한(일) — 앱 안에서만 쓴다. 대장의 ‘SLA(일)’ 칸에는 실제 소요일이 나간다
  dept: string;          // 처리담당부서(주관 부서)
  coDepts: string[];     // 협업 부서
  assignee: string;      // 담당자
  receiver: string;      // 접수자
  transferer: string;    // 이관자
  status: Status;
  prev: Status;          // 고객 대기에 들어가기 전 상태(돌아갈 곳)
  holdPrev: Status;      // 보류에 들어가기 전 상태(돌아갈 곳, 고객 대기일 수도 있다)
  startDate: string;     // 처리시작일
  doneDate: string;      // 처리완료일
  method: string;        // 처리방법
  result: string;        // 처리결과
  checker: string;       // 확인자
  prevent: string;       // 재발방지
  hours: number;         // 처리 공수(시간)
  fault: boolean;        // 고객사 귀책
  faultNote: string;
  waits: Wait[];         // 고객 대기 구간
  holds: Wait[];         // 보류 구간
  logs: Log[];
  // 기존 대장에서 가져온 끝난 건은 대장에 적혀 있던 네 값을 그대로 둔다(ledgerFixed 가 참일 때만 쓴다)
  ledgerFixed: boolean;
  daysFixed: number | null;   // 대장의 ‘SLA(일)’
  delayFixed: string;         // 대장의 ‘지연여부’
  customerOk: string;         // 대장의 ‘고객확인’ (2차부터 앱에서는 자동 판정 — 손으로 고르지 않는다)
  fit: string;                // 대장의 ‘적합성’
  // 7판 — 모두 선택 칸이고 AS대장 26항목에는 나가지 않는다
  judge?: Judgement;          // 접수 때의 유지보수 판정(스냅샷 — 계약이 바뀌어도 다시 계산하지 않는다)
  site?: string;              // 사업장 id(고객사에 사업장이 있을 때)
  equipReq?: string;          // 목록에 없는 장비 등록 요청(품명 · 위치 메모) — 있으면 ‘장비 확인 필요’
  bill?: Bill;                // 유상 건의 청구 · 견적(선택 입력)
};
/** 유상 판정 건의 청구 · 견적 — 모두 선택 입력 */
export type Bill = { charge: boolean; amount: string; sent: string };
/** 신규 고객사 등록 요청(접수 화면에서 목록에 없을 때) — 관리자가 고객사 관리에서 처리 */
export type CustReq = { id: string; name: string; memo: string; at: string; by: string; done?: string };

export type Named = { id: string; name: string; aliases: string[]; active?: boolean };
/** 고객사만 선택 항목 domains(메일 주소 도메인, 자동 입력에서 고객사를 찾는 데 쓴다)를 가진다 — 없어도 된다 */
export type Customer = Named & {
  domains?: string[]; code?: string; active?: boolean;
  // 6판(고객사 관리) — 모두 선택 칸. 고객 창구는 부서 · 직함만 둔다(연락처는 저장하지 않는다)
  sites?: Site[]; bizNo?: string; sales?: string; contactDept?: string; contactTitle?: string; memo?: string;
  // 8판 — 계약 창구(contactDept · contactTitle 은 실무 창구). 여기도 부서 · 직함만 둔다
  dealDept?: string; dealTitle?: string;
};
/** 사업장 — 고객사 1:N. 설치장비는 사업장을 선택적으로 가진다(Equip.site = 사업장 id) */
export type Site = { id: string; name: string; address: string };
/** 8판 — 계약의 선택 칸이 갖는 값 */
export const DEALS = ['신규', '갱신'] as const;
export const CYCLES = ['상시', '매월', '분기', '반기', '연 1회'] as const;
export const PARTS = ['포함', '별도'] as const;
export type Cycle = (typeof CYCLES)[number];
/** 확인 상태 — temp = 임시(확정본 엑셀이 교체할 수 있다), done = 확정. 없으면 확정으로 본다 */
export type Check = 'temp' | 'done';
/** 임시인가 — ‘임시’는 이 칸을 처음 만든 날의 값이라 함께 읽는다 */
export const isTemp = (x?: { check?: string }) => x?.check === 'temp' || x?.check === '임시';
/** 유지보수 계약 — 고객사 1:N(customer = 고객사 id). 기간은 시작일 · 종료일을 모두 포함한다 */
export type Contract = {
  id: string; no: string; customer: string; type: string; start: string; end: string;
  scope: ('hw' | 'sw')[];    // 범위
  equips: string[];               // 대상 설치장비 id — 빈 목록 = 그 고객사의 범위 안 장비 전체
  methods: string[];              // 지원방식(처리방법 값)
  visits: string;                 // 포함 횟수 메모
  consumables: boolean; autoRenew: boolean; file: string;
  // 8판 — 모두 선택 칸(빈 값은 저장하지 않는다: contract.ts CONTRACT_EXTRA)
  title?: string;                 // 계약명
  deal?: (typeof DEALS)[number];  // 계약구분
  prev?: string;                  // 이전 계약 id
  party?: string;                 // 계약 상대 — 고객사와 계약 당사자가 다를 때(예: 통합 용역사)
  site?: string;                  // 사업장 id
  swCycle?: Cycle; hwCycle?: Cycle;   // 점검 주기
  swWay?: string; hwWay?: string;     // 점검 방식(처리방법 값)
  parts?: (typeof PARTS)[number]; // 부품비
  freeLimit?: string;             // 무상 지원 한도(글, 예: 배터리 연 20개)
  response?: string;              // 장애 대응
  billing?: string;               // 청구 방식
  tasks?: string;                 // 과업 범위
  paidItems?: string;             // 별도 청구 항목
  note?: string;                  // 비고
  check?: Check;                  // 확인 상태 — 없으면 확정
  auto?: boolean;                 // 설치일 + 품목 무상보증으로 계산한 ‘하자보수(자동)’(저장하지 않는다)
};
export const DEFAULT_CONTRACT_TYPES = ['무상 하자보수', '유상 유지보수', '건별 유상'];
/** 설치장비 — 고객사에 설치된 한 대(또는 한 벌). 품목(item)을 품목코드로 참조한다(5판).
 *  name 은 요청 기록 · AS대장의 H/W · S/W 칸에 적히는 이름이라 그대로 둔다(품목이 생겨도 지난 요청 · 대장 값이 바뀌지 않게). */
export type Equip = {
  id: string; customer: string; kind: 'hw' | 'sw'; name: string; location: string; detail: string; aliases: string[];
  item: string;            // 품목코드 — 빈 글이면 아직 품목에 연결되지 않은 장비(assignCodes 가 채운다)
  qty?: number | null;     // 수량 — 없거나 null 이면 수량 미확인(9판). places 가 있으면 쓰지 않는다
  places?: Place[];        // 설치 위치별 수량(9판, 선택). 있으면 qty 대신 이것을 더한다
  qtyLogs?: QtyChange[];   // 설치 수량 변경 이력(선택)
  serial?: string;         // 시리얼
  installed?: string;      // 설치일
  version?: string;        // 설치 버전(S/W)
  verLogs?: VerChange[];   // 설치 버전 변경 이력
  check?: Check;           // 확인 상태(선택) — 없으면 확정
  active?: boolean;        // false = 사용 안 함(접수 목록에서 숨긴다)
  site?: string;           // 사업장 id(6판, 선택)
};
/** 설치 위치 한 곳(9판) — site 는 사업장 id(없으면 빈 글), qty 가 null 이면 수량 미확인 */
export type Place = { site: string; usage: string; location: string; detail: string; qty: number | null; inch?: string };
/** 설치 위치의 용도 */
export const USAGES = ['좌석', '회의실', '사물함', '공용 안내', '빌딩 안내', '엘리베이터', '가격 표시', '작업 지시', '기타'];
/** 설치 수량 변경 이력 — n 은 확인된 수량, unknown 은 수량을 모르는 위치 수. 사유는 선택 입력 */
export type QtyChange = { at: string; from: { n: number; unknown: number }; to: { n: number; unknown: number }; reason: string };
export const QTY_REASONS = ['추가 설치', '교체', '철거', '수량 확인'];
export type VerChange = { at: string; from: string; to: string; note: string };
/** 품목의 버전 이력(S/W) */
export type VersionLog = { version: string; date: string; note: string };
/** 품목 마스터(5판) — 코드는 등록할 때 정해지고 바꾸거나 다시 쓰지 않는다 */
export type Item = {
  code: string;            // [H|S]-[제품군코드]-[일련번호 3자리]
  kind: 'hw' | 'sw';
  family: string;          // 제품군 코드
  solution: string;        // 솔루션구분(기준 정보의 ‘구분’ 값)
  name: string;            // 품명
  model: string;           // 모델명
  maker: string;           // 제조사
  versions: VersionLog[];
  warranty: number;        // 무상보증 개월
  active: boolean;         // 사용여부
  aliases: string[];       // 기존 장비 이름 · 다른 이름(연결할 때 같은 품목을 찾는 데 쓴다)
  inch?: string;           // 화면 크기(9판, 선택). 예: '4.2', '43', '7.5+2.9'
};
/** 제품군 — 이름 + 2~4자 영문 코드(품목코드에 들어간다) */
export type Family = { code: string; name: string };
/** 변환 때 품목 연결이 확실하지 않았던 설치장비 — 관리자가 고른다 */
export type MapReview = { equip: string; item: string; options: string[]; why: string };
export type Person = { id: string; name: string; dept: string; active?: boolean };
export type Master = {
  customers: Customer[]; equips: Equip[]; depts: Named[]; people: Person[]; channels: string[]; kinds: string[]; methods: string[];
  items: Item[]; families: Family[];
  seq: Record<string, number>;   // 코드 일련번호의 마지막 값(지운 코드를 다시 쓰지 않게) — 키는 ‘C’, ‘H-KSK’ 처럼 코드 앞부분
  mapReview: MapReview[];
  contracts: Contract[];         // 6판
  contractTypes: string[];       // 6판 — 설정 > 선택 항목
  custReqs?: CustReq[];          // 7판 — 신규 고객사 등록 요청
};
export type Priority = { name: string; sla: number };
/** 분기 KPI 목표 */
export type KpiTargets = { avgDays: number; doneRate: number; okRate: number; checkRate: number; fitRate: number; preventRate: number };
export const DEFAULT_KPI: KpiTargets = { avgDays: 3, doneRate: 95, okRate: 90, checkRate: 95, fitRate: 98, preventRate: 80 };
export type Settings = {
  priorities: Priority[];
  bizDays: boolean;        // 목표 기한을 세는 방법 — true = 영업일(평일 · 쉬는 날 제외), false = 달력일
  holidays: string[];      // 쉬는 날
  soon: number;            // 남은 일수가 이 값 이하면 ‘기한 임박’
  headers: string[];       // 대장 26항목명
  asOf: string;            // 기준일(빈 글이면 오늘)
  ledgerHolidays: boolean; // 대장의 ‘SLA(일)’을 셀 때 쉬는 날도 뺀다(엑셀 NETWORKDAYS 의 holidays 인수). 기본은 주말만 뺀다
  ledgerExtra: boolean;    // 대장을 내보낼 때 26개 항목 뒤에 추가 항목을 붙인다
  ledgerJudge?: boolean;   // 7판 4단계 — 대장 맨 오른쪽에 판정 · 계약번호 · 품목코드(선택 칸, 없으면 끔)
  kpi: KpiTargets;
  archives: Archive[];     // 연도별 대장 파일을 내보낸 기록(4차) — 이 기록이 있어야 그 해의 끝난 건을 덜어 낼 수 있다
  pruned: Pruned[];        // 덜어 낸 기록(4차)
  expireSoon: number;      // 6판: 계약 종료일까지 남은 날이 이 값 이하면 ‘만료 임박’(달력일)
};
/** 그 해의 끝난 건을 대장 파일로 내보낸 기록. sig 는 내보낸 줄의 지문 — 그 뒤 데이터가 바뀌면 달라진다 */
/** 연도별 대장 파일을 내보낸 기록. fmt = 받은 파일 형식(5차에 엑셀을 더했다 — 4차 기록에는 없고 CSV 였다). 어느 형식이든 덜어 내기 조건은 같다. */
export type Archive = { year: string; at: string; n: number; sig: string; fmt?: 'csv' | 'xlsx' };
export type Pruned = { year: string; at: string; n: number };
export type Data = { v: number; tickets: Ticket[]; master: Master; settings: Settings };

/** ‘키오스크, 월패드’처럼 쉼표로 이어 적은 장비를 하나씩 나눈다(앞뒤 빈칸 · 빈 조각 · 겹친 이름은 뺀다) */
export const splitEquip = (s: string): string[] => [...new Set(s.split(/[,，]/).map((x) => x.trim()).filter(Boolean))];
/** 장비 여러 개를 대장의 한 칸에 들어갈 글로 잇는다 */
export const joinEquip = (list: string[]): string => splitEquip(list.join(',')).join(', ');

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const isYmd = (s: string) => YMD.test(s) && !Number.isNaN(parseYmd(s).getTime()) && addDays(s, 0) === s;

export function blankTicket(date: string): Ticket {
  return {
    id: '', no: '', date, customer: '', requester: '', content: '', location: '', detail: '', channel: '', kind: '', hw: '', sw: '', type: '', priority: '', sla: 0,
    dept: '', coDepts: [], assignee: '', receiver: '', transferer: '', status: 'received', prev: 'received', holdPrev: 'received', startDate: '', doneDate: '', method: '', result: '',
    checker: '', prevent: '', hours: 0, fault: false, faultNote: '', waits: [], holds: [], logs: [],
    ledgerFixed: false, daysFixed: null, delayFixed: '', customerOk: '', fit: '',
  };
}

/** 접수번호 — 접수한 달마다 001 부터 */
export function nextNo(tickets: Ticket[], date: string): string {
  const head = `AS-${date.slice(2, 4)}${date.slice(5, 7)}-`;
  const max = tickets.filter((t) => t.no.startsWith(head)).reduce((m, t) => Math.max(m, Number(t.no.slice(head.length)) || 0), 0);
  return head + String(max + 1).padStart(3, '0');
}

/** 우선순위의 목표 기한(일) */
export const slaFor = (s: Settings, priority: string) => s.priorities.find((p) => p.name === priority)?.sla ?? s.priorities[s.priorities.length - 1]?.sla ?? 0;

const MAX_WALK = 3660;

// ── ① 대장에 나가는 값 — 엑셀 대장과 같은 방식 ─────────────────────

/**
 * 엑셀 NETWORKDAYS(시작일, 끝일, 쉬는 날) 과 같은 값 — 주말을 빼고 **시작일과 끝일을 모두 넣어** 센다(당일 처리 = 1).
 * 날짜를 읽을 수 없거나 끝일이 시작일보다 앞서면 null.
 */
export function networkDays(start: string, end: string, holidays: string[] = []): number | null {
  if (!isYmd(start) || !isYmd(end) || end < start) return null;
  let n = 0;
  for (let d = start, i = 0; d <= end && i < MAX_WALK; d = addDays(d, 1), i++) {
    const w = parseYmd(d).getDay();
    if (w !== 0 && w !== 6 && !holidays.includes(d)) n++;
  }
  return n;
}

export const LEDGER_DELAY = { ok: '지연없음', partial: '일부지연', full: '완전지연', none: '미처리' };
/** 대장의 ‘지연여부’ — 실제 처리일수가 이 값 이하면 지연없음 / 일부지연, 넘으면 완전지연 */
export const DELAY_OK_MAX = 7;
export const DELAY_PARTIAL_MAX = 14;

/** 실제 처리일수로 대장의 ‘지연여부’를 정한다. 완료일이 없으면 ‘미처리’, 일수를 셀 수 없으면 빈 글. */
export function delayOf(days: number | null, hasDone: boolean): string {
  if (!hasDone) return LEDGER_DELAY.none;
  if (days == null) return '';
  return days <= DELAY_OK_MAX ? LEDGER_DELAY.ok : days <= DELAY_PARTIAL_MAX ? LEDGER_DELAY.partial : LEDGER_DELAY.full;
}

export const CHECK = { yes: '확인', no: '미확인' };
export const FIT = { yes: '적합', no: '부적합' };

/** 대장의 날 세기가 시작하는 날 — 처리시작일, 비어 있으면 접수일(대장은 처리시작일에 접수일을 자동으로 넣는다) */
export const startOf = (t: Pick<Ticket, 'startDate' | 'date'>): string => (isYmd(t.startDate) ? t.startDate : t.date);

/** 새로 접수하는 건의 처리시작일 기본값 — 접수일. 이미 적혀 있으면 그대로 둔다. */
export const withStart = <T extends Pick<Ticket, 'startDate' | 'date'>>(t: T): T => (isYmd(t.startDate) || !isYmd(t.date) ? t : { ...t, startDate: t.date });

export type LedgerVals = {
  days: number | null;   // ‘SLA(일)’ — 처리시작일(없으면 접수일)부터 처리완료일까지 실제로 걸린 날
  delay: string;         // ‘지연여부’
  ok: string;            // ‘고객확인’
  fit: string;           // ‘적합성’
  fixed: boolean;        // 기존 대장에 적혀 있던 값을 그대로 쓴 것인가
};

/** 대장의 네 칸에 나가는 값. 기준일과 상관없이 그 건의 날짜 · 확인자 · 상태만으로 정해진다. */
export function ledgerVals(t: Ticket, s: Pick<Settings, 'ledgerHolidays' | 'holidays'>): LedgerVals {
  const hasDone = isYmd(t.doneDate);
  const fixed = t.ledgerFixed && hasDone;
  const days = fixed && t.daysFixed != null ? t.daysFixed : hasDone ? networkDays(startOf(t), t.doneDate, s.ledgerHolidays ? s.holidays : []) : null;
  const delay = fixed && t.delayFixed ? t.delayFixed : delayOf(days, hasDone);
  const ok = fixed && t.customerOk ? t.customerOk : hasDone && !!t.checker.trim() ? CHECK.yes : CHECK.no;
  const fit = fixed && t.fit ? t.fit : ok === CHECK.no || !hasDone || t.status === 'held' ? FIT.no : FIT.yes;
  return { days, delay, ok, fit, fixed };
}

// ── ② 목표 기한 — 앱 안에서만 쓴다 ──────────────────────────────────

type DayRule = Pick<Settings, 'bizDays' | 'holidays'>;

/** 목표 기한을 셀 때 넣는 날인가 */
export function isCounted(d: string, s: DayRule): boolean {
  if (!s.bizDays) return true;
  const w = parseYmd(d).getDay();
  return w !== 0 && w !== 6 && !s.holidays.includes(d);
}

export type Sla = {
  elapsed: number;   // 접수 다음 날부터 끝 날까지 경과일
  waited: number;    // 그 가운데 고객 대기 · 보류로 뺀 날(두 구간이 겹친 날은 한 번만)
  net: number;       // 실제로 소요일 = elapsed − waited
  sla: number;       // 목표 기한(일)
  left: number;      // 남은 날(음수면 넘김)
  over: number;      // 넘긴 날(넘기지 않았으면 0)
  paused: boolean;   // 지금 고객 대기나 보류라 기한이 멈춰 있다
  due: string | null; // 기한이 차는 날(멈춰 있으면 null)
};

// 날짜를 하루 단위의 수로 바꿔 센다 — 오래된 건이 많아도(기존 대장 천여 건) 날을 하나씩 글로 만들지 않아 빠르다
const DAY_MS = 86400000;
const dayNo = (d: string): number => { const [y, m, dd] = d.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, dd) / DAY_MS); };
const ymdOf = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (n: number): number => (((n + 4) % 7) + 7) % 7;   // 1970-01-01 은 목요일(4)

/**
 * 목표 기한 계산. 고객 대기와 보류 구간은 세지 않는다 — 보류도 멈추는 것은 4차에서 요청자가 정했다(3차까지는 고객 대기만 멈췄다).
 * 두 구간 모두 ‘건 다음 날부터 푼 날까지’를 빼고, 아직 풀지 않았으면 끝 날(기준일)까지 뺀다.
 */
export function slaOf(t: Ticket, s: Settings, asOf: string): Sla {
  const sla = Math.max(0, t.sla);
  const done = t.status === 'done' && isYmd(t.doneDate);
  const end = done ? t.doneDate : asOf;
  const holidays = s.bizDays && s.holidays.length ? new Set(s.holidays.map(dayNo)) : null;
  const counted = (n: number) => { if (!s.bizDays) return true; const w = weekdayOf(n); return w !== 0 && w !== 6 && !holidays?.has(n); };
  // 멈춘 날 — 고객 대기 · 보류를 건 다음 날부터 푼 날까지
  const endNo = isYmd(end) ? dayNo(end) : NaN;
  const spans = [...t.waits, ...t.holds].map((w) => [isYmd(w.from) ? dayNo(w.from) : -Infinity, w.to ? (isYmd(w.to) ? dayNo(w.to) : NaN) : endNo] as const);
  const waiting = (n: number) => spans.some(([from, to]) => from < n && n <= to);
  let elapsed = 0;
  let waited = 0;
  const start = isYmd(t.date) ? dayNo(t.date) : NaN;
  if (!Number.isNaN(start) && !Number.isNaN(endNo)) {
    for (let n = start + 1, i = 0; n <= endNo && i < MAX_WALK; n++, i++) {
      if (!counted(n)) continue;
      elapsed++;
      if (waiting(n)) waited++;
    }
  }
  const net = elapsed - waited;
  const over = Math.max(0, net - sla);
  const paused = !done && (t.waits.some((w) => !w.to) || t.holds.some((w) => !w.to));
  let due: string | null = null;
  if (!paused && !Number.isNaN(start)) {
    if (sla === 0) due = t.date;
    else {
      for (let n = start + 1, k = 0, i = 0; i < MAX_WALK; n++, i++) {
        if (!counted(n) || waiting(n)) continue;
        if (++k === sla) { due = ymdOf(n); break; }
      }
    }
  }
  return { elapsed, waited, net, sla, left: sla - net, over, paused, due };
}

export type Urgency = 'done' | 'paused' | 'late' | 'soon' | 'ok';
/** 진행 중인 건을 먼저 볼 순서로 가르는 표시(목표 기한 기준) */
export function urgency(t: Ticket, s: Settings, asOf: string): Urgency {
  if (t.status === 'done') return 'done';
  const r = slaOf(t, s, asOf);
  if (r.over > 0) return 'late';
  if (r.paused) return 'paused';
  return r.left <= s.soon ? 'soon' : 'ok';
}
export const URGENCY_LABEL: Record<Urgency, string> = { done: '끝남', paused: '기한 멈춤', late: '기한 넘김', soon: '기한 임박', ok: '기한 안' };

// ── 필수 항목 · 상태 흐름 ───────────────────────────────────────

/** 고객 대기 · 보류를 걷어 낸, 일이 실제로 와 있는 단계 */
export function stageOf(t: Pick<Ticket, 'status' | 'prev' | 'holdPrev'>): Stage {
  let s = t.status === 'held' ? t.holdPrev : t.status;
  if (s === 'waiting') s = t.prev;
  return s === 'assigned' || s === 'working' || s === 'done' ? s : 'received';
}

/** 단계마다 채워져 있어야 하는 칸. 미입력 항목의 이름을 돌려준다. */
export function missing(t: Ticket, stage: Status = t.status): string[] {
  const st = stage === 'waiting' || stage === 'held' ? stageOf(t) : stage;
  const out: string[] = [];
  const need = (ok: boolean, label: string) => { if (!ok) out.push(label); };
  need(isYmd(t.date), '접수일');
  need(!!t.customer.trim(), '고객사');
  need(!!t.requester.trim(), '요청자');
  need(!!t.content.trim(), '요청내용');
  need(!!t.type.trim(), '요청유형');
  need(!!t.receiver.trim(), '접수자');
  need(!!t.transferer.trim(), '이관자');
  if (st === 'received') return out;
  // 6차(고도화) 필수 게이트 — 대장에서 가장 많이 비던 칸을 그 단계에서 막는다. 기존 대장에서 가져온 건(ledgerFixed)은 기록 그대로 두므로 보지 않는다.
  const gate = !t.ledgerFixed;
  if (gate) need(!!t.kind.trim(), '구분');
  need(!!t.dept.trim(), '처리담당부서');
  need(!!t.assignee.trim(), '담당자');
  if (st === 'assigned') return out;
  need(isYmd(t.startDate), '처리시작일');
  if (st === 'working') return out;
  need(isYmd(t.doneDate), '처리완료일');
  need(!!t.method.trim(), '처리방법');
  need(!!t.result.trim(), '처리결과');
  need(t.hours > 0, '처리 공수');
  if (gate) {
    need(!!t.hw.trim(), 'H/W');                                     // 장비가 없는 건은 ‘해당 없음’을 고른다
    if (t.type === PREVENT_TYPE) need(!!t.prevent.trim(), '재발방지'); // ‘오류’ 유형만
    need(!!t.checker.trim(), '확인자');
  }
  return out;
}

const NEXT: Record<Status, Status[]> = {
  received: ['assigned', 'waiting', 'held'],
  assigned: ['working', 'waiting', 'held'],
  working: ['done', 'waiting', 'held'],
  waiting: ['held'],
  held: [],
  done: ['working'],
};
/** 지금 상태에서 갈 수 있는 상태. 보류는 풀어야만 다른 곳으로 간다. */
export const nextOf = (t: Ticket): Status[] => (t.status === 'held' ? [t.holdPrev === 'held' ? 'received' : t.holdPrev] : t.status === 'waiting' ? [t.prev, ...NEXT.waiting] : NEXT[t.status]);

export type Moved = { ok: true; t: Ticket } | { ok: false; why: string; missing: string[] };

/** 상태를 옮긴다. 미입력 항목이 있거나 순서를 건너뛰면 옮기지 않고 이유를 돌려준다. */
export function move(t: Ticket, to: Status, on: string, note = ''): Moved {
  const no = (why: string, miss: string[] = []): Moved => ({ ok: false, why, missing: miss });
  if (!isYmd(on)) return no('날짜가 올바르지 않습니다.');
  if (isYmd(t.date) && on < t.date) return no('접수일보다 앞선 날짜로는 변경할 수 없습니다.');
  if (!nextOf(t).includes(to)) return no(`‘${STATUS_LABEL[t.status]}’에서 ‘${STATUS_LABEL[to]}’ 단계로 바로 변경할 수 없습니다.`);
  const log = (text: string): Log[] => [...t.logs, { at: on, text }];
  const label = `상태: ${STATUS_LABEL[t.status]} → ${STATUS_LABEL[to]}`;
  const why = note ? ` (${note})` : '';

  // 보류 걸기 — 어느 단계에서든(끝난 건 빼고). 돌아갈 곳을 적어 둔다. 고객 대기 중이었다면 대기 구간은 열린 채로 둔다(겹친 날은 한 번만 뺀다).
  if (to === 'held') {
    return { ok: true, t: { ...t, status: 'held', holdPrev: t.status, holds: [...t.holds, { from: on, to: '', note }], logs: log(label + why) } };
  }
  // 보류 풀기 — 걸기 전 상태로 돌아간다
  if (t.status === 'held') {
    const open = t.holds.findIndex((w) => !w.to);
    if (open >= 0 && on < t.holds[open].from) return no('보류를 건 날보다 앞선 날짜로는 풀 수 없습니다.');
    const holds = t.holds.map((w, i) => (i === open ? { ...w, to: on } : w));
    return { ok: true, t: { ...t, status: to, holds, logs: log(label + why) } };
  }
  if (to === 'waiting') {
    return { ok: true, t: { ...t, status: 'waiting', prev: t.status, waits: [...t.waits, { from: on, to: '', note }], logs: log(label + why) } };
  }
  if (t.status === 'waiting') {
    const open = t.waits.findIndex((w) => !w.to);
    if (open >= 0 && on < t.waits[open].from) return no('대기를 건 날보다 앞선 날짜로는 되돌릴 수 없습니다.');
    const waits = t.waits.map((w, i) => (i === open ? { ...w, to: on } : w));
    return { ok: true, t: { ...t, status: to, waits, logs: log(label) } };
  }
  if (t.status === 'done') {
    return { ok: true, t: { ...t, status: 'working', doneDate: '', ledgerFixed: false, logs: log(label + (note ? why : ' (다시 열기)') + (t.ledgerFixed ? ' — 기존 대장의 값을 놓고 다시 계산합니다' : '')) } };
  }
  let n: Ticket = { ...t, status: to };
  if (to === 'working' && !isYmd(n.startDate)) n.startDate = on;
  if (to === 'done') {
    if (isYmd(n.startDate) && on < n.startDate) return no('처리시작일보다 앞선 날짜로는 끝낼 수 없습니다.');
    n.doneDate = on;
  }
  const miss = missing(n, to);
  if (miss.length) return no(`필수 항목을 입력해야 ‘${STATUS_LABEL[to]}’ 단계로 변경할 수 있습니다.`, miss);
  n = { ...n, logs: log(label) };
  return { ok: true, t: n };
}

// ── 집계 ────────────────────────────────────────────────────────

/** 그 주의 월요일 */
export function weekStart(d: string): string {
  const w = parseYmd(d).getDay();
  return addDays(d, w === 0 ? -6 : 1 - w);
}

export const count = <T,>(list: T[], key: (x: T) => string): [string, number][] => {
  const m = new Map<string, number>();
  for (const x of list) { const k = key(x) || '(미지정)'; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
};

export type Summary = {
  open: Ticket[];
  late: Ticket[];
  soon: Ticket[];
  paused: Ticket[];                     // 고객 대기 중인 건(기한이 멈춘 건 — 보류는 held 에 따로)
  held: Ticket[];                       // 보류
  noKind: Ticket[];                     // ‘구분’이 빈 건
  incomplete: Ticket[];                 // 단계에 필요한 칸이 빈 건
  unchecked: Ticket[];                  // 끝났는데 고객확인이 ‘미확인’인 건
};

export function summarize(data: Data, asOf: string): Summary {
  const { tickets, settings: s } = data;
  const open = tickets.filter((t) => t.status !== 'done');
  const marks = open.map((t) => urgency(t, s, asOf));   // 건마다 한 번만 센다(건수가 많아도 느려지지 않게)
  const u = (x: Urgency) => open.filter((_, i) => marks[i] === x);
  return {
    open, late: u('late'), soon: u('soon'), paused: open.filter((t) => t.status === 'waiting'),
    held: open.filter((t) => t.status === 'held'),
    noKind: tickets.filter((t) => !t.kind.trim()),
    incomplete: tickets.filter((t) => missing(t).length > 0),
    unchecked: tickets.filter((t) => t.status === 'done' && ledgerVals(t, s).ok === CHECK.no),
  };
}

/** 먼저 볼 순서 — 넘긴 건, 임박한 건, 나머지, 멈춘 건. 같은 묶음 안에서는 남은 날이 적은 순. */
export function byUrgency(list: Ticket[], s: Settings, asOf: string): Ticket[] {
  const rank: Record<Urgency, number> = { late: 0, soon: 1, ok: 2, paused: 3, done: 4 };
  // 건마다 한 번만 계산해 두고 줄을 세운다(견줄 때마다 날을 다시 세면 건수가 많을 때 느리다)
  return list
    .map((t) => ({ t, r: rank[urgency(t, s, asOf)], left: slaOf(t, s, asOf).left }))
    .sort((a, b) => a.r - b.r || a.left - b.left || a.t.date.localeCompare(b.t.date))
    .map((x) => x.t);
}
