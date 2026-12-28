// 기존 대장 가져오기(처음 한 번) — 1안: AS대장 화면의 탭에서 ‘설정 > 데이터 관리’로 옮겼다. 화면 · 로직은 그대로.
// 엑셀 파일(.xlsx) 올리기나 복사해 붙여 넣기 → 미리보기 → 가져오기. 넣기 전에 trySave 로 실제로 써 보고, 넘치면 막는다.
import { useMemo, useRef, useState } from 'react';
import { download, today } from '../lib/io';
import { uid } from '../lib/store';
import { Field, Notice, Tip } from '../shell/ui';
import type { Data } from '../domain/as';
import { KIND_LABEL, NEW, NO_HEADER, SKIP_LABEL, applyLedger, parseLedger, parseLedgerTable, type ParsedLedger, type SkipKind } from '../domain/ledger';
import { fmtBytes, fmtSize, roomFor } from '../domain/storage';
import { XlsxError, openXlsx, type Workbook, type XlsxSheet } from '../domain/xlsx';
import { storedChars, trySave, usedChars } from '../saveRoom';
import { SITE } from '../site';
import { withCodes } from '../domain/items';
import { BACKUP_NOTE } from '../domain/contact';

/** 미리보기에서 줄을 다 늘어놓지 않는다 — 건너뛴 줄 · 번호가 겹친 줄은 처음 몇 줄만 */
const LIST = 30;
const MAX_FILE = 30 * 1024 * 1024;
const SKIP_ORDER: SkipKind[] = ['date', 'customer', 'content', 'done', 'dup', 'same'];

type Source = { name: string; sheets: XlsxSheet[]; idx: number; ms: number; bytes: number };
type Undo = { data: Data; count: number };
// 방금 가져온 것을 되돌릴 수 있게, 가져오기 전 데이터를 이 창이 열려 있는 동안 들고 있는다(다른 탭에 다녀와도 남는다)
let kept: Undo | null = null;

export function LedgerImport({ data, setData }: { data: Data; setData: (n: Data | ((p: Data) => Data)) => void }) {
  const [paste, setPaste] = useState('');
  const [parsed, setParsed] = useState<ParsedLedger | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(kept);
  const book = useRef<Workbook | null>(null);
  const file = useRef<HTMLInputElement>(null);

  // 미리보기 — 실제로 넣었을 때의 데이터를 만들어 보고, 저장 공간에 들어가는지 크기를 계산한다(아직 저장하지 않는다)
  const plan = useMemo(() => {
    if (!parsed || !parsed.rows.length) return null;
    const next = withCodes(applyLedger(data, parsed, pick, uid));   // 새로 올린 고객사 · 장비에 코드 · 품목을 붙인다(5판)
    const json = JSON.stringify(next);
    return { next, json, room: roomFor(usedChars(), storedChars('data'), SITE.prefix.length + 4 + json.length) };
  }, [parsed, pick, data]);

  const clearImport = () => { setParsed(null); setPaste(''); setPick({}); setSrc(null); book.current = null; };

  const apply = () => {
    if (!parsed || !plan) return;
    // 실제로 저장해 본다 — 공간이 모자라면 옛 데이터가 그대로 남고, 가져오지 않는다
    if (!plan.room.fits || !trySave('data', plan.json)) {
      setMsg({ tone: 'bad', text: `저장 공간이 모자라 가져오지 않았습니다. 지금 데이터는 그대로입니다. 가져온 뒤 필요한 용량은 약 ${fmtSize(plan.room.after)}인데 이 브라우저의 최대 용량은 ${fmtSize(plan.room.quota)}입니다. 기간을 나눠 가져오거나, 먼저 백업 파일을 받은 뒤 아래 연도별 보관 · 정리로 오래된 건을 정리해 주세요.` });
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
    <div className="stack" data-card="import">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {undo && (
        <Notice tone="info">
          방금 가져온 <strong>{undo.count}건</strong>을 되돌릴 수 있습니다. 가져오기 전 데이터는 이 창을 닫거나 새로 고치면 사라지니, 필요하면 파일로 받아 두세요.
          <span className="row">
            <button type="button" className="btn btn--sm" onClick={() => backup(undo.data, '가져오기전')}>가져오기 전 데이터 백업 (JSON)</button><span className="hint">{BACKUP_NOTE}</span>
            <button type="button" className="btn btn--sm" onClick={rollback}>가져오기 되돌리기</button>
            <button type="button" className="btn btn--sm" onClick={() => { kept = null; setUndo(null); }}>확인했습니다</button>
          </span>
        </Notice>
      )}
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
                {plan.room.fits && plan.room.near && ' 한도에 가깝습니다. 가져온 뒤 백업 파일도 받아 두세요.'}
              </Notice>
            )}
            <div className="row">
              <button type="button" className="btn btn--pri" disabled={!plan || !plan.room.fits} onClick={apply}>가져오기 ({parsed.rows.length}건)</button>
              <button type="button" className="btn" onClick={() => backup(data, '가져오기전')}>가져오기 전 데이터 백업 (JSON)</button><span className="hint">{BACKUP_NOTE}</span>
              <button type="button" className="btn" onClick={clearImport}>그만두기</button>
              <span className="hint">가져온 뒤에도 여기서 바로 되돌릴 수 있습니다.</span>
            </div>
          </div>
        )}
    </div>
  );
}
