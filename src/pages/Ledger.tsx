import { useMemo, useRef, useState } from 'react';
import { download, toCsv, today } from '../lib/io';
import { uid, useStore } from '../lib/store';
import { Table as TableIcon } from 'lucide-react';
import { CopyButton, Field, Notice, PageHead, Tabs, Tip } from '../shell/ui';
import { addDays } from '../lib/io';
import { missing } from '../domain/as';
import { quarterOf, quarterRange } from '../domain/kpi';
import type { Data } from '../domain/as';
import { KIND_LABEL, LEDGER_EXTRA, LEDGER_HEADERS, NEW, NO_HEADER, SKIP_LABEL, applyLedger, headersOf, ledgerHead, ledgerRows, parseLedger, parseLedgerTable, staleRows, toTsv, type ParsedLedger, type SkipKind } from '../domain/ledger';
import { fmtBytes, fmtSize, roomFor } from '../domain/storage';
import { XlsxError, openXlsx, type Workbook, type XlsxSheet } from '../domain/xlsx';
import { storedChars, trySave, usedChars } from '../saveRoom';
import { SITE } from '../site';
import { useData } from '../useData';
import { SaveAlert } from './parts';
import { ArchiveCard } from './Archive';

/** 미리보기 — 처음 5줄 · 8개 항목(전체 항목 보기로 26개 모두) */
const SHOW = 5;
const BRIEF = [0, 1, 3, 7, 15, 17, 19, 20];

type Mode = 'year' | 'two' | 'month' | 'lastMonth' | 'quarter' | 'custom';
const MODES: { id: Mode; label: string }[] = [
  { id: 'year', label: '올해 전체 · 덮어쓰기 (권장)' }, { id: 'two', label: '지난 2주 · 누적 붙여넣기' }, { id: 'month', label: '이번 달' },
  { id: 'lastMonth', label: '지난 달' }, { id: 'quarter', label: '이번 분기' }, { id: 'custom', label: '직접 지정' },
];
/** 방식에 따른 접수일 기간 — 직접 지정은 저장해 둔 기간 그대로 */
function rangeOf(mode: Mode, asOf: string, custom: { from: string; to: string }) {
  const y = asOf.slice(0, 4), mo = asOf.slice(0, 7);
  if (mode === 'year') return { from: `${y}-01-01`, to: asOf };
  if (mode === 'two') return { from: addDays(asOf, -13), to: asOf };
  if (mode === 'month') return { from: `${mo}-01`, to: asOf };
  if (mode === 'lastMonth') { const end = addDays(`${mo}-01`, -1); return { from: `${end.slice(0, 7)}-01`, to: end }; }
  if (mode === 'quarter') return { from: quarterRange(quarterOf(asOf)).from, to: asOf };
  return custom;
}
/** 미리보기에서 줄을 다 늘어놓지 않는다 — 건너뛴 줄 · 번호가 겹친 줄은 처음 몇 줄만 */
const LIST = 30;
const MAX_FILE = 30 * 1024 * 1024;
const SKIP_ORDER: SkipKind[] = ['date', 'customer', 'content', 'done', 'dup', 'same'];

type Source = { name: string; sheets: XlsxSheet[]; idx: number; ms: number; bytes: number };
type Undo = { data: Data; count: number };
// 방금 가져온 것을 되돌릴 수 있게, 가져오기 전 데이터를 이 창이 열려 있는 동안 들고 있는다(다른 탭에 다녀와도 남는다)
let kept: Undo | null = null;

