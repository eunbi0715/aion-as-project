// 예시 자료 — 고객사 · 사람 · 장비 · 요청 글 모두 지어낸 것이다. 실제 대장의 내용은 한 줄도 넣지 않는다.
// 구분(시스템 종류) · 요청 경로 · 처리담당부서의 이름만 요청자가 알려 준 대장의 값을 따른다.
import { addDays } from '../lib/io';
import { DEFAULT_CONTRACT_TYPES, DATA_V, DEFAULT_CHANNELS, DEFAULT_DEPTS, DEFAULT_KINDS, DEFAULT_KPI, DEFAULT_METHODS, HW_NONE, blankTicket, isCounted, move, nextNo, slaFor, splitEquip, type Contract, type Data, type Master, type Named, type Settings, type Status, type Ticket } from '../domain/as';
import { LEDGER_HEADERS } from '../domain/ledger';
import { DEFAULT_FAMILIES, withCodes } from '../domain/items';
import { DEFAULT_EXPIRE_SOON, addContract, addMonths } from '../domain/contract';
import { fillJudges } from '../domain/judge';

export const defaultSettings = (): Settings => ({
  priorities: [{ name: '긴급', sla: 1 }, { name: '일반', sla: 3 }],
  bizDays: true,
  holidays: ['2026-12-25', '2027-01-01'],
  soon: 1,
  headers: [...LEDGER_HEADERS],
  asOf: '',
  ledgerHolidays: false,
  ledgerExtra: false,
  kpi: { ...DEFAULT_KPI },
  archives: [],
  pruned: [],
  expireSoon: DEFAULT_EXPIRE_SOON,
});

const C = ['한빛정밀', '대성로지스', '미래내과의원', '청담에듀학원', '그랜드오션호텔'];
const DEPT_ALIASES: Record<string, string[]> = { 기술지원팀: ['기술지원', '기술팀'], SI개발팀: ['SI개발'], SO개발팀: ['SO개발'] };
/** 처리담당부서의 처음 값 */
export const defaultDepts = (): Named[] => DEFAULT_DEPTS.map((name, i) => ({ id: 'd' + (i + 1), name, aliases: DEPT_ALIASES[name] ?? [] }));

