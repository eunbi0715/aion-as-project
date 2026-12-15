import { useMemo } from 'react';
import { addDays, download } from '../lib/io';
import { useStore } from '../lib/store';
import { Badge, CopyButton, PageHead, PromptBox, Stat } from '../shell/ui';
import { ResultCheck } from '../shell/ResultCheck';
import { weekStart } from '../domain/as';
import { kpiMet, kpiTarget, kpiValue, quarterLabel } from '../domain/kpi';
import { polishChecks, polishPrompt, weekOf, weeklyText } from '../domain/report';
import { useData } from '../useData';

function Pairs({ title, rows, total }: { title: string; rows: [string, number][]; total: number }) {
  return (
    <div className="tablewrap">
      <table className="tbl">
        <thead><tr><th>{title}</th><th>건</th><th>비율</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={3} className="l">접수가 없습니다.</td></tr>}
          {rows.map(([k, n]) => <tr key={k}><td>{k}</td><td>{n}</td><td>{Math.round((n / total) * 100)}%</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

export function Weekly() {
  const { data, asOf } = useData();
  const [fromRaw, setFrom] = useStore<string>('week', '');
  const from = weekStart(fromRaw || asOf);
  const w = useMemo(() => weekOf(data, from, asOf), [data, from, asOf]);
  const text = useMemo(() => weeklyText(w, data, asOf), [w, data, asOf]);
  const prompt = useMemo(() => polishPrompt(w, data, asOf), [w, data, asOf]);
  const checks = useMemo(() => polishChecks(w, data, asOf), [w, data, asOf]);
  const future = from > asOf;

  return (
    <>
      <PageHead
        title="주간 리포트"
        lead="주간 접수 · 처리 현황과 보고용 요약문을 자동으로 만듭니다."
        right={(
          <>
            <button type="button" className="btn" onClick={() => setFrom(addDays(from, -7))}>앞 주</button>
            <label className="row"><span className="hint">주</span><input className="input input--auto" type="date" value={from} aria-label="주 선택" onChange={(e) => e.target.value && setFrom(weekStart(e.target.value))} /></label>
            <button type="button" className="btn" disabled={addDays(from, 7) > asOf} onClick={() => setFrom(addDays(from, 7))}>다음 주</button>
            <button type="button" className="btn" onClick={() => setFrom('')}>이번 주</button>
          </>
        )}
      />
      <p className="hint">{w.from} (월) ~ {w.to} (일){future ? ' — 아직 오지 않은 주입니다.' : w.to > asOf ? ` — 이번 주는 기준일 ${asOf} 까지의 값입니다.` : ''}</p>
      <div className="stats">
        <Stat label="접수" value={w.received.length} sub={`진행 중 ${w.carried.length}건 (주말 기준)`} />
        <Stat label="처리완료" value={w.done.length} sub={`공수 ${w.hours}시간`} />
        <Stat label="지연없음 비율" value={w.rate == null ? '—' : w.rate + '%'} tone={w.rate == null ? undefined : w.rate >= data.settings.kpi.okRate ? 'ok' : 'warn'} sub={`지연없음 ${w.ok} · 일부지연 ${w.partial} · 완전지연 ${w.full}`} />
        <Stat label="목표 기한 넘긴 진행 건" value={w.overdue.length} tone={w.overdue.length ? 'bad' : 'ok'} sub={`고객 대기 ${w.waiting.length}건 · 보류 ${w.held.length}건`} />
      </div>

      <section className="card">
        <div className="card__head">
          <h3>리포트 글</h3>
          <div className="row">
            <CopyButton text={text} label="글 복사" className="btn btn--pri" />
            <button type="button" className="btn" onClick={() => download(`AS주간리포트_${w.from}.txt`, text)}>파일 다운로드</button>
            <button type="button" className="btn no-print" onClick={() => window.print()}>인쇄</button>
          </div>
        </div>
        <pre className="pre">{text}</pre>
      </section>

      <div className="grid grid--2">
        <Pairs title="요청유형" rows={w.byType} total={w.received.length} />
        <Pairs title="구분" rows={w.byKind} total={w.received.length} />
        <Pairs title="처리담당부서" rows={w.byDept} total={w.received.length} />
        <Pairs title="고객사" rows={w.byCustomer} total={w.received.length} />
        <Pairs title="접수자" rows={w.byReceiver} total={w.received.length} />
      </div>

      <section className="card" data-card="kpi">
        <div className="card__head"><h3>분기 KPI — {quarterLabel(w.quarter)}</h3><span className="hint">접수일이 이 분기에 든 요청으로 계산한 값입니다. 리포트 글 8번에 그대로 들어갑니다.</span></div>
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>지표</th><th>값</th><th>목표</th><th className="c">달성</th></tr></thead>
            <tbody>
              {w.kpi.map((k) => <tr key={k.id}><td>{k.name}</td><td><strong>{kpiValue(k)}</strong></td><td>{kpiTarget(k)}</td><td className="c"><Badge tone={k.met == null ? 'mute' : k.met ? 'ok' : 'bad'}>{kpiMet(k)}</Badge></td></tr>)}
            </tbody>
          </table>
        </div>
      </section>

      <details className="card sec">
        <summary className="sec__head"><h3>AI로 회의 보고서 다듬기</h3><span className="sec__sum">선택 · 수치는 그대로 두고 문장만 정리</span></summary>
        <div className="sec__body">
          <PromptBox
            title="AI 요청문"
            text={prompt}
            rows={12}
            note="요청문을 복사해 사내 AI 도구에 붙여 넣고, 받은 답변을 아래에 붙여 넣으면 수치가 바뀌지 않았는지 점검합니다."
          />
          <ResultCheck storeKey={'polish_' + w.from} checks={checks} />
        </div>
      </details>
    </>
  );
}
