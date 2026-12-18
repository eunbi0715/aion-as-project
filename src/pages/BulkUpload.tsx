// 엑셀 일괄 등록 4종(6판) — 고객사 · 계약 · 품목 · 설치장비. 양식 받기 → 파일 올리기 → 미리보기(중복 의심 · 없는 코드) → 등록.
import { useRef, useState, type DragEvent } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { uid } from '../lib/store';
import { Badge, Field, Notice, Segmented, StepNo } from '../shell/ui';
import type { Data } from '../domain/as';
import { BULK_HEADS, BULK_HINT, BULK_LABEL, STATE_LABEL, apply4, dropHint, plan4, templateRows, type BulkKind, type Plan4, type RowState } from '../domain/bulk4';
import { XLSX_TYPE, makeXlsx } from '../domain/xlsxWrite';
import { XlsxError, openXlsx } from '../domain/xlsx';
import { downloadBytes } from './parts';

const MAX_FILE = 30 * 1024 * 1024;
const LIST = 60;
const TONE: Record<RowState, 'ok' | 'warn' | 'mute' | 'bad'> = { ok: 'ok', dup: 'warn', skip: 'mute', error: 'bad' };
/** 등록 순서 — 고객사 → 계약 · 품목 → 설치장비(앞의 코드를 뒤 양식이 쓴다) */
const ORDER: BulkKind[] = ['customer', 'contract', 'item', 'install'];
const NOTE: Record<BulkKind, string> = {
  customer: '이미 등록된 고객사(이름 · 다른 이름)는 건너뜁니다. 이름이 비슷하면 중복 의심으로 표시합니다.',
  contract: '고객사코드가 없으면 오류입니다. 같은 고객사의 계약과 기간이 겹치면 중복 의심으로 표시합니다.',
  item: '제품군코드가 없으면 오류입니다. 같은 품명 · 모델이 있으면 건너뛰고, 비슷하면 중복 의심으로 표시합니다.',
  install: '고객사코드 · 품목코드가 없으면 오류입니다. 품목 · 계약은 먼저 등록해 둡니다.',
};

