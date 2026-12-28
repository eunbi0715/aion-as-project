// 엑셀 일괄 등록 4종(6판) + 통합 등록(8판) — 양식 받기 → 파일 올리기 → 미리보기(중복 의심 · 없는 코드) → 등록.
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { download, today } from '../lib/io';
import { uid } from '../lib/store';
import { Badge, Field, Notice, Segmented, StepNo } from '../shell/ui';
import type { Data } from '../domain/as';
import { AfterSwap } from './TempPanels';
import { BACKUP_NOTE } from '../domain/contact';
import { NEW_PICK, BULK_HEADS, BULK_HINT, BULK_LABEL, BULK_ORDER4, STATE_LABEL, addsOf, applyAll, dropHint, kindOfSheet, plan4, planAll, templateRows, type BulkKind, type BulkLine, type BulkSheet, type DupPick, type Picks, type Plan4, type RowState } from '../domain/bulk4';
import { XLSX_TYPE, makeXlsx, makeXlsxBook } from '../domain/xlsxWrite';
import { XlsxError, openXlsx } from '../domain/xlsx';
import { downloadBytes } from './parts';

const MAX_FILE = 30 * 1024 * 1024;
const MAX_SHEETS = 12;
const LIST = 60;
const TONE: Record<RowState, 'ok' | 'warn' | 'mute' | 'bad' | 'blue'> = { ok: 'ok', fill: 'blue', person: 'warn', swap: 'warn', pick: 'bad', dup: 'warn', skip: 'mute', error: 'bad' };
const STATES: RowState[] = ['ok', 'fill', 'person', 'swap', 'pick', 'dup', 'skip', 'error'];
const NOTE: Record<BulkKind, string> = {
  customer: '이미 등록된 고객사(이름 · 다른 이름)는 빈 항목만 채웁니다(보완). 계약 담당자가 등록된 정보와 다르면 체크한 줄만 바꿉니다. 이름이 비슷하면 중복 의심으로 표시합니다.',
  contract: '고객사 · 사업장 · 설치장비는 먼저 등록되어 있어야 합니다. 같은 고객사의 계약과 기간이 겹치면 중복 의심으로 표시합니다. 확정 줄은 기간이 같은 임시 계약을 교체하고, 기간이 바뀌었으면 어느 계약인지 선택합니다.',
  item: '제품군코드가 없으면 오류입니다. 같은 품명 · 모델이 있으면 건너뛰고, 비슷하면 중복 의심으로 표시합니다.',
  install: '고객사와 품목은 먼저 등록되어 있어야 합니다. 그 고객사에 이미 있는 확정 장비는 건너뛰고, 임시 장비는 확정 줄이 교체합니다. 이름이 같은 품목이 둘 이상이면 인치를 함께 적거나 품목코드로 적습니다.',
};
const ORDER_TEXT = BULK_ORDER4.map((k) => BULK_LABEL[k]).join(' → ');
const ALL = 'all';
type Mode = BulkKind | typeof ALL;
type Book = { name: string; sheets: BulkSheet[]; d1904: boolean; unused: string[]; more: boolean };
type Done = { tone: 'ok' | 'warn' | 'bad'; text: string; missed: (BulkLine & { kind: BulkKind })[]; notes: (BulkLine & { kind: BulkKind })[]; touched?: string[]; left?: string[] };

