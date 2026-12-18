import { useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, download } from '../lib/io';
import { BarRow, CopyButton, KpiBar, PromptBox, Stat } from '../shell/ui';
import { ResultCheck } from '../shell/ResultCheck';
import { missing, slaOf, weekStart, type Ticket } from '../domain/as';
import { kpiMet, kpiTarget, kpiValue, quarterLabel } from '../domain/kpi';
import { polishChecks, polishPrompt, weekOf, weeklyText } from '../domain/report';
import { byVerdict, weeklyJudgeText } from '../domain/notify';
import { useData } from '../useData';
import { kpiBarOf, openTicket } from './parts';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
/** 지난 주와의 차이 — +3 · −2 · 0 */
const diff = (a: number, b: number) => (a === b ? '같음' : a > b ? `+${a - b}` : `−${b - a}`);

function Pairs({ title, rows, total }: { title: string; rows: [string, number][]; total: number }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <div className="mix">
      <h4 className="mix__title">{title}</h4>
      {rows.length === 0 ? <p className="hint">접수가 없습니다.</p> : rows.map(([k, n]) => (
        <BarRow key={k} name={k || '(미입력)'} pct={(n / max) * 100} value={`${n}건 · ${Math.round((n / total) * 100)}%`} />
      ))}
    </div>
  );
}

