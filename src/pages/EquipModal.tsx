// 장비 추가 · 편집 팝업 — 기준 정보와 신규 접수(자동 입력의 ‘+ 장비 추가’)가 함께 쓴다.
import { useState } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { uid } from '../lib/store';
import { ChoiceGroup, ConfirmButton, Field, Modal, Notice, Toggle } from '../shell/ui';
import { itemLabel } from '../domain/items';
import { equipQty } from '../domain/stock';
import { type Data, type Equip } from '../domain/as';
import { resolve } from '../domain/ledger';
import { hasComma, rename, usedBy } from '../domain/master';

export const toList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
export const KIND_TXT = { hw: 'H/W', sw: 'S/W' } as const;
/** 화면 문구(용어 사전) — 쉼표를 막는 규칙 자체는 master.ts 의 hasComma · rename 그대로 */
const COMMA_MSG = '장비 이름에는 쉼표를 쓸 수 없습니다. AS대장의 한 항목에 여러 장비를 쉼표로 이어 입력하기 때문입니다.';
export type EquipEdit = { mode: 'add' } | { mode: 'edit'; id: string };

export function EquipModal({ data, edit, defCustomer, onClose, apply }: { data: Data; edit: EquipEdit; defCustomer: string; onClose: () => void; apply: (d: Data, warn: string) => void }) {
  const m = data.master;
  const cur = edit.mode === 'edit' ? m.equips.find((e) => e.id === edit.id) : undefined;
  const init = {
    customer: cur?.customer ?? defCustomer, kind: cur?.kind ?? 'hw' as 'hw' | 'sw', name: cur?.name ?? '', location: cur?.location ?? '', detail: cur?.detail ?? '', aliases: cur?.aliases.join(', ') ?? '',
    item: cur?.item ?? '', qty: cur ? String(cur.qty ?? '') : '1', serial: cur?.serial ?? '', installed: cur?.installed ?? '', version: cur?.version ?? '', active: cur?.active !== false,
  };
  const [f, setF] = useState(init);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(0);
  const n = cur ? usedBy(data, 'equip', cur.id) : 0;
  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const name = f.name.trim();
  const aliases = toList(f.aliases);
  const others = m.equips.filter((e) => e.id !== cur?.id && e.customer === f.customer && e.kind === f.kind);
  const comma = hasComma(name);
  const dup = [name, ...aliases].map((x) => (x ? resolve(x, others) : null)).find(Boolean) ?? null;
  const its = (m.items ?? []).filter((it) => it.kind === f.kind && (it.active || it.code === f.item));
  const item = its.find((it) => it.code === f.item);
  const places = cur?.places?.length ? cur.places : null;   // 설치 위치별 수량이 있으면 수량 칸을 쓰지 않는다
  const total = places && equipQty({ places });
  const qty = f.qty.trim() ? Math.floor(Number(f.qty)) : null;   // 비우면 수량 미확인
  const ok = !!name && !comma && !dup && !!f.customer && !!item && (qty == null || qty >= 1);
  /** 품목을 고르면 이름이 비어 있거나 앞서 고른 품목 이름 그대로일 때 품목 이름으로 채운다(요청 · 대장에 적히는 이름) */
  const pickItem = (code: string) => {
    const prev = (m.items ?? []).find((it) => it.code === f.item);
    const next = (m.items ?? []).find((it) => it.code === code);
    const auto = !f.name.trim() || (prev && f.name.trim() === itemLabel(prev));
    setF({ ...f, item: code, name: auto && next ? itemLabel(next) : f.name, version: f.version || (next?.versions.at(-1)?.version ?? '') });
  };
  const save = () => {
    if (!ok) return;
    const patch: Partial<Equip> = { customer: f.customer, kind: f.kind, location: f.location.trim(), detail: f.detail.trim(), aliases, item: f.item, ...(places ? {} : { qty }), serial: f.serial.trim(), installed: f.installed, active: f.active, ...(f.kind === 'sw' ? { version: f.version.trim() } : {}) };
    if (!cur) {
      apply({ ...data, master: { ...m, equips: [...m.equips, { id: uid(), name, ...patch } as Equip] } }, '');
      if (more) { setF({ ...f, name: '', location: '', detail: '', aliases: '', item: '', serial: '', version: '' }); setDone(done + 1); setErr(''); } else onClose();
      return;
    }
    const d1 = { ...data, master: { ...m, equips: m.equips.map((e) => (e.id === cur.id ? { ...e, ...patch } : e)) } };
    const r = rename(d1, 'equip', cur.id, name);
    if (!r.ok) { setErr(r.why); return; }
    const warn = cur.kind === 'sw' && n > 0 && cur.name !== name ? `‘${cur.name}’을(를) 쓰던 지난 요청 ${n}건의 기록도 ‘${name}’ 이름으로 바뀌었습니다. 버전이 오른 것이라면 이름을 ‘${cur.name}’ 그대로 되돌린 뒤 ‘새 버전’을 쓰세요 — 지난 요청에는 그때의 버전이 남아야 합니다.` : '';
    apply(r.data, warn);
    onClose();
  };
  return (
    <Modal open onClose={onClose} dirty={dirty} title={cur ? '장비 편집' : '장비 추가'}
      lead={cur ? `${cur.customer}의 ${KIND_TXT[cur.kind]} · ${n ? `요청 ${n}건에 사용 중` : '사용한 요청 없음'}` : `${f.customer}에 설치된 장비를 등록합니다. 등록한 장비는 접수할 때 목록에서 선택합니다.`}
      footer={(
        <>
          {cur ? (n > 0 ? <span className="hint">요청 {n}건에 사용 중이라 삭제할 수 없습니다. 사용 안 함으로 숨깁니다</span> : <ConfirmButton className="btn btn--ghost btn--del" label="삭제" confirm="다시 누르면 삭제" onConfirm={() => { apply({ ...data, master: { ...m, equips: m.equips.filter((x) => x.id !== cur.id) } }, ''); onClose(); }} />)
            : <label className="checkline"><input type="checkbox" checked={more} onChange={(e) => setMore(e.target.checked)} />저장 후 계속 추가</label>}
          <span className="row">
            <button type="button" className="btn" onClick={onClose}>취소</button>
            <button type="button" className="btn btn--pri" disabled={!ok} onClick={save}>{cur ? '저장' : '추가'}</button>
          </span>
        </>
      )}>
      {done > 0 && <Notice tone="ok">{done}개 추가했습니다. 이어서 입력합니다.</Notice>}
      <div className="form form--equip">
        <Field label="고객사 *" hint={cur && n > 0 ? '요청에 사용된 장비라 변경할 수 없습니다' : undefined}>
          <select className="input" value={f.customer} disabled={!!cur && n > 0} aria-label="고객사" onChange={(e) => setF({ ...f, customer: e.target.value })}>{m.customers.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select>
        </Field>
        <div className="field"><span className="field__label">종류 *</span><ChoiceGroup label="종류" value={KIND_TXT[f.kind]} options={['H/W', 'S/W']} disabled={!!cur && n > 0} onChange={(v) => setF({ ...f, kind: v === 'S/W' ? 'sw' : 'hw', item: '' })} /></div>
      </div>
      <Field label="품목 *" hint={its.length ? '장비 관리에 등록된 품목에서 선택합니다. 없으면 장비 관리에서 먼저 추가합니다.' : '등록된 품목이 없습니다. 장비 관리에서 먼저 추가합니다.'}>
        <select className="input" value={f.item} aria-label="품목" onChange={(e) => pickItem(e.target.value)}>
          <option value="">선택</option>
          {its.map((it) => <option key={it.code} value={it.code}>{it.code} {itemLabel(it)}{it.active ? '' : ' (사용 안 함)'}</option>)}
        </select>
      </Field>
      <Field label="장비 이름 *" hint="요청과 AS대장의 H/W · S/W 항목에 적히는 이름입니다. 품목을 고르면 채워집니다. 쉼표는 쓸 수 없습니다.">
        <input className={'input' + (comma ? ' is-bad' : '')} value={f.name} aria-label="장비 이름" aria-invalid={comma || !!dup} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      <div className="form form--2">
        <Field label="위치"><input className="input" value={f.location} aria-label="위치" onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
        <Field label="상세위치"><input className="input" value={f.detail} aria-label="상세위치" onChange={(e) => setF({ ...f, detail: e.target.value })} /></Field>
      </div>
      <div className="form form--3">
        <Field label="수량" hint={total ? `설치 위치 ${places.length}곳의 합계입니다${total.unknown ? ` · 수량 미확인 ${total.unknown}곳` : ''}` : '비우면 수량 미확인'}><input className="input" type="number" min={1} value={total ? total.n : f.qty} disabled={!!total} aria-label="수량" onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="시리얼"><input className="input" value={f.serial} aria-label="시리얼" onChange={(e) => setF({ ...f, serial: e.target.value })} /></Field>
        <Field label="설치일"><input className="input" type="date" value={f.installed} aria-label="설치일" onChange={(e) => setF({ ...f, installed: e.target.value })} /></Field>
      </div>
      {f.kind === 'sw' && (
        <Field label="설치 버전" hint={cur ? '설치 후 버전이 바뀌면 기준 정보의 ‘설치 버전 변경’으로 이력을 남깁니다' : undefined}>
          <input className="input" list="equip-ver" value={f.version} aria-label="설치 버전" disabled={!!cur} onChange={(e) => setF({ ...f, version: e.target.value })} />
          <datalist id="equip-ver">{(item?.versions ?? []).map((v) => <option key={v.version} value={v.version} />)}</datalist>
        </Field>
      )}
      {cur && <div className="field"><span className="field__label">사용여부</span><Toggle checked={f.active} label={f.active ? '사용' : '사용 안 함 — 접수 목록에서 숨깁니다'} onChange={(v) => setF({ ...f, active: v })} /></div>}
      <Field label="다른 이름" hint="기존 대장에 다르게 입력된 이름을 쉼표로 구분해 입력하면, 대장을 가져올 때 같은 장비로 읽습니다.">
        <input className="input" value={f.aliases} aria-label="다른 이름" onChange={(e) => setF({ ...f, aliases: e.target.value })} />
      </Field>
      {(name || err) && (
        <p className={'vcheck' + (comma || dup || err ? ' is-bad' : '')} role="status">
          {comma || dup || err ? <CircleAlert size={16} strokeWidth={1.7} aria-hidden="true" /> : <CircleCheck size={16} strokeWidth={1.7} aria-hidden="true" />}
          {err || (comma ? COMMA_MSG : dup ? `${f.customer}에 ‘${dup}’(이)가 이미 등록되어 있습니다(같은 이름 또는 다른 이름).` : `${f.customer}에 같은 이름이나 다른 이름으로 등록된 장비가 없습니다.`)}
        </p>
      )}
    </Modal>
  );
}
