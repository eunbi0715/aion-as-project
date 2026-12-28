// 버전 올리기 · 버전 확인 — 모델명에 버전이 있는 S/W 만. 다른 S/W 는 고객사 상세의 ‘설치 버전 변경’을 쓴다.
import { useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { today } from '../lib/io';
import { uid } from '../lib/store';
import { ChoiceGroup, Field, Modal, Notice } from '../shell/ui';
import type { Data } from '../domain/as';
import { itemLabel, upgradeSw } from '../domain/items';
import { usedBy } from '../domain/master';
import { confirmSw, versionsOf } from '../domain/swver';

export function SwVersion({ data, id, onClose, apply }: { data: Data; id: string; onClose: () => void; apply: (d: Data) => void }) {
  const m = data.master;
  const e = m.equips.find((x) => x.id === id);
  const cur = m.items.find((x) => x.code === e?.item);
  const temp = e?.check === '임시';
  const [to, setTo] = useState(temp ? cur?.model ?? '' : '');
  const [at, setAt] = useState(today());
  const [memo, setMemo] = useState('');
  const [newId] = useState(uid);
  if (!e || !cur) return null;
  const opts = versionsOf(m.items, cur).filter((it) => temp || it.code !== cur.code);   // 버전 확인은 지금 버전이 맞다는 확인도 된다
  const next = opts.find((it) => it.model === to);
  const r = next && (temp ? confirmSw(data, id, next.code, at, memo) : upgradeSw(data, id, next.code, at, memo, newId));
  const n = usedBy(data, 'equip', id);
  const label = temp ? '버전 확인' : '버전 올리기';
  return (
    <Modal open onClose={onClose} dirty={!!to && to !== cur.model} title={label} lead={`${e.customer} · 지금 ${itemLabel(cur)}${temp ? '(임시)' : ''}`}
      footer={<><span /><span className="row"><button type="button" className="btn" onClick={onClose}>취소</button><button type="button" className="btn btn--pri" disabled={!r?.ok || !at} onClick={() => { if (r?.ok) { apply(r.data); onClose(); } }}>{temp ? '확인' : '올리기'}</button></span></>}>
      {opts.length ? (
        <div className="field"><span className="field__label">{temp ? '확인한 버전 *' : '새 버전 *'}</span><ChoiceGroup label={temp ? '확인한 버전' : '새 버전'} value={to} options={opts.map((it) => it.model)} onChange={setTo} /></div>
      ) : <Notice tone="warn">{cur.name}의 다른 버전 품목이 없습니다. 장비 관리에서 새 버전 품목을 먼저 추가합니다.</Notice>}
      <div className="form form--2">
        <Field label={temp ? '확인일' : '설치일'}><input className="input" type="date" value={at} aria-label={temp ? '확인일' : '설치일'} onChange={(x) => setAt(x.target.value)} /></Field>
        <Field label="비고"><input className="input" value={memo} aria-label="비고" onChange={(x) => setMemo(x.target.value)} /></Field>
      </div>
      {r && !r.ok && <p className="vcheck is-bad" role="status"><CircleAlert size={16} strokeWidth={1.7} aria-hidden="true" />{r.why}</p>}
      <p className="hint">{temp
        ? (next && next.code !== cur.code ? `장비 이름이 ${itemLabel(next)}(으)로 바뀝니다. 이 장비를 쓴 지난 요청 ${n}건의 S/W 이름과 AS대장 값도 함께 바뀝니다.` : '지금 버전이 맞으면 임시 표시만 없앱니다.')
        : `${e.name}은(는) 사용 안 함으로 남고 새 버전의 장비가 추가됩니다. 지난 요청의 S/W 이름은 그대로입니다. 계약의 대상 장비와 다른 이름은 새 장비로 이어집니다.`}</p>
      {(e.verLogs ?? []).length > 0 && (
        <div className="tablewrap"><table className="tbl"><thead><tr><th className="l">변경일</th><th className="l">버전</th><th className="l">비고</th></tr></thead>
          <tbody>{[...(e.verLogs ?? [])].reverse().map((v, i) => <tr key={i}><td className="l nowrap">{v.at}</td><td className="l">{v.from || '—'} → {v.to}</td><td className="l wrapcell">{v.note || '—'}</td></tr>)}</tbody></table></div>
      )}
    </Modal>
  );
}
