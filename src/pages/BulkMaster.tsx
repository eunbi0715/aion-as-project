// 기준 정보(고객사 · 설치장비)를 엑셀 파일이나 붙여 넣기로 한꺼번에 올리는 칸(4차). 읽어 본 뒤 미리보기에서 「올리기」를 눌러야 들어간다.
import { useRef, useState } from 'react';
import { parseTsv } from '../lib/io';
import { uid } from '../lib/store';
import { Badge, Field, Notice } from '../shell/ui';
import type { Data } from '../domain/as';
import { BULK_ORDER, KIND_NAME, applyBulk, planBulk, type BulkAction, type BulkPlan } from '../domain/bulk';
import { XlsxError, openXlsx, type Workbook, type XlsxSheet } from '../domain/xlsx';

const MAX_FILE = 30 * 1024 * 1024;
/** 미리보기에 늘어놓는 줄 수(건수는 위에 모두 나온다) */
const LIST = 60;
const ACTION: Record<BulkAction, { text: string; tone: 'ok' | 'mute' | 'warn' }> = {
  customer: { text: '고객사 새로 등록', tone: 'ok' }, equip: { text: '장비 새로 등록', tone: 'ok' }, exists: { text: '이미 있음', tone: 'mute' }, skip: { text: '건너뜀', tone: 'warn' },
};
type Source = { name: string; sheets: XlsxSheet[]; idx: number };