/** allFirst = 통합 등록을 맨 앞에 두고 먼저 고른다(고객사 관리에서 열 때) */
export function BulkUpload({ data, setData, kinds = BULK_ORDER4, allFirst = false }: { allFirst?: boolean; data: Data; setData: (n: Data | ((p: Data) => Data)) => void; kinds?: BulkKind[] }) {
  const [mode, setMode] = useState<Mode>(allFirst ? ALL : kinds[0]);
  const [book, setBook] = useState<Book | null>(null);
  const [dup, setDup] = useState<DupPick>({});
  const [picks, setPicks] = useState<Picks>({});
  const [people, setPeople] = useState<number[]>([]);   // 담당자를 바꾸기로 체크한 고객사 줄
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState(false);
  const [over, setOver] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const all = mode === ALL;
  const label = all ? '통합' : BULK_LABEL[mode];
  const clear = () => { setBook(null); setDup({}); setPicks({}); setPeople([]); };
  const pick = (k: Mode) => { setMode(k); clear(); setDone(null); setGot(false); };
  const fail = (text: string) => setDone({ tone: 'bad', text, missed: [], notes: [] });

  const template = () => {
    downloadBytes(`${label}_일괄등록_양식.xlsx`, all ? makeXlsxBook(BULK_ORDER4.map((k) => ({ name: BULK_LABEL[k], rows: templateRows(k) }))) : makeXlsx(BULK_LABEL[mode], templateRows(mode)), XLSX_TYPE);
    setGot(true);
  };
  const onFile = async (f: File) => {
    setDone(null);
    if (!/\.xlsx$/i.test(f.name)) { fail('엑셀(.xlsx) 파일만 올릴 수 있습니다.'); return; }
    setBusy(true); clear();
    try {
      if (f.size > MAX_FILE) throw new XlsxError(`파일이 너무 큽니다(${Math.round(f.size / 1048576)}MB). 30MB 이하로 나눠 저장해 주세요.`);
      const wb = await openXlsx(await f.arrayBuffer());
      const sheets: BulkSheet[] = [];
      const unused = wb.sheets.slice(MAX_SHEETS).map((s) => s.name);
      for (let i = 0; i < Math.min(wb.sheets.length, MAX_SHEETS) && (all || !sheets.length); i++) {
        const sr = await wb.read(i);
        const keep = sr.rows.map((r, k) => ({ r, l: sr.lines[k] })).filter((x) => dropHint([x.r]).length);
        const rows = keep.map((x) => x.r);
        const kind = all ? kindOfSheet(wb.sheets[i].name, rows) : plan4(mode, rows, data).headerFound ? mode : null;
        if (kind && !sheets.some((s) => s.kind === kind)) sheets.push({ kind, name: wb.sheets[i].name, rows, lines: keep.map((x) => x.l) });
        else unused.push(wb.sheets[i].name);
      }
      if (!sheets.length) throw new XlsxError(all ? '등록할 시트를 찾지 못했습니다.' : `‘${BULK_LABEL[mode]}’ 양식의 제목 행을 찾지 못했습니다. 필수 열(${BULK_HEADS[mode].filter((h) => h.endsWith('*')).map((h) => h.slice(0, -1)).join(' · ')})이 모두 있어야 합니다.`);
      const known = wb.sheets.filter((s) => Object.values(BULK_LABEL).includes(s.name.trim())).length;
      setBook({ name: f.name, sheets, d1904: wb.date1904, unused: all ? unused : [], more: !all && kinds.length > 1 && known > 1 });
    } catch (e) {
      fail((e instanceof XlsxError ? e.message : '엑셀 파일을 읽지 못했습니다.') + ' 등록하지 않았습니다. 양식 파일을 받아 다시 작성해 주세요.');
    } finally {
      setBusy(false);
    }
  };
  /** 앞 시트가 등록된 상태를 가정한 검사 — 중복 의심을 함께 넣기로 바꾸면 뒤 시트도 다시 본다 */
  const plans = useMemo(() => (book ? planAll(book.sheets, data, dup, book.d1904, picks, people) : []), [book, data, dup, picks, people]);
  const persons = plans.reduce((n, p) => n + p.rows.filter((r) => r.on).length, 0);
  const swaps = plans.reduce((n, p) => n + p.rows.filter((r) => r.state === 'swap').length, 0);
  const waits = plans.reduce((n, p) => n + p.rows.filter((r) => r.state === 'pick').length, 0);
  const left = plans.flatMap((p) => p.left ?? []);
  const adds = plans.reduce((n, p) => n + addsOf(p, dup[p.kind]), 0);
  const apply = () => {
    if (!book) return;
    const r = applyAll(data, plans, uid, dup, book.d1904);
    setData(r.data);
    const missed = r.results.flatMap((x) => x.missed.map((l) => ({ ...l, kind: x.kind })));
    const notes = r.results.flatMap((x) => x.notes.map((l) => ({ ...l, kind: x.kind })));
    setDone({ tone: missed.length ? 'warn' : 'ok', text: `${r.results.map((x) => `${BULK_LABEL[x.kind]} ${x.n - x.joined}건${x.joined ? `(설치 위치 포함 ${x.n}줄)` : ''}${x.filled ? `(기존 고객사 보완 ${x.filled}줄)` : ''}${x.swapped ? `(임시값 교체 ${x.swapped}줄)` : ''}`).join(' · ')}을 등록했습니다.${missed.length ? ` ${missed.length}줄은 등록하지 못했습니다.` : ''}`, missed, notes, left,
      touched: [...new Set([...r.results.flatMap((x) => x.touched), ...r.data.master.customers.filter((c) => r.data.master.equips.some((e) => left.includes(e.id) && e.customer === c.name)).map((c) => c.id)])] });
    clear();
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f && !busy) void onFile(f); };
  const step = book ? 3 : got ? 2 : 1;

  return (
    <div className="stack" data-card="bulk4">
      {kinds.length > 1 && <Segmented<Mode> label="양식 종류" value={mode} onChange={pick} options={[...(allFirst ? [{ id: ALL as Mode, label: '통합 등록' }] : []), ...kinds.map((k) => ({ id: k as Mode, label: BULK_LABEL[k] })), ...(allFirst ? [] : [{ id: ALL as Mode, label: '통합 등록' }])]} />}
      <ol className="progsteps progsteps--row" aria-label="일괄 등록 단계">
        {['양식 받기', '파일 올리기', '확인 후 등록'].map((s, i) => (
          <li key={s} className={i + 1 < step ? 'is-done' : i + 1 === step ? 'is-now' : ''} aria-current={i + 1 === step ? 'step' : undefined}><StepNo n={i + 1} done={i + 1 < step} />{s}</li>
        ))}
      </ol>
      {done && <Notice tone={done.tone}>{done.text}</Notice>}
      {done && done.missed.length > 0 && <LineTable label="등록되지 않은 줄" rows={done.missed} />}
      {done?.missed.length ? <p className="hint">같은 파일을 다시 올리면 등록된 줄은 건너뜁니다. 기간이 겹치는 계약은 중복 의심으로 표시되고, 맞으면 체크해서 등록합니다.</p> : null}
      {done && done.notes.length > 0 && <LineTable label="등록했지만 확인할 줄" rows={done.notes} />}
      {done?.touched && <AfterSwap data={data} setData={setData} customers={done.touched} left={done.left ?? []} />}
      <div className="tplrow" data-bulk-template={mode}>
        <FileSpreadsheet size={22} strokeWidth={1.6} aria-hidden="true" />
        <div className="tplrow__text"><strong>{label}_일괄등록_양식.xlsx</strong><span>{all ? `시트 4개: ${BULK_ORDER4.map((k) => BULK_LABEL[k]).join(' · ')}` : BULK_HEADS[mode].join(' · ')}</span></div>
        <button type="button" className="btn" onClick={template}>양식 받기</button>
      </div>
      <ul className="notes">
        <li>1행은 제목, 2행(※)은 안내입니다. 3행부터 한 줄에 하나씩 입력합니다. * 표시 항목은 꼭 입력합니다.</li>
        {all ? (
          <>
            <li>한 파일의 시트를 {ORDER_TEXT} 순서로 등록합니다. 일부 시트만 있어도 됩니다.</li>
            <li>같은 파일에서 새로 등록하는 고객사 · 품목 · 설치장비는 코드 대신 이름으로 적습니다. 확정된 정보는 바뀌지 않고, 확인 상태가 임시인 설치장비 · 계약만 확정 줄이 교체합니다. 이미 등록된 고객사는 빈 항목만 채웁니다.</li>
          </>
        ) : (
          <>
            <li>{BULK_HINT[mode]}</li>
            <li>{NOTE[mode]}{mode !== 'customer' && ' 확정된 정보는 바뀌지 않습니다.'}</li>
            {kinds.length > 1 && <li>순서: {ORDER_TEXT}. 앞에서 등록한 정보를 뒤 양식이 씁니다.</li>}
          </>
        )}
      </ul>
      <input ref={file} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label={`${label} 엑셀 파일`} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
      {book ? (
        <div className="row"><span className="hint">{book.name}</span><button type="button" className="btn btn--sm" disabled={busy} onClick={() => file.current?.click()}>다른 파일 선택</button></div>
      ) : (
        <div className={'dropzone' + (over ? ' is-over' : '')} data-bulk-drop onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <span>작성한 양식 파일을 여기에 끌어 놓거나</span>
          <button type="button" className="btn btn--pri" disabled={busy} onClick={() => file.current?.click()}>{busy ? '읽는 중…' : '파일 선택'}</button>
          <span className="hint">엑셀(.xlsx) 파일만 올릴 수 있습니다.</span>
        </div>
      )}
      {book && (
        <div className="stack" data-bulk-preview>
          {book.more && <Notice>이 파일에는 다른 양식의 시트도 있습니다. ‘통합 등록’을 선택하면 한 번에 등록합니다.</Notice>}
          {book.unused.length > 0 && <Notice>읽지 않은 시트: {book.unused.join(', ')}. 필수 열이 모두 있는 시트만, 종류마다 하나씩 읽습니다.</Notice>}
          {plans.map((p) => <Preview key={p.kind} plan={p} sheet={all ? book.sheets.find((s) => s.kind === p.kind)!.name : ''} data={data} onPick={(line, v) => setPicks({ ...picks, [line]: v })} onPerson={(line, v) => setPeople(v ? [...people, line] : people.filter((x) => x !== line))} dup={!!dup[p.kind]} onDup={(v) => setDup({ ...dup, [p.kind]: v })} />)}
          {adds > 0 && left.length > 0 && <Notice tone="warn">확정본에 없는 임시 장비가 {left.length}개 있습니다. 등록한 뒤 하나씩 삭제하거나 그대로 둘 수 있습니다.</Notice>}
          {!adds && left.length > 0 && <AfterSwap data={data} setData={setData} customers={[]} left={left} />}
          {waits > 0 && <Notice tone="warn">선택 필요 {waits}줄은 교체할 임시 계약을 선택해야 등록됩니다.</Notice>}
          {swaps + persons > 0 && <div data-backup-guide><Notice tone="warn"><strong>{[swaps ? `임시값 ${swaps}줄이 교체됩니다.` : '', persons ? `계약 담당자 ${persons}곳이 바뀝니다.` : ''].filter(Boolean).join(' ')}</strong> 되돌릴 수 없으니 등록하기 전에 백업 파일을 받아 두세요. <button type="button" className="btn btn--sm" onClick={() => download(`AS관리_데이터_${swaps ? '확정본교체전' : '담당자변경전'}_${today()}.json`, JSON.stringify(data, null, 2), 'application/json')}>백업 파일 받기</button> {BACKUP_NOTE}</Notice></div>}
          <div className="row">
            <button type="button" className="btn btn--pri" disabled={!adds} onClick={apply}>등록 ({adds}건{swaps ? ` · 교체 ${swaps}` : ''})</button>
            <button type="button" className="btn" onClick={clear}>그만두기</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 시트 하나의 미리보기 — 결과별 건수, 줄마다 사유, 중복 의심도 넣기 */
function Preview({ plan, data, onPick, onPerson, sheet, dup, onDup }: { plan: Plan4; data: Data; onPick: (line: number, v: string) => void; onPerson: (line: number, v: boolean) => void; sheet: string; dup: boolean; onDup: (v: boolean) => void }) {
  const cnt = (s: RowState) => plan.rows.filter((r) => r.state === s).length;
  const label = BULK_LABEL[plan.kind];
  const shown = plan.rows.filter((r, i) => i < LIST || r.options || r.state === 'swap' || r.state === 'fill' || r.state === 'person');   // 보완 · 교체 · 선택할 줄은 뒤에 있어도 보인다
  const ctText = (id: string) => { const x = data.master.contracts.find((c) => c.id === id); return x ? [x.no, x.title || x.type, `${x.start} ~ ${x.end}`].join(' · ') : id; };
  return (
    <div className="stack stack--tight" data-bulk-sheet={plan.kind}>
      {plan.rows.length === 0 ? <Notice tone="warn">{sheet && <strong>{label} — </strong>}입력된 줄이 없습니다. 3행부터 입력했는지 확인해 주세요.</Notice> : (
        <Notice tone={cnt('error') ? 'warn' : 'info'}>
          <strong>{sheet ? `${label}${sheet.trim() === label ? '' : ` (시트 ‘${sheet}’)`}` : '미리보기'}</strong> — {plan.rows.length}줄 · {STATES.filter((s) => cnt(s) || s === 'ok' || s === 'skip' || s === 'error').map((s) => `${STATE_LABEL[s]} ${cnt(s)}`).join(' · ')}.{cnt('error') > 0 && ' 오류 줄은 등록하지 않습니다. 양식을 고쳐 다시 올려 주세요.'}
        </Notice>
      )}
      {plan.rows.length > 0 && (
        <div className="tablewrap tablewrap--tall" tabIndex={0} role="region" aria-label={`${label} 일괄 등록 미리보기`}>
          <table className="tbl">
            <thead><tr><th>줄</th><th className="l">결과</th><th className="l">{label}</th><th className="l">사유</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.line} data-state={r.state}><td>{r.line}</td><td className="l"><Badge tone={TONE[r.state]}>{STATE_LABEL[r.state]}</Badge></td><td className="l">{r.title || '-'}</td><td className="l wrapcell">{r.msg || (r.diff ? '' : '-')}
                  {!!r.diff && <ul className="notes" data-diff>{r.diff.length ? r.diff.map((x) => <li key={x}>{x}</li>) : <li>바뀌는 값 없이 확정합니다</li>}</ul>}
                  {r.state === 'person' && <label className="checkline"><input type="checkbox" data-person={r.line} checked={!!r.on} onChange={(e) => onPerson(r.line, e.target.checked)} />담당자를 바꿉니다</label>}
                  {r.options && <select className="input" value={r.pick ?? ''} aria-label={`${r.line}줄 교체할 임시 계약`} onChange={(e) => onPick(r.line, e.target.value)}><option value="">교체할 임시 계약 선택</option>{r.options.map((id) => <option key={id} value={id}>{ctText(id)}</option>)}<option value={NEW_PICK}>새 계약으로 등록</option></select>}</td></tr>
              ))}
              {plan.rows.length > shown.length && <tr><td className="l" colSpan={4}>{plan.rows.length}줄 가운데 {shown.length}줄만 보입니다. 건수는 위에 모두 나와 있습니다.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {cnt('dup') > 0 && <Field label="중복 의심"><label className="checkline"><input type="checkbox" checked={dup} onChange={(e) => onDup(e.target.checked)} />{sheet ? `${label} ` : ''}중복 의심 {cnt('dup')}줄도 등록합니다(다른 곳이 맞을 때)</label></Field>}
    </div>
  );
}

function LineTable({ label, rows }: { label: string; rows: (BulkLine & { kind: BulkKind })[] }) {
  return (
    <div className="tablewrap tablewrap--tall" tabIndex={0} role="region" aria-label={label} data-bulk-lines={label}>
      <table className="tbl">
        <thead><tr><th className="l">{label}</th><th>줄</th><th className="l">내용</th><th className="l">사유</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={`${r.kind}-${r.line}`}><td className="l">{BULK_LABEL[r.kind]}</td><td>{r.line}</td><td className="l">{r.title || '-'}</td><td className="l wrapcell">{r.why}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
