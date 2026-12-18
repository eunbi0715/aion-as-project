import { useState, type ReactNode } from 'react';
import { Bell, ChevronRight, Search, SquarePlus } from 'lucide-react';
import { addDays, fmt } from '../lib/io';
import { load, save, useStore } from '../lib/store';
import { Chart } from '../shell/Chart';
import { Badge, BarRow, KpiBar, Notice, PageHead, Stat, Tip } from '../shell/ui';
import { byUrgency, count, summarize, urgency, weekStart, type Data, type Ticket } from '../domain/as';
import { kpiMet, kpiOf, kpiTarget, kpiValue, quarterLabel, quarterOf, quartersIn } from '../domain/kpi';
import { weekOf } from '../domain/report';
import { useData } from '../useData';
import { DueText, SaveAlert, StatusBadge, dueOf, kpiBarOf, openCustomers, openList, openTicket } from './parts';
import { contractWatch } from '../domain/notify';
import { useMe } from '../me';

/** ‘조치가 필요한 요청’에 보이는 줄 수 */
const FIRST = 8;
const DAY = ['일', '월', '화', '수', '목', '금', '토'];
const dayName = (ymd: string) => DAY[new Date(ymd + 'T00:00:00').getDay()] ?? '';

/** KPI 막대 길이 — 비율은 값 그대로, 평균 소요일(이하가 목표)은 목표의 두 배를 끝으로 본다 */

