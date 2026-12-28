// 장비 관리(5판) — [품목] 품목 마스터 · 설치 수량, [설치 현황] 고객사 × 제품군별 인치. 고객사별 설치장비는 고객사 상세에서 이 품목을 골라 등록한다.
import { Fragment, useMemo, useState } from 'react';
import { CircleAlert, SquarePlus, Table } from 'lucide-react';
import { today } from '../lib/io';
import { Badge, ChoiceGroup, ConfirmButton, Field, Modal, Notice, PageHead, Segmented, Tabs, Toggle } from '../shell/ui';
import { isTemp, type Data, type Item, type VersionLog } from '../domain/as';
import { addItem, dupWhy, hasVer, itemInchLabel, itemLabel, itemPrefix, itemStats, nextCode, removeItem, resolveReview, sameItem, updateItem, withMasterDefaults } from '../domain/items';
import { INCH_WHY, famLabel, inchIn, inchNum, inchesOfItem, itemByCustomer, itemStock, qtyText, sortItems, stockSheet, stockTable } from '../domain/stock';
import { swGroups, swUse, type SwGroup } from '../domain/swver';
import { matchText } from '../domain/search';
import { XLSX_TYPE, makeXlsx } from '../domain/xlsxWrite';
import { useData } from '../useData';
import { useMe } from '../me';
import { SaveAlert, Sel, downloadBytes, openTicket } from './parts';
import { KIND_TXT } from './EquipModal';
import { BulkUpload } from './BulkUpload';

type Use = 'on' | 'off' | 'all';