export const sampleMaster = (): Master => ({
  customers: [
    { id: 'c1', name: C[0], aliases: ['한빛', '한빛정밀(주)'], bizNo: '000-00-00001', sales: '한예린', contactDept: '총무팀', contactTitle: '과장', dealName: '김담당', dealDept: '구매팀', dealTitle: '차장', dealPhone: '010-0000-0000', dealEmail: 'contact@example.com', sites: [{ id: 's1a', name: '본관', address: '가상시 1로 1' }] },
    { id: 'c2', name: C[1], aliases: ['대성로지스 물류센터'], sales: '한예린', contactDept: '운영지원팀', contactTitle: '대리', sites: [{ id: 's2a', name: '1센터', address: '가상시 물류로 10' }, { id: 's2b', name: '2센터', address: '가상시 물류로 20' }] },
    { id: 'c3', name: C[2], aliases: [] },
    { id: 'c4', name: C[3], aliases: ['청담에듀'] },
    { id: 'c5', name: C[4], aliases: [] },
  ],
  equips: [
    { id: 'e1', customer: C[0], kind: 'hw', name: '좌석 예약 키오스크 K-200', location: '본관 1층', detail: '로비', aliases: ['K200', '좌석예약키오스크'], item: '' },
    { id: 'e2', customer: C[0], kind: 'hw', name: '회의실 예약 패널 R-10', location: '본관 3층', detail: '대회의실 앞', aliases: [], item: '' },
    { id: 'e3', customer: C[0], kind: 'sw', name: '좌석예약 관리자 웹', location: '', detail: '', aliases: [], item: '' },
    { id: 'e3b', customer: C[0], kind: 'sw', name: '좌석예약 알림 앱 2.1', location: '', detail: '', aliases: [], item: '' },   // S/W 는 이름과 버전을 함께 적은 값으로 올려 둔다(4차)
    { id: 'e4', customer: C[1], kind: 'hw', name: 'ESL 게이트웨이 G-30', location: '1센터', detail: '사무동 2층', aliases: [], item: '', site: 's2a' },
    { id: 'e5', customer: C[1], kind: 'hw', name: '방문자 등록 키오스크 V-7', location: '1센터', detail: '정문 안내실', aliases: ['방문자키오스크'], item: '', site: 's2a' },
    { id: 'e6', customer: C[1], kind: 'sw', name: '방문자예약 관리자 웹', location: '', detail: '', aliases: [], item: '' },
    { id: 'e7', customer: C[2], kind: 'hw', name: '방문자 등록 키오스크 V-5', location: '1층', detail: '안내 데스크 옆', aliases: ['키오스크'], item: '' },
    { id: 'e8', customer: C[2], kind: 'sw', name: '회의실예약 관리자 웹', location: '', detail: '', aliases: [], item: '' },
    { id: 'e9', customer: C[3], kind: 'hw', name: '회의실 예약 패널 R-8', location: '2관', detail: '201호 앞', aliases: [], item: '' },
    { id: 'e14', customer: C[3], kind: 'hw', name: '좌석예약키오스크 K200', location: '2관', detail: '1층 로비', aliases: [], item: '' },   // 같은 품목(K-200)을 다르게 적은 예
    { id: 'e10', customer: C[3], kind: 'sw', name: '팀즈 포탈 앱', location: '', detail: '', aliases: [], item: '' },
    { id: 'e11', customer: C[4], kind: 'hw', name: 'ESL 전자 명패 E-12', location: '3층', detail: '사무실 좌석', aliases: [], item: '' },
    { id: 'e12', customer: C[4], kind: 'hw', name: '좌석 예약 키오스크 K-4', location: '2층', detail: '라운지 입구', aliases: [], item: '' },
    { id: 'e13', customer: C[4], kind: 'sw', name: '스마트오피스 관리자 웹', location: '', detail: '', aliases: [], item: '' },
  ],
  depts: defaultDepts(),
  people: [
    { id: 'p1', name: '김지훈', dept: '기술지원팀' },
    { id: 'p2', name: '이수진', dept: '기술지원팀' },
    { id: 'p3', name: '박준호', dept: '기술지원팀' },
    { id: 'p4', name: '최민석', dept: 'SO개발팀' },
    { id: 'p5', name: '정우현', dept: 'SI개발팀' },
    { id: 'p6', name: '한예린', dept: 'SO사업팀' },
  ],
  channels: [...DEFAULT_CHANNELS],
  kinds: [...DEFAULT_KINDS],
  methods: [...DEFAULT_METHODS],
  items: [], families: DEFAULT_FAMILIES.map((f) => ({ ...f })), seq: {}, mapReview: [], contracts: [], contractTypes: [...DEFAULT_CONTRACT_TYPES], custReqs: [],   // 품목 · 코드는 sampleData 끝에서 assignCodes 로, 계약은 sampleContracts 로
});

/** 셀 수 있는 날(영업일)로 n 일 옮긴 날짜. n 이 음수면 앞으로 간다. */
export function shiftDays(d: string, n: number, s: Pick<Settings, 'bizDays' | 'holidays'>): string {
  let out = d;
  for (let left = Math.abs(n), i = 0; left > 0 && i < 4000; i++) {
    out = addDays(out, n < 0 ? -1 : 1);
    if (isCounted(out, s)) left--;
  }
  return out;
}

type Step = [Status, number, string?];   // 상태, 접수일에서 며칠 뒤(영업일), 메모
type Spec = {
  ago: number; c: number; hw?: string; sw?: string; req: string; text: string; ch: string; type: string; pri: string; kind: string;
  dept?: string; co?: string[]; who?: string; recv: string; steps: Step[];
  method?: string; result?: string; hours?: number; fault?: string; prevent?: string; checker?: string;
};

