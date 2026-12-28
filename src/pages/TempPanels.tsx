// 확정본 교체 뒤에 사람이 정할 것 — 확정본에 없는 임시 장비, 임시 정보로 판정한 요청, 메모의 임시 안내 문장.
import { useState } from 'react';
import { ConfirmButton, Notice } from '../shell/ui';
import { isTemp, type Customer, type Data } from '../domain/as';
import { judgeTicket, judgedOnTemp } from '../domain/judge';
import { clearTempMemo, dropTemp, keepWhy, staleMemo } from '../domain/temp';
import { qtyText, equipQty } from '../domain/stock';
import { VerdictBadge, openList, openTicket } from './parts';

type SetData = (n: Data | ((p: Data) => Data)) => void;

/** 메모 앞의 ‘[임시] …값입니다.’ 문장을 지울지 묻는다 */
export function MemoAsk({ c, setData, onKeep }: { c: Customer; setData: SetData; onKeep?: () => void }) {
  return (
    <div data-memo-ask={c.name}><Notice>
      <strong>{c.name}</strong>의 임시값이 모두 확정되었습니다. 메모의 임시 안내 문장을 지울까요?<br /><span className="hint">{c.memo}</span>
      <span className="row"><button type="button" className="btn btn--sm btn--pri" onClick={() => setData((d) => clearTempMemo(d, c.id))}>문장 지우기</button>{onKeep && <button type="button" className="btn btn--sm" onClick={onKeep}>그대로 두기</button>}</span>
    </Notice></div>
  );
}

/** 확정본에 없는 임시 장비 — 하나씩 삭제하거나 그대로 둔다 */
export function LeftTemps({ data, setData, ids, kept, onKeep }: { data: Data; setData: SetData; ids: string[]; kept: string[]; onKeep: (id: string) => void }) {
  const list = data.master.equips.filter((e) => ids.includes(e.id) && !kept.includes(e.id) && isTemp(e) && e.active !== false);
  if (!list.length) return null;
  return (
    <div className="stack stack--tight" data-left-temps>
      <Notice tone="warn"><strong>확정본에 없는 임시 장비 {list.length}개</strong> — 자동으로 지우지 않습니다. 하나씩 선택해 주세요. 요청에 쓰인 장비는 삭제 대신 사용 안 함으로 숨깁니다.</Notice>
      <div className="tablewrap tablewrap--tall" tabIndex={0} role="region" aria-label="확정본에 없는 임시 장비">
        <table className="tbl">
          <thead><tr><th className="l">고객사</th><th className="l">장비</th><th>수량</th><th className="l">처리</th></tr></thead>
          <tbody>{list.map((e) => {
            const why = keepWhy(data, e);
            return (
              <tr key={e.id} data-left={e.name}><td className="l">{e.customer}</td><td className="l">{e.name}{why && <span className="eq__sub">{why}</span>}</td><td>{qtyText(equipQty(e))}</td>
                <td className="l"><span className="row"><ConfirmButton className="btn btn--sm" label={why ? '사용 안 함' : '삭제'} confirm={why ? '다시 누르면 숨김' : '다시 누르면 삭제'} onConfirm={() => setData((d) => dropTemp(d, e.id))} /><button type="button" className="btn btn--sm" onClick={() => onKeep(e.id)}>그대로 두기</button></span></td></tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}

/** 교체가 끝난 뒤 — customers = 교체가 있었던 고객사 id */
export function AfterSwap({ data, setData, customers, left }: { data: Data; setData: SetData; customers: string[]; left: string[] }) {
  const [kept, setKept] = useState<string[]>([]);
  const cs = data.master.customers.filter((c) => customers.includes(c.id));
  const names = new Set(cs.map((c) => c.name));
  const ts = data.tickets.filter((t) => names.has(t.customer) && judgedOnTemp(t));
  return (
    <>
      <LeftTemps data={data} setData={setData} ids={left} kept={kept} onKeep={(id) => setKept([...kept, id])} />
      {ts.length > 0 && (
        <div className="stack stack--tight" data-temp-judged>
          <Notice tone="warn"><strong>임시 정보로 판정한 요청 {ts.length}건</strong> — 판정은 자동으로 바꾸지 않습니다. 요청을 열어 ‘판정 변경’으로 고칩니다. <button type="button" className="linkbtn" onClick={() => openList({ onTemp: true })}>요청 관리에서 모두 보기</button></Notice>
          <div className="tablewrap tablewrap--tall" tabIndex={0} role="region" aria-label="임시 정보로 판정한 요청">
            <table className="tbl">
              <thead><tr><th className="l">접수번호</th><th className="l">고객사</th><th className="l">접수 때 판정</th><th className="l">확정 정보로 보면</th></tr></thead>
              <tbody>{ts.map((t) => <tr key={t.id}><td className="l"><button type="button" className="linkbtn" onClick={() => openTicket(t.id)}>{t.no}</button></td><td className="l">{t.customer}</td><td className="l"><VerdictBadge v={t.judge?.v} /></td><td className="l"><VerdictBadge v={judgeTicket(data, t).verdict} /></td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
      {cs.filter((c) => staleMemo(data, c.id) && !kept.includes(c.id)).map((c) => <MemoAsk key={c.id} c={c} setData={setData} onKeep={() => setKept([...kept, c.id])} />)}
    </>
  );
}