export function BulkMaster({ data, setData }: { data: Data; setData: (n: Data | ((p: Data) => Data)) => void }) {
  const [paste, setPaste] = useState('');
  const [plan, setPlan] = useState<BulkPlan | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const book = useRef<Workbook | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const clear = () => { setPlan(null); setPaste(''); setSrc(null); book.current = null; };

  const readSheet = async (wb: Workbook, i: number) => { const sr = await wb.read(i); return planBulk(sr.rows, data, { lines: sr.lines }); };
  const onFile = async (f: File) => {
    setBusy(true); setMsg(null); setPlan(null); setPaste(''); setSrc(null);
    try {
      if (f.size > MAX_FILE) throw new XlsxError(`파일이 너무 큽니다(${Math.round(f.size / 1048576)}MB). 30MB 이하로 나눠 저장해 주세요.`);
      const wb = await openXlsx(await f.arrayBuffer());
      // 「고객사」 머리글이 있는 첫 시트를 고른다. 없으면 첫 시트.
      let idx = 0;
      let got: BulkPlan | null = null;
      for (let i = 0; i < Math.min(wb.sheets.length, 12); i++) {
        const p = await readSheet(wb, i);
        if (i === 0) got = p;
        if (p.headerFound) { idx = i; got = p; break; }
      }
      book.current = wb;
      setSrc({ name: f.name, sheets: wb.sheets, idx });
      setPlan(got);
    } catch (e) {
      setMsg({ tone: 'bad', text: (e instanceof XlsxError ? e.message : '엑셀 파일을 읽지 못했습니다.') + ' 올리지 않았습니다. 표를 복사해 아래에 붙여 넣는 방법도 쓸 수 있습니다.' });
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
    setMsg({ tone: 'ok', text: `고객사 ${plan.newCustomers.length}곳 · 설치장비 ${plan.newEquips}개를 올렸습니다. 아래 표에서 확인하고, 위치 · 다른 이름은 줄마다 고칠 수 있습니다.` });
    clear();
  };
  const adds = plan ? plan.newCustomers.length + plan.newEquips : 0;

  return (
    <section className="card" data-card="bulk">
      <div className="card__head"><h3>한꺼번에 올리기</h3><span className="hint">고객사 · 설치장비를 엑셀에서 정리한 표로 한 번에 등록합니다</span></div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <p className="hint">한 줄에 장비 하나씩, 칸은 <strong>{BULK_ORDER.join(' · ')}</strong> 순서입니다. 첫 줄에 칸 이름(「고객사」 · 「종류」 · 「장비 이름」 …)을 적어 두면 순서가 달라도 이름으로 읽습니다. 종류는 H/W 또는 S/W 로 적고, 비워 두면 H/W 로 읽습니다. 장비 이름을 비운 줄은 고객사만 올립니다. S/W 는 이름과 버전을 함께 적은 값(예: 좌석예약 관리자 웹 2.1)으로 올려 두면 접수할 때 그대로 고릅니다. 장비 이름에는 쉼표를 쓰지 않습니다.</p>
      <div className="stack">
        <div className="row">
          <button type="button" className="btn btn--pri" disabled={busy} onClick={() => file.current?.click()}>{busy ? '읽는 중…' : '엑셀 파일 고르기 (.xlsx)'}</button>
          <input ref={file} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="기준 정보 엑셀 파일" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
          {src && <span className="hint" data-bulk-read>{src.name} · 시트 {src.sheets.length}개</span>}
          <span className="hint">파일은 이 브라우저 안에서만 읽고 어디로도 보내지 않습니다.</span>
        </div>
        {src && src.sheets.length > 1 && (
          <div className="form">
            <Field label="읽을 시트" hint="「고객사」 칸이 있는 첫 시트를 골라 두었습니다">
              <select className="input" value={src.idx} aria-label="기준 정보 읽을 시트" disabled={busy} onChange={(e) => void pickSheet(Number(e.target.value))}>
                {src.sheets.map((s, i) => <option key={i} value={i}>{s.name}{s.hidden ? ' (숨긴 시트)' : ''}</option>)}
              </select>
            </Field>
          </div>
        )}
        <textarea className="input area" rows={4} value={paste} aria-label="기준 정보 붙여 넣기" placeholder="엑셀에서 복사한 줄을 여기에 붙여 넣습니다" onChange={(e) => { setPaste(e.target.value); setPlan(null); setSrc(null); book.current = null; }} />
        <div className="row">
          <button type="button" className="btn" disabled={!paste.trim()} onClick={() => { setPlan(planBulk(parseTsv(paste), data)); setSrc(null); book.current = null; setMsg(null); }}>읽어 보기</button>
          <span className="hint">읽어 보기 · 파일 고르기만으로는 기준 정보가 바뀌지 않습니다. 아래 미리보기에서 「올리기」를 눌러야 들어갑니다.</span>
        </div>
      </div>

      {plan && (
        <div className="stack" data-bulk-preview>
          <Notice tone={adds ? 'info' : 'warn'}>
            <strong>미리보기</strong> — 읽은 줄 {plan.total}줄 가운데 <strong>새로 등록: 고객사 {plan.newCustomers.length}곳 · 설치장비 {plan.newEquips}개</strong> · 이미 있음 {plan.exists}줄 · 건너뜀 {plan.skipped}줄.
            {plan.headerFound ? ` 머리 줄은 ${plan.headerLine}번째 줄에서 찾았습니다.` : ` 머리 줄을 찾지 못해 ${BULK_ORDER.join(' · ')} 순서로 읽었습니다.`}
            {plan.kindGuessed > 0 && ` 종류가 빈 ${plan.kindGuessed}줄은 H/W 로 읽었습니다.`}
            {' '}이미 있는 고객사 · 장비는 바꾸지 않고, 없는 것만 더합니다.
          </Notice>
          <div className="tablewrap tablewrap--tall" tabIndex={0} role="region" aria-label="한꺼번에 올리기 미리보기">
            <table className="tbl">
              <thead><tr><th>줄</th><th className="l">어떻게 되나</th><th className="l">고객사</th><th className="c">종류</th><th className="l">장비 이름</th><th className="l">위치</th><th className="l">까닭</th></tr></thead>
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
                {plan.rows.length === 0 && <tr><td className="l" colSpan={7}>읽을 줄이 없습니다.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button type="button" className="btn btn--pri" disabled={!adds} onClick={apply}>올리기 (고객사 {plan.newCustomers.length}곳 · 장비 {plan.newEquips}개)</button>
            <button type="button" className="btn" onClick={clear}>그만두기</button>
          </div>
        </div>
      )}
    </section>
  );
}
