// 주간 리포트 — 수치는 앱이 계산하고 글도 규칙으로 만든다. AI 에게는 ‘읽기 좋게 다듬기’만 맡기고, 돌아온 글에 없는 수가 끼었는지 확인한다.
// 지연여부 · 소요일은 대장에 나가는 값(엑셀 대장 방식)을 쓰고, 목표 기한을 넘겼는지는 앱 안의 값이라고 따로 적는다.
import { addDays } from '../lib/io';
import { has, numbersIn, type Check } from '../lib/harness';
import { LEDGER_DELAY, STATUS_LABEL, count, ledgerVals, missing, slaOf, type Data, type Ticket } from './as';
import { kpiLines, kpiOf, quarterLabel, quarterOf, type Kpi } from './kpi';

export type Week = {
  from: string; to: string;
  received: Ticket[];       // 이 주에 접수한 건
  done: Ticket[];           // 이 주에 끝낸 건
  carried: Ticket[];        // 주말 기준으로 끝나지 않은 건
  ok: number; partial: number; full: number; unknown: number;   // 끝낸 건의 지연여부(대장 값). unknown = 소요일을 셀 수 없는 건
  rate: number | null;      // 끝낸 건 가운데 ‘지연없음’의 비율(%)
  avgDays: number | null;   // 끝낸 건의 평균 소요일(대장 방식 — 처리시작일~처리완료일, 주말 제외)
  overTarget: Ticket[];     // 끝낸 건 가운데 앱의 목표 기한을 넘긴 건(고객 대기 · 보류 기간은 뺀다)
  hours: number;            // 끝낸 건의 공수 합계
  waiting: Ticket[];        // 주말 기준 고객 대기
  held: Ticket[];           // 주말 기준 보류
  overdue: Ticket[];        // 주말 기준 목표 기한을 넘긴 진행 건
  fault: Ticket[];          // 끝낸 건 가운데 고객사 귀책
  incomplete: Ticket[];     // 단계에 필요한 칸이 빈 건
  byType: [string, number][];
  byKind: [string, number][];
  byDept: [string, number][];
  byCustomer: [string, number][];
  byReceiver: [string, number][];
  topShare: number | null;  // 접수가 가장 많은 한 사람의 비율(%)
  quarter: string;          // KPI 를 낸 분기
  kpi: Kpi[];               // 그 분기의 KPI 여섯 가지
};

const r1 = (n: number) => Math.round(n * 10) / 10;

export function weekOf(data: Data, from: string, asOf: string): Week {
  const to = addDays(from, 6);
  const at = to < asOf ? to : asOf;                       // 지난 주는 주말, 이번 주는 기준일로 본다
  const s = data.settings;
  const inWeek = (d: string) => d >= from && d <= to;
  const received = data.tickets.filter((t) => inWeek(t.date));
  const done = data.tickets.filter((t) => t.status === 'done' && inWeek(t.doneDate));
  const carried = data.tickets.filter((t) => t.date <= at && (t.status !== 'done' || t.doneDate > at));
  const vals = done.map((t) => ledgerVals(t, s));
  const lv = (x: string) => vals.filter((v) => v.delay === x).length;
  const ok = lv(LEDGER_DELAY.ok), partial = lv(LEDGER_DELAY.partial), full = lv(LEDGER_DELAY.full);
  const timed = vals.filter((v) => v.days != null);
  const byReceiver = count(received, (t) => t.receiver);
  const quarter = quarterOf(at);
  return {
    from, to, received, done, carried, ok, partial, full, unknown: done.length - ok - partial - full,
    rate: done.length ? r1((ok / done.length) * 100) : null,
    avgDays: timed.length ? r1(timed.reduce((n, v) => n + (v.days ?? 0), 0) / timed.length) : null,
    overTarget: done.filter((t) => slaOf(t, s, at).over > 0),
    hours: r1(done.reduce((n, t) => n + t.hours, 0)),
    waiting: carried.filter((t) => t.status === 'waiting'),
    held: carried.filter((t) => t.status === 'held'),
    overdue: carried.filter((t) => slaOf({ ...t, status: t.status === 'done' ? 'working' : t.status, doneDate: '' }, s, at).over > 0),
    fault: done.filter((t) => t.fault),
    incomplete: [...received, ...done.filter((t) => !inWeek(t.date))].filter((t) => missing(t).length > 0),
    byType: count(received, (t) => t.type),
    byKind: count(received, (t) => t.kind),
    byDept: count(received, (t) => t.dept || '(배정 전)'),
    byCustomer: count(received, (t) => t.customer),
    byReceiver,
    topShare: received.length ? r1((byReceiver[0][1] / received.length) * 100) : null,
    quarter, kpi: kpiOf(data, quarter),
  };
}

