// 계산 결과 떠 두기 — AS대장 줄(26칸 · 추가 항목 포함) · 분기 KPI · 주간 보고 글. 판이 바뀌어도 이 값은 한 글자도 달라지면 안 된다.
import { ledgerRows } from '../../src/domain/ledger';
import { kpiOf } from '../../src/domain/kpi';
import { weekOf, weeklyText } from '../../src/domain/report';
import type { Data } from '../../src/domain/as';

export const SNAP_ON = '2026-12-09';
export function snap(d: Data) {
  const asOf = SNAP_ON;
  return {
    ledger: ledgerRows(d, asOf, '', '', true),
    ledger26: ledgerRows(d, asOf),
    kpi: ['2026-Q3', '2026-Q4'].map((q) => kpiOf(d, q)),
    weekly: weeklyText(weekOf(d, '2026-11-30', asOf), d, asOf),
  };
}
