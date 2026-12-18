// 리포트 > AS대장 내려받기(1안) — 기간을 골라 QP-910-1 AS대장과 같은 26개 항목 · 같은 순서 · 같은 값으로 받는다.
// 주 버튼은 엑셀 파일(.xlsx): 날짜 칸은 엑셀 날짜로 적어, 받은 파일을 KPI 수식 시트에 붙여도 NETWORKDAYS 가 계산된다.
// 기존 대장 가져오기 · 연도별 보관 · 항목명 변경은 ‘설정’으로 옮겼다(LedgerImport · Archive · Settings).
import { useMemo, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { addDays, download, toCsv } from '../lib/io';
import { useStore } from '../lib/store';
import { CopyButton, Field, Notice, Tip } from '../shell/ui';
import { missing } from '../domain/as';
import { quarterOf, quarterRange } from '../domain/kpi';
import { LEDGER_EXTRA, toTsv } from '../domain/ledger';
import { JUDGE_COLS, judgeOn, ledgerHeadJ, ledgerRowsJ } from '../domain/notify';
import { XLSX_TYPE, makeXlsx } from '../domain/xlsxWrite';
import { useData } from '../useData';
import { SaveAlert, downloadBytes } from './parts';
import { CustomerPick } from './CustomerPick';

/** 미리보기 — 처음 5줄 · 8개 항목(전체 항목 보기로 26개 모두) */
const SHOW = 5;
const BRIEF = [0, 1, 3, 7, 15, 17, 19, 20];
/** 대장의 날짜 열 — 접수일 · 처리시작일 · 처리완료일(엑셀 파일에서 엑셀 날짜로 적는다) */
const DATE_COLS = [0, 16, 17];

type Mode = 'year' | 'quarter' | 'lastQuarter' | 'month' | 'lastMonth' | 'custom';
const MODES: { id: Mode; label: string }[] = [
  { id: 'year', label: '올해 전체' }, { id: 'quarter', label: '이번 분기' }, { id: 'lastQuarter', label: '지난 분기' },
  { id: 'month', label: '이번 달' }, { id: 'lastMonth', label: '지난 달' }, { id: 'custom', label: '직접 지정' },
];
/** 기간(접수일) — 기준일(설정의 고정 기준일, 없으면 오늘)로 센다. 직접 지정은 저장해 둔 기간 그대로 */
function rangeOf(mode: Mode, asOf: string, custom: { from: string; to: string }) {
  const y = asOf.slice(0, 4), mo = asOf.slice(0, 7);
  if (mode === 'quarter') return { from: quarterRange(quarterOf(asOf)).from, to: asOf };
  if (mode === 'lastQuarter') return quarterRange(quarterOf(addDays(quarterRange(quarterOf(asOf)).from, -1)));
  if (mode === 'month') return { from: `${mo}-01`, to: asOf };
  if (mode === 'lastMonth') { const end = addDays(`${mo}-01`, -1); return { from: `${end.slice(0, 7)}-01`, to: end }; }
  if (mode === 'custom') return custom;
  return { from: `${y}-01-01`, to: asOf };
}

export function LedgerExport() {
  const { data, setData, asOf, saveFailed } = useData();
  const [custom, setRange] = useStore('ledger_range', { from: '', to: '' });
  const [saved, setMode] = useStore<string>('ledger_mode', 'year');
  const mode: Mode = MODES.some((m) => m.id === saved) ? (saved as Mode) : 'year';   // 예전 방식(지난 2주 등)이 남아 있으면 올해 전체
  const [allCols, setAllCols] = useState(false);
  const range = rangeOf(mode, asOf, custom);
  const extra = data.settings.ledgerExtra;
  const judge = judgeOn(data.settings);   // 4단계: 판정 · 계약번호 · 품목코드 열(기본 끔). 끄면 ledgerRows 와 같다
  const HEAD = ledgerHeadJ(data.settings);
  const [cust, setCust] = useStore('ledger_customer', '');
  // 7판: 고객사로 거를 때는 그 고객사의 요청만 넘긴다 — 한 줄의 값은 ledgerRows 그대로
  const scoped = useMemo(() => (cust ? { ...data, tickets: data.tickets.filter((t) => t.customer === cust) } : data), [data, cust]);
  const rows = useMemo(() => ledgerRowsJ(scoped, asOf, range.from, range.to, extra, judge), [scoped, asOf, range.from, range.to, extra, judge]);
  const inRange = useMemo(() => scoped.tickets.filter((t) => (!range.from || t.date >= range.from) && (!range.to || t.date <= range.to)), [scoped.tickets, range.from, range.to]);
  const byStatus = useMemo(() => { const o: Record<string, number> = {}; for (const r of rows) o[r[15]] = (o[r[15]] ?? 0) + 1; return o; }, [rows]);
  const blank = inRange.filter((t) => missing(t).length > 0).length;
  const cols = allCols ? HEAD.map((_, i) => i) : BRIEF;
  const from = range.from || '처음', to = range.to || asOf;
  const name = `AS대장_${cust ? cust + '_' : ''}${from}_${to}`;
  const xlsx = () => downloadBytes(name + '.xlsx', makeXlsx('AS대장', [HEAD, ...rows], new Date(), { dateCols: DATE_COLS }), XLSX_TYPE);

  return (
    <>
      <SaveAlert on={saveFailed} />
      {data.settings.ledgerHolidays && <Notice tone="warn">‘설정’에서 ‘SLA(일)’을 셀 때 쉬는 날도 빼도록 켜 두었습니다. 대장은 주말만 빼므로, 켜 둔 동안에는 여기서 받은 ‘SLA(일)’ · ‘지연여부’가 대장과 달라집니다.</Notice>}

      <section className="card" data-card="export-mode">
        <h3>기간 (접수일 기준)</h3>
        <div className="choice" role="group" aria-label="내려받을 기간">
          {MODES.map((x) => <button key={x.id} type="button" className={'choice__btn' + (mode === x.id ? ' is-on' : '')} aria-pressed={mode === x.id} onClick={() => setMode(x.id)}>{x.label}</button>)}
        </div>
        {mode === 'custom' && (
          <div className="form form--3">
            <Field label="접수일 — 부터"><input className="input" type="date" value={custom.from} aria-label="접수일 부터" onChange={(e) => setRange({ ...custom, from: e.target.value })} /></Field>
            <Field label="접수일 — 까지"><input className="input" type="date" value={custom.to} aria-label="접수일 까지" onChange={(e) => setRange({ ...custom, to: e.target.value })} /></Field>
            <div className="row"><button type="button" className="btn" onClick={() => setRange({ from: '', to: '' })}>전체 기간</button></div>
          </div>
        )}
        <label className="checkline" data-judge-cols><input type="checkbox" checked={judge} onChange={(e) => setData((d) => ({ ...d, settings: { ...d.settings, ledgerJudge: e.target.checked } }))} />판정 열 {JUDGE_COLS.length}개 포함 ({JUDGE_COLS.join(' · ')}) — 맨 오른쪽에 붙습니다. 끄면 기존 대장과 같은 양식입니다</label>
        <div className="form form--3"><Field label="고객사" hint="비우면 전체 고객사"><CustomerPick data={data} asOf={asOf} filter label="대장 고객사 필터" value={cust} onChange={(v) => setCust(v)} /></Field></div>
        <label className="checkline"><input type="checkbox" checked={extra} onChange={(e) => setData((d) => ({ ...d, settings: { ...d.settings, ledgerExtra: e.target.checked } }))} />추가 항목 {LEDGER_EXTRA.length}개 포함 ({LEDGER_EXTRA.join(' · ')})</label>
      </section>

      <div className="grid grid--main">
        <section className="card" data-card="export-check">
          <h3>받을 내용 확인</h3>
          <div className="tiles">
            <div className="tile"><span className="tile__label">내보낼 줄</span><strong className="tile__value">{rows.length}줄</strong><span className="tile__sub">{from} ~ {to.slice(range.from && range.from.slice(0, 4) === to.slice(0, 4) ? 5 : 0)} 접수</span></div>
            <div className="tile"><span className="tile__label">상태</span><strong className="tile__value">처리완료 {byStatus['처리완료'] ?? 0}</strong><span className="tile__sub">{['진행중', '접수', '보류'].map((k) => `${k} ${byStatus[k] ?? 0}`).join(' · ')}</span></div>
            <div className="tile"><span className="tile__label">필수 항목 누락</span><strong className={'tile__value' + (blank ? ' due--soon' : '')}>{blank}건</strong><span className="tile__sub">{blank ? '요청 관리의 ‘미입력 항목 있는 건만’에서 확인' : '모두 입력됨'}</span></div>
          </div>
          <ul className="notes">
            <li>매주 한 번 올해 전체 파일을 받아 회사 공유 폴더에 보관하세요. 공식 사본으로 씁니다.</li>
            <li>지연여부 · 고객확인 · 적합성은 대장 규칙대로 자동 판정됩니다.</li>
          </ul>
        </section>

        <section className="card" data-card="export-go">
          <h3>내려받기</h3>
          <button type="button" className="btn btn--pri btn--block" disabled={!rows.length} data-ledger-xlsx onClick={xlsx}><FileSpreadsheet size={16} strokeWidth={1.7} aria-hidden="true" />엑셀 파일 받기 (.xlsx)</button>
          <p className="hint">{name}.xlsx · 시트 ‘AS대장’ · 1행 제목 행, 2행부터 데이터</p>
          <CopyButton text={rows.length ? toTsv(rows) : ''} label="복사 (엑셀 대장에 붙여넣기용)" className="btn btn--block" />
          <div className="row">
            <button type="button" className="linkbtn" disabled={!rows.length} onClick={() => download(name + '.csv', toCsv([HEAD, ...rows]), 'text/csv;charset=utf-8')}>CSV 파일 받기</button>
            <CopyButton text={rows.length ? toTsv([HEAD, ...rows]) : ''} label="제목 행 포함 복사" className="linkbtn" />
          </div>
        </section>
      </div>

      <section className="card" data-card="export-preview">
        <div className="card__head">
          <h3>미리보기 · 처음 {Math.min(SHOW, rows.length)}줄 (접수일 순)</h3>
          <span className="hint">{HEAD.length}개 항목 중 {allCols ? HEAD.length : BRIEF.length}개 표시 · <button type="button" className="linkbtn" aria-expanded={allCols} onClick={() => setAllCols(!allCols)}>{allCols ? '주요 항목만 보기' : '전체 항목 보기'}</button></span>
        </div>
        <div className="tablewrap">
          <table className="tbl tbl--ledger">
            <thead><tr>{cols.map((i) => <th key={i} className={i === 19 ? '' : 'l'}>{HEAD[i]}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td className="l" colSpan={cols.length}>이 기간에 접수한 요청이 없습니다.</td></tr>}
              {rows.slice(0, SHOW).map((r, k) => <tr key={k}>{cols.map((i) => <td key={i} className={(i === 19 ? '' : 'l') + (i === 3 || i === 21 || i === 24 ? ' wrapcell' : '')}>{r[i]}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
        <Tip label="항목별 반영 규칙"><p>{rows.length > SHOW ? `${rows.length}줄 가운데 처음 ${SHOW}줄만 보입니다. 파일 · 복사에는 모두 들어갑니다. ` : ''}‘상태’는 대장의 네 가지 값(접수 · 진행중 · 처리완료 · 보류)으로, ‘SLA(일)’은 처리시작일부터 처리완료일까지 실제로 걸린 날(주말만 빼고, 시작일과 완료일 포함)로 나갑니다. 처리시작일이 비어 있으면 접수일부터 세고, ‘처리시작일’ 항목에도 접수일이 나갑니다. ‘H/W’ · ‘S/W’는 여러 개면 쉼표로 이어 한 항목에 나갑니다. 제목 행은 원래 대장처럼 필수 일곱 항목에 * 표시가 붙습니다. ‘지연여부’ · ‘고객확인’ · ‘적합성’은 대장의 규칙대로 자동으로 정해지고, 기존 대장에서 가져온 끝난 건은 대장에 입력되어 있던 값 그대로 나갑니다. 시스템 목표 기한과 고객 대기 · 보류 계산은 AS대장 26개 항목에 나가지 않습니다(보류 중인 건의 ‘상태’는 ‘보류’로 나갑니다). 추가 항목을 켜면 접수번호는 26개 항목 뒤 첫 열로 나갑니다. 엑셀 파일의 접수일 · 처리시작일 · 처리완료일은 엑셀 날짜로 적혀 날짜 계산이 됩니다. 항목명은 ‘설정 &gt; AS대장 계산’에서 변경합니다.</p></Tip>
      </section>
    </>
  );
}
