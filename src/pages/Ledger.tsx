import { useMemo, useRef, useState } from 'react';
import { download, toCsv, today } from '../lib/io';
import { uid, useStore } from '../lib/store';
import { CopyButton, Field, Notice, PageHead } from '../shell/ui';
import type { Data } from '../domain/as';
import { KIND_LABEL, LEDGER_EXTRA, LEDGER_HEADERS, NEW, NO_HEADER, SKIP_LABEL, applyLedger, headersOf, ledgerHead, ledgerRows, parseLedger, parseLedgerTable, toTsv, type ParsedLedger, type SkipKind } from '../domain/ledger';
import { fmtBytes, fmtSize, roomFor } from '../domain/storage';
import { XlsxError, openXlsx, type Workbook, type XlsxSheet } from '../domain/xlsx';
import { storedChars, trySave, usedChars } from '../saveRoom';
import { SITE } from '../site';
import { useData } from '../useData';
import { SaveAlert } from './parts';
import { ArchiveCard } from './Archive';

const SHOW = 30;
/** 미리보기에서 줄을 다 늘어놓지 않는다 — 건너뛴 줄 · 번호가 겹친 줄은 처음 몇 줄만 */
const LIST = 30;
const MAX_FILE = 30 * 1024 * 1024;
const SKIP_ORDER: SkipKind[] = ['date', 'customer', 'content', 'done', 'dup', 'same'];

type Source = { name: string; sheets: XlsxSheet[]; idx: number; ms: number; bytes: number };
type Undo = { data: Data; count: number };
// 방금 가져온 것을 되돌릴 수 있게, 가져오기 전 자료를 이 창이 열려 있는 동안 들고 있는다(다른 탭에 다녀와도 남는다)
let kept: Undo | null = null;

