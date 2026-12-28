// 고객사 관리(6판) — 목록(#/customers) · 상세(#/customers/고객사id). 계약 상태는 기준일로 계산한다.
// 등록 · 수정은 관리자만. 접수 담당 · 처리 담당은 보기만 한다(단추를 숨긴다).
import { Fragment, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CircleAlert, SquarePlus, Table } from 'lucide-react';
import { today } from '../lib/io';
import { load, save, uid } from '../lib/store';
import { Badge, ConfirmButton, CopyButton, Field, Modal, Notice, PageHead, Tabs, Toggle } from '../shell/ui';
import { CYCLES, DEALS, PARTS, blankTicket, isTemp, splitEquip, type Contract, type Customer, type Data, type Equip, type Site, type Ticket } from '../domain/as';
import { resolve } from '../domain/ledger';
import { EMAIL_WHY, PHONE_WHY, dealOf, emailOf, hasDeal, phoneOf, withDeal } from '../domain/contact';
import { rename } from '../domain/master';
import { changeVersion, hasVer, itemInchLabel, mergeClash, mergeCustomers, mergeImpact, similarCustomers, withCodes } from '../domain/items';
import { AUTO_NO, CSTATUS_LABEL, CSTATUS_TONE, CUST_CARDS, SCOPE_LABEL, addContract, blankContract, cardOf, contractDetails, contractsOf, coverOf, covers, custState, customerUse, ddayText, draftOf, historyOf, inPeriod, linkedFrom, overlapping, plannedOf, plannedScope, prevChoices, recentTickets, removeContract, removeProblem, renewalDraft, setSites, siteName, sortCustomers, splitContracts, updateContract, withContractDefaults, type ContractDraft, type CustCard, type CustSort, type CustState } from '../domain/contract';
import { matchText } from '../domain/search';
import { custStock, custSummary, equipQty, placesOf, qtyText } from '../domain/stock';
import { useData } from '../useData';
import { useMe } from '../me';
import { SaveAlert, Sel, StatusBadge, VerdictBadge, openList, openTicket, useNarrow } from './parts';
import { paidThisYear } from '../domain/notify';
import { EquipModal, KIND_TXT, toList, type EquipEdit } from './EquipModal';
import { staleMemo, tempsOf } from '../domain/temp';
import { MemoAsk } from './TempPanels';
import { SwVersion } from './SwVersion';
import { BulkUpload } from './BulkUpload';

const idOfHash = () => decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/')[1] ?? '';

/** 요청 관리로 — 이 고객사 · 진행 중으로 거른 채 연다 */
export function openRequests(customer: string, status = 'open') {
  const f = load<Record<string, unknown>>('filter', {});
  save('filter', { status, dept: '', late: false, blank: false, unchecked: false, ...f, customer, q: '' });
  save('sel', '');
  location.hash = '/list';
  window.scrollTo(0, 0);
}
/** 신규 접수로 — 이 고객사가 선택된 채로(장비는 비운다). 적던 초안의 다른 칸은 그대로 둔다 */
export function openIntake(customer: string, asOf: string) {
  const d = load<Ticket | null>('draft', null) ?? blankTicket(asOf);
  save('draft', { ...d, customer, hw: '', sw: '' });
  save('intake_mode', 'form');
  location.hash = '/new';
  window.scrollTo(0, 0);
}