const SPECS: Spec[] = [
  { ago: 28, c: 0, hw: '좌석 예약 키오스크 K-200', req: '총무팀 오 과장', text: '로비 좌석 예약 키오스크가 사원증을 읽지 못해 자리를 예약하지 못하고 있습니다.', ch: '전화', type: '오류', pri: '긴급', kind: '좌석예약시스템', dept: '기술지원팀', who: '이수진', recv: '김지훈', steps: [['assigned', 0], ['working', 0], ['done', 1]], method: '방문', result: '카드 인식부 교체 뒤 정상 인식 확인', hours: 3, prevent: '분기 점검 때 인식부 청소 항목 추가', checker: '박준호' },
  { ago: 27, c: 1, sw: '방문자예약 관리자 웹', req: '총무팀 담당자', text: '방문 예약 내역을 엑셀로 내려받는 방법을 알려 주세요.', ch: '메일', type: '문의', pri: '일반', kind: '방문자예약시스템', dept: '기술지원팀', who: '박준호', recv: '김지훈', steps: [['assigned', 0], ['working', 1], ['done', 1]], method: '유선', result: '내려받기 메뉴 위치 안내', hours: 0.5, checker: '김지훈' },
  { ago: 25, c: 2, hw: '방문자 등록 키오스크 V-5', req: '원무과 한 주임', text: '방문자 등록 키오스크 화면이 등록 단계에서 멈춥니다. 다시 켜면 잠깐 됩니다.', ch: '문자', type: '오류', pri: '긴급', kind: '방문자예약시스템', dept: '기술지원팀', co: ['SO개발팀'], who: '이수진', recv: '김지훈', steps: [['assigned', 0], ['working', 1], ['done', 4]], method: '원격', result: '화면 프로그램 새 판 설치 뒤 멈춤 없음 확인', hours: 6, prevent: '새 판 배포 전 키오스크 시험 추가', checker: '최민석' },
  { ago: 24, c: 3, sw: '팀즈 포탈 앱', req: '교무실 담당자', text: '새 학기 조직 개편에 맞춰 포탈의 부서 이름을 바꿔 주세요.', ch: '메일', type: '요청', pri: '일반', kind: '팀즈포탈', dept: 'SO개발팀', who: '최민석', recv: '김지훈', steps: [['assigned', 1], ['working', 1], ['waiting', 2, '바꿀 부서 이름 목록 회신 대기'], ['working', 5], ['done', 6]], method: '원격', result: '부서 이름 12개 변경', hours: 2, fault: '부서 이름 목록 회신이 3일 늦음', checker: '김지훈' },
  { ago: 22, c: 4, hw: '좌석 예약 키오스크 K-4', req: '시설 담당 윤 대리', text: '라운지 입구 좌석 예약 키오스크의 터치가 가끔 먹지 않습니다.', ch: '전화', type: '오류', pri: '일반', kind: '좌석예약시스템', dept: 'SI개발팀', who: '정우현', recv: '이수진', steps: [['assigned', 0], ['working', 1], ['done', 2]], method: '방문', result: '터치 감도 다시 맞춤', hours: 4, prevent: '정기 점검 항목에 터치 감도 확인 추가', checker: '이수진' },
  { ago: 20, c: 0, sw: '좌석예약 관리자 웹', req: '총무팀 담당자', text: '퇴사자의 좌석 예약 권한을 한꺼번에 지우는 기능이 있는지 문의드립니다.', ch: '기타', type: '문의', pri: '일반', kind: '좌석예약시스템', dept: '기술지원팀', who: '박준호', recv: '김지훈', steps: [['assigned', 0], ['working', 0], ['done', 2]], method: '유선', result: '일괄 삭제 메뉴 안내, 사용 설명 파일 전달', hours: 1, checker: '김지훈' },
  // 부품을 기다리느라 오래 걸린 건 — 대장의 지연여부가 「일부지연」으로 나오는 예
  { ago: 19, c: 1, hw: '방문자 등록 키오스크 V-7', req: '안내실 파트장', text: '방문증이 한 줄씩 밀려서 인쇄됩니다.', ch: '전화', type: '오류', pri: '일반', kind: '방문자예약시스템', dept: '기술지원팀', who: '이수진', recv: '김지훈', steps: [['assigned', 1], ['working', 2], ['done', 11]], method: '방문', result: '인쇄부 부품 입고 뒤 교체, 용지 감지 값 다시 맞춤', hours: 3, prevent: '용지 교체 뒤 자동 맞춤 실행 안내문 부착', checker: '박준호' },
  { ago: 17, c: 4, sw: '스마트오피스 관리자 웹', req: '운영팀 매니저', text: '야간 이용 현황 보고서에 좌석 수가 하나 적게 나옵니다.', ch: '메일', type: '오류', pri: '긴급', kind: '스마트오피스', dept: 'SO개발팀', co: ['기술지원팀'], who: '최민석', recv: '김지훈', steps: [['assigned', 0], ['working', 0], ['done', 2]], method: '원격', result: '점검 중인 좌석을 빼던 계산 수정', hours: 5, prevent: '보고서 대조 시험 추가', checker: '이수진' },
  { ago: 15, c: 2, sw: '회의실예약 관리자 웹', req: '원무과 한 주임', text: '회의실 예약 알림 문자에 들어가는 안내 문구를 바꿔 주세요.', ch: '메일', type: '개선', pri: '일반', kind: '회의실예약시스템', dept: '기술지원팀', who: '박준호', recv: '김지훈', steps: [['assigned', 0], ['working', 1], ['done', 4]], method: '원격', result: '안내 문구 변경, 시험 발송 확인', hours: 1, checker: '김지훈' },
  { ago: 13, c: 3, hw: '회의실 예약 패널 R-8', req: '행정실 담당자', text: '201호 앞 회의실 예약 패널의 터치가 화면 왼쪽에서만 어긋납니다.', ch: '문자', type: '오류', pri: '일반', kind: '회의실예약시스템', dept: '기술지원팀', who: '이수진', recv: '이수진', steps: [['assigned', 0], ['working', 1], ['done', 3]], method: '방문', result: '터치 위치 다시 맞춤', hours: 2, prevent: '설치 후 터치 보정 절차 문서화', checker: '박준호' },
  { ago: 11, c: 0, hw: '회의실 예약 패널 R-10, 좌석 예약 키오스크 K-200', req: '전산 담당 차 과장', text: '대회의실 예약 패널과 로비 좌석 예약 키오스크에 저장 공간 경고가 떴습니다. 점검 부탁드립니다.', ch: '현장접수', type: '요청', pri: '일반', kind: '회의실예약시스템', dept: 'SI개발팀', who: '정우현', recv: '김지훈', steps: [['assigned', 0], ['working', 0], ['waiting', 1, '옛 기록 삭제 승인 대기'], ['working', 3], ['done', 4]], method: '원격', result: '보관 기한이 지난 기록 정리', hours: 2, fault: '삭제 승인 회신이 2일 걸림', checker: '김지훈' },
  { ago: 9, c: 1, hw: 'ESL 게이트웨이 G-30', req: '시설 담당자', text: 'ESL 게이트웨이 두 대가 연결이 자주 끊깁니다.', ch: '전화', type: '오류', pri: '일반', kind: 'ESL시스템', dept: '기술지원팀', who: '박준호', recv: '김지훈', steps: [['assigned', 0], ['working', 1], ['done', 2]], method: '방문', result: '게이트웨이 전원 어댑터 교체', hours: 1.5, prevent: '전원 어댑터 정격 표준화', checker: '이수진' },
  // 6차부터 확인자 없이는 완료로 옮기지 않는다(필수 게이트)
  { ago: 8, c: 4, hw: 'ESL 전자 명패 E-12', req: '운영팀 매니저', text: '전자 명패 사용법 교육을 새 직원 대상으로 해 주실 수 있나요?', ch: '메일', type: '문의', pri: '일반', kind: 'ESL시스템', dept: 'SO사업팀', who: '한예린', recv: '김지훈', steps: [['assigned', 1], ['working', 2], ['done', 3]], method: '유선', result: '교육 일정과 비용 안내', hours: 0.5, checker: '김지훈' },
  { ago: 7, c: 2, hw: '방문자 등록 키오스크 V-5', req: '원무과 한 주임', text: '키오스크에서 방문증이 흐리게 나옵니다.', ch: '문자', type: '오류', pri: '일반', kind: '방문자예약시스템', dept: '기술지원팀', who: '이수진', recv: '김지훈', steps: [['assigned', 0], ['working', 1], ['done', 6]], method: '방문', result: '인쇄 헤드 교체', hours: 2, prevent: '소모품 교체 주기 안내', checker: '박준호' },
  // 여기부터 진행 중
  { ago: 5, c: 0, sw: '좌석예약 관리자 웹, 좌석예약 알림 앱 2.1', req: '총무팀 담당자', text: '층별 좌석 이용률을 월별로 뽑는 보고서를 추가해 주세요.', ch: '메일', type: '개선', pri: '일반', kind: '좌석예약시스템', dept: 'SO개발팀', co: ['기술지원팀'], who: '최민석', recv: '김지훈', steps: [['assigned', 1], ['working', 2]] },
  { ago: 4, c: 3, sw: '팀즈 포탈 앱', req: '교무실 담당자', text: '포탈 알림이 일부 부서에만 가지 않습니다.', ch: '전화', type: '오류', pri: '일반', kind: '팀즈포탈', dept: 'SO개발팀', who: '최민석', recv: '김지훈', steps: [['assigned', 0], ['working', 0], ['waiting', 1, '알림을 받지 못한 부서 확인 요청']] },
  { ago: 3, c: 1, sw: '방문자예약 관리자 웹', req: '총무팀 담당자', text: '방문 예약 화면이 오후에만 느려집니다.', ch: '기타', type: '오류', pri: '긴급', kind: '방문자예약시스템', dept: 'SI개발팀', co: ['SO개발팀'], who: '정우현', recv: '김지훈', steps: [['assigned', 0], ['working', 1]] },
  { ago: 2, c: 4, hw: '좌석 예약 키오스크 K-4', req: '시설 담당 윤 대리', text: '키오스크의 사원증 인식이 저녁에 잘 되지 않습니다.', ch: '전화', type: '오류', pri: '일반', kind: '좌석예약시스템', dept: '기술지원팀', who: '이수진', recv: '이수진', steps: [['assigned', 0], ['working', 1], ['held', 1, '교체 부품 견적 승인을 기다림']] },
  { ago: 1, c: 2, hw: '방문자 등록 키오스크 V-5', req: '원무과 한 주임', text: '키오스크가 켜지지 않습니다. 방문 등록이 밀리고 있습니다.', ch: '전화', type: '오류', pri: '긴급', kind: '방문자예약시스템', dept: '기술지원팀', who: '박준호', recv: '김지훈', steps: [['assigned', 0], ['working', 0]] },
  { ago: 1, c: 0, hw: '좌석 예약 키오스크 K-200', req: '총무팀 오 과장', text: '후문에도 같은 키오스크를 한 대 더 달 수 있는지 견적 부탁드립니다.', ch: '메일', type: '문의', pri: '일반', kind: '좌석예약시스템', dept: 'SO사업팀', who: '한예린', recv: '김지훈', steps: [['assigned', 0]] },
  { ago: 0, c: 3, hw: '회의실 예약 패널 R-8', req: '행정실 담당자', text: '회의실 예약 패널 전원이 회의 중에 꺼졌다 켜집니다.', ch: '문자', type: '오류', pri: '긴급', kind: '회의실예약시스템', recv: '김지훈', steps: [] },
];

