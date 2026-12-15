import { addDays, fmt } from '../lib/io';
import { useStore } from '../lib/store';
import { Chart } from '../shell/Chart';
import { Badge, Notice, PageHead, Stat, Tip } from '../shell/ui';
import { byUrgency, count, slaOf, summarize, urgency, weekStart, type Data } from '../domain/as';
import { kpiMet, kpiOf, kpiTarget, kpiValue, quarterLabel, quarterOf, quartersIn } from '../domain/kpi';
import { weekOf } from '../domain/report';
import { useData } from '../useData';
import { DueBadge, SaveAlert, StatusBadge, openTicket, slaLine } from './parts';
import { ROLE_LABEL, useMe } from '../me';
import { missing, type Ticket } from '../domain/as';
import type { ReactNode } from 'react';

/** ‘먼저 볼 요청’에 보이는 줄 수 — 진행 중인 건이 많아도 화면이 길어지지 않게 */
const FIRST = 20;

/** 분기 KPI 여섯 가지 — 접수일이 그 분기에 든 요청으로 계산한다 */
function KpiCard({ data, asOf }: { data: Data; asOf: string }) {
  const [picked, setPicked] = useStore<string>('kpi_q', '');
  const quarters = quartersIn(data, asOf);
  const q = picked && quarters.includes(picked) ? picked : quarterOf(asOf);
  const list = kpiOf(data, q);
  const n = list[1].den;
  const met = list.filter((k) => k.met === true).length;
  return (
    <section className="card" data-card="kpi">
      <div className="card__head">
        <h3>분기 KPI</h3>
        <label className="row"><span className="hint">분기</span>
          <select className="input input--auto" value={q} aria-label="KPI 분기" onChange={(e) => setPicked(e.target.value)}>
            {quarters.map((x) => <option key={x} value={x}>{quarterLabel(x)}{x === quarterOf(asOf) ? ' (이번 분기)' : ''}</option>)}
          </select>
        </label>
      </div>
      <p className="hint">접수일이 {quarterLabel(q)}에 든 요청 <strong>{n}건</strong>으로 계산했습니다. 여섯 가지 가운데 {met}가지가 목표를 채웠습니다.</p>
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
      <Tip label="KPI 계산 기준"><p>비율 다섯 가지는 대장의 계산식과 같이 그 분기에 <strong>접수한 건 전체</strong>로 나눕니다. 평균처리 소요일은 <strong>끝난 건만</strong>으로 나눕니다 — 대장의 평균은 미완료 건을 1일로 넣어 실제보다 낮게 나오므로, 이 화면의 평균이 대장 값보다 높게 보일 수 있습니다. 목표는 ‘설정’에서 고칩니다.</p></Tip>
    </section>
  );
}

