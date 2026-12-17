import { useEffect, useMemo, useState } from 'react';
import { CircleAlert, Pencil, Search, SquarePlus, Table } from 'lucide-react';
import { uid } from '../lib/store';
import { ConfirmButton, Field, Modal, Notice, PageHead, Segmented, Tip } from '../shell/ui';
import { type Customer, type Data } from '../domain/as';
import { KIND_LABEL, NEW, resolve } from '../domain/ledger';
import { addVersion, fixStray, rename, strays, usedBy } from '../domain/master';
import { toDomains, withDomains } from '../domain/autofill';
import { useData } from '../useData';
import { SaveAlert } from './parts';
import { EquipModal, KIND_TXT, toList, type EquipEdit } from './EquipModal';
import { BulkMaster } from './BulkMaster';

type Who = 'customer' | 'dept' | 'person';
type NameEdit = { kind: Who; id?: string };

export function Master() {
  const { data, setData, saveFailed } = useData();
  const m = data.master;
  const [note, setNote] = useState('');          // 바꾼 뒤 알려 둘 것(쓰던 S/W 이름을 바꾼 경우)
  const [pick, setPick] = useState<Record<string, string>>({});
  const [selId, setSelId] = useState(m.customers[0]?.id ?? '');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'hw' | 'sw'>('all');
  const [eq, setEq] = useState<EquipEdit | null>(null);
  const [nm, setNm] = useState<NameEdit | null>(null);
  const [bulk, setBulk] = useState(false);
  const stray = strays(data);

  const sel = m.customers.find((c) => c.id === selId) ?? m.customers[0];
  const equips = sel ? m.equips.filter((e) => e.customer === sel.name) : [];
  const shown = equips.filter((e) => kind === 'all' || e.kind === kind);
  const custs = m.customers.filter((c) => !q.trim() || [c.name, ...c.aliases].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  const used = (k: Parameters<typeof usedBy>[1], id: string) => usedBy(data, k, id);

  return (
    <>
      <PageHead title="기준 정보" lead="고객사 · 설치장비 · 부서 · 담당자를 등록해 두면 접수할 때 목록에서 선택합니다." right={<button type="button" className="btn" onClick={() => setBulk(true)}><Table size={16} strokeWidth={1.7} aria-hidden="true" />엑셀로 일괄 등록</button>} />
      <SaveAlert on={saveFailed} />
      {note && <Notice tone="warn">{note}</Notice>}

      {stray.length > 0 && (
        <section className="card">
          <div className="card__head"><h3>기준과 다른 이름 {stray.length}개</h3><span className="hint">요청에 입력된 이름이 기준 정보에 없습니다. 같은 곳이면 통일하고, 새 곳이면 등록합니다.</span></div>
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th>종류</th><th className="l">요청에 입력된 이름</th><th className="l">고객사</th><th>요청</th><th className="l">처리 방법</th><th className="l" /></tr></thead>
              <tbody>
                {stray.map((s) => {
                  const to = pick[s.key] ?? s.suggest ?? NEW;
                  return (
                    <tr key={s.key}>
                      <td>{KIND_LABEL[s.kind]}</td><td className="l">{s.name}</td><td className="l">{s.scope || '-'}</td><td>{s.ids.length}건</td>
                      <td className="l">
                        <select className="input input--auto input--sm" value={to} aria-label={`${s.name} 처리`} onChange={(e) => setPick({ ...pick, [s.key]: e.target.value })}>
                          {s.options.map((o) => <option key={o} value={o}>{o} 기준으로 통일{o === s.suggest ? ' (권장)' : ''}</option>)}
                          <option value={NEW}>기준 정보에 새로 등록</option>
                        </select>
                      </td>
                      <td className="l"><button type="button" className="btn btn--sm" onClick={() => setData((d) => fixStray(d, s, to, uid))}>적용</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="mst">
        <section className="card" data-card="customers">
          <div className="card__head"><h3>고객사 <span className="count">{m.customers.length}</span></h3><button type="button" className="btn" onClick={() => setNm({ kind: 'customer' })}>추가</button></div>
          <label className="search search--full"><Search size={16} strokeWidth={1.7} aria-hidden="true" /><input value={q} aria-label="고객사 검색" placeholder="고객사 검색" onChange={(e) => setQ(e.target.value)} /></label>
          <ul className="clist">
            {custs.map((c) => (
              <li key={c.id} className={'clist__row' + (sel?.id === c.id ? ' is-on' : '')}>
                <button type="button" className="clist__item" aria-pressed={sel?.id === c.id} onClick={() => setSelId(c.id)}>
                  <span className="clist__name">{c.name}</span>
                  <span className="clist__sub">{[c.aliases.length ? `다른 이름 ${c.aliases.length}` : '', `요청 ${used('customer', c.id)}건`].filter(Boolean).join(' · ')}</span>
                  <span className="clist__n">{m.equips.filter((e) => e.customer === c.name).length}</span>
                </button>
                <button type="button" className="btn btn--icon clist__edit" aria-label={`${c.name} 편집`} title="고객사 편집" onClick={() => setNm({ kind: 'customer', id: c.id })}><Pencil size={16} strokeWidth={1.7} aria-hidden="true" /></button>
              </li>
            ))}
            {custs.length === 0 && <li className="hint">검색 결과가 없습니다.</li>}
          </ul>
          <p className="hint">숫자는 등록된 장비 수입니다.</p>
        </section>

        <section className="card" data-card="equips">
          <div className="card__head">
            <h3>{sel ? `${sel.name} 설치장비` : '설치장비'} <span className="count">{equips.length}</span></h3>
            <div className="row">
              <button type="button" className="btn btn--pri" disabled={!sel} onClick={() => setEq({ mode: 'add' })}><SquarePlus size={16} strokeWidth={1.7} aria-hidden="true" />장비 추가</button>
            </div>
          </div>
          <Segmented label="장비 종류" value={kind} onChange={setKind} options={[
            { id: 'all', label: `전체 ${equips.length}` },
            { id: 'hw', label: `H/W ${equips.filter((e) => e.kind === 'hw').length}` },
            { id: 'sw', label: `S/W ${equips.filter((e) => e.kind === 'sw').length}` },
          ]} />
          <div className="tablewrap">
            <table className="tbl tbl--equip">
              <thead><tr><th className="l">종류</th><th className="l">장비 이름 · 다른 이름</th><th className="l">위치 · 상세위치</th><th>사용</th><th /></tr></thead>
              <tbody>
                {shown.map((e) => {
                  const n = used('equip', e.id);
                  return (
                    <tr key={e.id}>
                      <td className="l"><span className="kindtag">{KIND_TXT[e.kind]}</span></td>
                      <td className="l"><span className="eq__name">{e.name}</span><span className="eq__sub">{e.aliases.length ? `다른 이름 · ${e.aliases.join(', ')}` : '다른 이름 없음'}</span></td>
                      <td className="l">{[e.location, e.detail].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="eq__used">{n ? `요청 ${n}건` : '—'}</td>
                      <td>
                        <span className="row row--end">
                          {e.kind === 'sw' && <button type="button" className="btn btn--sm" data-add-version={e.name} title="버전이 오르면 이름을 바꾸지 않고 새 버전을 추가합니다" onClick={() => { const nd = addVersion(data, e.id, uid()); if (nd) { setData(nd); setNote(''); const added = nd.master.equips[nd.master.equips.findIndex((x) => x.id === e.id) + 1]; setEq({ mode: 'edit', id: added.id }); } }}>새 버전</button>}
                          <button type="button" className="btn btn--ghost btn--sm" aria-label={`${e.name} 편집`} onClick={() => setEq({ mode: 'edit', id: e.id })}>편집</button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {shown.length === 0 && <tr><td colSpan={5} className="l hint">{sel ? '등록된 장비가 없습니다. ‘장비 추가’로 등록합니다.' : '먼저 고객사를 추가해 주세요.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="infoline">S/W는 이름과 버전을 함께 등록합니다. 버전이 오르면 이름을 바꾸지 말고 ‘새 버전’으로 추가하세요.</p>
          <Tip label="장비 등록 규칙"><p>요청에 사용된 장비는 고객사 · 종류를 바꿀 수 없습니다(이름은 바꿀 수 있고, 요청 기록도 함께 바뀝니다). 한 요청에 H/W · S/W 를 여러 개 선택할 수 있고 AS대장에는 쉼표로 이어 한 항목에 나가므로, 장비 이름에는 쉼표를 쓰지 않습니다. 버전은 고객사마다 다르므로 고객사별로 등록하고, 접수할 때는 선택한 고객사의 장비만 보입니다.</p></Tip>
        </section>
      </div>

      <div className="grid grid--2">
        <section className="card" data-card="depts">
          <div className="card__head"><h3>부서 <span className="count">{m.depts.length}</span></h3><button type="button" className="btn" onClick={() => setNm({ kind: 'dept' })}>추가</button></div>
          <ul className="rlist">
            {m.depts.map((d) => { const n = used('dept', d.id); return (
              <li key={d.id}><button type="button" className="rlist__row" aria-label={`${d.name} 편집`} onClick={() => setNm({ kind: 'dept', id: d.id })}><span>{d.name}</span><span className="rlist__mid">{d.aliases.join(', ') || '—'}</span><span className="rlist__n">{n ? `요청 ${n}건` : '—'}</span></button></li>
            ); })}
          </ul>
          <p className="hint">줄을 누르면 편집합니다.</p>
        </section>
        <section className="card" data-card="people">
          <div className="card__head"><h3>담당자 <span className="count">{m.people.length}</span></h3><button type="button" className="btn" onClick={() => setNm({ kind: 'person' })}>추가</button></div>
          <ul className="rlist">
            {m.people.map((p) => { const n = used('person', p.id); return (
              <li key={p.id}><button type="button" className="rlist__row" aria-label={`${p.name} 편집`} onClick={() => setNm({ kind: 'person', id: p.id })}><span>{p.name}</span><span className="rlist__mid">{p.dept || '—'}</span><span className="rlist__n">{n ? `요청 ${n}건` : '—'}</span></button></li>
            ); })}
          </ul>
          <p className="hint">접수자 · 이관자 · 담당자 · 확인자를 여기서 선택합니다.</p>
        </section>
      </div>

      <Modal open={bulk} wide onClose={() => setBulk(false)} title="엑셀로 일괄 등록" lead="양식 파일에 작성해 올리면 고객사 · 설치장비를 한 번에 등록합니다.">
        <BulkMaster data={data} setData={setData} />
      </Modal>
      {eq && sel && <EquipModal key={eq.mode === 'edit' ? eq.id : 'add'} data={data} edit={eq} defCustomer={sel.name} onClose={() => setEq(null)} apply={(d, warn) => { setData(d); setNote(warn); }} />}
      {nm && <NameModal key={`${nm.kind}-${nm.id ?? 'new'}`} data={data} edit={nm} onClose={() => setNm(null)} apply={(d, newId) => { setData(d); if (nm.kind === 'customer' && newId) setSelId(newId); }} />}
    </>
  );
}

/** MST-02 장비 추가 · 편집 — 쉼표 · 중복을 입력하는 동안 검사한다 */
/** 고객사 · 부서 · 담당자 추가 · 편집 — 이름 바꾸기는 rename() 그대로(요청 기록도 함께 바뀐다) */
function NameModal({ data, edit, onClose, apply }: { data: Data; edit: NameEdit; onClose: () => void; apply: (d: Data, newId?: string) => void }) {
  const m = data.master;
  const T = { customer: '고객사', dept: '부서', person: '담당자' }[edit.kind];
  const list = edit.kind === 'customer' ? m.customers : edit.kind === 'dept' ? m.depts : m.people;
  const cur = edit.id ? list.find((x) => x.id === edit.id) : undefined;
  const curAliases = cur && 'aliases' in cur ? cur.aliases : [];
  const curDomains = edit.kind === 'customer' ? (cur as Customer | undefined)?.domains ?? [] : [];
  const init = { name: cur?.name ?? '', aliases: curAliases.join(', '), domains: curDomains.join(', '), dept: cur && 'dept' in cur ? cur.dept : m.depts[0]?.name ?? '' };
  const [f, setF] = useState(init);
  const [err, setErr] = useState('');
  useEffect(() => setErr(''), [f.name]);
  const n = cur ? usedBy(data, edit.kind, cur.id) : 0;
  const name = f.name.trim();
  const dup = useMemo(() => {
    if (!name) return '';
    if (edit.kind === 'person') return m.people.some((p) => p.id !== cur?.id && p.name === name) ? name : '';
    const others = (edit.kind === 'customer' ? m.customers : m.depts).filter((x) => x.id !== cur?.id);
    return resolve(name, others) ?? '';
  }, [name, edit.kind, cur?.id, m]);
  const save = () => {
    if (!name || dup) return;
    const aliases = toList(f.aliases);
    if (!cur) {
      const id = uid();
      const add = edit.kind === 'customer' ? { customers: [...m.customers, withDomains({ id, name, aliases }, toDomains(f.domains))] } : edit.kind === 'dept' ? { depts: [...m.depts, { id, name, aliases }] } : { people: [...m.people, { id, name, dept: f.dept }] };
      apply({ ...data, master: { ...m, ...add } }, id);
      onClose();
      return;
    }
    const r = rename(data, edit.kind, cur.id, name);
    if (!r.ok) { setErr(r.why); return; }
    const mm = r.data.master;
    const next = edit.kind === 'customer' ? { customers: mm.customers.map((x) => (x.id === cur.id ? withDomains({ ...x, aliases }, toDomains(f.domains)) : x)) } : edit.kind === 'dept' ? { depts: mm.depts.map((x) => (x.id === cur.id ? { ...x, aliases } : x)) } : { people: mm.people.map((x) => (x.id === cur.id ? { ...x, dept: f.dept } : x)) };
    apply({ ...r.data, master: { ...mm, ...next } });
    onClose();
  };
  const remove = () => {
    if (!cur) return;
    const d = edit.kind === 'customer'
      ? { ...data, master: { ...m, customers: m.customers.filter((x) => x.id !== cur.id), equips: m.equips.filter((e) => e.customer !== cur.name) } }
      : edit.kind === 'dept' ? { ...data, master: { ...m, depts: m.depts.filter((x) => x.id !== cur.id) } }
      : { ...data, master: { ...m, people: m.people.filter((x) => x.id !== cur.id) } };
    apply(d);
    onClose();
  };
  return (
    <Modal open onClose={onClose} dirty={JSON.stringify(f) !== JSON.stringify(init)} title={cur ? `${T} 편집` : `${T} 추가`}
      lead={cur ? (n ? `요청 ${n}건에 사용 중입니다. 이름을 바꾸면 그 요청의 기록도 함께 바뀝니다.` : '사용한 요청이 없습니다.') : undefined}
      footer={(
        <>
          {cur ? (n > 0 ? <span className="hint">사용 중이라 삭제할 수 없습니다</span> : <ConfirmButton className="btn btn--ghost btn--del" label="삭제" confirm={edit.kind === 'customer' ? '등록된 장비도 함께 삭제 — 다시 누르면 삭제' : '다시 누르면 삭제'} onConfirm={remove} />) : <span />}
          <span className="row">
            <button type="button" className="btn" onClick={onClose}>취소</button>
            <button type="button" className="btn btn--pri" disabled={!name || !!dup} onClick={save}>{cur ? '저장' : '추가'}</button>
          </span>
        </>
      )}>
      <Field label={`${T} 이름 *`}><input className="input" value={f.name} aria-label={`${T} 이름`} aria-invalid={!!dup} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      {edit.kind !== 'person' && <Field label="다른 이름" hint={edit.kind === 'customer' ? '기존 대장에 다르게 입력된 이름을 쉼표로 구분해 입력하면, 가져올 때 같은 고객사로 읽습니다.' : '쉼표로 구분해 입력합니다.'}><input className="input" value={f.aliases} aria-label="다른 이름" onChange={(e) => setF({ ...f, aliases: e.target.value })} /></Field>}
      {edit.kind === 'customer' && <Field label="메일 도메인" hint="이 도메인에서 온 메일은 신규 접수의 자동 입력에서 이 고객사로 채웁니다. 여러 개면 쉼표로 구분합니다."><input className="input" value={f.domains} aria-label="메일 도메인" placeholder="예: company.co.kr" onChange={(e) => setF({ ...f, domains: e.target.value })} /></Field>}
      {edit.kind === 'person' && <Field label="부서"><select className="input" value={f.dept} aria-label="부서" onChange={(e) => setF({ ...f, dept: e.target.value })}><option value="">-</option>{m.depts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}</select></Field>}
      {(dup || err) && <p className="vcheck is-bad" role="status"><CircleAlert size={16} strokeWidth={1.7} aria-hidden="true" />{err || `‘${dup}’은(는) 이미 있는 ${T}${edit.kind === 'person' ? '' : '(또는 그 다른 이름)'}입니다.`}</p>}
    </Modal>
  );
}