const pairs = (list: [string, number][], unit = '건') => (list.length ? list.map(([k, n]) => `${k} ${n}${unit}`).join(', ') : '없음');
const pct = (n: number | null) => (n == null ? '해당 없음' : `${n}%`);

/** 규칙으로 만든 주간 리포트 글(AI 없이도 그대로 쓸 수 있다) */
export function weeklyText(w: Week, data: Data, asOf: string): string {
  const s = data.settings;
  const at = w.to < asOf ? w.to : asOf;
  const line = (t: Ticket) => { const r = slaOf(t, s, at); return `- ${t.no} | ${t.customer} | ${t.type || '-'} | ${STATUS_LABEL[t.status]} | 목표 ${r.sla}일 가운데 ${r.net}일 씀${r.over ? ` (${r.over}일 넘김)` : ''} | ${t.dept || '배정 전'}`; };
  return [
    `AS 주간 리포트 (${w.from} ~ ${w.to})`,
    '',
    '1. 요약',
    `- 접수 ${w.received.length}건, 처리완료 ${w.done.length}건, 주말 기준 진행 중 ${w.carried.length}건`,
    `- 끝낸 건의 지연여부(대장 기준): 지연없음 ${w.ok}건, 일부지연 ${w.partial}건, 완전지연 ${w.full}건${w.unknown ? `, 소요일을 셀 수 없는 건 ${w.unknown}건` : ''} — 지연없음 비율 ${pct(w.rate)}`,
    `- 평균 처리 소요일 ${w.avgDays == null ? '해당 없음' : w.avgDays + '일'} (처리시작일부터 처리완료일까지, 주말 제외), 처리 공수 합계 ${w.hours}시간`,
    `- 목표 기한을 넘겨 끝낸 건 ${w.overTarget.length}건 (앱 안의 목표 기한 기준, 고객 대기 · 보류 기간 제외)`,
    '',
    '2. 접수 내역',
    `- 요청유형: ${pairs(w.byType)}`,
    `- 구분: ${pairs(w.byKind)}`,
    `- 처리담당부서: ${pairs(w.byDept)}`,
    `- 고객사: ${pairs(w.byCustomer)}`,
    `- 접수자: ${pairs(w.byReceiver)}${w.topShare != null ? ` (가장 많은 한 사람의 비율 ${w.topShare}%)` : ''}`,
    '',
    `3. 목표 기한을 넘긴 진행 건 ${w.overdue.length}건`,
    ...(w.overdue.length ? w.overdue.map(line) : ['- 없음']),
    '',
    `4. 고객 대기 ${w.waiting.length}건 (목표 기한 계산을 멈춘 건)`,
    ...(w.waiting.length ? w.waiting.map(line) : ['- 없음']),
    '',
    `5. 보류 ${w.held.length}건 (목표 기한 계산을 멈춘 건)`,
    ...(w.held.length ? w.held.map(line) : ['- 없음']),
    '',
    `6. 고객사 귀책으로 입력된 완료 건 ${w.fault.length}건`,
    ...(w.fault.length ? w.fault.map((t) => `- ${t.no} | ${t.customer} | ${t.faultNote || '사유 미기재'} | 공수 ${t.hours}시간`) : ['- 없음']),
    '',
    `7. 필수 항목이 빈 건 ${w.incomplete.length}건`,
    ...(w.incomplete.length ? w.incomplete.map((t) => `- ${t.no} | ${t.customer} | 미입력 항목: ${missing(t).join(', ')}`) : ['- 없음']),
    '',
    `8. 분기 KPI — ${quarterLabel(w.quarter)} 접수 건 기준`,
    ...kpiLines(w.kpi),
  ].join('\n');
}

export const POLISH_TITLES = ['한 줄 요약', '이번 주 숫자', '분기 KPI', '먼저 볼 건', '다음 주 제안', '확인 필요'];

