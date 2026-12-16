// 기준 정보(고객사 · 설치장비) 일괄 등록 — 양식 받기 → 작성 → 파일 올리기 → 미리보기 → 등록. 미리보기에서 ‘등록’을 눌러야 반영된다.
import { useRef, useState, type DragEvent } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { uid } from '../lib/store';
import { Badge, Field, Notice, StepNo } from '../shell/ui';
import type { Data } from '../domain/as';
import { BULK_ORDER, KIND_NAME, applyBulk, planBulk, type BulkAction, type BulkPlan } from '../domain/bulk';
import { XlsxError, openXlsx, type Workbook, type XlsxSheet } from '../domain/xlsx';

const MAX_FILE = 30 * 1024 * 1024;
/** 미리보기에 늘어놓는 줄 수(건수는 위에 모두 나온다) */
const LIST = 60;
const TEMPLATE_NAME = '기준정보_일괄등록_양식.xlsx';
const TEMPLATE_URL = `${import.meta.env.BASE_URL}templates/master-bulk-template.xlsx`;
const ACTION: Record<BulkAction, { text: string; tone: 'ok' | 'mute' | 'warn' }> = {
  customer: { text: '고객사 새로 등록', tone: 'ok' }, equip: { text: '장비 새로 등록', tone: 'ok' }, exists: { text: '이미 있음', tone: 'mute' }, skip: { text: '건너뜀', tone: 'warn' },
};
type Source = { name: string; sheets: XlsxSheet[]; idx: number };
const isXlsx = (f: File) => /\.xlsx$/i.test(f.name);

