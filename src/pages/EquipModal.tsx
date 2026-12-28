// 장비 추가 · 편집 팝업 — 기준 정보와 신규 접수(자동 입력의 ‘+ 장비 추가’)가 함께 쓴다.
import { useState } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { uid } from '../lib/store';
import { Sel } from './parts';
import { ChoiceGroup, ConfirmButton, Field, Modal, Notice, Toggle } from '../shell/ui';
import { equipNameOf, itemInchLabel } from '../domain/items';
import { INCH_WHY, equipQty, fixedInch, inchIn, logQty, placesOf, qtyChanged, qtyText, samePlace, savePlaces, sortItems } from '../domain/stock';
import { today } from '../lib/io';
import { QTY_REASONS, USAGES, type Data, type Equip, type Place } from '../domain/as';
import { resolve } from '../domain/ledger';
import { hasComma, rename, usedBy } from '../domain/master';

export const toList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
export const KIND_TXT = { hw: 'H/W', sw: 'S/W' } as const;
/** 화면 문구(용어 사전) — 쉼표를 막는 규칙 자체는 master.ts 의 hasComma · rename 그대로 */
const COMMA_MSG = '장비 이름에는 쉼표를 쓸 수 없습니다. AS대장의 한 항목에 여러 장비를 쉼표로 이어 입력하기 때문입니다.';
/** 설치 위치 한 줄(입력 중) — 수량은 글로 두고 비우면 미확인 */
type Row = Omit<Place, 'qty' | 'inch'> & { qty: string; inch: string };
const emptyRow = (): Row => ({ site: '', usage: '', location: '', detail: '', qty: '', inch: '' });
const badQty = (v: string) => !!v.trim() && !/^[1-9]\d*$/.test(v.trim());
export type EquipEdit = { mode: 'add' } | { mode: 'edit'; id: string };