export function sampleData(base: string): Data {
  const settings = defaultSettings();
  const master = sampleMaster();
  const tickets: Ticket[] = [];
  SPECS.forEach((sp, i) => {
    const date = shiftDays(base, -sp.ago, settings);
    const eq = master.equips.find((e) => e.customer === C[sp.c] && e.name === splitEquip(sp.hw ?? '')[0]);   // 장비가 여러 대면 첫 장비의 위치
    let t: Ticket = {
      ...blankTicket(date), id: 's' + (i + 1), no: nextNo(tickets, date), customer: C[sp.c], requester: sp.req, content: sp.text,
      location: eq?.location ?? '', detail: eq?.detail ?? '', channel: sp.ch, kind: sp.kind, hw: sp.hw ?? (sp.steps.some((x) => x[0] === 'done') ? HW_NONE : ''), sw: sp.sw ?? '', type: sp.type, priority: sp.pri,
      sla: slaFor(settings, sp.pri), dept: sp.dept ?? '', coDepts: sp.co ?? [], assignee: sp.who ?? '', receiver: sp.recv, transferer: sp.recv,
      method: sp.method ?? '', result: sp.result ?? '', hours: sp.hours ?? 0, fault: !!sp.fault, faultNote: sp.fault ?? '', prevent: sp.prevent ?? '', checker: sp.checker ?? '',
      logs: [{ at: date, text: '접수' }],
    };
    for (const [to, off, note] of sp.steps) {
      const r = move(t, to, shiftDays(date, off, settings), note);
      if (!r.ok) throw new Error(`예시 ${i + 1}: ${r.why} ${r.missing.join(',')}`);
      t = r.t;
    }
    tickets.push(t);
  });
  // 옛 대장에서 가져온 건처럼 필수 칸이 빈 두 건(빈 칸 표시와, 대장에 적혀 있던 값을 그대로 두는 모습을 보여 주려고 넣는다)
  const old1 = shiftDays(base, -16, settings);
  tickets.push({ ...blankTicket(old1), id: 's90', no: nextNo(tickets, old1), customer: C[1], requester: '', content: '안내실 키오스크 용지 걸림 문의', channel: '전화', kind: '방문자예약시스템', hw: '방문자 등록 키오스크 V-7', location: '1센터', detail: '정문 안내실', type: '문의', priority: '일반', sla: 3, dept: '기술지원팀', assignee: '이수진', receiver: '김지훈', transferer: '', status: 'done', startDate: old1, doneDate: shiftDays(old1, 1, settings), method: '유선', result: '용지 넣는 방법 안내', hours: 0.5, ledgerFixed: true, daysFixed: 2, delayFixed: '지연없음', customerOk: '확인', fit: '적합', logs: [{ at: old1, text: '옛 대장에서 가져옴' }] });
  const old2 = shiftDays(base, -12, settings);
  tickets.push({ ...blankTicket(old2), id: 's91', no: nextNo(tickets, old2), customer: C[4], requester: '운영팀 매니저', content: '전자 명패 화면이 가끔 바뀌지 않음', channel: '메일', kind: 'ESL시스템', hw: 'ESL 전자 명패 E-12', location: '3층', detail: '사무실 좌석', type: '', priority: '일반', sla: 3, dept: '기술지원팀', assignee: '박준호', receiver: '', transferer: '', status: 'done', startDate: old2, doneDate: shiftDays(old2, 2, settings), method: '방문', result: '명패 다시 연결', hours: 1, ledgerFixed: true, daysFixed: 3, delayFixed: '지연없음', customerOk: '확인', fit: '적합', logs: [{ at: old2, text: '옛 대장에서 가져옴' }] });
  tickets.sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));
  return fillJudges(sampleContracts(withCodes({ v: DATA_V, tickets, master, settings }), base), base);   // 7판: 판정은 계약을 넣은 뒤 채운다
}