export function BulkMaster({ data, setData }: { data: Data; setData: (n: Data | ((p: Data) => Data)) => void }) {
  const [plan, setPlan] = useState<BulkPlan | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState(false);          // 양식을 받았는가(단계 표시용)
  const [over, setOver] = useState(false);        // 파일을 끌어 영역 위에 올려 둔 동안
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const book = useRef<Workbook | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const clear = () => { setPlan(null); setSrc(null); book.current = null; };

  const readSheet = async (wb: Workbook, i: number) => { const sr = await wb.read(i); return planBulk(sr.rows, data, { lines: sr.lines }); };
  const onFile = async (f: File) => {
    setMsg(null);
    if (!isXlsx(f)) { setMsg({ tone: 'bad', text: '엑셀(.xlsx) 파일만 올릴 수 있습니다.' }); return; }
    setBusy(true); setPlan(null); setSrc(null);
    try {
      if (f.size > MAX_FILE) throw new XlsxError(`파일이 너무 큽니다(${Math.round(f.size / 1048576)}MB). 30MB 이하로 나눠 저장해 주세요.`);
      const wb = await openXlsx(await f.arrayBuffer());
      // ‘고객사’ 제목이 있는 첫 시트를 선택한다. 없으면 첫 시트.
      let idx = 0;
      let first: BulkPlan | null = null;
      for (let i = 0; i < Math.min(wb.sheets.length, 12); i++) {
        const p = await readSheet(wb, i);
        if (i === 0) first = p;
        if (p.headerFound) { idx = i; first = p; break; }
      }
      book.current = wb;
      setSrc({ name: f.name, sheets: wb.sheets, idx });
      setPlan(first);
    } catch (e) {
      setMsg({ tone: 'bad', text: (e instanceof XlsxError ? e.message : '엑셀 파일을 읽지 못했습니다.') + ' 등록하지 않았습니다. 양식 파일을 받아 다시 작성해 주세요.' });
    } finally {
      setBusy(false);
    }
  };
  const pickSheet = async (i: number) => {
    if (!book.current || !src) return;
    setBusy(true);
    try { setPlan(await readSheet(book.current, i)); setSrc({ ...src, idx: i }); }
    catch (e) { setMsg({ tone: 'bad', text: e instanceof XlsxError ? e.message : '시트를 읽지 못했습니다.' }); }
    finally { setBusy(false); }
  };
  const apply = () => {
    if (!plan) return;
    setData((d) => applyBulk(d, plan, uid));
    setMsg({ tone: 'ok', text: `고객사 ${plan.newCustomers.length}곳 · 설치장비 ${plan.newEquips}개를 등록했습니다.` });
    clear();
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f && !busy) void onFile(f);
  };
  const adds = plan ? plan.newCustomers.length + plan.newEquips : 0;
  const step = plan ? 3 : got ? 2 : 1;
  const steps = ['양식 받기', '파일 올리기', '확인 후 등록'];

  return (
    <section className="card" data-card="bulk">
      <ol className="progsteps progsteps--row" aria-label="일괄 등록 단계">
        {steps.map((s, i) => (
          <li key={s} className={i + 1 < step ? 'is-done' : i + 1 === step ? 'is-now' : ''} aria-current={i + 1 === step ? 'step' : undefined}>
            <StepNo n={i + 1} done={i + 1 < step} />{s}
          </li>
        ))}
      </ol>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <div className="tplrow" data-bulk-template>
        <FileSpreadsheet size={22} strokeWidth={1.6} aria-hidden="true" />
        <div className="tplrow__text"><strong>{TEMPLATE_NAME}</strong><span>등록 시트에 입력하고, 작성 안내 시트에서 예시를 확인합니다.</span></div>
        <a className="btn" href={TEMPLATE_URL} download={TEMPLATE_NAME} onClick={() => setGot(true)}>양식 받기</a>
      </div>

      <ul className="notes">
        <li>한 줄에 장비 하나씩 입력합니다. 장비 이름을 비우면 고객사만 등록합니다.</li>
        <li>종류는 H/W 또는 S/W 를 선택합니다.</li>
        <li>이미 등록된 고객사 · 장비는 바뀌지 않고, 없는 것만 추가됩니다.</li>
      </ul>

      <input ref={file} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="기준 정보 엑셀 파일" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
      {src ? (
        <div className="row" data-bulk-read>
          <span className="hint">{src.name} · 시트 {src.sheets.length}개</span>
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => file.current?.click()}>다른 파일 선택</button>
        </div>
      ) : (
        <div className={'dropzone' + (over ? ' is-over' : '')} data-bulk-drop
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <span>작성한 양식 파일을 여기에 끌어 놓거나</span>
          <button type="button" className="btn btn--pri" disabled={busy} onClick={() => file.current?.click()}>{busy ? '읽는 중…' : '파일 선택'}</button>
          <span className="hint">엑셀(.xlsx) 파일만 올릴 수 있습니다.</span>
        </div>
      )}
      {src && src.sheets.length > 1 && (
        <div className="form">
          <Field label="읽을 시트" hint="‘고객사’ 열이 있는 첫 시트를 선택했습니다">
            <select className="input" value={src.idx} aria-label="기준 정보 읽을 시트" disabled={busy} onChange={(e) => void pickSheet(Number(e.target.value))}>
              {src.sheets.map((s, i) => <option key={i} value={i}>{s.name}{s.hidden ? ' (숨긴 시트)' : ''}</option>)}
            </select>
          </Field>
        </div>
      )}

      {plan && (
        <div className="stack" data-bulk-preview>
          {plan.total === 0 ? (
            <Notice tone="warn">입력된 줄이 없습니다. 등록 시트 3행부터 입력했는지 확인해 주세요.</Notice>
          ) : (
            <Notice tone={adds ? 'info' : 'warn'}>
              <strong>미리보기</strong> — 읽은 줄 {plan.total}줄 가운데 <strong>새로 등록: 고객사 {plan.newCustomers.length}곳 · 설치장비 {plan.newEquips}개</strong> · 이미 있음 {plan.exists}줄 · 건너뜀 {plan.skipped}줄.
              {plan.headerFound ? ` 제목 행은 ${plan.headerLine}번째 줄에서 찾았습니다.` : ` 제목 행을 찾지 못해 ${BULK_ORDER.join(' · ')} 순서로 읽었습니다.`}
              {plan.kindGuessed > 0 && ` 종류가 빈 ${plan.kindGuessed}줄은 H/W 로 읽었습니다.`}
              {' '}이미 있는 고객사 · 장비는 바꾸지 않고, 없는 것만 더합니다.
              {plan.skipped > 0 && <> 건너뜀 {plan.skipped}줄 — 표의 사유를 확인하고 양식을 고쳐 다시 올려 주세요.</>}
            </Notice>
          )}
          {plan.total > 0 && (
            <div className="tablewrap tablewrap--tall" tabIndex={0} role="region" aria-label="일괄 등록 미리보기">
              <table className="tbl">
                <thead><tr><th>줄</th><th className="l">어떻게 되나</th><th className="l">고객사</th><th className="c">종류</th><th className="l">장비 이름</th><th className="l">위치</th><th className="l">사유</th></tr></thead>
                <tbody>
                  {plan.rows.slice(0, LIST).map((r) => (
                    <tr key={r.line}>
                      <td>{r.line}</td>
                      <td className="l"><Badge tone={ACTION[r.action].tone}>{ACTION[r.action].text}</Badge>{r.newCustomer && r.action === 'equip' && <> <Badge tone="blue">고객사도 새로</Badge></>}</td>
                      <td className="l">{r.customer || '-'}</td>
                      <td className="c">{r.name ? KIND_NAME[r.kind] : '-'}</td>
                      <td className="l">{r.name || '-'}</td>
                      <td className="l">{[r.location, r.detail].filter(Boolean).join(' · ') || '-'}</td>
                      <td className="l wrapcell">{r.why || '-'}</td>
                    </tr>
                  ))}
                  {plan.rows.length > LIST && <tr><td className="l" colSpan={7}>{plan.rows.length}줄 가운데 처음 {LIST}줄만 보입니다. 건수는 위에 모두 나와 있습니다.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          <div className="row">
            <button type="button" className="btn btn--pri" disabled={!adds} onClick={apply}>등록 (고객사 {plan.newCustomers.length}곳 · 장비 {plan.newEquips}개)</button>
            <button type="button" className="btn" onClick={clear}>그만두기</button>
          </div>
        </div>
      )}
    </section>
  );
}