export function Equipment() {
  const { data, setData, saveFailed } = useData();
  const admin = useMe().role === 'admin';
  const [bulk, setBulk] = useState(false);
  const m = withMasterDefaults(data.master);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'hw' | 'sw'>('all');
  const [fam, setFam] = useState('');
  const [inch, setInch] = useState('');
  const [tab, setTab] = useState<'items' | 'stock'>('items');
  const [swOf, setSwOf] = useState('');     // 고객사 수를 누른 S/W 품목
  const [open, setOpen] = useState<string[]>([]);   // 버전을 펼친 S/W 품명
  const [qtyOf, setQtyOf] = useState('');   // 설치 수량을 누른 품목
  const [use, setUse] = useState<Use>('on');
  const [edit, setEdit] = useState<{ code?: string } | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const stats = useMemo(() => itemStats(data), [data]);
  const famName = (c: string) => m.families.find((f) => f.code === c)?.name ?? c;
  const word = q.trim().toLowerCase();
  const stock = useMemo(() => itemStock(data), [data]);
  const inches = [...new Set(m.items.filter((it) => it.kind === 'hw' && (!fam || it.family === fam)).flatMap((it) => inchesOfItem(it, stock.get(it.code))))].sort((a, b) => inchNum(a) - inchNum(b) || a.localeCompare(b));
  const rows = sortItems(m.items, m.families).filter((it) =>
    (kind === 'all' || it.kind === kind) && (!fam || it.family === fam) && (!inch || inchesOfItem(it, stock.get(it.code)).includes(inch)) && (use === 'all' || (use === 'on') === it.active)
    && (!word || [it.code, it.name, it.model, it.maker, it.solution, ...it.aliases].join(' ').toLowerCase().includes(word)));
  const eqReqs = data.tickets.filter((t) => t.equipReq?.trim());   // 7판 — 접수에서 남긴 장비 등록 요청
  const byKind = (k: 'hw' | 'sw') => m.items.filter((it) => it.kind === k).length;

  // 버전마다 품목이 따로 있는 S/W 는 품명 한 줄로 묶는다(걸러진 품목만)
  const groups = new Map(swGroups(data, rows).map((g) => [g.name, g]));
  const lines: (Item | SwGroup)[] = [];
  for (const it of rows) {
    const g = hasVer(it) ? groups.get(it.name) : undefined;
    if (!g) lines.push(it); else if (!lines.includes(g)) lines.push(g);
  }
  const itemRow = (it: Item, sub = false) => {
    const st = stats.get(it.code) ?? { customers: 0, equips: 0, tickets: 0 };
    return (
      <tr key={it.code} data-item={it.code} className={sub ? 'swsub' : undefined}>
        <td className="l"><strong className="nobr">{it.code}</strong>{!it.active && <> <Badge>사용 안 함</Badge></>}</td>
        <td className="l"><span className="kindtag">{KIND_TXT[it.kind]}</span></td>
        <td className="l"><span className="eq__name">{itemLabel(it)}</span><span className="eq__sub">{it.kind === 'sw' && it.versions.length ? `버전 ${it.versions.map((v) => v.version).join(' · ')}` : it.warranty ? `무상보증 ${it.warranty}개월` : ' '}</span></td>
        <td className="l"><span className="eq__name">{famName(it.family)}</span><span className="eq__sub">{it.solution || '솔루션 미지정'}</span></td>
        <td className="l nowrap">{it.inch || '—'}</td>
        <td className="l">{it.maker || '—'}</td>
        <td className="nowrap">{it.kind === 'hw' && stock.has(it.code) ? <button type="button" className="btn btn--ghost btn--sm" data-item-qty={it.code} aria-label={`${itemLabel(it)} 설치 수량 ${qtyText(stock.get(it.code)!)} 고객사별 보기`} onClick={() => setQtyOf(it.code)}>{qtyText(stock.get(it.code)!)}</button> : '—'}</td>
        <td className="eq__used">{st.customers ? `${st.customers}곳` : '—'}</td>
        <td className="eq__used">{st.tickets ? `${st.tickets}건` : '—'}</td>
        <td><button type="button" className="btn btn--ghost btn--sm" aria-label={`${it.code} ${admin ? '편집' : '보기'}`} onClick={() => setEdit({ code: it.code })}>{admin ? '편집' : '보기'}</button></td>
      </tr>
    );
  };
  const swRows = (g: SwGroup) => {
    const on = open.includes(g.name);
    return (
      <Fragment key={'sw|' + g.name}>
        <tr data-sw-group={g.name}>
          <td className="l"><button type="button" className="linkbtn nobr" aria-expanded={on} aria-label={`${g.name} 버전별 품목 ${on ? '접기' : '펼치기'}`} onClick={() => setOpen(on ? open.filter((x) => x !== g.name) : [...open, g.name])}>{on ? '접기' : `버전 ${g.versions.length}개`}</button></td>
          <td className="l"><span className="kindtag">S/W</span></td>
          <td className="l" colSpan={8}>
            <span className="eq__name">{g.name}</span>
            <span className="swvers">{g.versions.map((v) => (
              <span key={v.item.code} className="nobr" data-sw-ver={v.item.model}>{v.item.model} {v.customers.length ? <button type="button" className="linkbtn" aria-label={`${itemLabel(v.item)} 사용 고객사 ${v.customers.length}곳 보기`} onClick={() => setSwOf(v.item.code)}>{v.customers.length}곳</button> : '0곳'}{v.temps.length > 0 && `(임시 ${v.temps.length})`}</span>
            ))}</span>
          </td>
        </tr>
        {on && g.versions.map((v) => itemRow(v.item, true))}
      </Fragment>
    );
  };

  return (
    <>
      <PageHead title="장비 관리" lead="품목을 등록하면 고객사 설치장비가 품목코드로 연결됩니다. 품목코드는 등록할 때 자동으로 붙고 바꿀 수 없습니다."
        right={admin && <span className="row"><button type="button" className="btn" onClick={() => setBulk(true)}><Table size={16} strokeWidth={1.7} aria-hidden="true" />엑셀로 일괄 등록</button><button type="button" className="btn btn--pri" onClick={() => setEdit({})}><SquarePlus size={16} strokeWidth={1.7} aria-hidden="true" />품목 추가</button></span>} />
      <SaveAlert on={saveFailed} />

      {m.mapReview.length > 0 && (
        <section className="card" data-card="map-review">
          <div className="card__head"><h3>매핑 확인 필요 <span className="count">{m.mapReview.length}</span></h3><span className="hint">이름이 비슷한 품목이 있습니다. 같은 품목이면 선택하고, 다른 품목이면 그대로 둡니다.</span></div>
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th className="l">고객사 · 설치장비</th><th className="l">지금 품목</th><th className="l">근거</th><th className="l">연결할 품목</th><th /></tr></thead>
              <tbody>
                {m.mapReview.map((r) => {
                  const e = m.equips.find((x) => x.id === r.equip);
                  const cur = m.items.find((x) => x.code === r.item);
                  if (!e) return null;
                  const to = pick[r.equip] ?? r.options[0] ?? r.item;
                  return (
                    <tr key={r.equip}>
                      <td className="l"><span className="eq__name">{e.name}</span><span className="eq__sub">{e.customer}</span></td>
                      <td className="l">{r.item} {cur ? itemInchLabel(cur) : ''}</td>
                      <td className="l hint">{r.why}</td>
                      <td className="l">
                        <select className="input input--auto input--sm" value={to} aria-label={`${e.name} 연결할 품목`} disabled={!admin} onChange={(ev) => setPick({ ...pick, [r.equip]: ev.target.value })}>
                          {r.options.map((c) => { const it = m.items.find((x) => x.code === c); return <option key={c} value={c}>{c} {it ? itemInchLabel(it) : ''}(으)로 합치기</option>; })}
                          <option value={r.item}>따로 둡니다({r.item})</option>
                        </select>
                      </td>
                      <td className="l">{admin && <button type="button" className="btn btn--sm" onClick={() => setData((d) => resolveReview(d, r.equip, to))}>적용</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {eqReqs.length > 0 && (
        <section className="card" data-card="equip-requests">
          <div className="card__head"><h3>장비 등록 요청 <span className="count">{eqReqs.length}</span></h3><span className="hint">접수 때 목록에 없던 장비입니다. 고객사 관리의 설치장비에 등록한 뒤, 요청에서 장비를 선택하고 처리 완료로 닫습니다.</span></div>
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th className="l">접수번호</th><th className="l">고객사</th><th className="l">요청한 장비 (품명 · 위치)</th><th className="l">접수일</th><th className="l">처리</th></tr></thead>
              <tbody>
                {eqReqs.map((t) => {
                  const c = m.customers.find((x) => x.name === t.customer);
                  return (
                    <tr key={t.id} data-equip-req={t.no}>
                      <td className="l"><button type="button" className="linkbtn" onClick={() => openTicket(t.id)}>{t.no}</button></td>
                      <td className="l">{c ? <a href={`#/customers/${c.id}`}>{t.customer}</a> : t.customer}</td>
                      <td className="l wrapcell"><Badge tone="warn">장비 확인 필요</Badge> {t.equipReq}</td>
                      <td className="l nowrap">{t.date}</td>
                      <td className="l">{admin && <ConfirmButton className="btn btn--sm" label="처리 완료" confirm="다시 누르면 요청을 닫습니다" onConfirm={() => setData((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === t.id ? { ...x, equipReq: '', logs: [...x.logs, { at: today(), text: `장비 등록 요청 처리: ${t.equipReq}` }] } : x)) }))} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Tabs label="장비 관리 화면" value={tab} onChange={setTab} tabs={[{ id: 'items', label: '품목', sub: m.items.length }, { id: 'stock', label: '설치 현황' }]} />
      {tab === 'stock' && <StockView data={data} />}
      {tab === 'items' && <>
      <section className="card filters" data-card="item-filter">
        <Segmented label="구분" value={kind} onChange={setKind} options={[
          { id: 'all', label: `전체 ${m.items.length}` }, { id: 'hw', label: `H/W ${byKind('hw')}` }, { id: 'sw', label: `S/W ${byKind('sw')}` },
        ]} />
        <div className="form form--4">
          <Field label="검색"><input className="input" value={q} aria-label="품목 검색" placeholder="코드 · 품명 · 모델명 · 제조사 · 다른 이름" onChange={(e) => setQ(e.target.value)} /></Field>
          <Field label="제품군"><select className="input" value={fam} aria-label="제품군 필터" onChange={(e) => { setFam(e.target.value); setInch(''); }}><option value="">전체</option>{m.families.map((f) => <option key={f.code} value={f.code}>{f.name} ({f.code})</option>)}</select></Field>
          <Field label="인치"><select className="input" value={inch} aria-label="인치 필터" disabled={!inches.length} onChange={(e) => setInch(e.target.value)}><option value="">{inches.length ? '전체' : '등록된 인치 없음'}</option>{inches.map((x) => <option key={x} value={x}>{x}인치</option>)}</select></Field>
          <Field label="사용여부"><select className="input" value={use} aria-label="사용여부 필터" onChange={(e) => setUse(e.target.value as Use)}><option value="on">사용</option><option value="off">사용 안 함</option><option value="all">전체</option></select></Field>
        </div>
      </section>

      <section className="card" data-card="items">
        <div className="tablewrap">
          <table className="tbl tbl--equip">
            <thead><tr><th className="l">품목코드</th><th className="l">구분</th><th className="l">품명 · 모델명</th><th className="l">제품군 · 솔루션</th><th className="l">인치</th><th className="l">제조사</th><th>설치 수량</th><th>설치 고객사</th><th>요청</th><th /></tr></thead>
            <tbody>
              {lines.map((x) => ('code' in x ? itemRow(x) : swRows(x)))}
              {rows.length === 0 && <tr><td colSpan={10} className="l hint">{m.items.length ? '조건에 맞는 품목이 없습니다.' : '등록된 품목이 없습니다. ‘품목 추가’로 등록합니다.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="infoline">설치 고객사 수는 이 품목으로 등록된 설치장비(사용 중)의 고객사 수, 요청은 그 장비가 입력된 요청 건수입니다. 설치 수량은 사용 중인 H/W 만 더하고, 수량을 모르는 설치 위치는 ‘미확인’으로 따로 셉니다. 버전마다 품목이 있는 S/W 는 품명으로 묶어 버전별 고객사 수를 보여 줍니다. 임시는 아직 확정되지 않은 고객사입니다. 임시 장비의 수량은 확정 수량에 더하지 않습니다.</p>
      </section>
      </>}
      {swOf && <SwModal data={data} code={swOf} onClose={() => setSwOf('')} />}
      {qtyOf && <QtyModal data={data} code={qtyOf} onClose={() => setQtyOf('')} />}

      <Modal open={bulk} wide onClose={() => setBulk(false)} title="품목 엑셀 일괄 등록" lead="품목 양식을 받아 작성한 뒤 올리면, 확인 화면을 거쳐 등록합니다. 품목코드는 자동으로 붙습니다.">
        <BulkUpload data={data} setData={setData} kinds={['item']} />
      </Modal>
      {edit && <ItemModal key={edit.code ?? 'new'} data={data} code={edit.code} readOnly={!admin} onClose={() => setEdit(null)} apply={setData} stats={edit.code ? stats.get(edit.code) : undefined} />}
    </>
  );
}

/** 한 S/W 버전을 쓰는 고객사 */
function SwModal({ data, code, onClose }: { data: Data; code: string; onClose: () => void }) {
  const it = data.master.items.find((x) => x.code === code);
  if (!it) return null;
  const use = swUse(data, it);
  const eqs = data.master.equips.filter((e) => e.item === code && e.active !== false).sort((a, b) => a.customer.localeCompare(b.customer));
  const idOf = (name: string) => data.master.customers.find((c) => c.name === name)?.id;
  return (
    <Modal open onClose={onClose} title={`${itemLabel(it)} 사용 고객사`} lead={`${code} · ${use.customers.length}곳${use.temps.length ? ` · 임시 ${use.temps.length}곳` : ''}`} footer={<><span /><button type="button" className="btn" onClick={onClose}>닫기</button></>}>
      <div className="tablewrap tablewrap--tall">
        <table className="tbl" data-sw-table>
          <thead><tr><th className="l">고객사</th><th className="l">장비 이름</th><th className="l">설치일</th><th className="l">확인 상태</th></tr></thead>
          <tbody>{eqs.map((e) => <tr key={e.id}><td className="l">{idOf(e.customer) ? <a href={`#/customers/${idOf(e.customer)}`}>{e.customer}</a> : e.customer}</td><td className="l">{e.name}</td><td className="l">{e.installed || '—'}</td><td className="l">{isTemp(e) ? <Badge tone="warn">임시</Badge> : '—'}</td></tr>)}</tbody>
        </table>
      </div>
    </Modal>
  );
}

/** 한 품목이 어느 고객사에 몇 대 있는지 */
function QtyModal({ data, code, onClose }: { data: Data; code: string; onClose: () => void }) {
  const it = data.master.items.find((x) => x.code === code);
  const rows = itemByCustomer(data, code);
  const total = rows.reduce((a, r) => ({ n: a.n + r.n, unknown: a.unknown + r.unknown, temp: a.temp + (r.temp ?? 0) }), { n: 0, unknown: 0, temp: 0 });
  const idOf = (name: string) => data.master.customers.find((c) => c.name === name)?.id;
  return (
    <Modal open onClose={onClose} title="고객사별 설치 수량" lead={`${code} ${it ? itemInchLabel(it) : ''} · 합계 ${qtyText(total)}`} footer={<><span /><button type="button" className="btn" onClick={onClose}>닫기</button></>}>
      <div className="tablewrap tablewrap--tall">
        <table className="tbl" data-qty-table>
          <thead><tr><th className="l">고객사</th><th>인치</th><th className="l">용도</th><th>수량</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={[r.customer, r.inch, r.usage].join('|')}><td className="l">{idOf(r.customer) ? <a href={`#/customers/${idOf(r.customer)}`}>{r.customer}</a> : r.customer}</td><td>{r.inch || '—'}</td><td className="l">{r.usage || '—'}</td><td>{qtyText(r)}</td></tr>)}</tbody>
        </table>
      </div>
    </Modal>
  );
}

/** 설치 현황 — 행은 고객사, 열은 제품군별 인치 */
function StockView({ data }: { data: Data }) {
  const m = withMasterDefaults(data.master);
  const [fam, setFam] = useState('');
  const [q, setQ] = useState('');
  const [unk, setUnk] = useState(false);
  const all = useMemo(() => stockTable(data), [data]);
  const t = useMemo(() => stockTable(data, { family: fam, unknownOnly: unk, hit: (name) => { const c = m.customers.find((x) => x.name === name); return matchText(q, [name, ...(c?.aliases ?? []), c?.code ?? '']); } }), [data, fam, q, unk]);   // eslint-disable-line react-hooks/exhaustive-deps
  const fams = m.families.filter((f) => m.items.some((it) => it.kind === 'hw' && it.family === f.code));
  const groups = t.cols.reduce<{ family: string; label: string; n: number }[]>((g, c) => { const last = g[g.length - 1]; if (last?.family === c.family) last.n++; else g.push({ family: c.family, label: c.label, n: 1 }); return g; }, []);
  const num = (n?: number) => (n ? n.toLocaleString('ko-KR') : '');
  const idOf = (name: string) => m.customers.find((c) => c.name === name)?.id;
  const cells = (r: (typeof t)['sum']) => <>{t.cols.map((c) => <td key={c.key}>{num(r.cells[c.key])}{!!r.temps?.[c.key] && <span className="eq__sub nobr">임시 {num(r.temps[c.key])}</span>}</td>)}<td><strong>{num(r.total) || '0'}</strong></td>{!!t.sum.temp && <td>{r.temp ? <Badge tone="warn">{num(r.temp)}</Badge> : ''}</td>}<td>{r.unknown ? <Badge tone="warn">{r.unknown}</Badge> : ''}</td></>;
  const excel = () => downloadBytes(`설치현황${fam ? `_${famLabel(m.families, fam)}` : ''}_${today()}.xlsx`, makeXlsx('설치 현황', stockSheet(t)), XLSX_TYPE);
  return (
    <>
      <section className="card filters" data-card="stock-filter">
        <div className="form form--4">
          <Field label="제품군"><select className="input" value={fam} aria-label="설치 현황 제품군" onChange={(e) => setFam(e.target.value)}><option value="">전체</option>{fams.map((f) => <option key={f.code} value={f.code}>{f.name}</option>)}</select></Field>
          <Field label="고객사"><input className="input" value={q} aria-label="설치 현황 고객사 검색" placeholder="이름 · 다른 이름 · 코드 · 초성" onChange={(e) => setQ(e.target.value)} /></Field>
          <div className="field"><span className="field__label">수량 미확인</span><label className="checkline"><input type="checkbox" checked={unk} onChange={(e) => setUnk(e.target.checked)} />미확인이 있는 고객사만{all.sum.unknown ? ` (${all.rows.filter((r) => r.unknown).length}곳)` : ''}</label></div>
          <div className="field"><span className="field__label">&nbsp;</span><span><button type="button" className="btn" data-stock-xlsx disabled={!t.rows.length} onClick={excel}>엑셀 받기</button></span></div>
        </div>
      </section>
      <section className="card" data-card="stock">
        <div className="card__head"><h3>설치 현황 <span className="count">{t.rows.length}</span></h3><span className="hint" data-stock-total>{t.rows.length > 0 && `합계 ${qtyText({ ...t.sum, n: t.sum.total })} · `}단위: 대</span></div>
        {t.rows.length ? (
          <div className="tablewrap" tabIndex={0} role="region" aria-label="고객사별 설치 현황">
            <table className="tbl tbl--stock">
              <thead>
                <tr><th className="l" rowSpan={2}>고객사</th>{groups.map((g) => <th key={g.family} colSpan={g.n} className="tbl__group">{g.label}</th>)}<th rowSpan={2}>{t.sum.temp ? '확정 합계' : '합계'}</th>{!!t.sum.temp && <th rowSpan={2}>임시</th>}<th rowSpan={2}>수량 미확인</th></tr>
                <tr>{t.cols.map((c) => <th key={c.key}>{c.inch || '인치 없음'}</th>)}</tr>
              </thead>
              <tbody>
                {t.rows.map((r) => <tr key={r.customer} data-stock={r.customer}><td className="l">{idOf(r.customer) ? <a href={`#/customers/${idOf(r.customer)}`}>{r.customer}</a> : r.customer}</td>{cells(r)}</tr>)}
                <tr data-stock-sum><td className="l"><strong>합계</strong></td>{cells(t.sum)}</tr>
              </tbody>
            </table>
          </div>
        ) : <p className="hint">{all.rows.length ? '조건에 맞는 고객사가 없습니다.' : '등록된 H/W 설치장비가 없습니다.'}</p>}
        <p className="infoline">사용 중인 H/W 만 셉니다. 숫자 열의 제목은 인치이고, 수량이 있는 인치만 보입니다. 수량 미확인은 수량을 적지 않은 설치 위치의 수이며 합계에 넣지 않습니다. 임시는 확정 전 수량이라 확정 합계에 넣지 않고 따로 보입니다. 엑셀은 지금 보이는 조건 그대로 받습니다.</p>
      </section>
    </>
  );
}

const blank = (fam: string): Omit<Item, 'code' | 'aliases'> => ({ kind: 'hw', family: fam, solution: '', name: '', model: '', maker: '', versions: [], warranty: 0, active: true });

/** 품목 추가 · 편집 — 코드 · 구분 · 제품군은 등록한 뒤 바꾸지 않는다 */
function ItemModal({ data, code, readOnly, onClose, apply, stats }: { data: Data; code?: string; readOnly: boolean; onClose: () => void; apply: (d: Data) => void; stats?: { customers: number; equips: number; tickets: number } }) {
  const m = withMasterDefaults(data.master);
  const cur = code ? m.items.find((x) => x.code === code) : undefined;
  const init = cur ? { ...cur } : blank(m.families[0]?.code ?? 'ETC');
  const [f, setF] = useState(init);
  const [ver, setVer] = useState<VersionLog>({ version: '', date: today(), note: '' });
  const [err, setErr] = useState('');
  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const inch = f.kind === 'hw' ? inchIn(f.inch ?? '') : '';   // null = 읽을 수 없는 글
  const key = { ...f, inch: inch || undefined };
  const dup = f.name.trim() && inch != null ? sameItem(m.items, key, cur?.code) : null;
  const preview = cur ? cur.code : nextCode(m.seq, itemPrefix(f.kind, f.family), 3, m.items.map((x) => x.code)).code;
  const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setErr(''); };
  const addVer = () => {
    const v = ver.version.trim();
    if (!v || f.versions.some((x) => x.version === v)) return;
    set({ versions: [...f.versions, { version: v, date: ver.date, note: ver.note.trim() }] });
    setVer({ version: '', date: today(), note: '' });
  };
  const save = () => {
    if (inch == null) return;
    const { inch: _i, ...rest } = f;
    const r = cur ? updateItem(data, cur.code, { inch: inch || undefined, solution: f.solution, name: f.name, model: f.model, maker: f.maker, versions: f.versions, warranty: f.warranty, active: f.active }) : addItem(data, { ...rest, ...(inch ? { inch } : {}) });
    if (!r.ok) { setErr(r.why); return; }
    apply(r.data);
    onClose();
  };
  const inUse = stats?.equips ?? 0;
  return (
    <Modal open onClose={onClose} dirty={dirty && !readOnly} title={cur ? (readOnly ? '품목 보기' : '품목 편집') : '품목 추가'}
      lead={cur ? `${cur.code} · 설치장비 ${inUse}개 · 요청 ${stats?.tickets ?? 0}건` : `저장하면 품목코드 ${preview} 이(가) 붙습니다.`}
      footer={readOnly ? <><span /><button type="button" className="btn" onClick={onClose}>닫기</button></> : (
        <>
          {cur ? (inUse > 0 ? <span className="hint">설치장비 {inUse}개에 연결되어 삭제할 수 없습니다. 사용 안 함으로 숨깁니다.</span>
            : <ConfirmButton className="btn btn--ghost btn--del" label="삭제" confirm="다시 누르면 삭제" onConfirm={() => { const d = removeItem(data, cur.code); if (d) { apply(d); onClose(); } }} />) : <span />}
          <span className="row">
            <button type="button" className="btn" onClick={onClose}>취소</button>
            <button type="button" className="btn btn--pri" disabled={!f.name.trim() || !!dup || inch == null} onClick={save}>{cur ? '저장' : '추가'}</button>
          </span>
        </>
      )}>
      <fieldset className="stack plainset" disabled={readOnly}>
        <div className="form form--2">
          <div className="field"><span className="field__label">구분 *</span><ChoiceGroup label="구분" value={KIND_TXT[f.kind]} options={['H/W', 'S/W']} disabled={!!cur || readOnly} onChange={(v) => set({ kind: v === 'S/W' ? 'sw' : 'hw' })} /></div>
          <Field label="제품군 *" hint={cur ? '품목코드에 들어가므로 바꿀 수 없습니다' : '설정 > 선택 항목에서 관리합니다'}>
            <select className="input" value={f.family} disabled={!!cur} aria-label="제품군" onChange={(e) => set({ family: e.target.value })}>{m.families.map((x) => <option key={x.code} value={x.code}>{x.name} ({x.code})</option>)}</select>
          </Field>
          <Field label="품명 *"><input className="input" value={f.name} aria-label="품명" aria-invalid={!!dup} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label={f.kind === 'sw' ? '모델명(버전)' : '모델명'} hint={f.kind === 'sw' ? '버전마다 품목을 따로 등록합니다. 예: 2.2v. 버전이 없으면 비워 둡니다' : undefined}><input className="input" value={f.model} aria-label="모델명" onChange={(e) => set({ model: e.target.value })} /></Field>
          {f.kind === 'hw' && <Field label="인치" hint={inch == null ? INCH_WHY : '선택 입력 · 화면 크기. 예: 4.2, 43, 7.5+2.9. 품명이 같아도 인치가 다르면 따로 등록됩니다. 설치마다 다르면 비워 둡니다'}><input className={'input' + (inch == null ? ' is-bad' : '')} value={f.inch ?? ''} aria-label="인치" aria-invalid={inch == null} onChange={(e) => set({ inch: e.target.value })} /></Field>}
          <Field label="제조사"><input className="input" value={f.maker} aria-label="제조사" onChange={(e) => set({ maker: e.target.value })} /></Field>
          <Field label="솔루션구분"><Sel label="솔루션구분" value={f.solution} options={m.kinds} onChange={(v) => set({ solution: v })} /></Field>
          <Field label="무상보증(개월)"><input className="input" type="number" min={0} value={f.warranty} aria-label="무상보증 개월" onChange={(e) => set({ warranty: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></Field>
          <div className="field"><span className="field__label">사용여부</span><Toggle checked={f.active} label={f.active ? '사용' : '사용 안 함'} onChange={(v) => set({ active: v })} /></div>
        </div>
        {f.kind === 'sw' && !hasVer(f) && (
          <div className="stack stack--tight" data-versions>
            <span className="field__label">버전 이력</span>
            {f.versions.length ? (
              <table className="tbl"><thead><tr><th className="l">버전</th><th className="l">배포일</th><th className="l">비고</th></tr></thead>
                <tbody>{f.versions.map((v) => <tr key={v.version}><td className="l">{v.version}</td><td className="l">{v.date || '—'}</td><td className="l">{v.note || '—'}</td></tr>)}</tbody></table>
            ) : <p className="hint">등록된 버전이 없습니다.</p>}
            {!readOnly && (
              <div className="form form--3">
                <Field label="버전"><input className="input" value={ver.version} aria-label="새 버전" placeholder="예: 2.2" onChange={(e) => setVer({ ...ver, version: e.target.value })} /></Field>
                <Field label="배포일"><input className="input" type="date" value={ver.date} aria-label="배포일" onChange={(e) => setVer({ ...ver, date: e.target.value })} /></Field>
                <Field label="비고"><span className="row"><input className="input" value={ver.note} aria-label="버전 비고" onChange={(e) => setVer({ ...ver, note: e.target.value })} /><button type="button" className="btn btn--sm" disabled={!ver.version.trim() || f.versions.some((x) => x.version === ver.version.trim())} onClick={addVer}>버전 추가</button></span></Field>
              </div>
            )}
          </div>
        )}
        {cur && cur.aliases.length > 0 && <p className="hint">연결된 장비 이름 · 다른 이름: {cur.aliases.join(', ')}</p>}
      </fieldset>
      {(dup || err) && <p className="vcheck is-bad" role="status"><CircleAlert size={16} strokeWidth={1.7} aria-hidden="true" />{err || dupWhy(dup!, key)}</p>}
      {!cur && !dup && !err && f.name.trim() && <Notice tone="info">품목코드 {preview} — 등록한 뒤에는 바꿀 수 없습니다.</Notice>}
    </Modal>
  );
}