export function polishPrompt(w: Week, data: Data, asOf: string): string {
  return [
    '너는 AS 처리 현황을 주간 회의 보고서로 정리하는 보고 Agent 야.',
    `목적: 아래 [데이터]의 ${w.from} ~ ${w.to} 주간 집계를, 팀 회의에서 3분 안에 읽을 수 있는 보고서 초안으로 다듬어줘.`,
    '읽는 사람: 기술지원 부서장과 팀원. 숫자 자체보다 ‘이번 주에 무엇을 먼저 챙겨야 하는지’가 궁금한 사람이야.',
    '',
    '[데이터] 앱이 대장에서 계산한 값이야.',
    weeklyText(w, data, asOf),
    '',
    '출력 형식(이 순서 · 이 제목 그대로):',
    '1. ‘한 줄 요약’ — 두 문장 이내',
    '2. ‘이번 주 숫자’ — 표(항목 · 값) 한 개. 접수 · 처리완료 · 진행 중 · 지연없음 비율 · 평균 처리 소요일 · 공수',
    '3. ‘분기 KPI’ — 표(지표 · 값 · 목표 · 달성 여부) 한 개. [데이터]의 여섯 줄을 그대로 옮겨줘',
    '4. ‘먼저 볼 건’ — 목표 기한을 넘긴 진행 건, 고객 대기 건, 보류 건을 접수번호와 함께 급한 순서로, 최대 5줄',
    '5. ‘다음 주 제안’ — 번호 목록 3개 이내, 제안마다 끝에 (승인 필요) 를 붙여줘',
    '6. ‘확인 필요’ — 데이터만으로 알 수 없는 것',
    '',
    '지킬 규칙:',
    '- 숫자와 접수번호는 [데이터]에 있는 값만 그대로 써줘. 합계 · 비율 · 전주 대비 증감을 새로 계산하지 마.',
    '- 데이터에 없는 원인(고객 사정, 인력 사정 등)을 지어내지 마. 모르면 ‘확인 필요’에 적어줘.',
    '- 담당 재배정 · 고객 통보 · 기한 조정은 제안만 하고, 결정은 사람이 한다고 적어줘.',
    '- 사람 이름은 [데이터]에 적힌 접수자 이름 말고는 쓰지 마.',
  ].join('\n');
}

/** 다듬은 글에 쓸 수 있는 수 — 데이터에 나온 수와 접수번호 조각 */
export function allowedNumbers(w: Week, data: Data, asOf: string): Set<number> {
  return new Set(numbersIn(weeklyText(w, data, asOf)).map((n) => Math.abs(n)));
}

/** 데이터에 없는 수(10 이상만 — 번호 목록 · ‘3분’ 같은 작은 수는 봐준다) */
export function strayNumbers(text: string, allowed: Set<number>): number[] {
  const out: number[] = [];
  for (const n of numbersIn(text)) { const a = Math.abs(n); if (a >= 10 && !allowed.has(a) && !out.includes(a)) out.push(a); }
  return out;
}

export function polishChecks(w: Week, data: Data, asOf: string): Check[] {
  const allowed = allowedNumbers(w, data, asOf);
  const nos = new Set(data.tickets.map((t) => t.no));
  return [
    { id: 'titles', label: `제목 ${POLISH_TITLES.length}개가 모두 있다`, test: has(...POLISH_TITLES), fix: `제목 ${POLISH_TITLES.map((t) => `‘${t}’`).join(' · ')} 을 순서대로 모두 넣어줘.` },
    { id: 'kpi', label: 'KPI 여섯 지표의 이름이 모두 있다', test: has(...w.kpi.map((k) => k.name)), fix: `‘분기 KPI’ 표에 ${w.kpi.map((k) => k.name).join(' · ')} 여섯 줄을 [데이터]의 값 그대로 넣어줘.` },
    { id: 'numbers', label: '데이터에 없는 수를 쓰지 않았다', test: (t) => strayNumbers(t, allowed).length === 0, fix: '데이터에 없는 숫자를 지우고 [데이터]의 값만 그대로 써줘. 새로 계산한 합계 · 비율 · 증감은 빼줘.' },
    { id: 'nos', label: '접수번호가 대장에 있는 번호다', test: (t) => (t.match(/AS-\d{4}-\d{3}/g) ?? []).every((n) => nos.has(n)), fix: '대장에 없는 접수번호를 지우고 [데이터]에 적힌 번호만 써줘.' },
    { id: 'approve', label: '제안마다 (승인 필요) 가 붙어 있다', test: (t) => { const m = t.split('다음 주 제안')[1]?.split('확인 필요')[0] ?? ''; const items = m.split('\n').filter((l) => /^\s*\d+[.)]\s/.test(l)); return items.length > 0 && items.every((l) => l.includes('승인 필요')); }, fix: '‘다음 주 제안’을 번호 목록으로 쓰고 제안마다 끝에 (승인 필요) 를 붙여줘.' },
    { id: 'guess', label: '짐작한 원인(추정 · 아마 · ~것 같)이 없다', test: (t) => !/추정|아마도?\s|것\s?같|듯합니다|로 보입니다/.test(t), fix: '짐작한 문장을 지우고, 알 수 없는 것은 ‘확인 필요’에 적어줘.' },
    { id: 'len', label: '분량이 200자 이상 1,800자 이내다', test: (t) => t.trim().length >= 200 && t.trim().length <= 1800, fix: '3분 안에 읽을 수 있게 200자 이상 1,800자 이내로 맞춰줘.' },
  ];
}