export function BulkUpload({ data, setData, kinds = ORDER }: { data: Data; setData: (n: Data | ((p: Data) => Data)) => void; kinds?: BulkKind[] }) {
  const [kind, setKind] = useState<BulkKind>(kinds[0]);
  const [plan, setPlan] = useState<Plan4 | null>(null);
  const [name, setName] = useState('');
  const [d1904, setD1904] = useState(false);
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState(false);
  const [over, setOver] = useState(false);
  const [withDup, setWithDup] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const clear = () => { setPlan(null); setName(''); setWithDup(false); };
  const pick = (k: BulkKind) => { setKind(k); clear(); setMsg(null); setGot(false); };

  const template = () => {
    downloadBytes(`${BULK_LABEL[kind]}_일괄등록_양식.xlsx`, makeXlsx(BULK_LABEL[kind], templateRows(kind)), XLSX_TYPE);
    setGot(true);
  };
  const onFile = async (f: File) => {
    setMsg(null);
    if (!/\.xlsx$/i.test(f.name)) { setMsg({ tone: 'bad', text: '엑셀(.xlsx) 파일만 올릴 수 있습니다.' }); return; }
    setBusy(true); clear();
    try {
      if (f.size > MAX_FILE) throw new XlsxError(`파일이 너무 큽니다(${Math.round(f.size / 1048576)}MB). 30MB 이하로 나눠 저장해 주세요.`);
      const wb = await openXlsx(await f.arrayBuffer());
      let found: Plan4 | null = null;
      for (let i = 0; i < Math.min(wb.sheets.length, 12) && !found?.headerFound; i++) {
        const sr = await wb.read(i);
        const keep = sr.rows.map((r, k) => ({ r, l: sr.lines[k] })).filter((x) => dropHint([x.r]).length);
        found = plan4(kind, keep.map((x) => x.r), data, { lines: keep.map((x) => x.l), date1904: wb.date1904 });
      }
      if (!found?.headerFound) throw new XlsxError(`‘${BULK_LABEL[kind]}’ 양식의 제목 행(${BULK_HEADS[kind].slice(0, 3).join(' · ')} …)을 찾지 못했습니다.`);
      setD1904(wb.date1904); setName(f.name); setPlan(found);
    } catch (e) {
      setMsg({ tone: 'bad', text: (e instanceof XlsxError ? e.message : '엑셀 파일을 읽지 못했습니다.') + ' 등록하지 않았습니다. 양식 파일을 받아 다시 작성해 주세요.' });
    } finally {
      setBusy(false);
    }
  };
  const apply = () => {
    if (!plan) return;
    let n = 0;
    setData((d) => { const r = apply4(d, plan, uid, withDup, d1904); n = r.n; return r.data; });
    setMsg({ tone: 'ok', text: `${BULK_LABEL[kind]} ${n}건을 등록했습니다.${kind === 'customer' || kind === 'item' ? ' 코드는 자동으로 붙었습니다.' : ''}` });
    clear();
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f && !busy) void onFile(f); };
  const cnt = (s: RowState) => plan?.rows.filter((r) => r.state === s).length ?? 0;
  const adds = cnt('ok') + (withDup ? cnt('dup') : 0);
  const step = plan ? 3 : got ? 2 : 1;
  const heads = BULK_HEADS[kind].map((h) => h.replace(/\*$/, ''));

  return (
    <div className="stack" data-card="bulk4">
      {kinds.length > 1 && <Segmented label="양식 종류" value={kind} onChange={pick} options={kinds.map((k) => ({ id: k, label: BULK_LABEL[k] }))} />}
      <ol className="progsteps progsteps--row" aria-label="일괄 등록 단계">
        {['양식 받기', '파일 올리기', '확인 후 등록'].map((s, i) => (
          <li key={s} className={i + 1 < step ? 'is-done' : i + 1 === step ? 'is-now' : ''} aria-current={i + 1 === step ? 'step' : undefined}><StepNo n={i + 1} done={i + 1 < step} />{s}</li>
        ))}
      </ol>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="tplrow" data-bulk-template={kind}>
        <FileSpreadsheet size={22} strokeWidth={1.6} aria-hidden="true" />
        <div className="tplrow__text"><strong>{BULK_LABEL[kind]}_일괄등록_양식.xlsx</strong><span>{heads.join(' · ')}</span></div>
        <button type="button" className="btn" onClick={template}>양식 받기</button>
      </div>
      <ul className="notes">
        <li>1행은 제목, 2행(※)은 안내입니다. 3행부터 한 줄에 하나씩 입력합니다. * 표시 항목은 꼭 입력합니다.</li>
        <li>{BULK_HINT[kind]}</li>
        <li>{NOTE[kind]} 등록된 정보는 바뀌지 않고 없는 것만 추가됩니다.</li>
        {kinds.length > 1 && <li>순서: 고객사 → 계약 · 품목 → 설치장비. 앞에서 붙은 코드를 뒤 양식에 씁니다.</li>}
      </ul>
      <input ref={file} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label={`${BULK_LABEL[kind]} 엑셀 파일`} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
      {name ? (
        <div className="row"><span className="hint">{name}</span><button type="button" className="btn btn--sm" disabled={busy} onClick={() => file.current?.click()}>다른 파일 선택</button></div>
      ) : (
        <div className={'dropzone' + (over ? ' is-over' : '')} data-bulk-drop onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <span>작성한 양식 파일을 여기에 끌어 놓거나</span>
          <button type="button" className="btn btn--pri" disabled={busy} onClick={() => file.current?.click()}>{busy ? '읽는 중…' : '파일 선택'}</button>
          <span className="hint">엑셀(.xlsx) 파일만 올릴 수 있습니다.</span>
        </div>
      )}
      {plan && (
        <div className="stack" data-bulk-preview>
          {plan.rows.length === 0 ? <Notice tone="warn">입력된 줄이 없습니다. 3행부터 입력했는지 확인해 주세요.</Notice> : (
            <Notice tone={cnt('error') ? 'warn' : 'info'}>
              <strong>미리보기</strong> — {plan.rows.length}줄 · 등록 {cnt('ok')} · 중복 의심 {cnt('dup')} · 건너뜀 {cnt('skip')} · 오류 {cnt('error')}. 오류 줄은 등록하지 않습니다. 양식을 고쳐 다시 올려 주세요.
            </Notice>
          )}
          {plan.rows.length > 0 && (
            <div className="tablewrap tablewrap--tall" tabIndex={0} role="region" aria-label="일괄 등록 미리보기">
              <table className="tbl">
                <thead><tr><th>줄</th><th className="l">결과</th><th className="l">{BULK_LABEL[kind]}</th><th className="l">사유</th></tr></thead>
                <tbody>
                  {plan.rows.slice(0, LIST).map((r) => (
                    <tr key={r.line} data-state={r.state}><td>{r.line}</td><td className="l"><Badge tone={TONE[r.state]}>{STATE_LABEL[r.state]}</Badge></td><td className="l">{r.title || '-'}</td><td className="l wrapcell">{r.msg || '-'}</td></tr>
                  ))}
                  {plan.rows.length > LIST && <tr><td className="l" colSpan={4}>{plan.rows.length}줄 가운데 처음 {LIST}줄만 보입니다. 건수는 위에 모두 나와 있습니다.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {cnt('dup') > 0 && <Field label="중복 의심"><label className="checkline"><input type="checkbox" checked={withDup} onChange={(e) => setWithDup(e.target.checked)} />중복 의심 {cnt('dup')}줄도 등록합니다(다른 곳이 맞을 때)</label></Field>}
          <div className="row">
            <button type="button" className="btn btn--pri" disabled={!adds} onClick={apply}>등록 ({adds}건)</button>
            <button type="button" className="btn" onClick={clear}>그만두기</button>
          </div>
        </div>
      )}
    </div>
  );
}