export function Customers() {
  const { data, setData, asOf, saveFailed } = useData();
  const [id, setId] = useState(idOfHash);
  useEffect(() => { const on = () => setId(idOfHash()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  const m = withContractDefaults(data.master);
  const cur = id ? m.customers.find((c) => c.id === id) : undefined;
  return (
    <>
      <SaveAlert on={saveFailed} />
      {cur ? <CustomerDetail data={data} setData={setData} asOf={asOf} c={cur} /> : <CustomerList data={data} setData={setData} asOf={asOf} missing={!!id} />}
    </>
  );
}

/** 계약 담당자 한 줄 — 이름 · 직함 · 부서, 전화 걸기, 메일 쓰기, 복사 */
function DealContact({ c }: { c: Customer }) {
  if (!hasDeal(c)) return <>—</>;
  const d = dealOf(c);
  const who = [d.dealName, d.dealTitle, d.dealDept].filter(Boolean).join(' · ');
  return (
    <span className="deal" data-deal>
      {who && <span>{who}</span>}
      {d.dealPhone && <a className="linkbtn nobr" href={`tel:${d.dealPhone.replace(/\D/g, '')}`} aria-label={`${d.dealPhone} 전화 걸기`}>{d.dealPhone}</a>}
      {d.dealEmail && <a className="linkbtn" href={`mailto:${d.dealEmail}`} aria-label={`${d.dealEmail} 메일 쓰기`}>{d.dealEmail}</a>}
      <CopyButton className="btn btn--sm" text={[who, d.dealPhone, d.dealEmail].filter(Boolean).join(' / ')} />
    </span>
  );
}

type Card = '' | CustCard;
/** 장비 한 줄을 펼친 내용 — 설치 위치별 수량과 수량 변경 이력 */
function PlaceDetail({ c, e, inch = '' }: { c: Customer; e: Equip; inch?: string }) {
  const logs = [...(e.qtyLogs ?? [])].reverse();
  return (
    <div className="stack stack--tight">
      <div className="tablewrap"><table className="tbl" data-place-table>
        <thead><tr><th className="l">사업장</th><th className="l">용도</th><th className="l">위치</th><th className="l">상세위치</th><th>인치</th><th>수량</th></tr></thead>
        <tbody>{placesOf(e).map((p, i) => <tr key={i}><td className="l">{siteName(c, p.site) || '—'}</td><td className="l">{p.usage || '—'}</td><td className="l">{p.location || '—'}</td><td className="l">{p.detail || '—'}</td><td>{p.inch || inch || '—'}</td><td>{p.qty == null ? '수량 미확인' : `${p.qty.toLocaleString('ko-KR')}대`}</td></tr>)}</tbody>
      </table></div>
      {logs.length > 0 && (
        <div data-qty-logs><span className="field__label">수량 변경 이력</span>
          <ul className="notes">{logs.map((l, i) => <li key={i}>{l.at} · {qtyText(l.from)} → {qtyText(l.to)}{l.reason && ` · ${l.reason}`}</li>)}</ul></div>
      )}
    </div>
  );
}
/** 설치장비 줄의 수량 — S/W 는 대수를 세지 않으므로 1보다 클 때만 */
const eqQtyText = (e: Parameters<typeof equipQty>[0] & { kind: 'hw' | 'sw' }) => { const q = equipQty(e); return e.kind === 'sw' ? (q.n > 1 ? `${q.n}대` : '') : q.n ? qtyText(q) : '수량 미확인'; };
const PAGE = 20;
const SORTS: { id: string; label: string }[] = [
  { id: '', label: '만료 임박 먼저' }, { id: 'name', label: '고객사명 가나다순' }, { id: 'end', label: '종료일 빠른 순' }, { id: 'end-', label: '종료일 늦은 순' }, { id: 'open-', label: '진행 중 요청 많은 순' },
];
const sortId = (s: CustSort) => (s ? s.key + (s.desc ? '-' : '') : '');
const sortOf = (id: string): CustSort => (id ? { key: id.replace('-', '') as NonNullable<CustSort>['key'], desc: id.endsWith('-') } : null);

function CustomerList({ data, setData, asOf, missing }: { data: Data; setData: (d: Data | ((p: Data) => Data)) => void; asOf: string; missing: boolean }) {
  const admin = useMe().role === 'admin';
  const m = withContractDefaults(data.master);
  const [q, setQ] = useState('');
  const [card, setCard] = useState<Card>(() => { const v = load<string>('cust_card', ''); save('cust_card', ''); return ((CUST_CARDS as readonly string[]).includes(v) ? v : '') as Card; });   // 대시보드에서 연 카드(한 번만)
  const [sort, setSort] = useState<CustSort>(null);
  const [page, setPage] = useState(0);
  const narrow = useNarrow();
  const [scope, setScope] = useState('');
  const [sol, setSol] = useState('');
  const [sales, setSales] = useState('');
  const [off, setOff] = useState(false);
  const [temp, setTemp] = useState(false);
  const [noDeal, setNoDeal] = useState(false);   // 계약 담당자 이름이 없는 고객사만
  const [add, setAdd] = useState(false);
  const [merge, setMerge] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [reqAdd, setReqAdd] = useState<{ id: string; name: string } | null>(null);   // 7판 — 등록 요청을 처리하며 추가
  const reqs = (data.master.custReqs ?? []).filter((r) => !r.done);
  const doneReq = (id: string, how: string) => setData((d) => ({ ...d, master: { ...d.master, custReqs: (d.master.custReqs ?? []).map((r) => (r.id === id ? { ...r, done: `${today()} ${how}` } : r)) } }));
  const paidYear = useMemo(() => paidThisYear(data, asOf), [data, asOf]);
  const rows = useMemo(() => m.customers.map((c) => {
    const s = custState(data, c.id, asOf);
    const eqs = m.equips.filter((e) => e.customer === c.name && e.active !== false);
    const sols = new Set(eqs.map((e) => m.items.find((it) => it.code === e.item)?.solution).filter(Boolean) as string[]);
    const open = data.tickets.filter((t) => t.customer === c.name && t.status !== 'done').length;
    return { c, s, soonScope: plannedScope(plannedOf(data, c.id, asOf, s), s), eqs: custStock(data, c.name), sols, open, paid: paidYear.get(c.name) ?? 0, temp: tempsOf(data, c.id).n };
  }), [data, asOf]);   // eslint-disable-line react-hooks/exhaustive-deps
  const base = rows.filter((r) => off || r.c.active !== false);
  const all = sortCustomers(base.filter((r) => (!card || cardOf(r.s.status) === card) && (!scope || [...r.s.scope, ...r.soonScope].includes(scope as 'hw' | 'sw'))
    && (!sol || r.sols.has(sol)) && (!sales || r.c.sales === sales) && (!temp || r.temp > 0) && (!noDeal || !r.c.dealName) && matchText(q, [r.c.name, ...r.c.aliases, r.c.code ?? '', r.c.dealName ?? ''])), sort);
  const pages = Math.max(1, Math.ceil(all.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = all.slice(at * PAGE, (at + 1) * PAGE);
  const used = [scope, sol, sales, off, temp, noDeal].filter(Boolean).length;
  const reset = () => { setQ(''); setCard(''); setScope(''); setSol(''); setSales(''); setOff(false); setTemp(false); setNoDeal(false); setPage(0); };
  const count = (k: Card) => base.filter((r) => !k || cardOf(r.s.status) === k).length;
  const warrantyN = base.filter((r) => r.s.status === 'warranty').length;
  const cardBtn = (k: Card, label: string, tone?: 'warn' | 'bad', sub?: string) => (
    <button type="button" className={'stat stat--btn' + (tone ? ' stat--' + tone : '') + (card === k ? ' is-on' : '')} aria-pressed={card === k} data-card-filter={k || 'all'} onClick={() => { setCard(card === k ? '' : k); setPage(0); }}>
      <span className="stat__label">{label}</span><strong className="stat__value">{count(k)}</strong>{sub && <span className="stat__sub">{sub}</span>}
    </button>
  );
  /** 제목 누르기 — 첫 방향(진행 중 요청은 많은 순) → 반대 → 기본 정렬 */
  const th = (key: NonNullable<CustSort>['key'], label: string, cls = '', by = label) => {
    const on = sort?.key === key ? sort : null;
    const first = key === 'open';
    const next: CustSort = !on ? { key, desc: first } : on.desc === first ? { key, desc: !first } : null;
    return (
      <th className={cls} aria-sort={on ? (on.desc ? 'descending' : 'ascending') : 'none'}>
        <button type="button" className="sortbtn" title={`${by} 순으로 정렬`} onClick={() => { setSort(next); setPage(0); }}>{label}<span className="sortbtn__dir" aria-hidden="true">{on ? (on.desc ? '↓' : '↑') : '↕'}</span></button>
      </th>
    );
  };
  const state = (s: CustState) => <><Badge tone={CSTATUS_TONE[s.status]}>{CSTATUS_LABEL[s.status]}</Badge>{s.status === 'soon' && <span className="eq__sub">{ddayText(s.dday)}</span>}</>;
  const period = (s: CustState) => <>{s.current ? <><span className="nobr">{s.current.start} ~</span> <span className="nobr">{s.current.end}</span></> : '—'}{s.renewed && <span className="eq__sub">갱신 완료 · {s.end}까지</span>}</>;
  const names = (c: Customer, s: CustState, n: number) => <><a className="eq__name" href={`#/customers/${c.id}`}>{c.name}</a>{n > 0 && <> <Badge tone="warn">임시 {n}건</Badge></>}{c.active === false && <Badge>사용 안 함</Badge>}{s.current?.title && <span className="eq__sub">{s.current.title}</span>}{c.aliases.length > 0 && <span className="eq__sub">다른 이름: {c.aliases.join(', ')}</span>}</>;
  const openBtn = (c: Customer, open: number) => (open ? <button type="button" className="btn btn--ghost btn--sm" aria-label={`${c.name} 진행 중 요청 ${open}건 보기`} onClick={() => openRequests(c.name)}>{open}건</button> : '—');
  const paidBtn = (c: Customer, paid: number) => (paid ? <button type="button" className="btn btn--ghost btn--sm" aria-label={`${c.name} 올해 유상 판정 ${paid}건 보기`} onClick={() => openList({ customer: c.name, paid: true, since: `${asOf.slice(0, 4)}-01-01` })}>{paid}건</button> : '—');
  const scopes = (s: CustState, next: ('hw' | 'sw')[]) => (s.scope.length + next.length ? <ScopeBadges now={s.scope} next={next} /> : '—');
  const stockCell = (x: { text: string; unknown: number; temp?: number }) => <>{x.text}{!!x.temp && <span className="eq__sub">임시 {x.temp.toLocaleString('ko-KR')}대</span>}{x.unknown > 0 && <span className="eq__sub">수량 미확인 {x.unknown}</span>}</>;
  const none = m.customers.length ? '조건에 맞는 고객사가 없습니다.' : '등록된 고객사가 없습니다. ‘고객사 추가’로 등록합니다.';
  const picks = (
    <>
      <Field label="범위"><select className="input" value={scope} aria-label="범위 필터" onChange={(e) => { setScope(e.target.value); setPage(0); }}><option value="">전체</option><option value="hw">H/W</option><option value="sw">S/W</option></select></Field>
      <Field label="솔루션"><Sel label="솔루션 필터" value={sol} options={m.kinds} empty="전체" onChange={(v) => { setSol(v); setPage(0); }} /></Field>
      <Field label="영업담당"><Sel label="영업담당 필터" value={sales} options={m.people.map((p) => p.name)} empty="전체" onChange={(v) => { setSales(v); setPage(0); }} /></Field>
      <div className="field"><span className="field__label">사용 안 함</span><label className="checkline"><input type="checkbox" checked={off} onChange={(e) => { setOff(e.target.checked); setPage(0); }} />사용 안 함 고객사도 보기</label></div>
      <div className="field"><span className="field__label">확인 상태</span><label className="checkline"><input type="checkbox" data-temp-only checked={temp} onChange={(e) => { setTemp(e.target.checked); setPage(0); }} />임시값 있는 고객사만 ({base.filter((r) => r.temp > 0).length}곳)</label></div>
      <div className="field"><span className="field__label">계약 담당자</span><label className="checkline"><input type="checkbox" data-no-deal checked={noDeal} onChange={(e) => { setNoDeal(e.target.checked); setPage(0); }} />계약 담당자 없는 고객사만 ({base.filter((r) => !r.c.dealName).length}곳)</label></div>
    </>
  );
  const search = <Field label="검색"><input className="input" value={q} aria-label="고객사 검색" placeholder="고객사 · 코드 · 계약 담당자 · 초성(ㅎㅂ)" onChange={(e) => { setQ(e.target.value); setPage(0); }} /></Field>;
  const resetBtn = <button type="button" className="btn" data-reset disabled={!used && !q && !card} onClick={reset}>초기화</button>;
  const pager = all.length > PAGE && (
    <div className="pager" role="group" aria-label="쪽 넘기기">
      <span className="hint">{at * PAGE + 1}-{Math.min(all.length, (at + 1) * PAGE)} / {all.length}곳 · 한 페이지 {PAGE}곳</span>
      <span className="row">
        <button type="button" className="btn btn--sm" disabled={at === 0} onClick={() => setPage(at - 1)}>이전</button>
        {Array.from({ length: pages }, (_, i) => i).filter((i) => Math.abs(i - at) <= 2).map((i) => <button key={i} type="button" className={'btn btn--sm pager__num' + (i === at ? ' is-on' : '')} aria-current={i === at ? 'page' : undefined} aria-label={`${i + 1}쪽`} onClick={() => setPage(i)}>{i + 1}</button>)}
        <button type="button" className="btn btn--sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>다음</button>
      </span>
    </div>
  );
  return (
    <>
      <PageHead title="고객사 관리" lead={`고객사별 유지보수 계약 · 사업장 · 설치장비를 관리합니다. 계약 상태는 기준일 ${asOf} 기준입니다.`}
        right={admin && <span className="row">
          <button type="button" className="btn" onClick={() => setBulk(true)}><Table size={16} strokeWidth={1.7} aria-hidden="true" />엑셀로 일괄 등록</button>
          {m.customers.length > 1 && <button type="button" className="btn" data-merge onClick={() => setMerge(true)}>병합</button>}
          <button type="button" className="btn btn--pri" onClick={() => setAdd(true)}><SquarePlus size={16} strokeWidth={1.7} aria-hidden="true" />고객사 추가</button>
        </span>} />
      {missing && <Notice tone="warn">찾는 고객사가 없습니다. 병합되었거나 삭제되었을 수 있습니다.</Notice>}
      {reqs.length > 0 && (
        <section className="card" data-card="cust-requests">
          <div className="card__head"><h3>신규 고객사 등록 요청 <span className="count">{reqs.length}</span></h3><span className="hint">신규 접수에서 목록에 없는 고객사를 요청했습니다.{admin ? ' 등록하거나, 이미 있는 고객사면 처리 완료로 닫습니다.' : ' 관리자가 처리합니다.'}</span></div>
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th className="l">요청한 이름</th><th className="l">요청내용 메모</th><th className="l">요청일 · 요청자</th><th className="l">처리</th></tr></thead>
              <tbody>
                {reqs.map((r) => (
                  <tr key={r.id} data-cust-req={r.name}>
                    <td className="l"><strong>{r.name}</strong>{similarCustomers(r.name, m.customers).length > 0 && <span className="hint"> · 비슷한 고객사: {similarCustomers(r.name, m.customers).map((x) => x.name).join(', ')}</span>}</td>
                    <td className="l wrapcell">{r.memo || '-'}</td>
                    <td className="l nowrap">{r.at} · {r.by || '-'}</td>
                    <td className="l">{admin ? <span className="row"><button type="button" className="btn btn--sm btn--pri" onClick={() => setReqAdd({ id: r.id, name: r.name })}>등록</button><ConfirmButton className="btn btn--sm" label="처리 완료" confirm="다시 누르면 닫습니다" onConfirm={() => doneReq(r.id, '처리 완료')} /></span> : <Badge tone="warn">대기</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <div className="stats stats--6" data-card="cust-stats">
        {cardBtn('', '전체')}
        {cardBtn('active', '유지보수 중')}
        {cardBtn('soon', '만료 임박', 'warn', `종료 ${data.settings.expireSoon}일 이내`)}
        {cardBtn('planned', '시작 예정')}
        {cardBtn('expired', '만료', 'bad')}
        {cardBtn('none', '계약 없음', undefined, warrantyN ? `하자보수만 ${warrantyN}곳 포함` : undefined)}
      </div>
      <section className="card filters" data-card="cust-filter">
        {narrow ? (
          <>
            {search}
            <details className="refine">
              <summary>필터 · 정렬 {used > 0 && <span className="hint">{used}개 적용</span>}</summary>
              <div className="refine__body">
                <div className="form form--3">
                  <Field label="정렬"><select className="input" value={sortId(sort)} aria-label="정렬" onChange={(e) => { setSort(sortOf(e.target.value)); setPage(0); }}>{SORTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}{!SORTS.some((x) => x.id === sortId(sort)) && <option value={sortId(sort)}>사용자 지정</option>}</select></Field>
                  {picks}
                </div>
                <div className="row">{resetBtn}</div>
              </div>
            </details>
          </>
        ) : (
          <div className="form form--3">
            {search}{picks}
            <div className="field"><span className="field__label">&nbsp;</span><span>{resetBtn}</span></div>
          </div>
        )}
      </section>
      {narrow ? (
        <div className="stack" data-card="customers">
          {shown.map(({ c, s, soonScope, eqs, open, paid, temp: n }) => (
            <article key={c.id} className="card custcard" data-cust={c.code}>
              <div className="custcard__top"><div>{names(c, s, n)}</div><div className="custcard__state">{state(s)}</div></div>
              <dl className="custcard__kv">
                <dt>기간</dt><dd>{period(s)}</dd>
                <dt>범위</dt><dd className="row">{scopes(s, soonScope)}</dd>
                <dt>영업담당</dt><dd>{c.sales || '—'}</dd>
                <dt>설치장비</dt><dd>{stockCell(eqs)}</dd>
                <dt>진행 중 요청</dt><dd>{openBtn(c, open)}</dd>
                <dt>연간 유상 전환</dt><dd data-paid-year>{paidBtn(c, paid)}</dd>
              </dl>
            </article>
          ))}
          {shown.length === 0 && <section className="card"><p className="hint">{none}</p></section>}
          {pager}
        </div>
      ) : (
        <section className="card" data-card="customers">
          <div className="tablewrap">
            <table className="tbl tbl--equip">
              <thead><tr><th className="l">코드</th>{th('name', '고객사명', 'l')}<th className="l">계약 상태</th>{th('end', '유지보수 기간', 'l', '종료일')}<th className="l">범위</th><th className="l">영업담당</th><th className="l">설치장비</th>{th('open', '진행 중 요청')}<th title={`${asOf.slice(0, 4)}년 접수 가운데 유상 판정 건`}>연간 유상 전환</th></tr></thead>
              <tbody>
                {shown.map(({ c, s, soonScope, eqs, open, paid, temp: n }) => (
                  <tr key={c.id} data-cust={c.code}>
                    <td className="l nowrap">{c.code}</td>
                    <td className="l">{names(c, s, n)}</td>
                    <td className="l">{state(s)}</td>
                    <td className="l">{period(s)}</td>
                    <td className="l"><span className="row">{scopes(s, soonScope)}</span></td>
                    <td className="l nowrap">{c.sales || '—'}</td>
                    <td className="l" data-cust-stock>{stockCell(eqs)}</td>
                    <td>{openBtn(c, open)}</td>
                    <td data-paid-year>{paidBtn(c, paid)}</td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={9} className="l hint">{none}</td></tr>}
              </tbody>
            </table>
          </div>
          {pager}
        </section>
      )}
      {reqAdd && <CustomerModal data={data} initName={reqAdd.name} onClose={() => setReqAdd(null)} apply={(d, newId) => { setData({ ...d, master: { ...d.master, custReqs: (d.master.custReqs ?? []).map((r) => (r.id === reqAdd.id ? { ...r, done: `${today()} 등록` } : r)) } }); if (newId) location.hash = `/customers/${newId}`; }} />}
      {add && <CustomerModal data={data} onClose={() => setAdd(false)} apply={(d, newId) => { setData(d); if (newId) location.hash = `/customers/${newId}`; }} />}
      {merge && <MergeModal data={data} onClose={() => setMerge(false)} apply={(d) => setData(d)} />}
      <Modal open={bulk} wide onClose={() => setBulk(false)} title="엑셀로 일괄 등록" lead="양식을 받아 작성한 뒤 올리면, 확인 화면을 거쳐 한 번에 등록합니다.">
        <BulkUpload data={data} setData={setData} allFirst />
      </Modal>
    </>
  );
}

/** 범위 배지 — 지금 유효한 범위, 뒤에 시작 예정 계약의 범위(흐리게) */
const ScopeBadges = ({ now, next }: { now: ('hw' | 'sw')[]; next: ('hw' | 'sw')[] }) => <>{now.map((k) => <Badge key={k} tone="blue">{SCOPE_LABEL[k]}</Badge>)}{next.map((k) => <span key={k} data-planned-scope={k} title="시작 예정 계약의 범위"><Badge>{SCOPE_LABEL[k]}<span className="sr-only"> 시작 예정</span></Badge></span>)}</>;

type DTab = 'info' | 'contracts' | 'equips' | 'history';

function CustomerDetail({ data, setData, asOf, c }: { data: Data; setData: (d: Data | ((p: Data) => Data)) => void; asOf: string; c: Customer }) {
  const admin = useMe().role === 'admin';
  const m = withContractDefaults(data.master);
  const [tab, setTab] = useState<DTab>('info');
  const [edit, setEdit] = useState(false);
  const [sites, setSitesOpen] = useState(false);
  const [ct, setCt] = useState<{ id?: string; from?: string } | null>(null);
  const [eq, setEq] = useState<EquipEdit | null>(null);
  const [ver, setVer] = useState<string | null>(null);
  const [open, setOpen] = useState<string[]>([]);   // 설치 위치를 펼친 장비
  const [note, setNote] = useState('');
  const s = custState(data, c.id, asOf);
  const planned = plannedOf(data, c.id, asOf, s);
  const list = contractsOf(data, c.id);
  const equips = m.equips.filter((e) => e.customer === c.name);
  const hist = historyOf(data, c.name);
  const usedN = (id: string) => { const e = m.equips.find((x) => x.id === id)!; return data.tickets.filter((t) => t.customer === e.customer && splitEquip(t[e.kind]).includes(e.name)).length; };
  const isCur = (x: Contract) => s.current?.id === x.id && s.active.some((a) => a.id === x.id);   // 시작 예정 계약은 현재 유효 계약이 아니다
  const own = splitContracts(list.filter((x) => !x.auto), asOf);
  const auto = splitContracts(list.filter((x) => x.auto), asOf);
  const cards = (l: Contract[]) => l.map((x) => <ContractCard key={x.id} m={m} x={x} asOf={asOf} current={isCur(x)} admin={admin} onEdit={() => setCt({ id: x.id })} onRenew={() => setCt({ from: x.id })} />);
  const autos = (l: Contract[]) => (
    <section className="ccard" data-contract={AUTO_NO}>
      <div className="ccard__head"><h4>{AUTO_NO} {l.length}건</h4><span className="hint">설치일 + 무상보증 개월</span></div>
      <ul className="ccard__autos">{l.map((x) => <li key={x.id}><Badge tone={CONTRACT_STATE(x, asOf).tone}>{CONTRACT_STATE(x, asOf).label}</Badge><span>{m.equips.find((e) => e.id === x.equips[0])?.name}</span><span className="hint">{x.start} ~ {x.end}</span></li>)}</ul>
    </section>
  );
  const recent = recentTickets(data, c.name);
  const sum = custSummary(data, c.name);
  const temps = tempsOf(data, c.id);
  return (
    <>
      <a className="more-link no-print" href="#/customers"><ArrowLeft size={14} strokeWidth={1.7} aria-hidden="true" /> 고객사 목록</a>
      <section className="card custhead" data-card="cust-head">
        <div className="custhead__main">
          <h2 className="custhead__name">{c.name}{c.active === false && <> <Badge>사용 안 함</Badge></>}</h2>
          <span className="row">
            <span className="hint">{c.code}</span>
            <Badge tone={CSTATUS_TONE[s.status]}>{CSTATUS_LABEL[s.status]}</Badge>
            <ScopeBadges now={s.scope} next={plannedScope(planned, s)} />
            {temps.n > 0 && <Badge tone="warn">임시 {temps.n}건</Badge>}
            {s.dday != null && <strong className={s.status === "soon" ? "due--soon" : ""} data-dday>{ddayText(s.dday)}</strong>}
            {s.current && <span className="hint">{s.current.no} · {s.status === 'planned' ? `${s.current.start} 시작` : `${s.end} 종료`}{s.renewed ? ' (갱신 계약 포함)' : ''}</span>}
          </span>
        </div>
        <span className="row">
          {admin && <button type="button" className="btn" onClick={() => setEdit(true)}>편집</button>}
          <button type="button" className="btn btn--pri" data-new-intake onClick={() => openIntake(c.name, asOf)}><SquarePlus size={16} strokeWidth={1.7} aria-hidden="true" />신규 접수</button>
        </span>
      </section>
      {note && <Notice tone="warn">{note}</Notice>}
      {admin && staleMemo(data, c.id) && <MemoAsk c={c} setData={setData} />}
      <Tabs label="고객사 상세" value={tab} onChange={setTab} tabs={[
        { id: 'info', label: '기본 정보' },
        { id: 'contracts', label: '유지보수 계약', sub: String(list.length) },
        { id: 'equips', label: '설치장비', sub: String(equips.length) },
        { id: 'history', label: '요청 이력', sub: String(data.tickets.filter((t) => t.customer === c.name).length) },
      ]} />

      {tab === 'info' && (
        <div className="grid grid--2">
          <section className="card" data-card="cust-info">
            <div className="card__head"><h3>기본 정보</h3>{admin && <button type="button" className="btn btn--sm" onClick={() => setEdit(true)}>편집</button>}</div>
            <dl className="kv">
              <dt>고객사 코드</dt><dd>{c.code}</dd>
              <dt>다른 이름</dt><dd>{c.aliases.join(', ') || '—'}</dd>
              <dt>사업자번호</dt><dd>{c.bizNo || '—'}</dd>
              <dt>영업담당</dt><dd>{c.sales || '—'}</dd>
              <dt>계약 담당자</dt><dd><DealContact c={c} /></dd>
              <dt>실무 창구</dt><dd>{[c.contactDept, c.contactTitle].filter(Boolean).join(' · ') || '—'}</dd>
              <dt>메모</dt><dd>{c.memo || '—'}</dd>
              <dt>사용여부</dt><dd>{c.active === false ? '사용 안 함' : '사용'}</dd>
            </dl>
            <p className="hint">이름 · 연락처는 계약 담당자만 적습니다. 실무 창구는 부서 · 직함만 적습니다.</p>
          </section>
          <section className="card" data-card="cust-sites">
            <div className="card__head"><h3>사업장 <span className="count">{c.sites?.length ?? 0}</span></h3>{admin && <button type="button" className="btn btn--sm" onClick={() => setSitesOpen(true)}>사업장 편집</button>}</div>
            {c.sites?.length ? (
              <table className="tbl"><thead><tr><th className="l">사업장</th><th className="l">주소</th><th>설치장비</th></tr></thead>
                <tbody>{c.sites.map((x) => <tr key={x.id}><td className="l">{x.name}</td><td className="l">{x.address || '—'}</td><td>{equips.filter((e) => e.site === x.id || e.places?.some((p) => p.site === x.id)).length}</td></tr>)}</tbody></table>
            ) : <p className="hint">등록된 사업장이 없습니다. 사업장이 여러 곳이면 등록해 두고 설치장비에 지정합니다.</p>}
          </section>
        </div>
      )}

      {tab === 'contracts' && (
        <section className="card" data-card="cust-contracts">
          <div className="card__head"><h3>유지보수 계약</h3>{admin && <button type="button" className="btn btn--pri" onClick={() => setCt({})}><SquarePlus size={16} strokeWidth={1.7} aria-hidden="true" />계약 추가</button>}</div>
          <p className="dealline" data-deal-line><strong>계약 담당자</strong>{hasDeal(c) ? <DealContact c={c} /> : <span className="hint">등록된 계약 담당자가 없습니다.{admin ? ' ‘편집’에서 추가합니다.' : ''}</span>}</p>
          {cards(own.now)}
          {auto.now.length > 0 && autos(auto.now)}
          {!own.now.length && !auto.now.length && <p className="hint">{list.length ? '진행 중이거나 예정된 계약이 없습니다.' : '등록된 계약이 없습니다.'}</p>}
          {own.past.length + auto.past.length > 0 && (
            <details className="more" data-past-contracts>
              <summary>지난 계약 {own.past.length + auto.past.length}건</summary>
              <div className="more__body">{cards(own.past)}{auto.past.length > 0 && autos(auto.past)}</div>
            </details>
          )}
          <p className="infoline">{AUTO_NO}은 설치일과 품목의 무상보증 개월로 계산합니다. 종료일은 시작일부터 보증 개월이 지난 날의 전날입니다. 기간은 시작일 · 종료일을 모두 포함합니다.</p>
        </section>
      )}

      {tab === 'equips' && (
        <section className="card" data-card="cust-equips">
          <div className="card__head"><h3>설치장비</h3>{admin && <button type="button" className="btn btn--pri" onClick={() => setEq({ mode: 'add' })}><SquarePlus size={16} strokeWidth={1.7} aria-hidden="true" />장비 추가</button>}</div>
          {sum.length > 0 && <p className="eqsum" data-equip-summary>{sum.join(' · ')}</p>}
          <div className="tablewrap">
            <table className="tbl tbl--equip">
              <thead><tr><th className="l">종류</th><th className="l">장비 이름 · 품목</th><th className="l">사업장 · 위치</th><th className="l">계약</th><th>요청</th><th /></tr></thead>
              <tbody>
                {equips.map((e) => {
                  const it = m.items.find((x) => x.code === e.item);
                  const cov = coverOf(data, c.id, e, asOf);
                  const soon = cov ? undefined : planned.find((x) => covers(x, e));
                  const n = usedN(e.id);
                  const on = open.includes(e.id);
                  const more = e.kind === 'hw' || !!e.places?.length || !!e.qtyLogs?.length;
                  return (
                    <Fragment key={e.id}>
                    <tr data-equip={e.name}>
                      <td className="l"><span className="kindtag">{KIND_TXT[e.kind]}</span></td>
                      <td className="l"><span className="eq__name">{e.name}{e.active === false && <> <Badge>사용 안 함</Badge></>}{isTemp(e) && <> <Badge tone="warn">임시</Badge></>}</span><span className="eq__sub">{[it ? `${it.code} ${itemInchLabel(it)}` : '품목 미연결', e.kind === 'sw' && e.version ? `설치 버전 ${e.version}` : '', eqQtyText(e), e.installed ? `설치 ${e.installed}` : ''].filter(Boolean).join(' · ')}</span></td>
                      <td className="l">{(e.places?.length ?? 0) > 1 ? `설치 위치 ${e.places!.length}곳` : placesOf(e).map((p) => [siteName(c, p.site), p.usage, p.location, p.detail].filter(Boolean).join(' · '))[0] || '—'}
                        {more && <button type="button" className="linkbtn eqtoggle" aria-expanded={on} aria-label={`${e.name} 설치 위치별 수량 ${on ? '접기' : '펼치기'}`} onClick={() => setOpen(on ? open.filter((x) => x !== e.id) : [...open, e.id])}>{on ? '접기' : '위치별 수량'}</button>}</td>
                      <td className="l">{cov ? <><Badge tone="ok">계약 포함</Badge><span className="eq__sub">{cov.no}</span></> : soon ? <><Badge>시작 예정</Badge><span className="eq__sub">{soon.no}</span></> : s.active.length ? <Badge tone="warn">범위 외</Badge> : <Badge>계약 없음</Badge>}</td>
                      <td className="eq__used">{n ? `${n}건` : '—'}</td>
                      <td>{admin && <span className="row row--end">
                        {e.kind === 'sw' && !(hasVer(it) && e.active === false) && <button type="button" className="btn btn--sm" data-change-version={e.name} onClick={() => setVer(e.id)}>{!hasVer(it) ? '설치 버전 변경' : isTemp(e) ? '버전 확인' : '버전 올리기'}</button>}
                        <button type="button" className="btn btn--ghost btn--sm" aria-label={`${e.name} 편집`} onClick={() => setEq({ mode: 'edit', id: e.id })}>편집</button>
                      </span>}</td>
                    </tr>
                    {on && more && <tr className="eqopen" data-equip-open={e.name}><td className="l" colSpan={6}><PlaceDetail c={c} e={e} inch={it?.inch} /></td></tr>}
                    </Fragment>
                  );
                })}
                {equips.length === 0 && <tr><td colSpan={6} className="l hint">등록된 설치장비가 없습니다.{admin ? ' ‘장비 추가’에서 품목을 검색해 등록합니다.' : ''}</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="infoline">계약 포함은 기준일에 유효한 계약의 범위(H/W · S/W)와 대상 장비로 판단합니다. 장비 이름은 요청과 AS대장의 H/W · S/W 항목에 적히는 이름이라, S/W 버전이 오르면 이름을 고치지 않고 ‘버전 올리기’(버전마다 품목이 있는 S/W) 또는 ‘설치 버전 변경’을 씁니다.</p>
        </section>
      )}

      {tab === 'history' && (
        <>
        <section className="card" data-card="cust-recent">
          <div className="card__head"><h3>최근 요청 <span className="count">{recent.length}</span></h3><button type="button" className="btn btn--ghost btn--sm" onClick={() => openRequests(c.name, '')}>요청 관리에서 전체 보기</button></div>
          {recent.length ? (
            <ul className="recent">{recent.map((t) => (
              <li key={t.id}><button type="button" className="recent__item" data-recent={t.no} onClick={() => openTicket(t.id)}>
                <span className="hint">{t.date}</span><span className="recent__text">{t.content}</span><StatusBadge s={t.status} /><VerdictBadge v={t.judge?.v} />
              </button></li>
            ))}</ul>
          ) : <p className="hint">접수한 요청이 없습니다.</p>}
        </section>
        <div className="grid grid--2">
          <section className="card" data-card="cust-years">
            <div className="card__head"><h3>연간 요청 건수</h3>{hist.open > 0 && <button type="button" className="btn btn--sm" onClick={() => openRequests(c.name)}>진행 중 {hist.open}건 보기</button>}</div>
            {hist.years.length ? <table className="tbl"><thead><tr><th className="l">연도</th><th>접수</th></tr></thead><tbody>{hist.years.map((y) => <tr key={y.year}><td className="l">{y.year}년</td><td>{y.n}건</td></tr>)}</tbody></table> : <p className="hint">접수한 요청이 없습니다.</p>}
          </section>
          <section className="card" data-card="cust-top">
            <div className="card__head"><h3>많이 발생한 장비 Top 3</h3></div>
            {hist.top.length ? <table className="tbl"><thead><tr><th>순위</th><th className="l">장비</th><th>요청</th></tr></thead><tbody>{hist.top.map((x, i) => <tr key={x.name}><td>{i + 1}</td><td className="l">{x.name}</td><td>{x.n}건</td></tr>)}</tbody></table> : <p className="hint">장비가 입력된 요청이 없습니다.</p>}
          </section>
        </div>
        </>
      )}

      {edit && <CustomerModal data={data} cur={c} onClose={() => setEdit(false)} apply={(d) => setData(d)} />}
      {sites && <SiteModal data={data} c={c} onClose={() => setSitesOpen(false)} apply={setData} />}
      {ct && <ContractModal data={data} c={c} id={ct.id} from={ct.from} asOf={asOf} onClose={() => setCt(null)} apply={setData} />}
      {eq && <EquipModal key={eq.mode === 'edit' ? eq.id : 'add'} data={data} edit={eq} defCustomer={c.name} onClose={() => setEq(null)} apply={(d, warn) => { setData(withCodes(d)); setNote(warn); }} />}
      {ver && (hasVer(m.items.find((x) => x.code === m.equips.find((e) => e.id === ver)?.item))
        ? <SwVersion data={data} id={ver} onClose={() => setVer(null)} apply={setData} />
        : <VersionModal data={data} id={ver} onClose={() => setVer(null)} apply={setData} />)}
    </>
  );
}

const CONTRACT_STATE = (x: Contract, asOf: string): { label: string; tone: 'ok' | 'mute' | 'blue' } => (inPeriod(x, asOf) ? { label: '유효', tone: 'ok' } : x.end < asOf ? { label: '만료', tone: 'mute' } : { label: '예정', tone: 'blue' });

/** 계약 한 건 — 머리(계약명 · 번호 · 상태 · 구분 · 기간), S/W · H/W 점검, 비용, 접어 둔 과업 · 비고 */
function ContractCard({ m, x, asOf, current, admin, onEdit, onRenew }: { m: ReturnType<typeof withContractDefaults>; x: Contract; asOf: string; current: boolean; admin: boolean; onEdit: () => void; onRenew: () => void }) {
  const st = CONTRACT_STATE(x, asOf);
  const v = new Map(contractDetails(m, x));
  const next = linkedFrom(m, x.id);
  const side = (k: 'sw' | 'hw') => {
    const on = x.scope.includes(k);
    const targets = x.equips.map((id) => m.equips.find((e) => e.id === id)).filter((e) => e?.kind === k).map((e) => e!.name);
    return (
      <div className="ccard__side" data-side={k}>
        <strong>{SCOPE_LABEL[k]}</strong>
        {on ? (
          <dl className="kv">
            <dt>점검 주기</dt><dd>{(k === 'sw' ? x.swCycle : x.hwCycle) || '—'}</dd>
            <dt>점검 방식</dt><dd>{(k === 'sw' ? x.swWay : x.hwWay) || '—'}</dd>
            <dt>대상 장비</dt><dd>{x.equips.length ? targets.join(', ') || '—' : '전체'}</dd>
          </dl>
        ) : <span className="hint">계약 범위에 없습니다</span>}
      </div>
    );
  };
  const rows = (keys: [string, string | undefined][]) => <dl className="kv">{keys.map(([k, t]) => <Fragment key={k}><dt>{k}</dt><dd>{t || '—'}</dd></Fragment>)}</dl>;
  const fold = ([['과업 범위', x.tasks], ['청구 방식', x.billing], ['계약 상대', x.party], ['비고', x.note], ['첨부 파일명', x.file]] as [string, string | undefined][]).filter(([, t]) => t);
  const lost = x.equips.filter((id) => !m.equips.some((e) => e.id === id)).length;
  return (
    <article className={'ccard' + (current ? ' is-current' : '')} data-contract={x.no}>
      <div className="ccard__head">
        <div className="ccard__title">
          <h4>{x.title || x.type}</h4>
          <span className="row"><span className="hint">{x.no}</span><Badge tone={st.tone}>{st.label}</Badge>{isTemp(x) && <Badge tone="warn">임시</Badge>}{x.deal && <Badge tone="blue">{x.deal}</Badge>}{current && <span className="hint">현재 유효 계약</span>}</span>
          <span>{x.start} ~ {x.end}</span>
        </div>
        {admin && <span className="row"><button type="button" className="btn btn--sm" aria-label={`${x.no} 갱신 계약 추가`} onClick={onRenew}>갱신 계약 추가</button><button type="button" className="btn btn--ghost btn--sm" aria-label={`${x.no} 편집`} onClick={onEdit}>편집</button></span>}
      </div>
      <p className="hint">{[x.type, v.get('사업장') ? `사업장 ${v.get('사업장')}` : '', x.consumables ? '소모품 포함' : '', x.autoRenew ? '자동갱신' : '', v.get('이전 계약') ? `이전 계약 ${v.get('이전 계약')}` : '', next.length ? `갱신 계약 ${next.map((n) => n.no).join(', ')}` : '', lost ? `없는 장비 ${lost}개` : ''].filter(Boolean).join(' · ')}</p>
      <div className="ccard__sides">{side('sw')}{side('hw')}</div>
      {rows([['지원방식', [x.methods.join(' · '), x.visits].filter(Boolean).join(' / ')], ['부품비', x.parts], ['무상 지원 한도', x.freeLimit], ['장애 대응', x.response], ['별도 청구 항목', x.paidItems]])}
      {fold.length > 0 && <details className="refine"><summary>{fold.map(([k]) => k).join(' · ')}</summary><div className="refine__body">{rows(fold)}</div></details>}
    </article>
  );
}

/** 고객사 추가 · 편집 — 이름을 바꾸면 요청 기록도 함께 바뀐다(rename 그대로). 같은 이름은 막고, 비슷한 이름은 알린다 */
function CustomerModal({ data, cur, initName, onClose, apply }: { data: Data; cur?: Customer; initName?: string; onClose: () => void; apply: (d: Data, newId?: string) => void }) {
  const m = withContractDefaults(data.master);
  const init = { name: cur?.name ?? initName ?? '', aliases: cur?.aliases.join(', ') ?? '', bizNo: cur?.bizNo ?? '', sales: cur?.sales ?? '', contactDept: cur?.contactDept ?? '', contactTitle: cur?.contactTitle ?? '', ...dealOf(cur ?? {}), memo: cur?.memo ?? '', active: cur?.active !== false };
  const [f, setF] = useState(init);
  const [err, setErr] = useState('');
  const name = f.name.trim();
  const others = m.customers.filter((x) => x.id !== cur?.id);
  const dup = name ? resolve(name, others) : null;
  const similar = name && !dup ? [...similarCustomers(name, m.customers, cur?.id), ...toList(f.aliases).flatMap((a) => similarCustomers(a, m.customers, cur?.id))].filter((x, i, a) => a.indexOf(x) === i) : [];
  const use = cur ? customerUse(data, cur) : null;
  const inUse = !!use && (use.tickets + use.equips + use.contracts > 0);
  const phone = phoneOf(f.dealPhone), email = emailOf(f.dealEmail);
  const bad = phone === null || email === null;
  const extra = (x: Customer): Customer => {
    const o: Customer = withDeal({ ...x, aliases: toList(f.aliases), active: f.active }, { ...dealOf(f), dealPhone: phone ?? '', dealEmail: email ?? '' });
    for (const k of ['bizNo', 'sales', 'contactDept', 'contactTitle', 'memo'] as const) { const v = f[k].trim(); if (v) o[k] = v; else delete o[k]; }
    return o;
  };
  const save = () => {
    if (!name || dup || bad) return;
    if (!cur) { const id = uid(); apply(withCodes({ ...data, master: { ...m, customers: [...m.customers, extra({ id, name, aliases: [] })] } }), id); onClose(); return; }
    const r = rename(data, 'customer', cur.id, name);
    if (!r.ok) { setErr(r.why); return; }
    apply({ ...r.data, master: { ...r.data.master, customers: r.data.master.customers.map((x) => (x.id === cur.id ? extra(x) : x)) } });
    onClose();
  };
  const remove = () => { if (!cur || inUse) return; apply({ ...data, master: { ...m, customers: m.customers.filter((x) => x.id !== cur.id) } }); location.hash = '/customers'; onClose(); };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} dirty={JSON.stringify(f) !== JSON.stringify(init)} title={cur ? '고객사 편집' : '고객사 추가'}
      lead={cur ? `${cur.code ?? ''} · 요청 ${use!.tickets}건 · 설치장비 ${use!.equips}개 · 계약 ${use!.contracts}건${use!.tickets ? ' — 이름을 바꾸면 그 요청의 기록도 함께 바뀝니다.' : ''}` : '고객사 코드는 저장할 때 자동으로 붙습니다.'}
      footer={<>
        {cur ? (inUse ? <span className="hint">사용 중이라 삭제할 수 없습니다. 사용 안 함으로 숨깁니다</span> : <ConfirmButton className="btn btn--ghost btn--del" label="삭제" confirm="다시 누르면 삭제" onConfirm={remove} />) : <span />}
        <span className="row"><button type="button" className="btn" onClick={onClose}>취소</button><button type="button" className="btn btn--pri" disabled={!name || !!dup || bad} onClick={save}>{cur ? '저장' : '추가'}</button></span>
      </>}>
      <section className="msec">
      <div className="form form--2">
        <Field label="고객사명 *"><input className="input" value={f.name} aria-label="고객사명" aria-invalid={!!dup} onChange={set('name')} /></Field>
        <Field label="다른 이름" hint="쉼표로 구분합니다"><input className="input" value={f.aliases} aria-label="다른 이름" onChange={set('aliases')} /></Field>
        <Field label="사업자번호"><input className="input" value={f.bizNo} aria-label="사업자번호" placeholder="000-00-00000" onChange={set('bizNo')} /></Field>
        <Field label="영업담당"><Sel label="영업담당" value={f.sales} options={m.people.filter((p) => p.active !== false).map((p) => p.name)} onChange={(v) => setF({ ...f, sales: v })} /></Field>
        <Field label="실무 창구 부서" hint="일괄 등록 양식의 ‘고객 창구’입니다"><input className="input" value={f.contactDept} aria-label="실무 창구 부서" onChange={set('contactDept')} /></Field>
        <Field label="실무 창구 직함"><input className="input" value={f.contactTitle} aria-label="실무 창구 직함" onChange={set('contactTitle')} /></Field>
        {cur && <div className="field"><span className="field__label">사용여부</span><Toggle checked={f.active} label={f.active ? '사용' : '사용 안 함 — 접수 목록에서 숨깁니다'} onChange={(v) => setF({ ...f, active: v })} /></div>}
      </div>
      <Field label="메모"><input className="input" value={f.memo} aria-label="메모" onChange={set('memo')} /></Field>
      </section>
      <section className="msec" data-msec="deal">
        <div className="dealhead"><h4>계약 담당자</h4><button type="button" className="btn btn--ghost btn--sm" data-deal-clear disabled={!hasDeal(f)} onClick={() => setF({ ...f, ...dealOf({}) })}>담당자 정보 지우기</button></div>
        <div className="form form--2">
          <Field label="이름"><input className="input" value={f.dealName} aria-label="계약 담당자 이름" onChange={set('dealName')} /></Field>
          <Field label="부서"><input className="input" value={f.dealDept} aria-label="계약 담당자 부서" onChange={set('dealDept')} /></Field>
          <Field label="직함"><input className="input" value={f.dealTitle} aria-label="계약 담당자 직함" onChange={set('dealTitle')} /></Field>
          <div className="field"><Field label="전화"><input className="input" type="tel" value={f.dealPhone} aria-label="계약 담당자 전화" placeholder="010-0000-0000" aria-invalid={phone === null} onChange={set('dealPhone')} /></Field>{phone === null && <span className="field__hint is-bad" role="status">{PHONE_WHY}</span>}</div>
          <div className="field"><Field label="이메일"><input className="input" type="email" value={f.dealEmail} aria-label="계약 담당자 이메일" placeholder="name@example.com" aria-invalid={email === null} onChange={set('dealEmail')} /></Field>{email === null && <span className="field__hint is-bad" role="status">{EMAIL_WHY}</span>}</div>
        </div>
        <p className="hint">이름 · 연락처는 계약 담당자만 적습니다. 실무 창구는 부서 · 직함만 적습니다. 담당자가 바뀌면 이전 담당자의 정보를 지우고 입력합니다.</p>
      </section>
      {similar.length > 0 && <Notice tone="warn">이미 등록된 고객사일 수 있습니다: {similar.map((x) => `${x.name}${x.code ? ` (${x.code})` : ''}`).join(', ')}. 같은 곳이면 새로 만들지 말고 그 고객사의 다른 이름으로 추가합니다.</Notice>}
      {(dup || err) && <p className="vcheck is-bad" role="status"><CircleAlert size={16} strokeWidth={1.7} aria-hidden="true" />{err || `‘${dup}’은(는) 이미 있는 고객사(또는 그 다른 이름)입니다.`}</p>}
    </Modal>
  );
}

/** 사업장 편집 — 줄을 더하고 빼서 한 번에 저장한다. 설치장비가 있는 사업장은 뺄 수 없다 */
function SiteModal({ data, c, onClose, apply }: { data: Data; c: Customer; onClose: () => void; apply: (d: Data) => void }) {
  const init = c.sites ?? [];
  const [list, setList] = useState<Site[]>(init);
  const [err, setErr] = useState('');
  const save = () => { const r = setSites(data, c.id, list); if (!r.ok) { setErr(r.why); return; } apply(r.data); onClose(); };
  const put = (i: number, p: Partial<Site>) => { setList(list.map((x, k) => (k === i ? { ...x, ...p } : x))); setErr(''); };
  return (
    <Modal open onClose={onClose} dirty={JSON.stringify(list) !== JSON.stringify(init)} title="사업장 편집" lead={`${c.name}의 사업장입니다. 설치장비에 사업장을 지정할 수 있습니다.`}
      footer={<><span /><span className="row"><button type="button" className="btn" onClick={onClose}>취소</button><button type="button" className="btn btn--pri" onClick={save}>저장</button></span></>}>
      <div className="stack stack--tight" data-sites>
        {list.map((x, i) => (
          <div key={x.id} className="form form--3">
            <Field label="사업장 *"><input className="input" value={x.name} aria-label={`사업장 ${i + 1} 이름`} onChange={(e) => put(i, { name: e.target.value })} /></Field>
            <Field label="주소"><input className="input" value={x.address} aria-label={`사업장 ${i + 1} 주소`} onChange={(e) => put(i, { address: e.target.value })} /></Field>
            <div className="field"><span className="field__label">&nbsp;</span><button type="button" className="btn btn--ghost btn--sm" onClick={() => { setList(list.filter((_, k) => k !== i)); setErr(''); }}>빼기</button></div>
          </div>
        ))}
        <button type="button" className="btn btn--sm" onClick={() => setList([...list, { id: uid(), name: '', address: '' }])}>사업장 추가</button>
      </div>
      {err && <p className="vcheck is-bad" role="status"><CircleAlert size={16} strokeWidth={1.7} aria-hidden="true" />{err}</p>}
    </Modal>
  );
}

/** 계약 추가 · 편집 — 같은 고객사에서 기간이 겹치면 알린다(막지는 않는다) */
function ContractModal({ data, c, id, from, asOf, onClose, apply }: { data: Data; c: Customer; id?: string; from?: string; asOf: string; onClose: () => void; apply: (d: Data) => void }) {
  const m = withContractDefaults(data.master);
  const cur = id ? m.contracts.find((x) => x.id === id) : undefined;
  const old = from ? m.contracts.find((x) => x.id === from) : undefined;   // 갱신 계약 추가 — 이 계약의 조건을 복사한다
  const init: ContractDraft = cur ? draftOf(cur) : old ? renewalDraft(old) : blankContract(c.id, asOf, m.contractTypes[1] ?? m.contractTypes[0] ?? '');
  const [f, setF] = useState<ContractDraft>(init);
  const [err, setErr] = useState('');
  const eqs = m.equips.filter((e) => e.customer === c.name && f.scope.includes(e.kind));
  const over = f.start && f.end ? overlapping(m, f, cur?.id) : [];
  const noDel = cur ? removeProblem(data, cur.id) : '';
  const prevs = prevChoices(m, f, cur?.id);
  const gone = f.prev && !prevs.some((x) => x.id === f.prev) ? m.contracts.find((x) => x.id === f.prev) : undefined;   // 고를 수 없게 된 연결도 잃지 않고 보여 준다
  const sites = c.sites ?? [];
  const prevText = (x: Contract) => [x.no, x.title, `${x.start} ~ ${x.end}`].filter(Boolean).join(' · ');
  const text = (k: 'title' | 'party' | 'freeLimit' | 'response' | 'billing', label: string, placeholder = '') => (
    <Field label={label}><input className="input" value={f[k] ?? ''} aria-label={label} placeholder={placeholder} onChange={(e) => set({ [k]: e.target.value })} /></Field>
  );
  const long = (k: 'tasks' | 'paidItems' | 'note', label: string, placeholder = '') => (
    <Field label={label}><textarea className="input area" rows={2} value={f[k] ?? ''} aria-label={label} placeholder={placeholder} onChange={(e) => set({ [k]: e.target.value })} /></Field>
  );
  const set = (p: Partial<ContractDraft>) => { setF({ ...f, ...p }); setErr(''); };
  const tog = <T extends string>(list: T[], v: T, on: boolean) => (on ? [...list, v] : list.filter((x) => x !== v));
  const save = () => {
    const clean = { ...f, equips: f.equips.filter((x) => eqs.some((e) => e.id === x)) };
    const r = cur ? updateContract(data, cur.id, clean) : addContract(data, clean, uid());
    if (!r.ok) { setErr(r.why); return; }
    apply(r.data); onClose();
  };
  return (
    <Modal open wide onClose={onClose} dirty={JSON.stringify(f) !== JSON.stringify(init)} title={cur ? `계약 편집 · ${cur.no}` : old ? '갱신 계약 추가' : '계약 추가'} lead={old ? `${c.name} · ${old.no}의 조건을 복사했습니다. 기간과 계약명을 확인한 뒤 추가합니다.` : cur ? `${c.name} · 계약번호는 바꿀 수 없습니다.` : `${c.name} · 계약번호(MA-시작 연도-순번)는 저장할 때 붙습니다.`}
      footer={<>
        {noDel ? <span className="hint" data-no-delete>{noDel}</span>
          : cur ? <ConfirmButton className="btn btn--ghost btn--del" label="삭제" confirm="다시 누르면 삭제" onConfirm={() => { const r = removeContract(data, cur.id); if (!r.ok) { setErr(r.why); return; } apply(r.data); onClose(); }} /> : <span />}
        <span className="row"><button type="button" className="btn" onClick={onClose}>취소</button><button type="button" className="btn btn--pri" onClick={save}>{cur ? '저장' : '추가'}</button></span>
      </>}>
      <section className="msec" data-msec="base">
        <h4>기본</h4>
      <div className="form form--2">
        {text('title', '계약명', '예: 2026년 유지보수')}
        {text('party', '계약 상대', '고객사와 계약 당사자가 다를 때 회사명')}
      </div>
      <div className="form form--3">
        <Field label="유형 *"><Sel label="계약 유형" value={f.type} options={m.contractTypes} onChange={(v) => set({ type: v })} /></Field>
        <Field label="시작일 *"><input className="input" type="date" value={f.start} aria-label="시작일" onChange={(e) => set({ start: e.target.value })} /></Field>
        <Field label="종료일 *" hint="종료일 당일까지 포함합니다"><input className="input" type="date" value={f.end} aria-label="종료일" onChange={(e) => set({ end: e.target.value })} /></Field>
        <Field label="계약구분"><Sel label="계약구분" value={f.deal ?? ''} options={[...DEALS]} empty="선택 안 함" onChange={(v) => set({ deal: v as ContractDraft['deal'] })} /></Field>
        <Field label="이전 계약" hint={prevs.length ? '갱신 계약이면 앞 계약을 선택합니다' : '시작일보다 먼저 시작한 계약이 없습니다'}>
          <select className="input" value={f.prev ?? ''} aria-label="이전 계약" onChange={(e) => set({ prev: e.target.value })}>
            <option value="">선택 안 함</option>
            {f.prev && !prevs.some((x) => x.id === f.prev) && <option value={f.prev}>{gone ? prevText(gone) : '(없는 계약)'}</option>}
            {prevs.map((x) => <option key={x.id} value={x.id}>{prevText(x)}</option>)}
          </select>
        </Field>
        <Field label="사업장" hint={sites.length ? undefined : '기본 정보에서 사업장을 먼저 등록합니다'}>
          <select className="input" value={f.site ?? ''} aria-label="사업장" onChange={(e) => set({ site: e.target.value })}>
            <option value="">전체</option>
            {f.site && !sites.some((x) => x.id === f.site) && <option value={f.site}>(없는 사업장)</option>}
            {sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
      </div>
      <div className="form form--2">
        <div className="field"><span className="field__label">범위 *</span><span className="row">{(['hw', 'sw'] as const).map((k) => <label key={k} className="checkline"><input type="checkbox" checked={f.scope.includes(k)} onChange={(e) => set({ scope: tog(f.scope, k, e.target.checked) })} />{SCOPE_LABEL[k]}</label>)}</span></div>
        <div className="field"><span className="field__label">자동갱신</span>
          <label className="checkline"><input type="checkbox" checked={f.autoRenew} onChange={(e) => set({ autoRenew: e.target.checked })} />자동갱신 계약</label>
        </div>
      </div>
      <div className="field" data-contract-equips>
        <span className="field__label">대상 설치장비</span>
        <label className="checkline"><input type="checkbox" checked={!f.equips.length} onChange={(e) => set({ equips: e.target.checked ? [] : eqs.map((x) => x.id) })} />범위 안 장비 전체(기본)</label>
        {f.equips.length > 0 && <span className="row">{eqs.map((e) => <label key={e.id} className="checkline"><input type="checkbox" checked={f.equips.includes(e.id)} onChange={(ev) => set({ equips: tog(f.equips, e.id, ev.target.checked) })} />{e.name}</label>)}</span>}
        {!eqs.length && <span className="hint">범위에 맞는 설치장비가 없습니다.</span>}
      </div>
      <div className="field"><span className="field__label">확인 상태</span><label className="checkline"><input type="checkbox" data-temp checked={isTemp(f)} onChange={(e) => set({ check: e.target.checked ? 'temp' : 'done' })} />임시 — 확정 전 값입니다. 확정본 엑셀을 올리면 교체됩니다</label></div>
      <Field label="첨부 파일명" hint="파일은 올리지 않고 이름만 적어 둡니다"><input className="input" value={f.file} aria-label="첨부 파일명" onChange={(e) => set({ file: e.target.value })} /></Field>
      </section>
      <section className="msec" data-msec="check">
        <h4>점검 · 지원</h4>
      <div className="form form--2">
        {([['sw', 'swCycle', 'swWay'], ['hw', 'hwCycle', 'hwWay']] as const).filter(([k]) => f.scope.includes(k)).map(([k, a, b]) => (
          <Fragment key={k}>
            <Field label={`${SCOPE_LABEL[k]} 점검 주기`}><Sel label={`${SCOPE_LABEL[k]} 점검 주기`} value={f[a] ?? ''} options={[...CYCLES]} empty="선택 안 함" onChange={(v) => set({ [a]: v })} /></Field>
            <Field label={`${SCOPE_LABEL[k]} 점검 방식`}><Sel label={`${SCOPE_LABEL[k]} 점검 방식`} value={f[b] ?? ''} options={m.methods} empty="선택 안 함" onChange={(v) => set({ [b]: v })} /></Field>
          </Fragment>
        ))}
        <div className="field"><span className="field__label">지원방식</span><span className="row">{m.methods.map((x) => <label key={x} className="checkline"><input type="checkbox" checked={f.methods.includes(x)} onChange={(e) => set({ methods: tog(f.methods, x, e.target.checked) })} />{x}</label>)}</span></div>
        <Field label="포함 횟수 메모"><input className="input" value={f.visits} aria-label="포함 횟수 메모" placeholder="예: 분기 1회 정기 점검" onChange={(e) => set({ visits: e.target.value })} /></Field>
        {text('response', '장애 대응', '예: 접수 후 4시간 이내')}
      </div>
      </section>
      <section className="msec" data-msec="cost">
        <h4>비용</h4>
      <div className="form form--2">
        <Field label="부품비" hint="‘별도’면 H/W 요청을 접수할 때 안내합니다"><Sel label="부품비" value={f.parts ?? ''} options={[...PARTS]} empty="선택 안 함" onChange={(v) => set({ parts: v as ContractDraft['parts'] })} /></Field>
        {text('freeLimit', '무상 지원 한도', '예: 배터리 연 20개')}
        {text('billing', '청구 방식', '예: 분기 후불')}
        <div className="field"><span className="field__label">소모품</span>
          <label className="checkline"><input type="checkbox" checked={f.consumables} onChange={(e) => set({ consumables: e.target.checked })} />소모품 포함</label>
        </div>
      </div>
      {long('paidItems', '별도 청구 항목', '예: 이전 설치, 추가 구매')}
      </section>
      <section className="msec" data-msec="work">
        <h4>과업 · 비고</h4>
      <div className="form form--2">
        {long('tasks', '과업 범위', '예: 정기 점검, 장애 처리')}
        {long('note', '비고')}
      </div>
      </section>
      <p className="hint">담당자 이름 · 전화번호 · 메일 주소는 적지 않습니다.</p>
      {over.length > 0 && <Notice tone="warn">같은 고객사의 다른 계약과 기간이 겹칩니다: {over.map((x) => `${x.no} (${x.start} ~ ${x.end})`).join(', ')}. 맞다면 그대로 저장합니다.</Notice>}
      {err && <p className="vcheck is-bad" role="status"><CircleAlert size={16} strokeWidth={1.7} aria-hidden="true" />{err}</p>}
    </Modal>
  );
}

/** 고객사 병합(관리자) — 대표를 고르고 합칠 고객사를 고른다. 영향 건수를 보여 주고 한 번 더 눌러야 실행한다 */
function MergeModal({ data, onClose, apply }: { data: Data; onClose: () => void; apply: (d: Data) => void }) {
  const m = data.master;
  const [rep, setRep] = useState(m.customers[0]?.id ?? '');
  const [ids, setIds] = useState<string[]>([]);
  const r = m.customers.find((c) => c.id === rep);
  const pick = ids.filter((x) => x !== rep);
  const gone = m.customers.filter((c) => pick.includes(c.id));
  const imp = mergeImpact(data, rep, pick);
  const clash = mergeClash(data, rep, pick);
  const sims = r ? new Set([r.name, ...r.aliases].flatMap((x) => similarCustomers(x, m.customers, r.id)).map((c) => c.id)) : new Set<string>();
  const go = () => { const d = mergeCustomers(data, rep, pick, today()); if (d) { apply(d); onClose(); } };
  return (
    <Modal open onClose={onClose} dirty={pick.length > 0} title="고객사 병합" lead="합칠 고객사의 요청 · 설치장비 · 계약 · 사업장을 대표 고객사로 옮기고, 없어지는 이름은 대표의 다른 이름으로 남깁니다."
      footer={<><span /><span className="row"><button type="button" className="btn" onClick={onClose}>취소</button>{pick.length > 0 ? <ConfirmButton label="병합" confirm={`${pick.length}곳을 ‘${r?.name}’(으)로 병합 — 다시 누르면 실행`} onConfirm={go} /> : <button type="button" className="btn btn--pri" disabled>병합</button>}</span></>}>
      <Field label="대표 고객사 *"><select className="input" value={rep} aria-label="대표 고객사" onChange={(e) => { setRep(e.target.value); setIds([]); }}>{m.customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.code ? ` (${c.code})` : ''}</option>)}</select></Field>
      <div className="field">
        <span className="field__label">합칠 고객사</span>
        <div className="stack stack--tight" data-merge-list>
          {m.customers.filter((c) => c.id !== rep).map((c) => (
            <label key={c.id} className="checkline"><input type="checkbox" checked={ids.includes(c.id)} onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id))} />{c.name}{c.code ? ` (${c.code})` : ''} · 요청 {data.tickets.filter((t) => t.customer === c.name).length}건{sims.has(c.id) && <> <Badge tone="warn">이름 비슷</Badge></>}</label>
          ))}
        </div>
      </div>
      {pick.length > 0 && r && (
        <Notice tone="warn">요청 {imp.tickets}건 · 설치장비 {imp.equips}개 · 계약 {imp.contracts}건이 ‘{r.name}’(으)로 옮겨집니다. {imp.names.length ? `없어지는 이름 ${imp.names.map((x) => `‘${x}’`).join(', ')}은(는) 대표의 다른 이름으로 남습니다. ` : ''}{gone.some(hasDeal) && (hasDeal(r) ? '계약 담당자는 대표의 정보를 유지하고, 없어지는 고객사의 담당자 정보는 지워집니다. ' : `계약 담당자는 ‘${gone.find(hasDeal)!.name}’의 정보를 가져옵니다. `)}이름과 품목이 같은 장비는 하나로 합치고 설치 위치 · 수량을 이어 붙입니다. {clash.length > 0 && `이름은 같지만 품목 · 사용여부 · 버전이 달라 둘 다 남는 장비가 있습니다(${clash.join(', ')}). 병합 뒤 이름을 구분해 주세요. `}옮겨진 요청은 AS대장의 고객사 항목도 ‘{r.name}’(으)로 나갑니다. 되돌릴 수 없으니 먼저 백업을 받아 두세요.</Notice>
      )}
    </Modal>
  );
}

/** 설치 버전 변경(S/W) — 장비 이름은 그대로 두고 설치 버전만 바꾼다. 이력이 남는다 */
function VersionModal({ data, id, onClose, apply }: { data: Data; id: string; onClose: () => void; apply: (d: Data) => void }) {
  const m = data.master;
  const e = m.equips.find((x) => x.id === id);
  const it = (m.items ?? []).find((x) => x.code === e?.item);
  const [to, setTo] = useState('');
  const [at, setAt] = useState(today());
  const [memo, setMemo] = useState('');
  if (!e) return null;
  const next = changeVersion(data, id, to, at, memo);
  return (
    <Modal open onClose={onClose} dirty={!!to} title="설치 버전 변경" lead={`${e.customer} · ${e.name} · 지금 설치 버전 ${e.version || '미입력'}`}
      footer={<><span /><span className="row"><button type="button" className="btn" onClick={onClose}>취소</button><button type="button" className="btn btn--pri" disabled={!next} onClick={() => { if (next) { apply(next); onClose(); } }}>변경</button></span></>}>
      <div className="form form--2">
        <Field label="새 버전 *" hint={it?.versions.length ? '장비 관리에 등록된 버전에서 고르거나 입력합니다' : '장비 관리의 품목에 버전을 등록하면 목록에서 고릅니다'}>
          <input className="input" list="ver-opts" value={to} aria-label="새 버전" onChange={(x) => setTo(x.target.value)} />
        </Field>
        <Field label="변경일"><input className="input" type="date" value={at} aria-label="변경일" onChange={(x) => setAt(x.target.value)} /></Field>
      </div>
      <datalist id="ver-opts">{(it?.versions ?? []).map((v) => <option key={v.version} value={v.version} />)}</datalist>
      <Field label="비고"><input className="input" value={memo} aria-label="변경 비고" onChange={(x) => setMemo(x.target.value)} /></Field>
      <p className="hint">장비 이름은 바뀌지 않으므로 지난 요청과 AS대장의 S/W 항목은 그대로입니다.</p>
      {(e.verLogs ?? []).length > 0 && (
        <table className="tbl"><thead><tr><th className="l">변경일</th><th className="l">버전</th><th className="l">비고</th></tr></thead>
          <tbody>{[...(e.verLogs ?? [])].reverse().map((v, i) => <tr key={i}><td className="l">{v.at}</td><td className="l">{v.from || '—'} → {v.to}</td><td className="l">{v.note || '—'}</td></tr>)}</tbody></table>
      )}
    </Modal>
  );
}