export function EquipModal({ data, edit, defCustomer, onClose, apply }: { data: Data; edit: EquipEdit; defCustomer: string; onClose: () => void; apply: (d: Data, warn: string) => void }) {
  const m = data.master;
  const cur = edit.mode === 'edit' ? m.equips.find((e) => e.id === edit.id) : undefined;
  const familyOf = (code: string) => (m.items ?? []).find((it) => it.code === code)?.family ?? '';
  const init = {
    fam: cur ? familyOf(cur.item) : '', rows: (cur ? placesOf(cur) : []).map((p): Row => ({ ...p, qty: p.qty == null ? '' : String(p.qty), inch: p.inch ?? '' })), reason: '',
    customer: cur?.customer ?? defCustomer, kind: cur?.kind ?? 'hw' as 'hw' | 'sw', name: cur?.name ?? '', location: cur?.location ?? '', detail: cur?.detail ?? '', aliases: cur?.aliases.join(', ') ?? '',
    item: cur?.item ?? '', qty: cur ? String(cur.qty ?? '') : '1', serial: cur?.serial ?? '', installed: cur?.installed ?? '', version: cur?.version ?? '', active: cur?.active !== false,
  };
  if (!init.rows.length) init.rows.push(emptyRow());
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
  const kindIts = (m.items ?? []).filter((it) => it.kind === f.kind && (it.active || it.code === f.item));
  const fams = m.families.filter((x) => kindIts.some((it) => it.family === x.code));
  const its = sortItems(kindIts.filter((it) => it.family === f.fam), m.families);
  const item = its.find((it) => it.code === f.item);
  const hw = f.kind === 'hw';
  const sites = m.customers.find((c) => c.name === f.customer)?.sites ?? [];
  // 품목의 인치가 정해져 있으면 줄마다 적지 않는다. 비었거나 범위(21~32)이면, 또는 이미 줄에 적힌 인치가 있으면 칸을 보인다
  const showInch = !!item && (!fixedInch(item) || (cur?.item === f.item && !!cur.places?.some((p) => p.inch)));
  const rowPlaces = f.rows.map((r): Place => { const inch = inchIn(r.inch) ?? ''; return { site: r.site, usage: r.usage, location: r.location.trim(), detail: r.detail.trim(), qty: r.qty.trim() && !badQty(r.qty) ? Number(r.qty) : null, ...(inch ? { inch } : {}) }; });
  const rowsSum = equipQty({ places: rowPlaces });
  const badInch = f.rows.some((r) => inchIn(r.inch) == null), twice = samePlace(rowPlaces);
  const rowsOk = !f.rows.some((r) => badQty(r.qty)) && !badInch && !twice;
  const setRow = (i: number, p: Partial<Row>) => setF({ ...f, rows: f.rows.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  const places = cur?.places?.length ? cur.places : null;   // 설치 위치별 수량이 있으면 수량 칸을 쓰지 않는다
  const total = places && equipQty({ places });
  const qty = f.qty.trim() ? Math.floor(Number(f.qty)) : null;   // 비우면 수량 미확인
  const ok = !!name && !comma && !dup && !!f.customer && !!item && (hw ? rowsOk : qty == null || qty >= 1);
  /** 저장할 장비 — H/W 는 설치 위치 표에서, S/W 는 수량 한 칸에서 */
  const withQty = (e: Equip): Equip => (hw ? savePlaces(e, rowPlaces) : { ...e, location: f.location.trim(), detail: f.detail.trim(), ...(places ? {} : { qty }) });
  const changed = !!cur && ok && qtyChanged(cur, withQty(cur));
  /** 품목을 고르면 이름이 비어 있거나 앞서 고른 품목 이름 그대로일 때 품목 이름으로 채운다(요청 · 대장에 적히는 이름) */
  const pickItem = (code: string) => {
    const prev = (m.items ?? []).find((it) => it.code === f.item);
    const next = (m.items ?? []).find((it) => it.code === code);
    const auto = !f.name.trim() || (prev && f.name.trim() === equipNameOf(m.items, prev));
    setF({ ...f, item: code, fam: next?.family ?? f.fam, rows: fixedInch(next) ? f.rows.map((r) => ({ ...r, inch: '' })) : f.rows, name: auto && next ? equipNameOf(m.items, next) : f.name, version: f.version || (next?.versions.at(-1)?.version ?? '') });
  };
  const save = () => {
    if (!ok) return;
    const patch: Partial<Equip> = { customer: f.customer, kind: f.kind, aliases, item: f.item, serial: f.serial.trim(), installed: f.installed, active: f.active, ...(f.kind === 'sw' ? { version: f.version.trim() } : {}) };
    if (!cur) {
      apply({ ...data, master: { ...m, equips: [...m.equips, withQty({ id: uid(), name, location: '', detail: '', ...patch } as Equip)] } }, '');
      if (more) { setF({ ...f, name: '', location: '', detail: '', aliases: '', item: '', serial: '', version: '', rows: [emptyRow()] }); setDone(done + 1); setErr(''); } else onClose();
      return;
    }
    const d1 = { ...data, master: { ...m, equips: m.equips.map((e) => (e.id === cur.id ? logQty(e, withQty({ ...e, ...patch }), today(), f.reason) : e)) } };
    const r = rename(d1, 'equip', cur.id, name);
    if (!r.ok) { setErr(r.why); return; }
    const warn = cur.kind === 'sw' && n > 0 && cur.name !== name ? `‘${cur.name}’을(를) 쓰던 지난 요청 ${n}건의 기록도 ‘${name}’ 이름으로 바뀌었습니다. 버전이 오른 것이라면 이름을 ‘${cur.name}’ 그대로 되돌린 뒤 ‘새 버전’을 쓰세요 — 지난 요청에는 그때의 버전이 남아야 합니다.` : '';
    apply(r.data, warn);
    onClose();
  };
  return (
    <Modal open wide onClose={onClose} dirty={dirty} title={cur ? '장비 편집' : '장비 추가'}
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
          <select className="input" value={f.customer} disabled={!!cur && n > 0} aria-label="고객사" onChange={(e) => setF({ ...f, customer: e.target.value, rows: f.rows.map((r) => ({ ...r, site: '' })) })}>{m.customers.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select>
        </Field>
        <div className="field"><span className="field__label">종류 *</span><ChoiceGroup label="종류" value={KIND_TXT[f.kind]} options={['H/W', 'S/W']} disabled={!!cur && n > 0} onChange={(v) => setF({ ...f, kind: v === 'S/W' ? 'sw' : 'hw', fam: '', item: '' })} /></div>
      </div>
      <div className="form form--2">
        <Field label="제품군 *" hint={fams.length ? undefined : '등록된 품목이 없습니다. 장비 관리에서 먼저 추가합니다.'}>
          <select className="input" value={f.fam} aria-label="제품군" onChange={(e) => setF({ ...f, fam: e.target.value, item: '' })}><option value="">선택</option>{fams.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select>
        </Field>
        <Field label="품목 *" hint="없으면 장비 관리에서 먼저 추가합니다">
          <select className="input" value={f.item} aria-label="품목" disabled={!f.fam} onChange={(e) => pickItem(e.target.value)}>
            <option value="">{f.fam ? '선택' : '제품군을 먼저 선택합니다'}</option>
            {its.map((it) => <option key={it.code} value={it.code}>{itemInchLabel(it)} · {it.code}{it.active ? '' : ' (사용 안 함)'}</option>)}
          </select>
        </Field>
      </div>
      <Field label="장비 이름 *" hint="요청과 AS대장의 H/W · S/W 항목에 적히는 이름입니다. 품목을 고르면 채워집니다. 쉼표는 쓸 수 없습니다.">
        <input className={'input' + (comma ? ' is-bad' : '')} value={f.name} aria-label="장비 이름" aria-invalid={comma || !!dup} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      {hw ? (
        <div className="field" data-places>
          <span className="field__label">설치 위치 <span className="hint">합계 <strong data-places-sum>{qtyText(rowsSum)}</strong></span></span>
          <div className={'places' + (showInch ? ' places--inch' : '')}>
            <div className="places__head" aria-hidden="true"><span>사업장</span><span>용도</span><span>위치</span><span>상세위치</span>{showInch && <span>인치</span>}<span>수량</span><span /></div>
            {f.rows.map((r, i) => {
              const nth = `설치 위치 ${i + 1} `;
              return (
                <div key={i} className="places__row" data-place-row>
                  <select className="input" value={r.site} aria-label={nth + '사업장'} disabled={!sites.length} onChange={(e) => setRow(i, { site: e.target.value })}><option value="">{sites.length ? '사업장 선택' : '사업장 없음'}</option>{sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                  <Sel label={nth + '용도'} value={r.usage} options={USAGES} empty="용도 선택" onChange={(v) => setRow(i, { usage: v })} />
                  <input className="input" value={r.location} aria-label={nth + '위치'} placeholder="위치 (예: 3층)" onChange={(e) => setRow(i, { location: e.target.value })} />
                  <input className="input" value={r.detail} aria-label={nth + '상세위치'} placeholder="상세위치" onChange={(e) => setRow(i, { detail: e.target.value })} />
                  {showInch && <input className={'input' + (inchIn(r.inch) == null ? ' is-bad' : '')} value={r.inch} aria-label={nth + '인치'} placeholder="인치" onChange={(e) => setRow(i, { inch: e.target.value })} />}
                  <input className={'input' + (badQty(r.qty) ? ' is-bad' : '')} inputMode="numeric" value={r.qty} aria-label={nth + '수량'} placeholder="수량" onChange={(e) => setRow(i, { qty: e.target.value })} />
                  <button type="button" className="btn btn--ghost btn--sm" aria-label={nth + '삭제'} disabled={f.rows.length === 1} onClick={() => setF({ ...f, rows: f.rows.filter((_, k) => k !== i) })}>삭제</button>
                </div>
              );
            })}
          </div>
          <span><button type="button" className="btn btn--sm" data-add-place onClick={() => setF({ ...f, rows: [...f.rows, emptyRow()] })}>위치 추가</button></span>
          {f.rows.some((r) => badQty(r.qty)) ? <span className="field__hint is-bad">수량은 1 이상의 정수로 입력합니다.</span>
            : badInch ? <span className="field__hint is-bad">{INCH_WHY}</span>
            : twice ? <span className="field__hint is-bad">같은 설치 위치가 두 줄입니다. 한 줄로 합치거나 위치를 다르게 입력합니다.</span>
            : rowsSum.unknown > 0 && <span className="field__hint" data-unknown>{f.rows.length > 1 ? `수량을 비운 ${rowsSum.unknown}곳은 ` : ''}수량 미확인으로 저장합니다.</span>}
        </div>
      ) : (
        <div className="form form--3">
          <Field label="위치"><input className="input" value={f.location} aria-label="위치" onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
          <Field label="상세위치"><input className="input" value={f.detail} aria-label="상세위치" onChange={(e) => setF({ ...f, detail: e.target.value })} /></Field>
          <Field label="수량" hint={total ? `설치 위치 ${places.length}곳의 합계입니다` : '비우면 수량 미확인으로 저장합니다'}><input className="input" type="number" min={1} value={total ? total.n : f.qty} disabled={!!total} aria-label="수량" onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        </div>
      )}
      {changed && (
        <Field label="수량 변경 사유" hint={`${qtyText(equipQty(cur!))} → ${qtyText(equipQty(withQty(cur!)))}. 선택 입력이며 변경 이력에 남습니다`}><Sel label="수량 변경 사유" value={f.reason} options={QTY_REASONS} empty="선택 안 함" onChange={(v) => setF({ ...f, reason: v })} /></Field>
      )}
      <div className="form form--2">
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