/** 분기 KPI 여섯 가지 — 접수일이 그 분기에 든 요청으로 계산한다 */
function KpiCard({ data, asOf }: { data: Data; asOf: string }) {
  const [picked, setPicked] = useStore<string>('kpi_q', '');
  const quarters = quartersIn(data, asOf);
  const q = picked && quarters.includes(picked) ? picked : quarterOf(asOf);
  const list = kpiOf(data, q);
  const n = list[1].den;
  return (
    <section className="card" data-card="kpi">
      <div className="card__head">
        <h3>분기 KPI</h3>
        <label className="row"><span className="hint">접수 {n}건</span>
          <select className="input input--auto input--sm" value={q} aria-label="KPI 분기" onChange={(e) => setPicked(e.target.value)}>
            {quarters.map((x) => <option key={x} value={x}>{quarterLabel(x)}{x === quarterOf(asOf) ? ' (이번 분기)' : ''}</option>)}
          </select>
        </label>
      </div>
      <div className="stack">
        {list.map((k) => {
          const b = kpiBarOf(k);
          return <KpiBar key={k.id} name={<span title={k.how}>{k.name}</span>} value={kpiValue(k)} pct={b.pct} target={b.target} sub={`목표 ${kpiTarget(k)} · ${kpiMet(k)}`} />;
        })}
      </div>
      <Tip label="분자 · 분모 보기">
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>지표</th><th>값</th><th>목표</th><th className="c">달성</th><th>분자 / 분모</th></tr></thead>
            <tbody>
              {list.map((k) => (
                <tr key={k.id}>
                  <td title={k.how}>{k.name}</td>
                  <td><strong>{kpiValue(k)}</strong></td>
                  <td>{kpiTarget(k)}</td>
                  <td className="c"><Badge tone={k.met == null ? 'mute' : k.met ? 'ok' : 'bad'}>{kpiMet(k)}</Badge></td>
                  <td>{k.unit === '일' ? `${fmt(k.num, 1)}일 / ${k.den}건` : `${k.num}건 / ${k.den}건`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>비율 다섯 가지는 대장의 계산식과 같이 그 분기에 <strong>접수한 건 전체</strong>로 나눕니다. 평균처리 소요일은 <strong>끝난 건만</strong>으로 나눕니다 — 대장의 평균은 미완료 건을 1일로 넣어 실제보다 낮게 나오므로, 이 화면의 평균이 대장 값보다 높게 보일 수 있습니다. 목표는 ‘설정’에서 변경합니다.</p>
      </Tip>
    </section>
  );
}

/** 역할별 ‘조치가 필요한 요청’ — 관리자는 기한 넘김 + 미배정, 접수 담당은 배정 대기, 처리 담당은 내 담당 */
function actionList(data: Data, asOf: string, role: string, name: string): { title: string; empty: string; list: Ticket[] } {
  const s = data.settings;
  const open = byUrgency(data.tickets.filter((t) => t.status !== 'done'), s, asOf);
  if (role === 'intake') return { title: '배정을 기다리는 요청', empty: '배정을 기다리는 요청이 없습니다.', list: open.filter((t) => t.status === 'received' || !t.dept) };
  if (role === 'handler') {
    return { title: name ? `${name} 님 담당 요청` : '내 담당 요청', empty: name ? '담당 요청이 없습니다.' : '사이드바 아래(모바일은 ‘메뉴’)에서 사용자를 선택하면 내 담당 요청이 보입니다.', list: name ? open.filter((t) => t.assignee === name) : [] };
  }
  const late = open.filter((t) => urgency(t, s, asOf) === 'late');
  const unassigned = open.filter((t) => !t.dept && !late.includes(t));
  return { title: '조치가 필요한 요청', empty: '기한을 넘긴 건과 배정되지 않은 건이 없습니다.', list: [...late, ...unassigned] };
}

function ActionCard({ data, asOf, open }: { data: Data; asOf: string; open: Ticket[] }) {
  const me = useMe();
  const s = data.settings;
  const { title, empty, list } = actionList(data, asOf, me.role, me.name);
  const marks = open.map((t) => dueOf(t, s, asOf).text);
  const late = open.filter((t) => urgency(t, s, asOf) === 'late').length;
  const today = marks.filter((x) => x === '오늘 마감').length;
  const paused = open.filter((t) => urgency(t, s, asOf) === 'paused').length;
  return (
    <section className="card" data-card="mywork">
      <div className="card__head">
        <h3>{title} <span className="count">{list.length}</span></h3>
        <a className="more-link" href="#/list">요청 관리 <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" /></a>
      </div>
      {list.length === 0 ? <p className="hint">{empty}</p> : (
        <ul className="worklist">
          {list.slice(0, FIRST).map((t) => (
            <li key={t.id}>
              <button type="button" className="worklist__item" onClick={() => openTicket(t.id)}>
                <span className="worklist__no">{t.no}</span>
                <span className="worklist__body">
                  <span className="worklist__title">{t.content}</span>
                  <span className="worklist__sub">{t.customer} · {t.dept ? `${t.dept} ${t.assignee}` : '배정 전'}</span>
                </span>
                <StatusBadge s={t.status} />
                <span className="worklist__due"><DueText t={t} s={s} asOf={asOf} /></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.length > FIRST && <p className="hint">외 {list.length - FIRST}건 — ‘요청 관리’에서 확인</p>}
      <div className="strip"><span>진행 중 {open.length}건 가운데 기한 넘김 {late} · 오늘 마감 {today} · 기한 멈춤 {paused}</span><span>기한 순 정렬</span></div>
    </section>
  );
}

/** 머리의 검색 — 입력하면 ‘요청 관리’로 가서 같은 검색어로 찾는다 */
function HeadSearch() {
  const [q, setQ] = useState('');
  const go = () => {
    const f = load<Record<string, unknown>>('filter', {});
    save('filter', { status: 'open', dept: '', customer: '', late: false, blank: false, unchecked: false, ...f, q: q.trim() });
    save('sel', '');
    location.hash = '/list';
    window.scrollTo(0, 0);
  };
  return (
    <form className="search no-print" role="search" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <Search size={16} strokeWidth={1.7} aria-hidden="true" />
      <input className="search__input" value={q} aria-label="요청 검색" placeholder="접수번호 · 고객사 · 내용 검색" onChange={(e) => setQ(e.target.value)} />
    </form>
  );
}

export function Dashboard() {
  const { data, asOf, saveFailed } = useData();
  const me = useMe();
  const [notes, setNotes] = useStore<string[]>('notes', []);
  const s = data.settings;
  const sum = summarize(data, asOf);
  const st = (x: string) => sum.open.filter((t) => t.status === x).length;
  const month = asOf.slice(0, 7);
  const doneM = data.tickets.filter((t) => t.status === 'done' && t.doneDate.slice(0, 7) === month);

  // 최근 8주
  const ws = weekStart(asOf);
  const weeks = Array.from({ length: 8 }, (_, i) => weekOf(data, addDays(ws, -7 * (7 - i)), asOf));
  const w8recv = weeks.reduce((n, w) => n + w.received.length, 0);
  const w8done = weeks.reduce((n, w) => n + w.done.length, 0);
  const w8ok = weeks.reduce((n, w) => n + w.ok, 0);
  // 최근 4주 접수가 누구에게 몰렸는지
  const recent = data.tickets.filter((t) => t.date > addDays(asOf, -28) && t.date <= asOf);
  const byRecv = count(recent, (t) => t.receiver);
  const top = byRecv[0];
  const share = top && recent.length ? Math.round((top[1] / recent.length) * 100) : null;

  const depts = [...new Set([...data.master.depts.map((d) => d.name), ...data.tickets.map((t) => t.dept).filter(Boolean)])];
  const people = [...new Set(sum.open.map((t) => t.assignee).filter(Boolean))];
  const deptRows = depts.map((d) => ({ d, open: sum.open.filter((t) => t.dept === d), done: doneM.filter((t) => t.dept === d) })).filter((x) => x.open.length > 0);
  const unassigned = sum.open.filter((t) => !t.dept);
  const maxOpen = Math.max(1, ...deptRows.map((x) => x.open.length), unassigned.length);
  const action = actionList(data, asOf, me.role, me.name).list.length;

  return (
    <>
      <PageHead
        title="대시보드"
        lead={<>기준일 {asOf} ({dayName(asOf)}) · {me.role === 'admin' ? '조치가 필요한 요청' : '내 할 일'} {action}건</>}
        right={<>
          <HeadSearch />
          <button type="button" className="btn btn--icon no-print" aria-label="알림 (팀즈 연동 전)" title="알림 — 팀즈 연동 전이라 표시만 합니다" disabled><Bell size={18} strokeWidth={1.7} aria-hidden="true" /></button>
          <a className="btn btn--pri no-print" href="#/new"><SquarePlus size={16} strokeWidth={1.7} aria-hidden="true" />신규 접수</a>
        </>}
      />
      <SaveAlert on={saveFailed} />
      {notes.length > 0 && (
        <Notice tone="info">
          <strong>시스템이 새 버전으로 바뀌면서 저장된 데이터를 변환했습니다.</strong>
          <ul className="plain">{notes.map((x, i) => <li key={i}>{x}</li>)}</ul>
          <button type="button" className="btn btn--sm" onClick={() => setNotes([])}>확인했습니다</button>
        </Notice>
      )}
      {!data.tickets.length && <Notice tone="info">요청이 없습니다. ‘신규 접수’에서 첫 요청을 입력하거나, ‘설정’에서 예시 데이터를 불러와 주세요.</Notice>}
      <div className="stats" data-card="stats">
        <Stat label="진행 중" value={sum.open.length} sub={`접수 ${st('received')} · 담당 배정 ${st('assigned')} · 처리 중 ${st('working')}`} />
        <Stat label="기한 넘김" value={sum.late.length} tone={sum.late.length ? 'bad' : undefined} sub={`기한 임박 ${sum.soon.length}건 · 목표 기한 기준`} />
        <Stat label="고객 대기 · 보류" value={sum.paused.length + sum.held.length} sub={`고객 대기 ${sum.paused.length} · 보류 ${sum.held.length} (기한 멈춤)`} />
        <Stat label="미입력 항목" value={sum.incomplete.length} tone={sum.incomplete.length ? 'warn' : undefined} sub={sum.incomplete.length ? '요청 관리 > 미입력 항목 있는 건' + (sum.noKind.length ? ` · 구분 미입력 ${sum.noKind.length}건` : '') : '미입력 항목 없음'} />
      </div>

      <ContractCard data={data} asOf={asOf} />

      <div className="grid grid--main">
        <ActionCard data={data} asOf={asOf} open={sum.open} />
        <Overview admin={me.role === 'admin'} title="분기 KPI"><KpiCard data={data} asOf={asOf} /></Overview>
      </div>

      <Overview admin={me.role === 'admin'} title="최근 8주 추이 · 부서별 진행">
      <div className="grid grid--main">
        <section className="card" data-card="weeks">
          <div className="card__head"><h3>최근 8주 접수 · 처리완료</h3></div>
          <Chart
            labels={weeks.map((w) => w.from.slice(5))}
            series={[
              { name: '접수', values: weeks.map((w) => w.received.length), kind: 'bar', color: '#CFCDC7' },
              { name: '처리완료', values: weeks.map((w) => w.done.length), kind: 'bar', color: '#3A3936' },
            ]}
          />
          <dl className="minis">
            <div><dt>8주 접수</dt><dd>{w8recv}건</dd></div>
            <div><dt>8주 처리완료</dt><dd>{w8done}건</dd></div>
            <div><dt>지연없음 비율</dt><dd>{w8done ? Math.round((w8ok / w8done) * 100) + '%' : '-'}</dd></div>
          </dl>
          <Tip label="주별 숫자 보기">
            <div className="tablewrap">
              <table className="tbl">
                <thead><tr><th>주(월요일)</th>{weeks.map((w) => <th key={w.from}>{w.from.slice(5)}</th>)}</tr></thead>
                <tbody>
                  <tr><td>접수</td>{weeks.map((w) => <td key={w.from}>{w.received.length}</td>)}</tr>
                  <tr><td>처리완료</td>{weeks.map((w) => <td key={w.from}>{w.done.length}</td>)}</tr>
                  <tr><td>지연없음 비율</td>{weeks.map((w) => <td key={w.from}>{w.rate == null ? '-' : w.rate + '%'}</td>)}</tr>
                  <tr><td>평균 소요일</td>{weeks.map((w) => <td key={w.from}>{w.avgDays == null ? '-' : w.avgDays}</td>)}</tr>
                  <tr><td>공수(시간)</td>{weeks.map((w) => <td key={w.from}>{w.hours || '-'}</td>)}</tr>
                </tbody>
              </table>
            </div>
          </Tip>
        </section>

        <section className="card" data-card="depts">
          <div className="card__head"><h3>부서별 진행</h3><span className="hint">주관 부서 기준</span></div>
          <div className="stack stack--tight">
            {deptRows.length === 0 && unassigned.length === 0 && <p className="hint">진행 중인 요청이 없습니다.</p>}
            {deptRows.map((x) => {
              const late = x.open.filter((t) => urgency(t, s, asOf) === 'late').length;
              return <BarRow key={x.d} name={x.d} pct={(x.open.length / maxOpen) * 100} value={`진행 ${x.open.length}${late ? ` · 넘김 ${late}` : ''}`} />;
            })}
            {unassigned.length > 0 && <BarRow name="배정 전" tone="soon" pct={(unassigned.length / maxOpen) * 100} value={`진행 ${unassigned.length}`} />}
          </div>
          <div className="focus">
            <div><span className="focus__label">접수 집중도 · 최근 4주</span><span>{top ? `${top[0]} ${top[1]}건 / 전체 ${recent.length}건` : '접수 없음'}</span></div>
            <strong className={'focus__val' + (share != null && share >= 50 ? ' is-soon' : '')}>{share == null ? '—' : share + '%'}</strong>
          </div>
          <Tip label="부서 · 담당자 · 접수자 표 보기">
            <div className="tablewrap">
              <table className="tbl">
                <thead><tr><th>부서</th><th>진행 중</th><th>기한 넘김</th><th>이달 완료</th><th>이달 공수</th><th>협업 참여</th></tr></thead>
                <tbody>
                  {depts.map((d) => {
                    const mine = sum.open.filter((t) => t.dept === d);
                    const dm = doneM.filter((t) => t.dept === d);
                    return <tr key={d}><td>{d}</td><td>{mine.length}</td><td className={mine.some((t) => urgency(t, s, asOf) === 'late') ? 'is-neg' : ''}>{mine.filter((t) => urgency(t, s, asOf) === 'late').length}</td><td>{dm.length}</td><td>{fmt(dm.reduce((n, t) => n + t.hours, 0), 1)}</td><td>{data.tickets.filter((t) => t.status !== 'done' && t.coDepts.includes(d)).length}</td></tr>;
                  })}
                  <tr><td>배정 전</td><td>{unassigned.length}</td><td>{unassigned.filter((t) => urgency(t, s, asOf) === 'late').length}</td><td>-</td><td>-</td><td>-</td></tr>
                </tbody>
              </table>
            </div>
            <div className="tablewrap">
              <table className="tbl">
                <thead><tr><th>담당자</th><th>진행 중</th><th>기한 넘김</th><th>고객 대기</th><th>보류</th></tr></thead>
                <tbody>
                  {people.length === 0 && <tr><td colSpan={5} className="l">담당자가 정해진 진행 건이 없습니다.</td></tr>}
                  {people.map((p) => { const mine = sum.open.filter((t) => t.assignee === p); return <tr key={p}><td>{p}</td><td>{mine.length}</td><td>{mine.filter((t) => urgency(t, s, asOf) === 'late').length}</td><td>{mine.filter((t) => t.status === 'waiting').length}</td><td>{mine.filter((t) => t.status === 'held').length}</td></tr>; })}
                </tbody>
              </table>
            </div>
            <div className="tablewrap">
              <table className="tbl">
                <thead><tr><th>접수자 (최근 4주)</th><th>접수</th><th>비율</th></tr></thead>
                <tbody>
                  {byRecv.length === 0 && <tr><td colSpan={3} className="l">최근 4주 접수가 없습니다.</td></tr>}
                  {byRecv.map(([k, n]) => <tr key={k}><td>{k}</td><td>{n}</td><td>{Math.round((n / recent.length) * 100)}%</td></tr>)}
                </tbody>
              </table>
            </div>
            <p>이달 처리 공수 {fmt(doneM.reduce((n, t) => n + t.hours, 0), 1)}시간 · 완료 {doneM.length}건 · 고객사 귀책 {doneM.filter((t) => t.fault).length}건 · 고객확인 전 완료 {sum.unchecked.length}건</p>
          </Tip>
        </section>
      </div>
      </Overview>
    </>
  );
}

/** 4단계 — 계약 확인 필요: 숫자를 누르면 그 조건을 건 목록으로 간다 */
function ContractCard({ data, asOf }: { data: Data; asOf: string }) {
  const w = contractWatch(data, asOf);
  const month = asOf.slice(0, 7);
  const btn = (key: string, label: string, n: number, sub: string, go: () => void, tone?: 'warn' | 'bad') => (
    <button type="button" className={'stat stat--btn' + (tone && n ? ' stat--' + tone : '')} data-watch={key} aria-label={`${label} ${n} — 목록 보기`} onClick={go}>
      <span className="stat__label">{label}</span><strong className="stat__value">{n}</strong><span className="stat__sub">{sub}</span>
    </button>
  );
  return (
    <section className="card" data-card="contract-watch">
      <div className="card__head"><h3>계약 확인 필요</h3><span className="hint">숫자를 누르면 해당 목록으로 이동합니다</span></div>
      <div className="stats">
        {btn('soon', '만료 임박 고객사', w.soon.length, w.soon.length ? w.soon.slice(0, 2).map((x) => `${x.customer} D-${x.dday}`).join(' · ') : `종료 ${data.settings.expireSoon ?? 30}일 이내 없음`, () => openCustomers('soon'), 'warn')}
        {btn('period', '이번 달 기간 외 접수', w.periodOut.length, `${month} 접수 · 유상(기간 외)`, () => openList({ verdict: 'paidPeriod', since: `${month}-01` }), 'bad')}
        {btn('check', '판정 보류', w.check.length, '확인 필요 · 판정 없음', () => openList({ judgeCheck: true }))}
        {btn('equip', '장비 등록 요청', w.equipReq.length, '장비 확인 필요', () => openList({ equipReq: true }), 'warn')}
      </div>
    </section>
  );
}

/** 관리자는 전체 현황을 펼쳐 보고, 접수 · 처리 담당은 접어 둔다(6차 동작 유지) */
function Overview({ admin, title, children }: { admin: boolean; title: string; children: ReactNode }) {
  if (admin) return <>{children}</>;
  return (
    <details className="card sec">
      <summary className="sec__head"><h3>{title}</h3><span className="sec__sum">펼쳐서 보기</span></summary>
      <div className="sec__body">{children}</div>
    </details>
  );
}