/** 빈 대장 — 요청 · 고객사 · 장비 · 사람은 비우고, 대장에서 쓰는 고르는 값(구분 · 요청 경로 · 부서 · 처리방법)은 넣어 둔다 */
export const emptyData = (): Data => ({
  v: DATA_V,
  tickets: [],
  master: { customers: [], equips: [], depts: defaultDepts(), people: [], channels: [...DEFAULT_CHANNELS], kinds: [...DEFAULT_KINDS], methods: [...DEFAULT_METHODS], items: [], families: DEFAULT_FAMILIES.map((f) => ({ ...f })), seq: {}, mapReview: [], contracts: [], contractTypes: [...DEFAULT_CONTRACT_TYPES], custReqs: [] },
  settings: defaultSettings(),
});

/**
 * 예시 계약 — 다섯 고객사가 계약 상태 네 가지를 모두 보이게(기준일 base 기준).
 * 한빛정밀 유지보수 중(+ 끝난 무상 하자보수) · 대성로지스 만료 임박(H/W · G-30 만 대상) · 미래내과의원 만료 · 청담에듀학원 계약 없음
 * · 그랜드오션호텔 유지보수 중(S/W 무상 하자보수 + 키오스크 설치일로 계산한 하자보수(자동))
 */
export function sampleContracts(d: Data, base: string): Data {
  const kiosk = d.master.equips.find((e) => e.id === 'e12');
  let out: Data = {
    ...d,
    master: {
      ...d.master,
      equips: d.master.equips.map((e) => (e.id === 'e12' ? { ...e, installed: addDays(base, -100), serial: 'K4-0001' } : e)),
      items: d.master.items.map((it) => (it.code === kiosk?.item ? { ...it, warranty: 12, maker: '가상전자' } : it)),
    },
  };
  const add = (customer: string, type: string, start: string, end: string, p: Partial<Contract> = {}) => {
    const r = addContract(out, { customer, type, start, end, scope: ['hw', 'sw'], equips: [], methods: ['방문', '원격', '유선', '메일회신'], visits: '', consumables: false, autoRenew: false, file: '', ...p }, 'k' + (out.master.contracts.length + 1));
    if (r.ok) out = r.data;
  };
  const [free, paid] = DEFAULT_CONTRACT_TYPES;
  add('c1', free, addDays(base, -565), addDays(base, -201), { visits: '설치 후 1년 무상' });
  add('c1', paid, addDays(base, -200), addDays(base, 165), { visits: '분기 1회 정기 점검', autoRenew: true, file: '한빛정밀_유지보수계약.pdf' });
  add('c2', paid, addDays(addMonths(base, -12), 21), addDays(base, 20), { scope: ['hw'], equips: ['e4'], methods: ['방문', '원격'], visits: '월 1회 원격 점검', consumables: true });
  add('c3', paid, addDays(base, -425), addDays(base, -60), { methods: ['원격', '유선'] });
  add('c5', free, addDays(base, -100), addDays(addMonths(addDays(base, -100), 12), -1), { scope: ['sw'], visits: '설치 후 1년 무상' });
  return out;
}