/** 6차 — 역할별 ‘내 할 일’. 접수 담당은 배정 전 · 미입력, 처리 담당은 내 담당, 관리자는 기한 넘김 · 미배정 */
function MyWork({ data, asOf }: { data: Data; asOf: string }) {
  const me = useMe();
  const s = data.settings;
  const open = byUrgency(data.tickets.filter((t) => t.status !== 'done'), s, asOf);
  const today = data.tickets.filter((t) => t.date === asOf);
  let title = '';
  let lead: ReactNode = null;
  let list: Ticket[] = [];
  let tiles: { label: string; value: number; tone?: 'ok' | 'warn' | 'bad'; sub: string }[] = [];
  if (me.role === 'intake') {
    const unassigned = open.filter((t) => t.status === 'received' || !t.dept);
    const blank = data.tickets.filter((t) => missing(t).length > 0);
    title = '배정을 기다리는 요청';
    lead = '접수한 요청을 처리 부서와 담당자에게 넘겨 주세요. 배정할 때 ‘구분’이 필수입니다.';
    list = unassigned;
    tiles = [
      { label: '오늘 접수', value: today.length, sub: asOf },
      { label: '배정 대기', value: unassigned.length, tone: unassigned.length ? 'warn' : 'ok', sub: '접수 상태 · 부서 미정' },
      { label: '미입력 항목 있는 건', value: blank.length, tone: blank.length ? 'warn' : 'ok', sub: '‘요청 관리’에서 확인' },
    ];
  } else if (me.role === 'handler') {
    const mine = me.name ? open.filter((t) => t.assignee === me.name) : [];
    const late = mine.filter((t) => urgency(t, s, asOf) === 'late');
    const soon = mine.filter((t) => urgency(t, s, asOf) === 'soon');
    const co = me.name ? open.filter((t) => t.assignee !== me.name && t.coDepts.includes(data.master.people.find((p) => p.name === me.name)?.dept ?? '__')) : [];
    title = me.name ? `${me.name} 님 담당 요청` : '내 담당 요청';
    lead = me.name ? '기한이 급한 순서입니다. 완료할 때 H/W · 확인자(오류 유형은 재발방지까지)가 필요합니다.' : '오른쪽 위(모바일은 ‘메뉴’)에서 사용자를 선택하면 내 담당 요청이 보입니다.';
    list = mine;
    tiles = [
      { label: '내 진행 건', value: mine.length, sub: '처리완료 전' },
      { label: '기한 넘김', value: late.length, tone: late.length ? 'bad' : 'ok', sub: `임박 ${soon.length}건` },
      { label: '협업 요청', value: co.length, sub: '우리 부서가 협업으로 들어간 건' },
    ];
  } else {
    const late = open.filter((t) => urgency(t, s, asOf) === 'late');
    const unassigned = open.filter((t) => !t.dept);
    title = '조치가 필요한 요청';
    lead = '기한을 넘긴 건과 배정되지 않은 건입니다.';
    list = [...late, ...unassigned.filter((t) => !late.includes(t))];
    tiles = [];
  }
  return (
    <section className="card mywork" data-card="mywork">
      <div className="card__head"><h3>{title} <span className="badge badge--blue">{ROLE_LABEL[me.role]}</span></h3></div>
      <p className="hint">{lead}</p>
      {tiles.length > 0 && <div className="stats stats--3">{tiles.map((x) => <Stat key={x.label} label={x.label} value={x.value} tone={x.tone} sub={x.sub} />)}</div>}
      {list.length === 0 ? <p className="hint">해당하는 요청이 없습니다.</p> : (
        <ul className="worklist">
          {list.slice(0, 10).map((t) => (
            <li key={t.id}>
              <button type="button" className="worklist__item" onClick={() => openTicket(t.id)}>
                <span className="worklist__no">{t.no}</span>
                <span className="worklist__body"><strong>{t.customer}</strong> {t.content}</span>
                <span className="worklist__meta"><StatusBadge s={t.status} /><DueBadge t={t} s={s} asOf={asOf} /></span>
              </button>
            </li>
          ))}
          {list.length > 10 && <li className="hint">외 {list.length - 10}건 — ‘요청 관리’에서 확인</li>}
        </ul>
      )}
    </section>
  );
}

