// 4단계 — 계약 · 판정 정보를 현황과 보고에 반영한다. 모두 새로 더한 함수이고, 기존 계산(ledgerRows · kpiOf · weekOf · weeklyText)은 그대로 부른다.
// 만료 임박 알림은 구조만 준비한다(메시지 글을 만들 뿐, 팀즈로 보내지 않는다).
import type { Data, Settings, Ticket } from './as';
import { DEFAULT_EXPIRE_SOON, custState, withContractDefaults } from './contract';
import { VERDICTS, VERDICT_LABEL, isPaid, type Verdict } from './judge';
import { ledgerHead, ledgerRow } from './ledger';
import type { Week } from './report';

// ── 만료 임박 알림 ─────────────────────────────────────────────────

export type Expiring = { id: string; customer: string; code: string; no: string; end: string; dday: number; sales: string };

/** 만료 임박 고객사(H/W · S/W 가운데 먼저 끝나는 쪽의, 갱신 계약까지 이은 종료일이 만료 임박 기준일 이내) — 남은 날이 적은 순 */
export function expiringCustomers(data: Data, asOf: string): Expiring[] {
  const m = withContractDefaults(data.master);
  return m.customers
    .filter((c) => c.active !== false)
    .map((c) => ({ c, st: custState(data, c.id, asOf) }))
    .filter((x) => x.st.status === 'soon' && x.st.current)
    .map(({ c, st }) => ({ id: c.id, customer: c.name, code: c.code ?? '', no: st.current!.no, end: st.end, dday: st.dday ?? 0, sales: c.sales ?? '' }))
    .sort((a, b) => a.dday - b.dday || a.customer.localeCompare(b.customer));
}

/** 팀즈 채널에 보낼 글(고객사명 · 계약번호 · 종료일 · D-n · 영업담당). 보내기는 하지 않는다 — 화면은 미리보기 · 복사만 */
export function expiryMessage(list: Expiring[], asOf: string, soonDays = DEFAULT_EXPIRE_SOON): string {
  if (!list.length) return `[유지보수 계약 만료 임박] ${asOf} 기준 — 종료 ${soonDays}일 이내인 고객사가 없습니다.`;
  return [
    `[유지보수 계약 만료 임박] ${asOf} 기준 · 종료 ${soonDays}일 이내 ${list.length}곳`,
    ...list.map((x) => `- ${x.customer}${x.code ? ` (${x.code})` : ''} | ${x.no} | 종료 ${x.end} | D-${x.dday} | 영업담당 ${x.sales || '미지정'}`),
    '갱신 여부를 영업담당과 확인해 주세요.',
  ].join('\n');
}

// ── 대시보드 ‘계약 확인 필요’ ─────────────────────────────────────

export type ContractWatch = {
  soon: Expiring[];          // 만료 임박 고객사
  periodOut: Ticket[];       // 이번 달 접수 가운데 유상(기간 외)
  check: Ticket[];           // 판정 보류(확인 필요 또는 판정 없음)
  equipReq: Ticket[];        // 장비 등록 요청이 남은 건
};
export const isCheck = (t: Ticket) => !t.judge || t.judge.v === 'check';

export function contractWatch(data: Data, asOf: string): ContractWatch {
  const month = asOf.slice(0, 7);
  return {
    soon: expiringCustomers(data, asOf),
    periodOut: data.tickets.filter((t) => t.date.slice(0, 7) === month && t.judge?.v === 'paidPeriod'),
    check: data.tickets.filter(isCheck),
    equipReq: data.tickets.filter((t) => !!t.equipReq?.trim()),
  };
}

/** 고객사별 그 해(기준일의 해) 접수 가운데 유상 판정 건수 — 고객사 관리 ‘연간 유상 전환’ */
export function paidThisYear(data: Data, asOf: string): Map<string, number> {
  const y = asOf.slice(0, 4);
  const out = new Map<string, number>();
  for (const t of data.tickets) if (t.date.slice(0, 4) === y && isPaid(t.judge?.v)) out.set(t.customer, (out.get(t.customer) ?? 0) + 1);
  return out;
}

// ── 주간 보고 ─────────────────────────────────────────────────────

/** 판정별 접수 — 네 가지 순서 그대로, 판정이 없는 건은 ‘확인 필요’로 센다 */
export function byVerdict(list: Ticket[]): [string, number][] {
  return VERDICTS.map((v) => [VERDICT_LABEL[v], list.filter((t) => (t.judge?.v ?? 'check') === v).length] as [string, number]).filter(([, n]) => n > 0);
}
const r1 = (n: number) => Math.round(n * 10) / 10;
/** 그 주에 끝낸 유상 판정 건의 공수 합계 */
export const paidHours = (w: Week) => r1(w.done.filter((t) => isPaid(t.judge?.v)).reduce((n, t) => n + t.hours, 0));

/**
 * 보고용 요약문 뒤에 붙이는 9 · 10번. 1~8번(weeklyText)은 한 글자도 바꾸지 않고, 화면이 이 글을 뒤에 잇는다.
 */
export function weeklyJudgeText(w: Week): string {
  const v = byVerdict(w.received);
  const paid = w.done.filter((t) => isPaid(t.judge?.v));
  return [
    `9. 판정별 접수 (접수 ${w.received.length}건)`,
    `- ${v.length ? v.map(([k, n]) => `${k} ${n}건`).join(', ') : '없음'}`,
    '',
    `10. 계약 외(유상) 처리 공수 합계 ${paidHours(w)}시간 (이 주 처리완료 가운데 유상 판정 ${paid.length}건)`,
    ...(paid.length ? paid.map((t) => `- ${t.no} | ${t.customer} | ${VERDICT_LABEL[t.judge!.v as Verdict]} | 공수 ${t.hours}시간`) : ['- 없음']),
  ].join('\n');
}

// ── AS대장 판정 열 ────────────────────────────────────────────────

/** 대장 맨 오른쪽에 붙이는 판정 열 — 설정 ‘판정 열 포함’(기본 끔)일 때만 */
export const JUDGE_COLS = ['판정', '계약번호', '품목코드'];
export const judgeOn = (s: Settings) => s.ledgerJudge === true;

/** 제목 행 — 26개(또는 32개) 뒤에 판정 열 3개 */
export const ledgerHeadJ = (s: Settings, extra = s.ledgerExtra, judge = judgeOn(s)) => (judge ? [...ledgerHead(s, extra), ...JUDGE_COLS] : ledgerHead(s, extra));

/**
 * ledgerRows 와 같은 대상 · 같은 순서로, 줄 끝에 판정 · 계약번호 · 품목코드를 붙인다. judge 가 거짓이면 ledgerRows 와 똑같다.
 * 판정은 접수 때의 스냅샷 그대로(다시 계산하지 않는다).
 */
export function ledgerRowsJ(data: Data, asOf: string, from = '', to = '', extra = false, judge = false): string[][] {
  return [...data.tickets]
    .filter((t) => (!from || t.date >= from) && (!to || t.date <= to))
    .sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no))
    .map((t) => {
      const row = ledgerRow(t, data.settings, asOf, extra);
      return judge ? [...row, t.judge ? VERDICT_LABEL[t.judge.v] : '', t.judge?.no ?? '', (t.judge?.items ?? []).join(', ')] : row;
    });
}
