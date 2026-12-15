// 분기 KPI 여섯 가지 — 접수일이 그 분기에 든 요청을 놓고, 대장에 나가는 값(실제 소요일 · 지연여부 · 고객확인 · 적합성 · 재발방지)으로 계산한다.
import { CHECK, FIT, LEDGER_DELAY, ledgerVals, type Data, type KpiTargets } from './as';

export type KpiId = keyof KpiTargets;
export type Kpi = {
  id: KpiId;
  name: string;
  unit: '일' | '%';
  value: number | null;    // 분모가 0 이면 null
  num: number;             // 분자(평균은 합계)
  den: number;             // 분모
  target: number;
  atMost: boolean;         // 참이면 ‘이하’가 목표, 거짓이면 ‘이상’
  met: boolean | null;
  how: string;             // 무엇을 무엇으로 나눴는지
};

const r1 = (n: number) => Math.round(n * 10) / 10;

/** 날짜가 든 분기 — '2026-Q4' */
export const quarterOf = (d: string) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;

export function quarterRange(q: string): { from: string; to: string } {
  const y = q.slice(0, 4);
  const n = Number(q.slice(6)) || 1;
  const m = (k: number) => String(k).padStart(2, '0');
  const last = [31, 30, 30, 31][n - 1];
  return { from: `${y}-${m(n * 3 - 2)}-01`, to: `${y}-${m(n * 3)}-${last}` };
}

export const quarterLabel = (q: string) => `${q.slice(0, 4)}년 ${q.slice(6)}분기`;

/** 데이터에 접수가 있는 분기와 기준일이 든 분기(새 분기가 앞) */
export function quartersIn(data: Data, asOf: string): string[] {
  const set = new Set<string>([quarterOf(asOf)]);
  for (const t of data.tickets) if (/^\d{4}-\d{2}/.test(t.date)) set.add(quarterOf(t.date));
  return [...set].sort().reverse();
}

export const KPI_NAMES: Record<KpiId, string> = {
  avgDays: 'AS 평균처리 소요일',
  doneRate: 'AS 처리완료율',
  okRate: 'SLA 지연없음 비율',
  checkRate: '고객확인 완료율',
  fitRate: 'AS 처리 적합률',
  preventRate: '재발방지 조치 기록률',
};

/** 그 분기에 접수한 요청으로 KPI 여섯 가지를 계산한다 */
export function kpiOf(data: Data, quarter: string): Kpi[] {
  const { from, to } = quarterRange(quarter);
  const s = data.settings;
  const list = data.tickets.filter((t) => t.date >= from && t.date <= to);
  const vals = list.map((t) => ({ t, v: ledgerVals(t, s) }));
  const n = list.length;
  const timed = vals.filter((x) => x.v.days != null);
  const sum = timed.reduce((a, x) => a + (x.v.days ?? 0), 0);
  const rate = (id: KpiId, num: number, how: string): Kpi => {
    const value = n ? r1((num / n) * 100) : null;
    return { id, name: KPI_NAMES[id], unit: '%', value, num, den: n, target: s.kpi[id], atMost: false, met: value == null ? null : value >= s.kpi[id], how };
  };
  const avg = timed.length ? r1(sum / timed.length) : null;
  return [
    { id: 'avgDays', name: KPI_NAMES.avgDays, unit: '일', value: avg, num: sum, den: timed.length, target: s.kpi.avgDays, atMost: true, met: avg == null ? null : avg <= s.kpi.avgDays, how: '처리가 끝난 건의 ‘SLA(일)’(실제 소요일) 합계 ÷ 끝난 건수' },
    rate('doneRate', list.filter((t) => t.status === 'done').length, '상태가 ‘처리완료’인 건 ÷ 접수 건'),
    rate('okRate', vals.filter((x) => x.v.delay === LEDGER_DELAY.ok).length, '지연여부가 ‘지연없음’인 건 ÷ 접수 건'),
    rate('checkRate', vals.filter((x) => x.v.ok === CHECK.yes).length, '고객확인이 ‘확인’인 건 ÷ 접수 건'),
    rate('fitRate', vals.filter((x) => x.v.fit === FIT.yes).length, '적합성이 ‘적합’인 건 ÷ 접수 건'),
    rate('preventRate', list.filter((t) => !!t.prevent.trim()).length, '‘재발방지’ 칸을 적은 건 ÷ 접수 건'),
  ];
}

export const kpiValue = (k: Kpi) => (k.value == null ? '해당 없음' : `${k.value}${k.unit}`);
export const kpiTarget = (k: Kpi) => `${k.target}${k.unit} ${k.atMost ? '이하' : '이상'}`;
export const kpiMet = (k: Kpi) => (k.met == null ? '해당 없음' : k.met ? '달성' : '미달');

/** 리포트에 넣는 KPI 여섯 줄 */
export function kpiLines(list: Kpi[]): string[] {
  return list.map((k) => `- ${k.name}: ${kpiValue(k)} (목표 ${kpiTarget(k)}, ${k.unit === '일' ? `끝난 ${k.den}건` : `${k.num}건 / 접수 ${k.den}건`}) — ${kpiMet(k)}`);
}