export function Dashboard() {
  const { data, asOf, saveFailed } = useData();
  const me = useMe();
  const [notes, setNotes] = useStore<string[]>('notes', []);
  const s = data.settings;
  const sum = summarize(data, asOf);
  const month = asOf.slice(0, 7);
  const doneM = data.tickets.filter((t) => t.status === 'done' && t.doneDate.slice(0, 7) === month);
  const hoursM = Math.round(doneM.reduce((n, t) => n + t.hours, 0) * 10) / 10;
  const faultM = doneM.filter((t) => t.fault).length;
  const st = (x: string) => sum.open.filter((t) => t.status === x).length;

  // 최근 8주
  const ws = weekStart(asOf);
  const weeks = Array.from({ length: 8 }, (_, i) => weekOf(data, addDays(ws, -7 * (7 - i)), asOf));
  // 최근 4주 접수가 누구에게 몰렸는지
  const recent = data.tickets.filter((t) => t.date > addDays(asOf, -28) && t.date <= asOf);
  const byRecv = count(recent, (t) => t.receiver);
  const top = byRecv[0];
  const share = top && recent.length ? Math.round((top[1] / recent.length) * 100) : null;

  const depts = [...new Set([...data.master.depts.map((d) => d.name), ...data.tickets.map((t) => t.dept).filter(Boolean)])];
  const people = [...new Set(sum.open.map((t) => t.assignee).filter(Boolean))];
  const first = byUrgency(sum.open, s, asOf);

  return (
    <>
      <PageHead
        title="대시보드"
        lead={<>기준일 <strong>{asOf}</strong></>}
        right={<button type="button" className="btn no-print" onClick={() => window.print()}>인쇄</button>}
      />
      <SaveAlert on={saveFailed} />
      {notes.length > 0 && (
        <Notice tone="info">
          <strong>시스템이 새 버전으로 바뀌면서 저장된 데이터를 옮겼습니다.</strong>
          <ul className="plain">{notes.map((x, i) => <li key={i}>{x}</li>)}</ul>
          <button type="button" className="btn btn--sm" onClick={() => setNotes([])}>확인했습니다</button>
        </Notice>
      )}
      <MyWork data={data} asOf={asOf} />
      {!data.tickets.length && <Notice tone="info">요청이 없습니다. ‘접수’에서 첫 요청을 적거나, ‘설정’에서 예시 데이터를 다시 넣어 주세요.</Notice>}
      <Overview admin={me.role === 'admin'}>
      <div className="stats">
        <Stat label="진행 중" value={sum.open.length} sub={`접수 ${st('received')} · 담당 배정 ${st('assigned')} · 처리 중 ${st('working')}`} />
        <Stat label="기한 넘김" value={sum.late.length} tone={sum.late.length ? 'bad' : 'ok'} sub={`기한 임박 ${sum.soon.length}건 · 목표 기한 기준`} />
        <Stat label="고객 대기" value={sum.paused.length} tone={sum.paused.length ? 'warn' : undefined} sub="목표 기한 계산을 멈춘 건" />
        <Stat label="보류" value={sum.held.length} tone={sum.held.length ? 'warn' : undefined} sub="목표 기한 계산을 멈춘 건" />
      </div>
      <div className="stats">
        <Stat label="필수 항목이 빈 건" value={sum.incomplete.length} tone={sum.incomplete.length ? 'warn' : 'ok'} sub={(sum.incomplete.length ? '‘요청 관리’에서 ‘미입력 항목 있는 건만’' : '미입력 항목 없음') + (sum.noKind.length ? ` · 구분이 빈 건 ${sum.noKind.length}건` : '')} />
        <Stat label="고객확인 전 완료 건" value={sum.unchecked.length} tone={sum.unchecked.length ? 'warn' : 'ok'} sub={sum.unchecked.length ? '확인자를 입력하면 ‘확인’이 됩니다' : '모두 확인'} />
        <Stat label="이달 처리 공수" value={fmt(hoursM, 1) + '시간'} sub={`완료 ${doneM.length}건 · 고객사 귀책 ${faultM}건`} />
        <Stat label="접수 몰림 (최근 4주)" value={share == null ? '—' : share + '%'} tone={share != null && share >= 70 ? 'warn' : undefined} sub={top ? `${top[0]} ${top[1]}건 / 전체 ${recent.length}건` : '접수 없음'} />
      </div>

      <KpiCard data={data} asOf={asOf} />

      <section className="card">
        <div className="card__head"><h3>먼저 볼 요청</h3><span className="hint">목표 기한을 넘긴 건, 임박한 건 순서입니다. 접수번호를 누르면 그 건으로 갑니다.{first.length > FIRST ? ` 진행 중 ${first.length}건 가운데 먼저 볼 ${FIRST}건만 보입니다 — 나머지는 ‘요청 관리’에 있습니다.` : ''}</span></div>
        {first.length === 0 ? <p className="hint">진행 중인 요청이 없습니다.</p> : (
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th>접수번호</th><th className="l">접수일</th><th className="l">고객사</th><th className="l">요청내용</th><th className="l">주관 부서</th><th className="l">담당자</th><th className="c">상태</th><th>목표 기한</th><th className="l">기한일</th><th className="c">표시</th></tr></thead>
              <tbody>
                {first.slice(0, FIRST).map((t) => {
                  const r = slaOf(t, s, asOf);
                  return (
                    <tr key={t.id}>
                      <td><button type="button" className="linkbtn" onClick={() => openTicket(t.id)}>{t.no}</button></td>
                      <td className="l">{t.date}</td><td className="l">{t.customer}</td><td className="l wrapcell">{t.content}</td>
                      <td className="l">{t.dept || '배정 전'}</td><td className="l">{t.assignee || '-'}</td>
                      <td className="c"><StatusBadge s={t.status} /></td>
                      <td className={r.over ? 'is-neg' : ''}>{slaLine(t, s, asOf)}</td>
                      <td className="l">{r.due ?? '멈춤'}</td>
                      <td className="c"><DueBadge t={t} s={s} asOf={asOf} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card__head"><h3>최근 8주 접수 · 처리완료</h3><span className="hint">선은 그 주에 끝낸 건 가운데 대장의 지연여부가 ‘지연없음’인 비율입니다.</span></div>
        <Chart
          labels={weeks.map((w) => w.from.slice(5))}
          series={[
            { name: '접수', values: weeks.map((w) => w.received.length), kind: 'bar' },
            { name: '처리완료', values: weeks.map((w) => w.done.length), kind: 'bar', color: '#0f766e' },
            { name: '지연없음 %', values: weeks.map((w) => w.rate), axis: 'right', color: '#b45309' },
          ]}
        />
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
      </section>

      <div className="grid grid--2">
        <section className="card">
          <div className="card__head"><h3>부서별</h3><span className="hint">주관 부서 기준</span></div>
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th>부서</th><th>진행 중</th><th>기한 넘김</th><th>이달 완료</th><th>이달 공수</th><th>협업 참여</th></tr></thead>
              <tbody>
                {depts.map((d) => {
                  const mine = sum.open.filter((t) => t.dept === d);
                  const dm = doneM.filter((t) => t.dept === d);
                  return <tr key={d}><td>{d}</td><td>{mine.length}</td><td className={mine.some((t) => urgency(t, s, asOf) === 'late') ? 'is-neg' : ''}>{mine.filter((t) => urgency(t, s, asOf) === 'late').length}</td><td>{dm.length}</td><td>{fmt(dm.reduce((n, t) => n + t.hours, 0), 1)}</td><td>{data.tickets.filter((t) => t.status !== 'done' && t.coDepts.includes(d)).length}</td></tr>;
                })}
                <tr><td>배정 전</td><td>{sum.open.filter((t) => !t.dept).length}</td><td>{sum.open.filter((t) => !t.dept && urgency(t, s, asOf) === 'late').length}</td><td>-</td><td>-</td><td>-</td></tr>
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <div className="card__head"><h3>담당자별 진행 건 · 접수자별 접수</h3></div>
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
        </section>
      </div>
      </Overview>
    </>
  );
}

/** 6차 — 관리자는 전체 현황을 펼쳐 보고, 접수 · 처리 담당은 접어 둔다 */
function Overview({ admin, children }: { admin: boolean; children: ReactNode }) {
  if (admin) return <>{children}</>;
  return (
    <details className="card sec">
      <summary className="sec__head"><h3>전체 현황 · KPI</h3><span className="sec__sum">진행 건수 · 분기 KPI · 추이 · 부서별</span></summary>
      <div className="sec__body">{children}</div>
    </details>
  );
}