export function Ledger() {
  const { data, setData, asOf, saveFailed } = useData();
  const [custom, setRange] = useStore('ledger_range', { from: '', to: '' });
  const [mode, setMode] = useStore<Mode>('ledger_mode', 'year');
  const [tab, setTab] = useStore<'export' | 'import' | 'archive'>('ledger_tab', 'export');
  const [allCols, setAllCols] = useState(false);
  const [staleOpen, setStaleOpen] = useState(false);
  const range = rangeOf(mode, asOf, custom);
  const [paste, setPaste] = useState('');
  const [parsed, setParsed] = useState<ParsedLedger | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [editHead, setEditHead] = useState(false);
  const [src, setSrc] = useState<Source | null>(null);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(kept);
  const book = useRef<Workbook | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const H = headersOf(data.settings);
  const extra = data.settings.ledgerExtra;
  const HEAD = ledgerHead(data.settings);
  const rows = useMemo(() => ledgerRows(data, asOf, range.from, range.to, extra), [data, asOf, range.from, range.to, extra]);
  const inRange = useMemo(() => data.tickets.filter((t) => (!range.from || t.date >= range.from) && (!range.to || t.date <= range.to)), [data.tickets, range.from, range.to]);
  const byStatus = useMemo(() => { const o: Record<string, number> = {}; for (const r of rows) o[r[15]] = (o[r[15]] ?? 0) + 1; return o; }, [rows]);
  // 누적 붙여넣기에서만 — 이전 기간에 접수돼 이번 기간에 대장 값이 바뀐 건(1안 5.1)
  const stale = useMemo(() => (mode === 'two' ? staleRows(data, range.from, range.to, asOf) : []), [mode, data, range.from, range.to, asOf]);
  const blank = inRange.filter((t) => missing(t).length > 0).length;
  const cols = allCols ? HEAD.map((_, i) => i) : BRIEF;
  const setHead = (i: number, v: string) => setData((d) => ({ ...d, settings: { ...d.settings, headers: headersOf(d.settings).map((h, k) => (k === i ? v : h)) } }));
  const name = `AS대장_${range.from || '처음'}_${range.to || asOf}`;

  // 미리보기 — 실제로 넣었을 때의 데이터를 만들어 보고, 저장 공간에 들어가는지 크기를 계산한다(아직 저장하지 않는다)
  const plan = useMemo(() => {
    if (!parsed || !parsed.rows.length) return null;
    const next = applyLedger(data, parsed, pick, uid);
    const json = JSON.stringify(next);
    return { next, json, room: roomFor(usedChars(), storedChars('data'), SITE.prefix.length + 4 + json.length) };
  }, [parsed, pick, data]);
  const used = roomFor(usedChars(), 0, 0);

  const clearImport = () => { setParsed(null); setPaste(''); setPick({}); setSrc(null); book.current = null; };

  const apply = () => {
    if (!parsed || !plan) return;
    // 실제로 저장해 본다 — 공간이 모자라면 옛 데이터가 그대로 남고, 가져오지 않는다
    if (!plan.room.fits || !trySave('data', plan.json)) {
      setMsg({ tone: 'bad', text: `저장 공간이 모자라 가져오지 않았습니다. 지금 데이터는 그대로입니다. 가져온 뒤 필요한 용량은 약 ${fmtSize(plan.room.after)}인데 이 브라우저의 최대 용량은 ${fmtSize(plan.room.quota)}입니다. 기간을 나눠 가져오거나, 먼저 ‘설정’에서 데이터를 내보낸 뒤 오래된 건을 정리해 주세요.` });
      return;
    }
    kept = { data, count: parsed.rows.length };
    setUndo(kept);
    setData(plan.next);
    setMsg({ tone: 'ok', text: `${parsed.rows.length}건을 가져왔습니다(사용 용량 약 ${fmtSize(plan.room.after)}, 최대 용량의 ${plan.room.pct}%). ‘요청 관리’에서 ‘미입력 항목 있는 건만’ · ‘구분이 빈 건만’으로 채울 항목을 확인해 주세요.` });
    clearImport();
  };

  const backup = (d: Data, label: string) => download(`AS관리_데이터_${label}_${today()}.json`, JSON.stringify(d, null, 2), 'application/json');

  const rollback = () => {
    if (!undo) return;
    setData(undo.data);
    setMsg({ tone: 'ok', text: `방금 가져온 ${undo.count}건을 되돌렸습니다. 가져오기 전 데이터로 돌아왔습니다.` });
    kept = null;
    setUndo(null);
  };

  const readSheet = async (wb: Workbook, i: number) => {
    const sr = await wb.read(i);
    return parseLedgerTable(sr.rows, data, { lines: sr.lines, date1904: wb.date1904 });
  };

  const onFile = async (f: File) => {
    setBusy(true); setMsg(null); setParsed(null); setPaste(''); setSrc(null); setPick({});
    try {
      if (f.size > MAX_FILE) throw new XlsxError(`파일이 너무 큽니다(${Math.round(f.size / 1048576)}MB). 30MB 이하로 나눠 저장해 주세요.`);
      const t0 = performance.now();
      const wb = await openXlsx(await f.arrayBuffer());
      // 대장의 제목 행이 있는 첫 시트를 고른다. 없으면 첫 시트.
      let idx = 0;
      let got: ParsedLedger | null = null;
      for (let i = 0; i < Math.min(wb.sheets.length, 12); i++) {
        const p = await readSheet(wb, i);
        if (i === 0) got = p;
        if (p.headerFound) { idx = i; got = p; break; }
      }
      book.current = wb;
      setSrc({ name: f.name, sheets: wb.sheets, idx, ms: Math.round(performance.now() - t0), bytes: f.size });
      setParsed(got);
    } catch (e) {
      setMsg({ tone: 'bad', text: (e instanceof XlsxError ? e.message : '엑셀 파일을 읽지 못했습니다.') + ' 가져오지 않았습니다. 대장에서 줄을 복사해 아래에 붙여 넣는 방법도 쓸 수 있습니다.' });
    } finally {
      setBusy(false);
    }
  };

  const pickSheet = async (i: number) => {
    if (!book.current || !src) return;
    setBusy(true);
    try { setParsed(await readSheet(book.current, i)); setSrc({ ...src, idx: i }); setPick({}); }
    catch (e) { setMsg({ tone: 'bad', text: e instanceof XlsxError ? e.message : '시트를 읽지 못했습니다.' }); }
    finally { setBusy(false); }
  };

  const skipBy = (k: SkipKind) => (parsed ? parsed.skipped.filter((x) => x.kind === k).length : 0);

  return (
    <>
      <PageHead title="AS대장" lead="QP-910-1 AS대장과 같은 26개 항목 · 같은 순서 · 같은 값으로 내보냅니다. 엑셀 대장은 시스템의 출력물입니다." />
      <SaveAlert on={saveFailed} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {undo && (
        <Notice tone="info">
          방금 가져온 <strong>{undo.count}건</strong>을 되돌릴 수 있습니다. 가져오기 전 데이터는 이 창을 닫거나 새로 고치면 사라지니, 필요하면 파일로 받아 두세요.
          <span className="row">
            <button type="button" className="btn btn--sm" onClick={() => backup(undo.data, '가져오기전')}>가져오기 전 데이터 백업 (JSON)</button>
            <button type="button" className="btn btn--sm" onClick={rollback}>가져오기 되돌리기</button>
            <button type="button" className="btn btn--sm" onClick={() => { kept = null; setUndo(null); }}>확인했습니다</button>
          </span>
        </Notice>
      )}
      {data.settings.ledgerHolidays && <Notice tone="warn">‘설정’에서 ‘SLA(일)’을 셀 때 쉬는 날도 빼도록 켜 두었습니다. 대장은 주말만 빼므로, 켜 둔 동안에는 여기서 내보낸 ‘SLA(일)’ · ‘지연여부’가 대장과 달라집니다.</Notice>}

      <Tabs label="AS대장 작업" value={tab} onChange={setTab} tabs={[
        { id: 'export', label: '대장 내보내기', sub: '2주마다' },
        { id: 'import', label: '기존 대장 가져오기', sub: '처음 한 번' },
        { id: 'archive', label: '연도별 보관 · 정리', sub: '연 1회' },
      ]} />

      {tab === 'export' && (
        <>
          <section className="card" data-card="export-mode">
            <h3>1. 내보내기 방식 · 기간 (접수일 기준)</h3>
            <div className="choice" role="group" aria-label="내보내기 방식">
              {MODES.map((x) => <button key={x.id} type="button" className={'choice__btn' + (mode === x.id ? ' is-on' : '')} aria-pressed={mode === x.id} onClick={() => setMode(x.id)}>{x.label}</button>)}
            </div>
            {mode === 'custom' && (
              <div className="form form--3">
                <Field label="접수일 — 부터"><input className="input" type="date" value={custom.from} aria-label="접수일 부터" onChange={(e) => setRange({ ...custom, from: e.target.value })} /></Field>
                <Field label="접수일 — 까지"><input className="input" type="date" value={custom.to} aria-label="접수일 까지" onChange={(e) => setRange({ ...custom, to: e.target.value })} /></Field>
                <div className="row"><button type="button" className="btn" onClick={() => setRange({ from: '', to: '' })}>전체 기간</button></div>
              </div>
            )}
            <label className="checkline"><input type="checkbox" checked={extra} onChange={(e) => setData((d) => ({ ...d, settings: { ...d.settings, ledgerExtra: e.target.checked } }))} />추가 항목 {LEDGER_EXTRA.length}개 포함 ({LEDGER_EXTRA.join(' · ')})</label>
          </section>

          <div className="grid grid--main">
            <section className="card" data-card="export-check">
              <h3>2. 내보낼 내용 확인</h3>
              <div className="tiles">
                <div className="tile"><span className="tile__label">내보낼 줄</span><strong className="tile__value">{rows.length}줄</strong><span className="tile__sub">{range.from || '처음'} ~ {(range.to || asOf).slice(range.from && range.from.slice(0, 4) === (range.to || asOf).slice(0, 4) ? 5 : 0)} 접수{mode === 'year' ? ' 전체' : ''}</span></div>
                <div className="tile"><span className="tile__label">상태</span><strong className="tile__value">처리완료 {byStatus['처리완료'] ?? 0}</strong><span className="tile__sub">{['진행중', '접수', '보류'].map((k) => `${k} ${byStatus[k] ?? 0}`).join(' · ')}</span></div>
                <div className="tile"><span className="tile__label">필수 항목 누락</span><strong className={'tile__value' + (blank ? ' due--soon' : '')}>{blank}건</strong><span className="tile__sub">{blank ? '요청 관리의 ‘미입력 항목 있는 건만’에서 확인' : '모두 입력됨'}</span></div>
              </div>
              {mode === 'year' && (
                <div className="callout callout--soon" data-overwrite>
                  <strong>덮어쓰기 전에 확인하세요</strong>
                  <ul>
                    <li>엑셀 대장을 직접 고쳤다면, 그 내용을 먼저 시스템에 반영하세요. 덮어쓰면 엑셀에서 고친 내용은 사라집니다.</li>
                    <li>대장 시트의 데이터 영역(2행~끝)을 지우고 붙여 넣습니다. 제목 행과 KPI 수식 시트는 그대로 둡니다.</li>
                  </ul>
                </div>
              )}
              {mode === 'two' && (stale.length > 0 ? (
                <div className="callout callout--bad" data-stale>
                  <strong>갱신 필요 {stale.length}건</strong>
                  <ul><li>이전 기간에 접수돼 이미 대장에 있는 건 가운데, 이번 기간에 처리완료되거나 상태가 바뀐 건입니다. 누적 붙여넣기로는 반영되지 않습니다.</li>
                  <li>엑셀에서 같은 접수일 · 고객사 · 요청내용 줄을 찾아 ‘갱신용 복사’(현재 대장 값, 26개 항목) 내용으로 덮어쓰세요. 번거로우면 ‘올해 전체 · 덮어쓰기’를 쓰세요.</li></ul>
                  <div className="row">
                    <button type="button" className="btn btn--sm" aria-expanded={staleOpen} onClick={() => setStaleOpen(!staleOpen)}>{staleOpen ? '목록 닫기' : '목록 보기'}</button>
                    <CopyButton text={toTsv(stale.map((x) => x.row))} label="갱신용 복사" className="btn btn--sm" />
                  </div>
                  {staleOpen && (
                    <div className="tablewrap">
                      <table className="tbl">
                        <thead><tr><th className="l">접수일</th><th className="l">고객사</th><th className="l">요청내용</th><th className="l">사유</th><th className="l">현재 대장 상태</th></tr></thead>
                        <tbody>{stale.map((x) => <tr key={x.ticket.id}><td className="l">{x.ticket.date}</td><td className="l">{x.ticket.customer}</td><td className="l wrapcell">{x.ticket.content}</td><td className="l">{x.reason}</td><td className="l">{x.row[15]}</td></tr>)}</tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : <p className="hint" data-stale>이전 기간에 접수돼 이번 기간에 바뀐 건(갱신 필요 건)이 없습니다.</p>)}
              <ul className="notes">
                {mode !== 'two' && <li>누적 붙여넣기(지난 2주)를 선택하면, 이전 기간에 접수돼 이번 기간에 바뀐 건(갱신 필요 건)을 따로 알려 줍니다.</li>}
                {mode === 'two' && <li>이 기간에 접수한 건만 나갑니다. 엑셀 대장의 마지막 줄 아래에 붙여 넣습니다.</li>}
                <li>지연여부 · 고객확인 · 적합성은 대장 규칙대로 자동 판정됩니다.</li>
              </ul>
            </section>

            <section className="card" data-card="export-go">
              <h3>3. 내보내기</h3>
              {mode === 'year'
                ? <CopyButton text={rows.length ? toTsv(rows) : ''} label="대장 시트 전체 바꾸기용 복사" className="btn btn--pri btn--block" />
                : <CopyButton text={rows.length ? toTsv(rows) : ''} label="누적 붙여넣기용 복사" className="btn btn--pri btn--block" />}
              <p className="hint">{mode === 'year' ? '엑셀 대장 시트 2행부터 붙여 넣습니다. 제목 행은 빠집니다.' : '엑셀 대장의 마지막 줄 아래에 붙여 넣습니다. 제목 행은 빠집니다.'}</p>
              <button type="button" className="btn btn--block" disabled={!rows.length} onClick={() => download(name + '.csv', toCsv([HEAD, ...rows]), 'text/csv;charset=utf-8')}><TableIcon size={16} strokeWidth={1.7} aria-hidden="true" />CSV 파일 다운로드</button>
              <div className="row">
                <CopyButton text={rows.length ? toTsv([HEAD, ...rows]) : ''} label="제목 행 포함 복사" className="linkbtn" />
                <button type="button" className="linkbtn" aria-expanded={editHead} onClick={() => setEditHead(!editHead)}>{editHead ? '항목명 닫기' : '항목명 변경'}</button>
              </div>
            </section>
          </div>

          {editHead && (
            <section className="card">
              <div className="card__head"><h3>항목명 변경</h3><button type="button" className="btn btn--sm" onClick={() => setData((d) => ({ ...d, settings: { ...d.settings, headers: [...LEDGER_HEADERS] } }))}>처음 이름으로</button></div>
              <p className="hint">대장의 항목명과 글자 하나까지 같아야 가져올 때 항목을 찾습니다. 다르면 여기서 고쳐 주세요. 순서는 바꿀 수 없습니다.</p>
              <div className="heads">
                {H.map((h, i) => <label key={i} className="field"><span className="field__label">{String.fromCharCode(65 + i)}열</span><input className="input" value={h} aria-label={`${String.fromCharCode(65 + i)} 항목명`} onChange={(e) => setHead(i, e.target.value)} /></label>)}
              </div>
            </section>
          )}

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
            <Tip label="항목별 반영 규칙"><p>{rows.length > SHOW ? `${rows.length}줄 가운데 처음 ${SHOW}줄만 보입니다. 복사 · 다운로드에는 모두 들어갑니다. ` : ''}‘상태’는 대장의 네 가지 값(접수 · 진행중 · 처리완료 · 보류)으로, ‘SLA(일)’은 처리시작일부터 처리완료일까지 실제로 걸린 날(주말만 빼고, 시작일과 완료일 포함)로 나갑니다. 처리시작일이 비어 있으면 접수일부터 세고, ‘처리시작일’ 항목에도 접수일이 나갑니다. ‘H/W’ · ‘S/W’는 여러 개면 쉼표로 이어 한 항목에 나갑니다. 제목 행은 원래 대장처럼 필수 일곱 항목에 * 표시가 붙습니다. ‘지연여부’ · ‘고객확인’ · ‘적합성’은 대장의 규칙대로 자동으로 정해지고, 기존 대장에서 가져온 끝난 건은 대장에 입력되어 있던 값 그대로 나갑니다. 시스템 목표 기한과 고객 대기 · 보류 계산은 AS대장 26개 항목에 나가지 않습니다(보류 중인 건의 ‘상태’는 ‘보류’로 나갑니다). 추가 항목을 켜면 접수번호는 26개 항목 뒤 첫 열로 나갑니다.</p></Tip>
          </section>
        </>
      )}

      {tab === 'import' && (
      <section className="card" data-card="import">
        <div className="card__head"><h3>기존 대장 가져오기</h3><span className="hint">사용 용량 {fmtSize(used.now)} / 최대 용량 {fmtSize(used.quota)} ({used.pct}%)</span></div>
        <div className="stack">
          <div>
            <strong>방법 1 — 엑셀 파일 올리기</strong>
            <Tip label="가져오기 안내"><p>대장 파일(.xlsx)을 그대로 선택합니다. 26개 항목만 있어도, 추가 항목이 붙어 있어도, 대장 위에 제목 줄이 있어도 읽습니다. 이 시스템에서 내보낸 파일을 다시 올리면 접수번호 · 접수일 · 고객사가 같은 줄은 같은 건으로 보고 건너뜁니다. 시트가 여럿이면 대장이 든 시트를 선택할 수 있습니다.</p></Tip>
            <div className="row">
              <button type="button" className="btn btn--pri" disabled={busy} onClick={() => file.current?.click()}>{busy ? '읽는 중…' : '엑셀 파일 선택 (.xlsx)'}</button>
              <input ref={file} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="엑셀 파일" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
              {src && <span className="hint" data-read>{src.name} · {fmtBytes(src.bytes)} · 시트 {src.sheets.length}개 · 읽는 데 {src.ms}ms</span>}
            </div>
            {src && src.sheets.length > 1 && (
              <div className="form">
                <Field label="읽을 시트" hint="대장의 제목 행이 있는 첫 시트를 선택해 두었습니다">
                  <select className="input" value={src.idx} aria-label="읽을 시트" disabled={busy} onChange={(e) => void pickSheet(Number(e.target.value))}>
                    {src.sheets.map((s, i) => <option key={i} value={i}>{s.name}{s.hidden ? ' (숨긴 시트)' : ''}</option>)}
                  </select>
                </Field>
              </div>
            )}
          </div>
          <div>
            <strong>방법 2 — 복사해서 붙여 넣기</strong>
            <p className="hint">엑셀 대장에서 제목 행과 함께 줄을 복사해 붙여 넣습니다. 몇 줄만 가져올 때 편합니다.</p>
            <textarea className="input area" rows={4} value={paste} aria-label="대장에서 복사한 줄" placeholder="엑셀에서 복사한 줄을 여기에 붙여 넣습니다" onChange={(e) => { setPaste(e.target.value); setParsed(null); setSrc(null); book.current = null; }} />
            <div className="row">
              <button type="button" className="btn" disabled={!paste.trim()} onClick={() => { setParsed(parseLedger(paste, data)); setSrc(null); book.current = null; setPick({}); setMsg(null); }}>미리보기</button>
              <span className="hint">미리보기에서 확인 후 ‘가져오기’를 눌러야 반영됩니다.</span>
            </div>
          </div>
        </div>

        {parsed && (
          <div className="stack" data-preview>
            <Notice tone={parsed.rows.length ? 'info' : 'warn'}>
              <strong>미리보기</strong> — 읽은 줄 {parsed.total}줄 가운데 <strong>가져올 수 있는 줄 {parsed.rows.length}건</strong> · 건너뛴 줄 {parsed.skipped.length}건 · 기준에 없는 이름 {parsed.unknown.length}개 · 접수번호가 겹치는 건 {parsed.renumbered.length}건.
              {parsed.headerFound ? ` 제목 행은 ${parsed.headerLine}번째 줄에서 찾았습니다.` : ' 제목 행을 찾지 못해 대장의 항목 순서대로 읽었습니다.'}
              {parsed.startFilled > 0 && ` 처리시작일이 빈 ${parsed.startFilled}건은 대장처럼 접수일로 넣습니다.`}
              {' '}끝난 건은 대장에 입력된 ‘SLA(일)’ · ‘지연여부’ · ‘고객확인’ · ‘적합성’을 그대로 둡니다.
            </Notice>
            {parsed.skipped.length > 0 && (
              <div data-skipped>
                <p className="hint"><strong>건너뛴 줄과 사유</strong> — {SKIP_ORDER.filter((k) => skipBy(k) > 0).map((k) => `${SKIP_LABEL[k]} ${skipBy(k)}줄`).join(' · ')}</p>
                <ul className="logs">
                  {parsed.skipped.slice(0, LIST).map((s) => <li key={s.line + s.kind}><span className="nowrap">{s.line}번째 줄</span><span>{s.why}</span></li>)}
                  {parsed.skipped.length > LIST && <li><span className="nowrap">외</span><span>{parsed.skipped.length - LIST}줄 — 사유별 줄 수는 위에 있습니다</span></li>}
                </ul>
              </div>
            )}
            {parsed.renumbered.length > 0 && (
              <div data-renumbered>
                <p className="hint"><strong>접수번호가 겹치는 건</strong> — 파일의 ‘{NO_HEADER}’ 열에 입력된 번호를 다른 건(접수일이나 고객사가 다른 건)이 이미 쓰고 있어, 가져올 때 새 번호를 붙입니다. (번호 · 접수일 · 고객사가 모두 같은 줄은 같은 건으로 보고 건너뜁니다.)</p>
                <ul className="logs">
                  {parsed.renumbered.slice(0, LIST).map((r) => <li key={r.line}><span className="nowrap">{r.line}번째 줄</span><span>{r.no}</span></li>)}
                  {parsed.renumbered.length > LIST && <li><span className="nowrap">외</span><span>{parsed.renumbered.length - LIST}건</span></li>}
                </ul>
              </div>
            )}
            {parsed.unknown.length > 0 && (
              <div className="tablewrap tablewrap--tall" data-unknown tabIndex={0} role="region" aria-label="기준에 없는 이름">
                <table className="tbl">
                  <thead><tr><th>종류</th><th className="l">대장에 입력된 이름</th><th className="l">고객사</th><th>줄</th><th className="l">어떻게 넣을까요</th></tr></thead>
                  <tbody>
                    {parsed.unknown.map((u) => (
                      <tr key={u.key}>
                        <td>{KIND_LABEL[u.kind]}</td><td className="l">{u.name}</td><td className="l">{u.scope || '-'}</td><td>{u.count}</td>
                        <td className="l">
                          <select className="input input--auto" value={pick[u.key] ?? u.suggest ?? NEW} aria-label={`${u.name} 넣는 방법`} onChange={(e) => setPick({ ...pick, [u.key]: e.target.value })}>
                            {u.options.map((o) => <option key={o} value={o}>{o} 기준으로 통일{o === u.suggest ? ' (권함)' : ''}</option>)}
                            <option value={NEW}>기준 정보에 새로 올림</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {plan && (
              <Notice tone={!plan.room.fits ? 'bad' : plan.room.near ? 'warn' : 'info'}>
                <span data-room>가져온 뒤 사용 용량 약 <strong>{fmtSize(plan.room.after)}</strong> / 최대 용량 {fmtSize(plan.room.quota)} ({plan.room.pct}%) — 지금은 {fmtSize(plan.room.now)}를 쓰고 있습니다.</span>
                {!plan.room.fits && ' 한도를 넘어 가져올 수 없습니다. 기간을 나눠 가져오거나, 먼저 데이터를 내보낸 뒤 오래된 건을 정리해 주세요.'}
                {plan.room.fits && plan.room.near && ' 한도에 가깝습니다. 가져온 뒤 ‘설정’에서 파일로도 받아 두세요.'}
              </Notice>
            )}
            <div className="row">
              <button type="button" className="btn btn--pri" disabled={!plan || !plan.room.fits} onClick={apply}>가져오기 ({parsed.rows.length}건)</button>
              <button type="button" className="btn" onClick={() => backup(data, '가져오기전')}>가져오기 전 데이터 백업 (JSON)</button>
              <button type="button" className="btn" onClick={clearImport}>그만두기</button>
              <span className="hint">가져온 뒤에도 이 화면에서 바로 되돌릴 수 있습니다.</span>
            </div>
          </div>
        )}
      </section>

      )}

      {tab === 'archive' && <ArchiveCard data={data} setData={setData} asOf={asOf} />}
    </>
  );
}