export function Ledger() {
  const { data, setData, asOf, saveFailed } = useData();
  const [range, setRange] = useStore('ledger_range', { from: '', to: '' });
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
  const rows = useMemo(() => ledgerRows(data, asOf, range.from, range.to, extra), [data, asOf, range, extra]);
  const setHead = (i: number, v: string) => setData((d) => ({ ...d, settings: { ...d.settings, headers: headersOf(d.settings).map((h, k) => (k === i ? v : h)) } }));
  const name = `AS대장_${range.from || '처음'}_${range.to || asOf}`;

  // 미리보기 — 실제로 넣었을 때의 자료를 만들어 보고, 저장 공간에 들어가는지 크기를 계산한다(아직 저장하지 않는다)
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
    // 실제로 저장해 본다 — 공간이 모자라면 옛 자료가 그대로 남고, 가져오지 않는다
    if (!plan.room.fits || !trySave('data', plan.json)) {
      setMsg({ tone: 'bad', text: `저장 공간이 모자라 가져오지 않았습니다. 지금 자료는 그대로입니다. 가져온 뒤 필요한 용량은 약 ${fmtSize(plan.room.after)}인데 이 브라우저의 어림 한도는 ${fmtSize(plan.room.quota)}입니다. 기간을 나눠 가져오거나, 먼저 「설정 · 자료」에서 자료를 내보낸 뒤 오래된 건을 덜어 주세요.` });
      return;
    }
    kept = { data, count: parsed.rows.length };
    setUndo(kept);
    setData(plan.next);
    setMsg({ tone: 'ok', text: `${parsed.rows.length}건을 가져왔습니다(저장 용량 약 ${fmtSize(plan.room.after)}, 어림 한도의 ${plan.room.pct}%). 「요청 목록」에서 「빈 칸 있는 건만」 · 「구분이 빈 건만」으로 채울 칸을 확인해 주세요.` });
    clearImport();
  };

  const backup = (d: Data, label: string) => download(`AS관리_자료_${label}_${today()}.json`, JSON.stringify(d, null, 2), 'application/json');

  const rollback = () => {
    if (!undo) return;
    setData(undo.data);
    setMsg({ tone: 'ok', text: `방금 가져온 ${undo.count}건을 되돌렸습니다. 가져오기 전 자료로 돌아왔습니다.` });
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
      // 대장의 머리 줄이 있는 첫 시트를 고른다. 없으면 첫 시트.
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
      <PageHead title="대장 내보내기" lead="기존 AS 대장과 같은 26칸 · 같은 순서 · 같은 값으로 내보냅니다. 엑셀 대장에 그대로 이어 붙일 수 있고, 옛 대장은 엑셀 파일을 올려 한 번에 가져옵니다." />
      <SaveAlert on={saveFailed} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {undo && (
        <Notice tone="info">
          방금 가져온 <strong>{undo.count}건</strong>을 되돌릴 수 있습니다. 가져오기 전 자료는 이 창을 닫거나 새로 고치면 사라지니, 필요하면 파일로 받아 두세요.
          <span className="row">
            <button type="button" className="btn btn--sm" onClick={() => backup(undo.data, '가져오기전')}>가져오기 전 자료 받기 (JSON)</button>
            <button type="button" className="btn btn--sm" onClick={rollback}>가져오기 되돌리기</button>
            <button type="button" className="btn btn--sm" onClick={() => { kept = null; setUndo(null); }}>확인했습니다</button>
          </span>
        </Notice>
      )}
      {data.settings.ledgerHolidays && <Notice tone="warn">「설정 · 자료」에서 「SLA(일)」을 셀 때 쉬는 날도 빼도록 켜 두었습니다. 대장은 주말만 빼므로, 켜 둔 동안에는 여기서 내보낸 「SLA(일)」 · 「지연여부」가 대장과 달라집니다.</Notice>}

      <section className="card">
        <div className="card__head">
          <h3>내보내기 {rows.length}줄</h3>
          <div className="row">
            <button type="button" className="btn btn--pri" disabled={!rows.length} onClick={() => download(name + '.csv', toCsv([HEAD, ...rows]), 'text/csv;charset=utf-8')}>CSV 내려받기</button>
            <CopyButton text={rows.length ? toTsv(rows) : ''} label="엑셀에 붙일 줄 복사" />
            <CopyButton text={rows.length ? toTsv([HEAD, ...rows]) : ''} label="머리 줄까지 복사" />
          </div>
        </div>
        <div className="form">
          <Field label="접수일 — 부터"><input className="input" type="date" value={range.from} aria-label="접수일 부터" onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
          <Field label="접수일 — 까지"><input className="input" type="date" value={range.to} aria-label="접수일 까지" onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
          <div className="row"><button type="button" className="btn" onClick={() => setRange({ from: '', to: '' })}>전체 기간</button><button type="button" className="btn" onClick={() => setEditHead(!editHead)}>{editHead ? '칸 이름 닫기' : '칸 이름 고치기'}</button></div>
        </div>
        <label className="checkline"><input type="checkbox" checked={extra} onChange={(e) => setData((d) => ({ ...d, settings: { ...d.settings, ledgerExtra: e.target.checked } }))} />앱 전용 칸을 뒤에 붙이기 <span className="hint">({LEDGER_EXTRA.join(' · ')}) — 접수번호는 대장 26칸에 넣지 않고 여기 첫 칸으로 나갑니다. 끄면 대장의 26칸만 나갑니다</span></label>
        {editHead && (
          <div className="stack">
            <p className="hint">대장의 칸 이름과 글자 하나까지 같아야 가져올 때 칸을 찾습니다. 다르면 여기서 고쳐 주세요. 순서는 바꿀 수 없습니다.</p>
            <div className="heads">
              {H.map((h, i) => <label key={i} className="field"><span className="field__label">{String.fromCharCode(65 + i)} 칸</span><input className="input" value={h} aria-label={`${String.fromCharCode(65 + i)} 칸 이름`} onChange={(e) => setHead(i, e.target.value)} /></label>)}
            </div>
            <div className="row"><button type="button" className="btn btn--sm" onClick={() => setData((d) => ({ ...d, settings: { ...d.settings, headers: [...LEDGER_HEADERS] } }))}>처음 이름으로</button></div>
          </div>
        )}
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr>{HEAD.map((h, i) => <th key={i} className="l">{h}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td className="l" colSpan={HEAD.length}>이 기간에 접수한 요청이 없습니다.</td></tr>}
              {rows.slice(-SHOW).map((r, k) => <tr key={k}>{r.map((c, i) => <td key={i} className={'l' + (i === 3 || i === 21 || i === 24 ? ' wrapcell' : '')}>{c}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
        <p className="hint">{rows.length > SHOW ? `${rows.length}줄 가운데 마지막 ${SHOW}줄만 보입니다. 내려받는 파일에는 모두 들어갑니다. ` : ''}「상태」는 대장의 네 가지 값(접수 · 진행중 · 처리완료 · 보류)으로, 「SLA(일)」은 처리시작일부터 처리완료일까지 실제로 걸린 날(주말만 빼고, 시작일과 완료일 포함)로 나갑니다. 처리시작일이 비어 있으면 접수일부터 세고, 「처리시작일」 칸에도 접수일이 나갑니다. 「H/W」 · 「S/W」는 여러 개면 쉼표로 이어 한 칸에 나갑니다. 머리 줄은 원래 대장처럼 필수 일곱 칸에 * 표시가 붙습니다. 「지연여부」 · 「고객확인」 · 「적합성」은 대장의 규칙대로 자동으로 정해지고, 옛 대장에서 가져온 끝난 건은 대장에 적혀 있던 값 그대로 나갑니다. 앱 안의 목표 기한과 고객 대기 · 보류 계산은 대장 26칸에 나가지 않습니다(보류 중인 건의 「상태」는 「보류」로 나갑니다).</p>
      </section>

      <section className="card" data-card="import">
        <div className="card__head"><h3>옛 대장 가져오기</h3><span className="hint">저장 용량 {fmtSize(used.now)} / 어림 한도 {fmtSize(used.quota)} ({used.pct}%)</span></div>
        <div className="stack">
          <div>
            <strong>방법 1 — 엑셀 파일 올리기</strong>
            <p className="hint">대장 파일(.xlsx)을 그대로 고릅니다. 파일은 이 브라우저 안에서만 읽고 어디로도 보내지 않습니다. 26칸만 있어도, 앱 전용 칸이 붙어 있어도, 대장 위에 제목 줄이 있어도 읽습니다. 이 앱이 내보낸 파일을 다시 올리면 접수번호 · 접수일 · 고객사가 같은 줄은 같은 건으로 보고 건너뜁니다. 시트가 여럿이면 대장이 든 시트를 고를 수 있습니다.</p>
            <div className="row">
              <button type="button" className="btn btn--pri" disabled={busy} onClick={() => file.current?.click()}>{busy ? '읽는 중…' : '엑셀 파일 고르기 (.xlsx)'}</button>
              <input ref={file} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="엑셀 파일" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
              {src && <span className="hint" data-read>{src.name} · {fmtBytes(src.bytes)} · 시트 {src.sheets.length}개 · 읽는 데 {src.ms}ms</span>}
            </div>
            {src && src.sheets.length > 1 && (
              <div className="form">
                <Field label="읽을 시트" hint="대장의 머리 줄이 있는 첫 시트를 골라 두었습니다">
                  <select className="input" value={src.idx} aria-label="읽을 시트" disabled={busy} onChange={(e) => void pickSheet(Number(e.target.value))}>
                    {src.sheets.map((s, i) => <option key={i} value={i}>{s.name}{s.hidden ? ' (숨긴 시트)' : ''}</option>)}
                  </select>
                </Field>
              </div>
            )}
          </div>
          <div>
            <strong>방법 2 — 복사해서 붙여 넣기</strong>
            <p className="hint">엑셀 대장에서 머리 줄과 함께 줄을 복사해 붙여 넣습니다. 몇 줄만 옮길 때 편합니다.</p>
            <textarea className="input area" rows={4} value={paste} aria-label="대장에서 복사한 줄" placeholder="엑셀에서 복사한 줄을 여기에 붙여 넣습니다" onChange={(e) => { setPaste(e.target.value); setParsed(null); setSrc(null); book.current = null; }} />
            <div className="row">
              <button type="button" className="btn" disabled={!paste.trim()} onClick={() => { setParsed(parseLedger(paste, data)); setSrc(null); book.current = null; setPick({}); setMsg(null); }}>읽어 보기</button>
              <span className="hint">읽어 보기 · 파일 고르기만으로는 자료가 바뀌지 않습니다. 아래 미리보기에서 「가져오기」를 눌러야 들어갑니다.</span>
            </div>
          </div>
        </div>

        {parsed && (
          <div className="stack" data-preview>
            <Notice tone={parsed.rows.length ? 'info' : 'warn'}>
              <strong>미리보기</strong> — 읽은 줄 {parsed.total}줄 가운데 <strong>가져올 수 있는 줄 {parsed.rows.length}건</strong> · 건너뛴 줄 {parsed.skipped.length}건 · 기준에 없는 이름 {parsed.unknown.length}개 · 접수번호가 겹치는 건 {parsed.renumbered.length}건.
              {parsed.headerFound ? ` 머리 줄은 ${parsed.headerLine}번째 줄에서 찾았습니다.` : ' 머리 줄을 찾지 못해 대장의 칸 순서대로 읽었습니다.'}
              {parsed.startFilled > 0 && ` 처리시작일이 빈 ${parsed.startFilled}건은 대장처럼 접수일로 넣습니다.`}
              {' '}끝난 건은 대장에 적힌 「SLA(일)」 · 「지연여부」 · 「고객확인」 · 「적합성」을 그대로 둡니다.
            </Notice>
            {parsed.skipped.length > 0 && (
              <div data-skipped>
                <p className="hint"><strong>건너뛴 줄과 까닭</strong> — {SKIP_ORDER.filter((k) => skipBy(k) > 0).map((k) => `${SKIP_LABEL[k]} ${skipBy(k)}줄`).join(' · ')}</p>
                <ul className="logs">
                  {parsed.skipped.slice(0, LIST).map((s) => <li key={s.line + s.kind}><span className="nowrap">{s.line}번째 줄</span><span>{s.why}</span></li>)}
                  {parsed.skipped.length > LIST && <li><span className="nowrap">외</span><span>{parsed.skipped.length - LIST}줄 — 까닭별 줄 수는 위에 있습니다</span></li>}
                </ul>
              </div>
            )}
            {parsed.renumbered.length > 0 && (
              <div data-renumbered>
                <p className="hint"><strong>접수번호가 겹치는 건</strong> — 파일의 「{NO_HEADER}」 칸에 적힌 번호를 다른 건(접수일이나 고객사가 다른 건)이 이미 쓰고 있어, 가져올 때 새 번호를 붙입니다. (번호 · 접수일 · 고객사가 모두 같은 줄은 같은 건으로 보고 건너뜁니다.)</p>
                <ul className="logs">
                  {parsed.renumbered.slice(0, LIST).map((r) => <li key={r.line}><span className="nowrap">{r.line}번째 줄</span><span>{r.no}</span></li>)}
                  {parsed.renumbered.length > LIST && <li><span className="nowrap">외</span><span>{parsed.renumbered.length - LIST}건</span></li>}
                </ul>
              </div>
            )}
            {parsed.unknown.length > 0 && (
              <div className="tablewrap tablewrap--tall" data-unknown tabIndex={0} role="region" aria-label="기준에 없는 이름">
                <table className="tbl">
                  <thead><tr><th>종류</th><th className="l">대장에 적힌 이름</th><th className="l">고객사</th><th>줄</th><th className="l">어떻게 넣을까요</th></tr></thead>
                  <tbody>
                    {parsed.unknown.map((u) => (
                      <tr key={u.key}>
                        <td>{KIND_LABEL[u.kind]}</td><td className="l">{u.name}</td><td className="l">{u.scope || '-'}</td><td>{u.count}</td>
                        <td className="l">
                          <select className="input input--auto" value={pick[u.key] ?? u.suggest ?? NEW} aria-label={`${u.name} 넣는 방법`} onChange={(e) => setPick({ ...pick, [u.key]: e.target.value })}>
                            {u.options.map((o) => <option key={o} value={o}>「{o}」(으)로 맞춤{o === u.suggest ? ' (권함)' : ''}</option>)}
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
                <span data-room>가져온 뒤 저장 용량 약 <strong>{fmtSize(plan.room.after)}</strong> / 어림 한도 {fmtSize(plan.room.quota)} ({plan.room.pct}%) — 지금은 {fmtSize(plan.room.now)}를 쓰고 있습니다.</span>
                {!plan.room.fits && ' 한도를 넘어 가져올 수 없습니다. 기간을 나눠 가져오거나, 먼저 자료를 내보낸 뒤 오래된 건을 덜어 주세요.'}
                {plan.room.fits && plan.room.near && ' 한도에 가깝습니다. 가져온 뒤 「설정 · 자료」에서 파일로도 받아 두세요.'}
              </Notice>
            )}
            <div className="row">
              <button type="button" className="btn btn--pri" disabled={!plan || !plan.room.fits} onClick={apply}>가져오기 ({parsed.rows.length}건)</button>
              <button type="button" className="btn" onClick={() => backup(data, '가져오기전')}>가져오기 전 자료 받기 (JSON)</button>
              <button type="button" className="btn" onClick={clearImport}>그만두기</button>
              <span className="hint">가져온 뒤에도 이 화면에서 바로 되돌릴 수 있습니다.</span>
            </div>
          </div>
        )}
      </section>

      <ArchiveCard data={data} setData={setData} asOf={asOf} />
    </>
  );
}
