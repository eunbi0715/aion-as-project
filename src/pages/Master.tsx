import { useEffect, useMemo, useState } from 'react';
import { CircleAlert, Table } from 'lucide-react';
import { uid } from '../lib/store';
import { Badge, ConfirmButton, Field, Modal, Notice, PageHead, Toggle } from '../shell/ui';
import { useMe } from '../me';
import { similarCustomers, withCodes } from '../domain/items';
import { type Customer, type Data } from '../domain/as';
import { KIND_LABEL, NEW, resolve } from '../domain/ledger';
import { fixStray, rename, strays, usedBy } from '../domain/master';
import { toDomains, withDomains } from '../domain/autofill';
import { useData } from '../useData';
import { SaveAlert } from './parts';
import { toList } from './EquipModal';
import { BulkUpload } from './BulkUpload';

type Who = 'customer' | 'dept' | 'person';
type NameEdit = { kind: Who; id?: string };

/** 기준 정보(6판) — 부서 · 담당자. 고객사 · 설치장비 · 계약은 ‘고객사 관리’, 품목은 ‘장비 관리’로 옮겼다 */
export function Master() {
  const { data, setData, saveFailed } = useData();
  const m = data.master;
  const [pick, setPick] = useState<Record<string, string>>({});
  const [nm, setNm] = useState<NameEdit | null>(null);
  const [bulk, setBulk] = useState(false);
  const admin = useMe().role === 'admin';
  const stray = strays(data);
  const used = (k: Parameters<typeof usedBy>[1], id: string) => usedBy(data, k, id);
  const off = <span className="rlist__n"><Badge>사용 안 함</Badge></span>;

  return (
    <>
      <PageHead title="기준 정보" lead="부서 · 담당자를 등록해 두면 접수할 때 목록에서 선택합니다. 고객사 · 설치장비 · 계약은 고객사 관리, 품목은 장비 관리에서 관리합니다."
        right={admin && <button type="button" className="btn" onClick={() => setBulk(true)}><Table size={16} strokeWidth={1.7} aria-hidden="true" />엑셀로 일괄 등록</button>} />
      <SaveAlert on={saveFailed} />

      {stray.length > 0 && (
        <section className="card" data-card="strays">
          <div className="card__head"><h3>기준과 다른 이름 {stray.length}개</h3><span className="hint">요청에 입력된 이름이 기준 정보에 없습니다. 같은 곳이면 통일하고, 새 곳이면 등록합니다.{admin ? '' : ' 처리는 관리자가 합니다.'}</span></div>
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th>종류</th><th className="l">요청에 입력된 이름</th><th className="l">고객사</th><th>요청</th>{admin && <><th className="l">처리 방법</th><th className="l" /></>}</tr></thead>
              <tbody>
                {stray.map((s) => {
                  const to = pick[s.key] ?? s.suggest ?? NEW;
                  return (
                    <tr key={s.key}>
                      <td>{KIND_LABEL[s.kind]}</td><td className="l">{s.name}</td><td className="l">{s.scope || '-'}</td><td>{s.ids.length}건</td>
                      {admin && <>
                        <td className="l">
                          <select className="input input--auto input--sm" value={to} aria-label={`${s.name} 처리`} onChange={(e) => setPick({ ...pick, [s.key]: e.target.value })}>
                            {s.options.map((o) => <option key={o} value={o}>{o} 기준으로 통일{o === s.suggest ? ' (권장)' : ''}</option>)}
                            <option value={NEW}>기준 정보에 새로 등록</option>
                          </select>
                        </td>
                        <td className="l"><button type="button" className="btn btn--sm" onClick={() => setData((d) => withCodes(fixStray(d, s, to, uid)))}>적용</button></td>
                      </>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="grid grid--2">
        <section className="card" data-card="depts">
          <div className="card__head"><h3>부서 <span className="count">{m.depts.length}</span></h3><button type="button" className="btn" onClick={() => setNm({ kind: 'dept' })}>추가</button></div>
          <ul className="rlist">
            {m.depts.map((d) => { const n = used('dept', d.id); return (
              <li key={d.id}><button type="button" className="rlist__row" aria-label={`${d.name} 편집`} onClick={() => setNm({ kind: 'dept', id: d.id })}><span>{d.name}</span><span className="rlist__mid">{d.aliases.join(', ') || '—'}</span>{d.active === false ? off : <span className="rlist__n">{n ? `요청 ${n}건` : '—'}</span>}</button></li>
            ); })}
          </ul>
          <p className="hint">줄을 누르면 편집합니다. 사용 안 함 부서는 접수 목록에서 숨깁니다.</p>
        </section>
        <section className="card" data-card="people">
          <div className="card__head"><h3>담당자 <span className="count">{m.people.length}</span></h3><button type="button" className="btn" onClick={() => setNm({ kind: 'person' })}>추가</button></div>
          <ul className="rlist">
            {m.people.map((p) => { const n = used('person', p.id); return (
              <li key={p.id}><button type="button" className="rlist__row" aria-label={`${p.name} 편집`} onClick={() => setNm({ kind: 'person', id: p.id })}><span>{p.name}</span><span className="rlist__mid">{p.dept || '—'}</span>{p.active === false ? off : <span className="rlist__n">{n ? `요청 ${n}건` : '—'}</span>}</button></li>
            ); })}
          </ul>
          <p className="hint">접수자 · 이관자 · 담당자 · 확인자 · 영업담당을 여기서 선택합니다.</p>
        </section>
      </div>

      <Modal open={bulk} wide onClose={() => setBulk(false)} title="엑셀로 일괄 등록" lead="양식 4종(고객사 · 계약 · 품목 · 설치장비)을 받아 작성한 뒤 올리면, 확인 화면을 거쳐 등록합니다.">
        <BulkUpload data={data} setData={setData} />
      </Modal>
      {nm && <NameModal key={`${nm.kind}-${nm.id ?? 'new'}`} data={data} edit={nm} onClose={() => setNm(null)} apply={(d) => setData(d)} />}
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
  const curCust = edit.kind === 'customer' ? (cur as Customer | undefined) : undefined;
  const init = { name: cur?.name ?? '', aliases: curAliases.join(', '), domains: curDomains.join(', '), dept: cur && 'dept' in cur ? cur.dept : m.depts[0]?.name ?? '', active: (cur as { active?: boolean } | undefined)?.active !== false };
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
  // 5판: (주) · 주식회사 · 빈칸 · 대소문자를 빼고 같거나 한쪽이 다른 쪽을 품으면 알린다(막지는 않는다)
  const similar = edit.kind === 'customer' && name && !dup ? [...similarCustomers(name, m.customers, cur?.id), ...toList(f.aliases).flatMap((a) => similarCustomers(a, m.customers, cur?.id))].filter((c, i, a) => a.indexOf(c) === i) : [];
  const save = () => {
    if (!name || dup) return;
    const aliases = toList(f.aliases);
    if (!cur) {
      const id = uid();
      const add = edit.kind === 'customer' ? { customers: [...m.customers, { ...withDomains({ id, name, aliases }, toDomains(f.domains)), active: true }] } : edit.kind === 'dept' ? { depts: [...m.depts, { id, name, aliases }] } : { people: [...m.people, { id, name, dept: f.dept }] };
      apply(withCodes({ ...data, master: { ...m, ...add } }), id);
      onClose();
      return;
    }
    const r = rename(data, edit.kind, cur.id, name);
    if (!r.ok) { setErr(r.why); return; }
    const mm = r.data.master;
    const next = edit.kind === 'customer' ? { customers: mm.customers.map((x) => (x.id === cur.id ? { ...withDomains({ ...x, aliases }, toDomains(f.domains)), active: f.active } : x)) } : edit.kind === 'dept' ? { depts: mm.depts.map((x) => (x.id === cur.id ? { ...x, aliases, active: f.active } : x)) } : { people: mm.people.map((x) => (x.id === cur.id ? { ...x, dept: f.dept, active: f.active } : x)) };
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
      lead={cur ? `${curCust?.code ? curCust.code + ' · ' : ''}${n ? `요청 ${n}건에 사용 중입니다. 이름을 바꾸면 그 요청의 기록도 함께 바뀝니다.` : '사용한 요청이 없습니다.'}` : edit.kind === 'customer' ? '고객사 코드는 저장할 때 자동으로 붙습니다.' : undefined}
      footer={(
        <>
          {cur ? (n > 0 ? <span className="hint">사용 중이라 삭제할 수 없습니다. 사용 안 함으로 숨깁니다</span> : <ConfirmButton className="btn btn--ghost btn--del" label="삭제" confirm={edit.kind === 'customer' ? '등록된 장비도 함께 삭제 — 다시 누르면 삭제' : '다시 누르면 삭제'} onConfirm={remove} />) : <span />}
          <span className="row">
            <button type="button" className="btn" onClick={onClose}>취소</button>
            <button type="button" className="btn btn--pri" disabled={!name || !!dup} onClick={save}>{cur ? '저장' : '추가'}</button>
          </span>
        </>
      )}>
      <Field label={`${T} 이름 *`}><input className="input" value={f.name} aria-label={`${T} 이름`} aria-invalid={!!dup} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      {edit.kind !== 'person' && <Field label="다른 이름" hint={edit.kind === 'customer' ? '기존 대장에 다르게 입력된 이름을 쉼표로 구분해 입력하면, 가져올 때 같은 고객사로 읽습니다.' : '쉼표로 구분해 입력합니다.'}><input className="input" value={f.aliases} aria-label="다른 이름" onChange={(e) => setF({ ...f, aliases: e.target.value })} /></Field>}
      {edit.kind === 'customer' && <Field label="메일 도메인" hint="이 도메인에서 온 메일은 신규 접수의 자동 입력에서 이 고객사로 채웁니다. 여러 개면 쉼표로 구분합니다."><input className="input" value={f.domains} aria-label="메일 도메인" placeholder="예: company.co.kr" onChange={(e) => setF({ ...f, domains: e.target.value })} /></Field>}
      {cur && <div className="field"><span className="field__label">사용여부</span><Toggle checked={f.active} label={f.active ? '사용' : '사용 안 함 — 접수 목록에서 숨깁니다(지난 요청의 기록은 그대로)'} onChange={(v) => setF({ ...f, active: v })} /></div>}
      {similar.length > 0 && <Notice tone="warn">이미 등록된 고객사일 수 있습니다: {similar.map((c) => `${c.name}${c.code ? ` (${c.code})` : ''}`).join(', ')}. 같은 곳이면 새로 만들지 말고 그 고객사의 다른 이름으로 추가합니다.</Notice>}
      {edit.kind === 'person' && <Field label="부서"><select className="input" value={f.dept} aria-label="부서" onChange={(e) => setF({ ...f, dept: e.target.value })}><option value="">-</option>{m.depts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}</select></Field>}
      {(dup || err) && <p className="vcheck is-bad" role="status"><CircleAlert size={16} strokeWidth={1.7} aria-hidden="true" />{err || `‘${dup}’은(는) 이미 있는 ${T}${edit.kind === 'person' ? '' : '(또는 그 다른 이름)'}입니다.`}</p>}
    </Modal>
  );
}
