import { useMemo, useState, type ReactNode } from 'react';
import { useStore } from '../lib/store';
import { Badge, ConfirmButton, Field, Notice, PageHead } from '../shell/ui';
import { CHECK, DELAY_OK_MAX, HW_NONE, PREVENT_TEMPLATES, PREVENT_TYPE, splitEquip, DELAY_PARTIAL_MAX, LEDGER_STATUS, STATUSES, STATUS_LABEL, byUrgency, isYmd, ledgerVals, missing, move, nextOf, slaOf, stageOf, urgency, type Stage, type Status, type Ticket, type Wait } from '../domain/as';
import { useData } from '../useData';
import { DueBadge, IntakeFields, KeptBadge, SaveAlert, Sel, StatusBadge, delayTone, isLedgerKept, slaLine } from './parts';

const FLOW: Stage[] = ['received', 'assigned', 'working', 'done'];

// 데이터는 한 곳(Requests)에서만 읽는다 — 상세가 따로 읽으면 고친 값이 목록에 닿지 않는다
function Detail({ t, back, ctx }: { t: Ticket; back: () => void; ctx: ReturnType<typeof useData> }) {
  const { data, setData, asOf, upTicket, saveFailed } = ctx;
  const s = data.settings;
  const m = data.master;
  const [on, setOn] = useState(asOf);
  const [note, setNote] = useState('');
  const [memo, setMemo] = useState('');
  const [err, setErr] = useState<{ why: string; missing: string[] } | null>(null);
  const set = (p: Partial<Ticket>) => upTicket({ ...t, ...p });
  const setDate = (k: 'startDate', v: string) => set({ [k]: v });
  const r = slaOf(t, s, asOf);
  const lv = ledgerVals(t, s);
  const miss = missing(t);
  const go = (to: Status) => {
    const res = move(t, to, on, note.trim());
    if (res.ok) { upTicket(res.t); setErr(null); setNote(''); } else setErr({ why: res.why, missing: res.missing });
  };
  const people = m.people.map((p) => p.name);
  const deptPeople = t.dept ? m.people.filter((p) => p.dept === t.dept).map((p) => p.name) : people;
  const stepAt = FLOW.indexOf(stageOf(t));
  const mark = t.status === 'held' ? ' · 보류' : t.status === 'waiting' ? ' · 고객 대기' : '';
  const label = (to: Status) => {
    if (t.status === 'held') return `보류 풀기 → ‘${STATUS_LABEL[to]}’`;
    if (to === 'held') return '‘보류’로 (기한 멈춤)';
    if (t.status === 'waiting') return `대기 풀기 → ‘${STATUS_LABEL[to]}’`;
    if (t.status === 'done') return '다시 열기 → ‘처리 중’';
    if (to === 'waiting') return '‘고객 대기’로 (기한 멈춤)';
    return `→ ${STATUS_LABEL[to]}`;
  };
  const spans: { kind: 'waits' | 'holds'; name: string; i: number; w: Wait }[] = [
    ...t.waits.map((w, i) => ({ kind: 'waits' as const, name: '고객 대기', i, w })),
    ...t.holds.map((w, i) => ({ kind: 'holds' as const, name: '보류', i, w })),
  ].sort((a, b) => a.w.from.localeCompare(b.w.from));
  const setFrom = (kind: 'waits' | 'holds', i: number, from: string) => set({ [kind]: t[kind].map((x, k) => (k === i ? { ...x, from } : x)) });

  const stage = stageOf(t);
  const openSpan = spans.some((x) => !x.w.to);
  const gateMark = (on: boolean) => (on && !t.ledgerFixed ? ' *' : '');

  return (
    <div className="detail">
      <PageHead
        title={`${t.no} · ${t.customer || '고객사 없음'}`}
        lead={t.content}
        right={<><StatusBadge s={t.status} /><DueBadge t={t} s={s} asOf={asOf} /><button type="button" className="btn" onClick={back}>목록으로</button></>}
      />
      <SaveAlert on={saveFailed} />

      {/* 6차: 상태와 다음 행동을 늘 위에 둔다(스크롤해도 따라온다) */}
      <section className="card actionbar">
        <ol className="flow" aria-label="상태 흐름">
          {FLOW.map((x, i) => <li key={x} className={i < stepAt ? 'is-past' : i === stepAt ? 'is-now' : ''}>{STATUS_LABEL[x]}{i === stepAt ? mark : ''}</li>)}
        </ol>
        {miss.length > 0 && <p className="actionbar__miss">이 단계에 필요한 항목: <strong>{miss.join(' · ')}</strong></p>}
        <div className="actionbar__row">
          <input className="input actionbar__date" type="date" value={on} aria-label="처리 날짜" title="상태를 옮기는 날짜" onChange={(e) => setOn(e.target.value)} />
          <input className="input actionbar__memo" value={note} aria-label="상태 메모" placeholder="메모 (고객 대기 · 보류 · 다시 열기 사유)" onChange={(e) => setNote(e.target.value)} />
          <div className="row">
            {nextOf(t).map((to) => <button key={to} type="button" className={'btn' + (to !== 'waiting' && to !== 'held' ? ' btn--pri' : '')} onClick={() => go(to)}>{label(to)}</button>)}
          </div>
        </div>
        {err && <Notice tone="bad">{err.why}{err.missing.length > 0 && <> 입력하지 않은 항목: <strong>{err.missing.join(' · ')}</strong></>}</Notice>}
      </section>

      <Sec title="접수 정보" open={stage === 'received'} sum={[t.type, t.priority, t.kind || '구분 미입력', t.hw || t.sw ? [t.hw, t.sw].filter(Boolean).join(' / ') : '장비 미입력'].filter(Boolean).join(' · ')}>
        <IntakeFields t={t} set={set} data={data} />
      </Sec>

      <Sec title="배정" open={stage === 'received' || stage === 'assigned'} sum={t.dept ? `${t.dept} · ${t.assignee || '담당자 미정'}${t.coDepts.length ? ` · 협업 ${t.coDepts.join(', ')}` : ''}` : '배정 전'}>
        <div className="form">
          <Field label="처리담당부서 (주관) *"><Sel label="처리담당부서" value={t.dept} options={m.depts.map((d) => d.name)} onChange={(v) => set({ dept: v, coDepts: t.coDepts.filter((d) => d !== v) })} /></Field>
          <Field label="담당자 *" hint={t.dept ? `${t.dept} 사람만 보입니다` : undefined}><Sel label="담당자" value={t.assignee} options={deptPeople} onChange={(v) => set({ assignee: v })} /></Field>
          <Field label={'구분' + gateMark(true)} hint="시스템 종류 · 배정할 때 필수"><Sel label="구분(배정)" value={t.kind} options={m.kinds} onChange={(v) => set({ kind: v })} /></Field>
        </div>
        <div className="field">
          <span className="field__label">협업 부서</span>
          <div className="row">
            {m.depts.filter((d) => d.name !== t.dept).map((d) => (
              <label key={d.id} className="checkline"><input type="checkbox" checked={t.coDepts.includes(d.name)} onChange={(e) => set({ coDepts: e.target.checked ? [...t.coDepts, d.name] : t.coDepts.filter((x) => x !== d.name) })} />{d.name}</label>
            ))}
            {m.depts.length < 2 && <span className="hint">‘기준 정보’에 부서를 더 넣으면 고를 수 있습니다.</span>}
          </div>
        </div>
      </Sec>

      <Sec title="처리" open={stage === 'working' || stage === 'done'} sum={t.result ? `${t.method || '방법 미입력'} · ${t.result}` : '처리 내용 미입력'}>
        <div className="form">
          <Field label="처리시작일" hint={isYmd(t.startDate) ? '기본값은 접수일입니다(대장과 같음)' : '비어 있으면 접수일부터 셉니다'}><input className="input" type="date" value={t.startDate} aria-label="처리시작일" onChange={(e) => setDate('startDate', e.target.value)} /></Field>
          <Field label="처리완료일" hint="‘처리완료’로 옮기면 채워집니다"><input className="input" type="date" value={t.doneDate} aria-label="처리완료일" disabled={t.status !== 'done'} onChange={(e) => e.target.value && set({ doneDate: e.target.value })} /></Field>
          <Field label="처리방법 *"><Sel label="처리방법" value={t.method} options={m.methods} onChange={(v) => set({ method: v })} /></Field>
          <Field label="처리 공수(시간) *"><input className="input input--num" inputMode="decimal" value={String(t.hours || '')} aria-label="처리 공수" placeholder="0" onChange={(e) => { const n = Number(e.target.value || 0); if (Number.isFinite(n) && n >= 0) set({ hours: n }); }} /></Field>
          <Field label={'확인자' + gateMark(true)} hint="고객 확인을 받은 사람 · 완료할 때 필수"><Sel label="확인자" value={t.checker} options={people} onChange={(v) => set({ checker: v })} /></Field>
        </div>
        {!splitEquip(t.hw).length && !t.ledgerFixed && (
          <p className="hint">완료하려면 ‘접수 정보’의 H/W 를 고르거나 ‘{HW_NONE}’을 선택해 주세요. <button type="button" className="linkbtn" onClick={() => set({ hw: HW_NONE })}>장비와 상관없는 요청 — ‘{HW_NONE}’으로</button></p>
        )}
        <Field label="처리결과 *"><textarea className="input area" rows={2} value={t.result} aria-label="처리결과" onChange={(e) => set({ result: e.target.value })} /></Field>
        <div className="field">
          <span className="field__label">재발방지{t.type === PREVENT_TYPE ? gateMark(true) : ' (선택)'} <span className="hint">{t.type === PREVENT_TYPE ? '‘오류’ 유형은 완료할 때 필수' : 'KPI ‘재발방지 조치 기록률’에 들어갑니다'}</span></span>
          <div className="row chips" role="group" aria-label="재발방지 문구 틀">
            {PREVENT_TEMPLATES.map((x) => <button key={x} type="button" className="chip" onClick={() => set({ prevent: t.prevent.trim() ? `${t.prevent.trim()} / ${x}` : x })}>+ {x}</button>)}
          </div>
          <textarea className="input area" rows={2} value={t.prevent} aria-label="재발방지" onChange={(e) => set({ prevent: e.target.value })} />
        </div>
        <div className="form">
          <label className="checkline"><input type="checkbox" checked={t.fault} onChange={(e) => set({ fault: e.target.checked })} />고객사 귀책(회신 지연 · 사용 잘못 등)</label>
          {t.fault && <Field label="귀책 사유"><input className="input" value={t.faultNote} aria-label="귀책 사유" onChange={(e) => set({ faultNote: e.target.value })} /></Field>}
        </div>
      </Sec>

      <Sec title="고객 대기 · 보류 구간" open={openSpan} sum={spans.length ? `${spans.length}건${openSpan ? ' · 지금 멈춤' : ''}` : '없음'}>
        {spans.length === 0 ? <p className="hint">고객 대기나 보류로 둔 적이 없습니다.</p> : (
          <div className="tablewrap">
            <table className="tbl">
              <thead><tr><th>종류</th><th className="l">시작</th><th className="l">풀린 날</th><th className="l">메모</th></tr></thead>
              <tbody>
                {spans.map((x) => (
                  <tr key={x.kind + x.i}>
                    <td>{x.name}</td>
                    <td className="l"><input className="cellin" style={{ textAlign: 'left' }} type="date" value={x.w.from} aria-label={`${x.name} 시작 ${x.i + 1}`} onChange={(e) => e.target.value && setFrom(x.kind, x.i, e.target.value)} /></td>
                    <td className="l">{x.w.to || <Badge tone="warn">{x.kind === 'waits' ? '대기 중' : '보류 중'}</Badge>}</td>
                    <td className="l wrapcell">{x.w.note || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">고객 대기와 보류는 건 다음 날부터 푼 날까지를 목표 기한에서 뺍니다. AS대장의 ‘SLA(일)’에는 쓰지 않습니다.</p>
      </Sec>

      <Sec title="이력" open sum={`${t.logs.length}건`}>
        <ul className="logs">
          {t.logs.map((l, i) => <li key={i}><span className="nowrap">{l.at}</span><span>{l.text}</span></li>)}
          {t.logs.length === 0 && <li><span>기록이 없습니다.</span></li>}
        </ul>
        <div className="row">
          <input className="input" style={{ flex: 1, minWidth: 180 }} value={memo} aria-label="이력 메모" placeholder="통화 · 방문 내용 등을 기록합니다" onChange={(e) => setMemo(e.target.value)} />
          <button type="button" className="btn" disabled={!memo.trim()} onClick={() => { set({ logs: [...t.logs, { at: asOf, text: memo.trim() }] }); setMemo(''); }}>이력 추가</button>
        </div>
      </Sec>

      <Sec title="AS대장 반영 값 · 목표 기한 계산" open={false} sum={`대장 지연여부 ${lv.delay || '-'} · 고객확인 ${lv.ok} · 적합성 ${lv.fit} · 목표 ${r.sla}일 중 ${r.net}일`}>
        <div className="grid grid--2">
          <div className="stack" data-card="ledger">
            <div className="card__head"><h4>AS대장에 나가는 값</h4><span className="row"><KeptBadge t={t} /><Badge tone={delayTone(lv.delay)}>{lv.delay || '-'}</Badge></span></div>
            <dl className="kv">
              <dt>상태</dt><dd>{LEDGER_STATUS[t.status]}{LEDGER_STATUS[t.status] !== STATUS_LABEL[t.status] ? ` — 시스템의 ‘${STATUS_LABEL[t.status]}’` : ''}</dd>
              <dt>SLA(일)</dt><dd><strong>{lv.days == null ? '-' : lv.days + '일'}</strong> — {isYmd(t.startDate) ? '처리시작일' : '접수일(처리시작일이 비어 있음)'}부터 처리완료일까지(주말 제외{s.ledgerHolidays ? ' · 쉬는 날 제외' : ''}, 시작일과 완료일 포함)</dd>
              <dt>지연여부</dt><dd>{lv.delay || '날짜를 읽을 수 없어 정하지 못함'} — {DELAY_OK_MAX}일 이하 지연없음 · {DELAY_PARTIAL_MAX}일 이하 일부지연 · 그보다 길면 완전지연</dd>
              <dt>고객확인</dt><dd>{lv.ok} — 처리완료일과 확인자가 모두 있으면 ‘확인’</dd>
              <dt>적합성</dt><dd>{lv.fit} — 미확인이거나 완료일이 없거나 보류이면 ‘부적합’</dd>
            </dl>
            {lv.fixed && (
              <div className="stack">
                <p className="hint"><strong>대장 값 유지</strong> — 기존 대장에서 가져온 끝난 건이라, 대장에 적혀 있던 ‘SLA(일)’ · ‘지연여부’ · ‘고객확인’ · ‘적합성’을 그대로 씁니다.</p>
                <div className="row"><ConfirmButton className="btn btn--sm" label="대장의 값을 놓고 다시 계산" confirm="보고한 실적과 숫자가 달라질 수 있습니다 — 다시 누르면 다시 계산" onConfirm={() => set({ ledgerFixed: false, logs: [...t.logs, { at: asOf, text: '기존 대장의 값을 놓고 다시 계산하도록 바꿈' }] })} /></div>
              </div>
            )}
          </div>
          <div className="stack" data-card="target">
            <div className="card__head"><h4>목표 기한 <span className="hint">내부 관리용</span></h4>{t.status !== 'done' && <DueBadge t={t} s={s} asOf={asOf} />}</div>
            <dl className="kv">
              <dt>목표</dt><dd>{r.sla}일 ({s.bizDays ? '영업일' : '달력일'})</dd>
              <dt>경과일</dt><dd>{r.elapsed}일 — 접수 다음 날부터 {t.status === 'done' ? '처리완료일' : '기준일 ' + asOf}까지</dd>
              <dt>대기 · 보류로 뺀 날</dt><dd>{r.waited}일</dd>
              <dt>소요일</dt><dd><strong>{r.net}일</strong>{r.over > 0 ? ` — ${r.over}일 넘김` : ` — ${r.left}일 남음`}</dd>
              <dt>기한일</dt><dd>{r.due ?? (t.status === 'held' ? '보류 중이라 멈춰 있습니다' : '고객 대기 중이라 멈춰 있습니다')}</dd>
            </dl>
          </div>
        </div>
      </Sec>

      <div className="row">
        <button type="button" className="btn" onClick={back}>목록으로</button>
        <ConfirmButton label="이 요청 삭제" confirm="다시 누르면 삭제됩니다" onConfirm={() => { setData((d) => ({ ...d, tickets: d.tickets.filter((x) => x.id !== t.id) })); back(); }} />
      </div>
    </div>
  );
}

/** 접었다 펴는 구역 — 닫혀 있을 때는 한 줄 요약을 보여 준다 */
function Sec({ title, sum, open, children }: { title: string; sum?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="card sec" open={open}>
      <summary className="sec__head"><h3>{title}</h3>{sum && <span className="sec__sum">{sum}</span>}</summary>
      <div className="sec__body">{children}</div>
    </details>
  );
}

type Filter = { status: string; dept: string; customer: string; q: string; late: boolean; blank: boolean; unchecked?: boolean; noKind?: boolean };
/** 한 쪽에 보이는 줄 수 — 기존 대장 천여 건을 가져와도 화면이 느려지지 않게 나눠 그린다 */
export const PAGE = 50;

export function Requests() {
  const ctx = useData();
  const { data, asOf, upTicket, saveFailed } = ctx;
  const s = data.settings;
  const [sel, setSel] = useStore<string>('sel', '');
  const [page, setPage] = useState(0);
  const [f, setF] = useStore<Filter>('filter', { status: 'open', dept: '', customer: '', q: '', late: false, blank: false, unchecked: false });
  const cur = data.tickets.find((t) => t.id === sel);
  const setFilter = (n: Filter) => { setF(n); setPage(0); };
  // 거르고 줄 세우는 일은 데이터나 조건이 바뀔 때만 다시 한다
  const rows = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    const list = data.tickets.filter((t) =>
      (f.status === '' || (f.status === 'open' ? t.status !== 'done' : t.status === f.status)) &&
      (!f.dept || t.dept === f.dept || t.coDepts.includes(f.dept)) &&
      (!f.customer || t.customer === f.customer) &&
      (!f.late || (t.status === 'done' ? slaOf(t, s, asOf).over > 0 : urgency(t, s, asOf) === 'late')) &&
      (!f.blank || missing(t).length > 0) &&
      (!f.unchecked || (t.status === 'done' && ledgerVals(t, s).ok === CHECK.no)) &&
      (!f.noKind || !t.kind.trim()) &&
      (!q || [t.no, t.customer, t.requester, t.content, t.kind, t.hw, t.sw, t.assignee, t.result].join(' ').toLowerCase().includes(q)));
    const open = byUrgency(list.filter((t) => t.status !== 'done'), s, asOf);
    const done = list.filter((t) => t.status === 'done').sort((a, b) => b.doneDate.localeCompare(a.doneDate) || b.no.localeCompare(a.no));
    return [...open, ...done];
  }, [data.tickets, f, s, asOf]);
  const open = (id: string) => { setSel(id); window.scrollTo(0, 0); };
  // 6차: 넓은 화면에서는 왼쪽에 목록을 두고 오른쪽에 상세를 연다(목록을 오가지 않고 다음 건으로)
  if (cur) {
    const side = rows.some((t) => t.id === cur.id) ? rows : [cur, ...rows];
    return (
      <div className="split">
        <aside className="split__list" aria-label="요청 목록">
          <p className="split__count">{rows.length}건 · 현재 조건</p>
          {side.slice(0, 200).map((t) => (
            <button key={t.id} type="button" className={'mini' + (t.id === cur.id ? ' is-on' : '')} aria-current={t.id === cur.id ? 'true' : undefined} onClick={() => open(t.id)}>
              <span className="mini__top"><strong>{t.no}</strong><StatusBadge s={t.status} /></span>
              <span className="mini__cust">{t.customer}</span>
              <span className="mini__text">{t.content}</span>
              <span className="mini__due"><DueBadge t={t} s={s} asOf={asOf} /></span>
            </button>
          ))}
        </aside>
        <div className="split__main"><Detail t={cur} ctx={ctx} back={() => { setSel(''); window.scrollTo(0, 0); }} /></div>
      </div>
    );
  }

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE, (at + 1) * PAGE);
  const noKindAll = data.tickets.filter((t) => !t.kind.trim()).length;
  const pager = pages > 1 && (
    <div className="row pager" role="group" aria-label="쪽 넘기기">
      <button type="button" className="btn btn--sm" disabled={at === 0} onClick={() => setPage(at - 1)}>이전</button>
      <label className="row"><span className="hint">쪽</span>
        <select className="input input--auto" value={at} aria-label="쪽 선택" onChange={(e) => setPage(Number(e.target.value))}>
          {Array.from({ length: pages }, (_, i) => <option key={i} value={i}>{i + 1} / {pages}</option>)}
        </select>
      </label>
      <button type="button" className="btn btn--sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>다음</button>
      <span className="hint">{at * PAGE + 1}~{Math.min(rows.length, (at + 1) * PAGE)}번째 줄 · 한 쪽에 {PAGE}줄</span>
    </div>
  );

  return (
    <>
      <PageHead title="요청 관리" lead="접수번호를 누르면 상세가 열립니다." right={<a className="btn btn--pri" href="#/new">신규 접수</a>} />
      <SaveAlert on={saveFailed} />
      <section className="card">
        <div className="form">
          <Field label="상태">
            <select className="input" value={f.status} aria-label="상태 거르기" onChange={(e) => setFilter({ ...f, status: e.target.value })}>
              <option value="open">진행 중 모두</option><option value="">전체</option>
              {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
            </select>
          </Field>
          <Field label="부서(주관 · 협업)"><Sel label="부서 거르기" value={f.dept} options={data.master.depts.map((d) => d.name)} empty="전체" onChange={(v) => setFilter({ ...f, dept: v })} /></Field>
          <Field label="고객사"><Sel label="고객사 거르기" value={f.customer} options={data.master.customers.map((c) => c.name)} empty="전체" onChange={(v) => setFilter({ ...f, customer: v })} /></Field>
          <Field label="찾기"><input className="input" value={f.q} aria-label="찾기" placeholder="번호 · 내용 · 장비 · 담당자" onChange={(e) => setFilter({ ...f, q: e.target.value })} /></Field>
        </div>
        <div className="row">
          <label className="checkline"><input type="checkbox" checked={f.late} onChange={(e) => setFilter({ ...f, late: e.target.checked })} />목표 기한을 넘긴 건만</label>
          <label className="checkline"><input type="checkbox" checked={f.blank} onChange={(e) => setFilter({ ...f, blank: e.target.checked })} />미입력 항목 있는 건만</label>
          <label className="checkline"><input type="checkbox" checked={!!f.unchecked} onChange={(e) => setFilter({ ...f, unchecked: e.target.checked })} />고객확인 전인 완료 건만</label>
          <label className="checkline"><input type="checkbox" checked={!!f.noKind} onChange={(e) => setFilter({ ...f, noKind: e.target.checked })} />구분이 빈 건만</label>
          <span className="hint">{rows.length}건 / 전체 {data.tickets.length}건{noKindAll > 0 ? ` · 구분이 빈 건 ${noKindAll}건` : ''}</span>
        </div>
      </section>
      {f.noKind && rows.length > 0 && <Notice tone="info">‘구분’은 대장에서 가장 자주 빠지는 칸입니다. 아래 표의 ‘구분’ 칸에서 바로 선택하면 그 건은 이 목록에서 빠집니다.</Notice>}
      {pager}
      {rows.length === 0 ? <Notice tone="info">조건에 맞는 요청이 없습니다.</Notice> : (
        <div className="tablewrap tablewrap--list">
          <table className="tbl">
            <thead><tr><th>접수번호</th><th className="l">접수일</th><th className="l">고객사</th><th className="l">요청내용</th><th className="l">구분</th><th className="c">유형</th><th className="c">우선순위</th><th className="l">주관 부서</th><th className="l">담당자</th><th className="c">상태</th><th>목표 기한</th><th className="c">표시</th><th className="l">미입력 항목</th></tr></thead>
            <tbody>
              {shown.map((t) => {
                const miss = missing(t);
                return (
                  <tr key={t.id}>
                    <td><button type="button" className="linkbtn" onClick={() => open(t.id)}>{t.no}</button></td>
                    <td className="l">{t.date}</td><td className="l">{t.customer}</td><td className="l wrapcell">{t.content}</td>
                    <td className={'l' + (t.kind.trim() ? '' : ' pickcell')}>{t.kind.trim() ? t.kind : <Sel label={`${t.no} 구분 선택`} value="" options={data.master.kinds} empty="구분 선택" onChange={(v) => v && upTicket({ ...t, kind: v })} />}</td>
                    <td className="c">{t.type || '-'}</td><td className="c">{t.priority || '-'}</td>
                    <td className="l">{t.dept || '배정 전'}{t.coDepts.length > 0 && <span className="hint"> +{t.coDepts.length}</span>}</td><td className="l">{t.assignee || '-'}</td>
                    <td className="c"><StatusBadge s={t.status} /></td>
                    <td className={slaOf(t, s, asOf).over ? 'is-neg' : ''}>{slaLine(t, s, asOf)}</td>
                    <td className="c"><DueBadge t={t} s={s} asOf={asOf} />{isLedgerKept(t) && <> <KeptBadge t={t} /></>}</td>
                    <td className="l">{miss.length ? <Badge tone="warn">{miss.join(' · ')}</Badge> : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {/* 6차: 모바일 — 표 대신 카드 */}
      {rows.length > 0 && (
        <div className="tcards">
          {shown.map((t) => {
            const miss = missing(t);
            return (
              <button key={t.id} type="button" className="tcard" onClick={() => open(t.id)}>
                <span className="tcard__top"><strong>{t.no}</strong><span className="row"><StatusBadge s={t.status} /><DueBadge t={t} s={s} asOf={asOf} /></span></span>
                <span className="tcard__cust">{t.customer} · {t.kind || '구분 미입력'}</span>
                <span className="tcard__text">{t.content}</span>
                <span className="tcard__meta">{t.date} · {t.dept || '배정 전'}{t.assignee ? ` · ${t.assignee}` : ''} · {slaLine(t, s, asOf)}</span>
                {miss.length > 0 && <span className="tcard__miss">미입력: {miss.join(' · ')}</span>}
              </button>
            );
          })}
        </div>
      )}
      {pager}
    </>
  );
}
