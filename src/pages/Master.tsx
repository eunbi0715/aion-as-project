import { useEffect, useState } from 'react';
import { uid } from '../lib/store';
import { ConfirmButton, Notice, PageHead } from '../shell/ui';
import type { Data, Equip, Master as M } from '../domain/as';
import { KIND_LABEL, NEW } from '../domain/ledger';
import { addVersion, fixStray, rename, strays, usedBy } from '../domain/master';
import { useData } from '../useData';
import { SaveAlert } from './parts';
import { BulkMaster } from './BulkMaster';

/** 이름 칸 — 다 적고 칸을 벗어날 때 한 번에 바꾼다(적는 도중의 글자로 요청 기록을 바꾸지 않는다). */
function NameCell({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input className="cellin" style={{ textAlign: 'left' }} aria-label={label} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) onCommit(v); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}
function Txt({ value, label, onChange, placeholder }: { value: string; label: string; onChange: (v: string) => void; placeholder?: string }) {
  return <input className="cellin" style={{ textAlign: 'left' }} aria-label={label} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}
const toList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function Master() {
  const { data, setData, saveFailed } = useData();
  const m = data.master;
  const [msg, setMsg] = useState('');
  const [note, setNote] = useState('');          // 바꾼 뒤 알려 둘 것(쓰던 S/W 이름을 바꾼 경우)
  const [cust, setCust] = useState('');          // 설치장비 표를 고객사 하나로 보기(5차 — S/W 버전을 고객사마다 관리)
  const [pick, setPick] = useState<Record<string, string>>({});
  const upM = (p: Partial<M>) => setData((d) => ({ ...d, master: { ...d.master, ...p } }));
  const doRename = (kind: 'customer' | 'dept' | 'person' | 'equip', id: string, to: string) => {
    const r = rename(data, kind, id, to);
    const e = kind === 'equip' ? m.equips.find((x) => x.id === id) : undefined;
    const n = e ? usedBy(data, 'equip', id) : 0;
    if (r.ok) { setData(r.data); setMsg(''); setNote(e && e.kind === 'sw' && n > 0 && e.name !== to.trim() ? `「${e.name}」을(를) 쓰던 지난 요청 ${n}건의 기록도 「${to.trim()}」(으)로 바뀌었습니다. 버전이 오른 것이라면 이름을 「${e.name}」(으)로 되돌린 뒤 「새 판 더하기」를 쓰세요 — 지난 요청에는 그때의 버전이 남아야 합니다.` : ''); } else setMsg(r.why);
  };
  const stray = strays(data);
  const del = (kind: 'customer' | 'dept' | 'person' | 'equip', id: string, apply: (d: Data) => Data) => {
    const n = usedBy(data, kind, id);
    return n > 0 ? <span className="hint">요청 {n}건</span> : <ConfirmButton className="btn btn--sm btn--danger" label="지우기" confirm="한 번 더" onConfirm={() => setData(apply)} />;
  };
  const upE = (id: string, p: Partial<Equip>) => upM({ equips: m.equips.map((e) => (e.id === id ? { ...e, ...p } : e)) });

  return (
    <>
      <PageHead title="기준 정보" lead="고객사 · 설치장비 · 부서 · 사람을 미리 올려 두면, 접수할 때 적지 않고 고릅니다. 같은 곳을 다르게 적는 일이 없어집니다. 고객사와 설치장비는 엑셀에서 정리한 표로 한꺼번에 올릴 수 있습니다." />
      <SaveAlert on={saveFailed} />
      {msg && <Notice tone="bad">{msg} 바꾸지 않았습니다.</Notice>}
      {note && <Notice tone="warn">{note}</Notice>}

      {stray.length > 0 && (
        <section className="card">
          <div className="card__head"><h3>기준과 다른 이름 {stray.length}개</h3><span className="hint">요청에 적힌 이름이 기준 정보에 없습니다. 같은 곳이면 맞추고, 새 곳이면 올립니다.</span></div>
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th>종류</th><th className="l">요청에 적힌 이름</th><th className="l">고객사</th><th>요청</th><th className="l">어떻게 할까요</th><th className="l" /></tr></thead>
              <tbody>
                {stray.map((s) => {
                  const to = pick[s.key] ?? s.suggest ?? NEW;
                  return (
                    <tr key={s.key}>
                      <td>{KIND_LABEL[s.kind]}</td><td className="l">{s.name}</td><td className="l">{s.scope || '-'}</td><td>{s.ids.length}건</td>
                      <td className="l">
                        <select className="input input--auto" value={to} aria-label={`${s.name} 처리`} onChange={(e) => setPick({ ...pick, [s.key]: e.target.value })}>
                          {s.options.map((o) => <option key={o} value={o}>「{o}」(으)로 맞춤{o === s.suggest ? ' (권함)' : ''}</option>)}
                          <option value={NEW}>기준 정보에 새로 올림</option>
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

      <BulkMaster data={data} setData={setData} />

      <section className="card">
        <div className="card__head"><h3>고객사 {m.customers.length}곳</h3><button type="button" className="btn" onClick={() => upM({ customers: [...m.customers, { id: uid(), name: `새 고객사 ${m.customers.length + 1}`, aliases: [] }] })}>고객사 더하기</button></div>
        <div className="tablewrap">
          <table className="tbl tbl--edit">
            <thead><tr><th>이름</th><th className="l">다른 이름 (쉼표로 나눔)</th><th>설치장비</th><th className="l" /></tr></thead>
            <tbody>
              {m.customers.map((c) => (
                <tr key={c.id}>
                  <td><NameCell value={c.name} label="고객사 이름" onCommit={(v) => doRename('customer', c.id, v)} /></td>
                  <td className="l"><ListInput cell value={c.aliases} label={`${c.name} 다른 이름`} placeholder="대장에 다르게 적힌 이름" onCommit={(v) => upM({ customers: m.customers.map((x) => (x.id === c.id ? { ...x, aliases: v } : x)) })} /></td>
                  <td>{m.equips.filter((e) => e.customer === c.name).length}</td>
                  <td className="l">{del('customer', c.id, (d) => ({ ...d, master: { ...d.master, customers: d.master.customers.filter((x) => x.id !== c.id), equips: d.master.equips.filter((e) => e.customer !== c.name) } }))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">「다른 이름」에 적어 둔 이름은 옛 대장을 가져올 때 같은 고객사로 읽습니다.</p>
      </section>

      <section className="card">
        <div className="card__head"><h3>설치장비 {m.equips.length}개</h3><div className="row">
          <select className="input" value={cust} aria-label="고객사로 보기" data-equip-filter onChange={(e) => setCust(e.target.value)}><option value="">모든 고객사</option>{m.customers.map((c) => <option key={c.id} value={c.name}>{c.name} ({m.equips.filter((e) => e.customer === c.name).length})</option>)}</select>
          <button type="button" className="btn" disabled={!m.customers.length} onClick={() => upM({ equips: [...m.equips, { id: uid(), customer: cust && m.customers.some((c) => c.name === cust) ? cust : m.customers[0].name, kind: 'hw', name: `새 장비 ${m.equips.length + 1}`, location: '', detail: '', aliases: [] }] })}>장비 더하기</button>
        </div></div>
        <div className="tablewrap">
          <table className="tbl tbl--edit">
            <thead><tr><th>고객사</th><th className="l">종류</th><th className="l">이름</th><th className="l">위치</th><th className="l">상세위치</th><th className="l">다른 이름</th><th className="l" /></tr></thead>
            <tbody>
              {m.equips.filter((e) => !cust || e.customer === cust).map((e) => {
                const used = usedBy(data, 'equip', e.id) > 0;
                return (
                  <tr key={e.id}>
                    <td><select className="cellin" style={{ textAlign: 'left' }} value={e.customer} disabled={used} aria-label={`${e.name} 고객사`} onChange={(ev) => upE(e.id, { customer: ev.target.value })}>{m.customers.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select></td>
                    <td className="l"><select className="cellin" style={{ textAlign: 'left' }} value={e.kind} disabled={used} aria-label={`${e.name} 종류`} onChange={(ev) => upE(e.id, { kind: ev.target.value as 'hw' | 'sw' })}><option value="hw">H/W</option><option value="sw">S/W</option></select></td>
                    <td className="l"><NameCell value={e.name} label="장비 이름" onCommit={(v) => doRename('equip', e.id, v)} /></td>
                    <td className="l"><Txt value={e.location} label={`${e.name} 위치`} onChange={(v) => upE(e.id, { location: v })} /></td>
                    <td className="l"><Txt value={e.detail} label={`${e.name} 상세위치`} onChange={(v) => upE(e.id, { detail: v })} /></td>
                    <td className="l"><ListInput cell value={e.aliases} label={`${e.name} 다른 이름`} onCommit={(v) => upE(e.id, { aliases: v })} /></td>
                    <td className="l"><div className="row">{e.kind === 'sw' && <button type="button" className="btn btn--sm" data-add-version={e.name} title="버전이 오르면 이름을 바꾸지 않고 새 판을 더합니다" onClick={() => { const nd = addVersion(data, e.id, uid()); if (nd) { setData(nd); setNote(''); } }}>새 판 더하기</button>}{del('equip', e.id, (d) => ({ ...d, master: { ...d.master, equips: d.master.equips.filter((x) => x.id !== e.id) } }))}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="hint">요청에 쓰인 장비는 고객사 · 종류를 바꿀 수 없습니다(이름은 바꿀 수 있고, 요청 기록도 함께 바뀝니다). 한 요청에 H/W · S/W 를 여러 개 고를 수 있고 대장에는 쉼표로 이어 한 칸에 나가므로, 장비 이름에는 쉼표를 쓰지 않습니다. S/W 는 이름과 버전을 함께 적어 두면(예: 좌석예약 관리자 웹 2.1) 접수할 때 그대로 고릅니다. <strong>버전이 오르면 이름을 바꾸지 말고 「새 판 더하기」</strong>로 새 값을 하나 더 올립니다 — 이름을 바꾸면 지난 요청의 기록까지 바뀝니다. 버전은 고객사마다 다르므로 고객사별로 올리고, 접수할 때는 고른 고객사의 장비만 보입니다.</p>
      </section>

      <div className="grid grid--2">
        <section className="card">
          <div className="card__head"><h3>부서 {m.depts.length}곳</h3><button type="button" className="btn" onClick={() => upM({ depts: [...m.depts, { id: uid(), name: `새 부서 ${m.depts.length + 1}`, aliases: [] }] })}>부서 더하기</button></div>
          <div className="tablewrap">
            <table className="tbl tbl--edit">
              <thead><tr><th>이름</th><th className="l">다른 이름</th><th className="l" /></tr></thead>
              <tbody>
                {m.depts.map((c) => (
                  <tr key={c.id}>
                    <td><NameCell value={c.name} label="부서 이름" onCommit={(v) => doRename('dept', c.id, v)} /></td>
                    <td className="l"><ListInput cell value={c.aliases} label={`${c.name} 다른 이름`} onCommit={(v) => upM({ depts: m.depts.map((x) => (x.id === c.id ? { ...x, aliases: v } : x)) })} /></td>
                    <td className="l">{del('dept', c.id, (d) => ({ ...d, master: { ...d.master, depts: d.master.depts.filter((x) => x.id !== c.id) } }))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <div className="card__head"><h3>사람 {m.people.length}명</h3><button type="button" className="btn" onClick={() => upM({ people: [...m.people, { id: uid(), name: `새 사람 ${m.people.length + 1}`, dept: m.depts[0]?.name ?? '' }] })}>사람 더하기</button></div>
          <div className="tablewrap">
            <table className="tbl tbl--edit">
              <thead><tr><th>이름</th><th className="l">부서</th><th className="l" /></tr></thead>
              <tbody>
                {m.people.map((c) => (
                  <tr key={c.id}>
                    <td><NameCell value={c.name} label="사람 이름" onCommit={(v) => doRename('person', c.id, v)} /></td>
                    <td className="l"><select className="cellin" style={{ textAlign: 'left' }} value={c.dept} aria-label={`${c.name} 부서`} onChange={(ev) => upM({ people: m.people.map((x) => (x.id === c.id ? { ...x, dept: ev.target.value } : x)) })}><option value="">-</option>{m.depts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}</select></td>
                    <td className="l">{del('person', c.id, (d) => ({ ...d, master: { ...d.master, people: d.master.people.filter((x) => x.id !== c.id) } }))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">접수자 · 이관자 · 담당자 · 확인자를 여기서 고릅니다.</p>
        </section>
      </div>

      <section className="card">
        <div className="card__head"><h3>고르는 값</h3><span className="hint">쉼표로 나눠 적습니다. 대장에 쓰던 말 그대로 적어 주세요.</span></div>
        <div className="form">
          {([['channels', '요청 경로'], ['kinds', '구분'], ['methods', '처리방법']] as const).map(([k, label]) => (
            <label key={k} className="field"><span className="field__label">{label}</span><ListInput value={m[k]} label={label} onCommit={(v) => upM({ [k]: v })} /></label>
          ))}
        </div>
        <p className="hint">요청유형(문의 · 요청 · 오류 · 개선)은 대장과 같게 정해 두었습니다. 우선순위와 목표 기한은 「설정 · 자료」에서 바꿉니다. 구분은 시스템 종류입니다. 처리방법은 대장의 네 가지(방문 · 원격 · 유선 · 메일회신)입니다. 처음 값은 대장에서 쓰는 값이고, 여기서 고칠 수 있습니다.</p>
      </section>
    </>
  );
}

/** 쉼표로 나눈 목록 칸 — 칸을 벗어날 때 나눈다(적는 도중에 쉼표가 사라지지 않게). */
function ListInput({ value, label, onCommit, cell, placeholder }: { value: string[]; label: string; onCommit: (v: string[]) => void; cell?: boolean; placeholder?: string }) {
  const joined = value.join(', ');
  const [v, setV] = useState(joined);
  useEffect(() => setV(joined), [joined]);
  return <input className={cell ? 'cellin' : 'input'} style={cell ? { textAlign: 'left' } : undefined} aria-label={label} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (toList(v).join(', ') !== joined) onCommit(toList(v)); }} />;
}