export function Weekly() {
  const { data, asOf } = useData();
  const s = data.settings;
  const thisWeek = weekStart(asOf);
  // 기본은 지난 주(끝난 주, 가이드 RPT-01) — 화면을 열 때마다 지난 주에서 시작한다(고른 주를 저장해 두지 않는다)
  const [fromRaw, setFrom] = useState('');
  const from = fromRaw ? weekStart(fromRaw) : addDays(thisWeek, -7);
  const [full, setFull] = useState(false);
  const w = useMemo(() => weekOf(data, from, asOf), [data, from, asOf]);
  const prev = useMemo(() => weekOf(data, addDays(from, -7), asOf), [data, from, asOf]);
  // 1~8번(weeklyText)은 그대로 두고, 4단계의 9 · 10번(판정별 접수 · 유상 공수)을 뒤에 붙인다
  const text = useMemo(() => `${weeklyText(w, data, asOf)}\n\n${weeklyJudgeText(w)}`, [w, data, asOf]);
  const prompt = useMemo(() => polishPrompt(w, data, asOf), [w, data, asOf]);
  const checks = useMemo(() => polishChecks(w, data, asOf), [w, data, asOf]);
  const future = from > asOf;
  const isThis = from === thisWeek;
  const tag = future ? '다음 주' : isThis ? '이번 주 · 진행 중' : from === addDays(thisWeek, -7) ? '지난 주' : `${Math.round((Date.parse(thisWeek) - Date.parse(from)) / 6048e5)}주 전`;
  const at = w.to < asOf ? w.to : asOf;       // 그 주의 ‘현재’ — 지난 주는 주말, 이번 주는 기준일(weekOf 와 같다)
  const met = w.kpi.filter((k) => k.met).length;
  const top = w.byReceiver[0];

  // 확인이 필요한 건 — 리포트 글 3 · 4 · 7번과 같은 목록
  const overOf = (t: Ticket) => slaOf({ ...t, status: t.status === 'done' ? 'working' : t.status, doneDate: '' }, s, at).over;
  const follow: { label: string; t: Ticket; right: string; tone?: 'late' | 'soon' }[] = [
    ...w.overdue.map((t) => ({ label: '기한 넘김', t, right: `${overOf(t)}일 넘김`, tone: 'late' as const })),
    ...w.waiting.map((t) => ({ label: '고객 대기', t, right: '기한 멈춤' })),
    ...w.held.map((t) => ({ label: '보류', t, right: '기한 멈춤' })),
    ...w.incomplete.map((t) => ({ label: '미입력 항목', t, right: missing(t).join(' · '), tone: 'soon' as const })),
  ];

  return (
    <>
      {/* 1안: 리포트 페이지의 [주간 보고] 탭 — 제목은 리포트 페이지가 쓰고, 여기는 주 이동 줄만 */}
      <div className="row weekbar" data-weekbar>
        <div className="weeknav" role="group" aria-label="주 이동">
          <button type="button" className="btn--icon" aria-label="앞 주" onClick={() => setFrom(addDays(from, -7))}><ChevronLeft size={18} strokeWidth={1.7} /></button>
          <span className="weeknav__range">{w.from} ({DOW[1]}) ~ {w.to.slice(5)} ({DOW[0]})<span className="weeknav__tag">{tag}</span></span>
          <button type="button" className="btn--icon" aria-label="다음 주" disabled={addDays(from, 7) > asOf} onClick={() => setFrom(addDays(from, 7))}><ChevronRight size={18} strokeWidth={1.7} /></button>
        </div>
        <button type="button" className={'btn' + (isThis ? ' is-on' : '')} aria-pressed={isThis} onClick={() => setFrom(isThis ? '' : thisWeek)}>{isThis ? '지난 주로' : '이번 주 (진행 중)'}</button>
      </div>
      {(future || isThis) && <p className="hint">{future ? '아직 오지 않은 주입니다.' : `이번 주는 기준일 ${asOf} 까지의 값입니다(진행 중).`}</p>}

      <div className="grid grid--main">
        <div className="stack stack--cards">
          <div className="stats">
            <Stat label="접수" value={<>{w.received.length}건</>} sub={<>지난 주 {prev.received.length}건 · {diff(w.received.length, prev.received.length)}</>} />
            <Stat label="처리완료" value={<>{w.done.length}건</>} sub={<>지난 주 {prev.done.length}건 · {diff(w.done.length, prev.done.length)}</>} />
            <Stat label="지연없음 비율" value={<>{w.rate == null ? '—' : w.rate + '%'}</>} sub={<>처리완료 {w.done.length}건 중 {w.ok}건</>} />
            <Stat label="평균 처리 소요일" value={<>{w.avgDays == null ? '—' : w.avgDays + '일'}</>} sub={<>공수 합계 {w.hours}시간</>} />
          </div>

          <section className="card" data-card="mix">
            <div className="card__head"><h3>이 주 접수 구성</h3><span className="hint">접수 {w.received.length}건 기준</span></div>
            <div className="mixgrid">
              <Pairs title="요청유형" rows={w.byType} total={w.received.length} />
              <Pairs title="구분" rows={w.byKind} total={w.received.length} />
              <Pairs title="처리담당부서" rows={w.byDept} total={w.received.length} />
              <Pairs title="고객사" rows={w.byCustomer} total={w.received.length} />
              <Pairs title="판정" rows={byVerdict(w.received)} total={w.received.length} />
            </div>
            {top && (
              <p className="infoline">
                <span className="hint">접수자</span> {w.byReceiver.map(([k, n], i) => <span key={k}>{i ? ' · ' : ' '}{k || '(미입력)'} {n}건{i === 0 && w.topShare != null ? ` (${w.topShare}%)` : ''}</span>)}
                {w.topShare != null && w.topShare >= 50 && w.received.length > 1 && <span className="due--soon"> · 한 사람에게 접수가 몰려 있습니다</span>}
              </p>
            )}
          </section>

          <section className="card" data-card="follow">
            <div className="card__head"><h3>확인이 필요한 건</h3><span className="hint">{at === asOf ? '기준일' : '주말'} {at.slice(5)} 현재</span></div>
            {follow.length === 0 ? <p className="hint">확인이 필요한 건이 없습니다.</p> : (
              <ul className="follow">
                {follow.map((x) => (
                  <li key={x.label + x.t.id}>
                    <span className="follow__label">{x.label}</span>
                    <button type="button" className="linkbtn follow__no" onClick={() => openTicket(x.t.id)}>{x.t.no}</button>
                    <span className="follow__text">{x.t.customer} · {x.t.content}</span>
                    <span className={'follow__right' + (x.tone ? ' due--' + x.tone : '')}>{x.right}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" data-card="kpi">
            <div className="card__head"><h3>분기 KPI · {quarterLabel(w.quarter)}</h3><span className="hint">목표 달성 {met} / {w.kpi.length} · 요약문 8번에 포함</span></div>
            <div className="kpigrid">
              {w.kpi.map((k) => { const b = kpiBarOf(k); return <KpiBar key={k.id} name={<span title={k.how}>{k.name}</span>} value={kpiValue(k)} pct={b.pct} target={b.target} sub={`목표 ${kpiTarget(k)} · ${kpiMet(k)}`} />; })}
            </div>
          </section>
        </div>

        <aside className="stack stack--cards">
          <section className="card" data-card="text">
            <div className="card__head">
              <h3>보고용 요약문</h3>
              <div className="row">
                <button type="button" className="btn no-print" onClick={() => window.print()}>인쇄</button>
                <button type="button" className="btn" onClick={() => download(`AS주간리포트_${w.from}.txt`, text)}>파일</button>
                <CopyButton text={text} label="복사" className="btn btn--pri" />
              </div>
            </div>
            <pre className={'pre pre--report' + (full ? ' is-full' : '')}>{text}</pre>
            <button type="button" className="linkbtn morebtn" aria-expanded={full} onClick={() => setFull(!full)}>{full ? '접기' : '전체 보기'}<ChevronDown size={14} strokeWidth={1.7} aria-hidden="true" /></button>
            <p className="hint">수치는 시스템이 계산한 값 그대로 들어갑니다. 복사해 메일이나 팀즈에 붙여 넣으세요.</p>
          </section>
          <details className="card sec">
            <summary className="sec__head"><h3>AI로 회의 보고서 다듬기</h3><span className="sec__sum">선택 · 문장만 정리하고 수치는 그대로 둡니다</span><ChevronDown className="sec__chev" size={16} strokeWidth={1.7} aria-hidden="true" /></summary>
            <div className="sec__body">
              <PromptBox title="AI 요청문" text={prompt} rows={12} note="AI 요청문을 복사해 사내 AI 도구에 붙여 넣고, 받은 답변을 아래에 붙여 넣으면 수치가 바뀌지 않았는지 점검합니다." />
              <ResultCheck storeKey={'polish_' + w.from} checks={checks} />
            </div>
          </details>
        </aside>
      </div>
    </>
  );
}
