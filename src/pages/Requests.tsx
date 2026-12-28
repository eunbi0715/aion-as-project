import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, SquarePlus } from 'lucide-react';
import { useStore } from '../lib/store';
import { Badge, ConfirmButton, Field, Notice, PageHead } from '../shell/ui';
import { CHECK, DELAY_OK_MAX, HW_NONE, PREVENT_TEMPLATES, PREVENT_TYPE, splitEquip, DELAY_PARTIAL_MAX, LEDGER_STATUS, STATUSES, STATUS_LABEL, byUrgency, isYmd, ledgerVals, missing, move, nextOf, slaOf, stageOf, urgency, type Stage, type Status, type Ticket, type Wait } from '../domain/as';
import { equipsFor } from '../domain/master';
import { atSite } from '../domain/contract';
import { VERDICTS, VERDICT_LABEL, changeVerdict, confirmVerdict, isPaid, judgedOnTemp, type Verdict } from '../domain/judge';
import { useData } from '../useData';
import { useMe } from '../me';
import { DueText, IntakeFields, KeptBadge, SaveAlert, Sel, StatusBadge, VerdictBadge, delayTone, dueOf, isLedgerKept, slaLine } from './parts';
import { CustomerPick } from './CustomerPick';

const FLOW: Stage[] = ['received', 'assigned', 'working', 'done'];
const DUE_TONE = { late: 'bad', soon: 'warn', ok: 'mute', mute: 'mute' } as const;

/** 상세 머리의 기한 알약 — 판단 한 줄(2일 넘김 · 오늘 마감 …) */
function DuePill({ t, s, asOf }: { t: Ticket; s: Parameters<typeof dueOf>[1]; asOf: string }) {
  const d = dueOf(t, s, asOf);
  return <Badge tone={DUE_TONE[d.tone]}>{d.text}</Badge>;
}

// 데이터는 한 곳(Requests)에서만 읽는다 — 상세가 따로 읽으면 고친 값이 목록에 닿지 않는다
function Detail({ t, back, ctx }: { t: Ticket; back: () => void; ctx: ReturnType<typeof useData> }) {
  const { data, setData, asOf, upTicket, saveFailed } = ctx;
  const s = data.settings;
  const m = data.master;
  const [on, setOn] = useState(asOf);
  const [note, setNote] = useState('');
  const [memo, setMemo] = useState('');
  const [err, setErr] = useState<{ why: string; missing: string[] } | null>(null);
  const [jEdit, setJEdit] = useState<{ to: Verdict; why: string } | null>(null);   // 7판 판정 변경
  const canJudge = useMe().role !== 'intake';
  const cust = m.customers.find((c) => c.name === t.customer);
  const j = t.judge;
  const set = (p: Partial<Ticket>) => upTicket({ ...t, ...p });
  const setDate = (k: 'startDate', v: string) => set({ [k]: v });
  const r = slaOf(t, s, asOf);
  const lv = ledgerVals(t, s);
  const btns = useRef<HTMLDivElement>(null);
  const go = (to: Status) => {
    const res = move(t, to, on, note.trim());
    // 누른 버튼은 상태가 바뀌면 사라지므로, 키보드 사용자가 자리를 잃지 않게 새 버튼 줄의 첫 버튼으로 포커스를 옮긴다
    if (res.ok) { upTicket(res.t); setErr(null); setNote(''); requestAnimationFrame(() => btns.current?.querySelector('button')?.focus()); } else setErr({ why: res.why, missing: res.missing });
  };
  const people = m.people.filter((p) => p.active !== false).map((p) => p.name);
  const deptPeople = t.dept ? m.people.filter((p) => p.active !== false && p.dept === t.dept).map((p) => p.name) : people;
  const stepAt = FLOW.indexOf(stageOf(t));
  const label = (to: Status) => {
    if (t.status === 'held') return `보류 해제 → ${STATUS_LABEL[to]}`;
    if (to === 'held') return STATUS_LABEL.held;
    if (t.status === 'waiting') return `대기 해제 → ${STATUS_LABEL[to]}`;
    if (t.status === 'done') return `다시 열기 → ${STATUS_LABEL[to]}`;
    if (to === 'waiting') return STATUS_LABEL.waiting;
    return `→ ${STATUS_LABEL[to]}`;
  };
  // 다음 단계(앞으로 가는 단계) — 그 단계에 필요한 미입력 항목을 늘 보여 준다
  const nexts = nextOf(t);
  const fwd = nexts.find((x) => x !== 'waiting' && x !== 'held');
  // move() 가 변경 때 채우는 날짜(처리시작일 · 처리완료일)는 그날로 채운 것으로 보고 센다 — 실제로 막히는 항목만 보이게
  const fwdMiss = fwd && t.status !== 'done'
    ? missing({ ...t, status: fwd, ...(fwd === 'working' && !isYmd(t.startDate) ? { startDate: on } : {}), ...(fwd === 'done' ? { doneDate: on } : {}) }, fwd)
    : [];
  const spans: { kind: 'waits' | 'holds'; name: string; i: number; w: Wait }[] = [
    ...t.waits.map((w, i) => ({ kind: 'waits' as const, name: STATUS_LABEL.waiting, i, w })),
    ...t.holds.map((w, i) => ({ kind: 'holds' as const, name: STATUS_LABEL.held, i, w })),
  ].sort((a, b) => a.w.from.localeCompare(b.w.from));
  const setFrom = (kind: 'waits' | 'holds', i: number, from: string) => set({ [kind]: t[kind].map((x, k) => (k === i ? { ...x, from } : x)) });

  const stage = stageOf(t);
  const openSpan = spans.some((x) => !x.w.to);
  const gateMark = (on: boolean) => (on && !t.ledgerFixed ? ' *' : '');
  const hwList = splitEquip(t.hw);
  const hwOptions = [...equipsFor(m, t.customer, 'hw').filter((e) => e.active !== false && (!t.site || atSite(e, t.site))).map((e) => e.name), HW_NONE];   // 7판: 접수와 같은 목록에서만

  return (
    <div className="detail">
      <PageHead
        title={`${t.no} · ${t.customer || '고객사 없음'}`}
        lead={t.content}
        right={<><StatusBadge s={t.status} /><DuePill t={t} s={s} asOf={asOf} /><button type="button" className="btn" onClick={back}>목록으로</button></>}
      />
      <SaveAlert on={saveFailed} />

      {/* 상태와 다음 행동을 늘 위에 둔다(스크롤해도 따라온다) */}
      <section className="card actionbar" aria-label="상태 변경">
        <ol className="flow" aria-label="상태 흐름">
          {FLOW.map((x, i) => <li key={x} className={i < stepAt ? 'is-past' : i === stepAt ? 'is-now' : ''} aria-current={i === stepAt ? 'step' : undefined}>{STATUS_LABEL[x]}</li>)}
        </ol>
        <p className="actionbar__off" data-judge-line>
          {cust ? <a href={`#/customers/${cust.id}`} data-cust-link>{t.customer}</a> : <span>{t.customer || '고객사 없음'}</span>}
          <VerdictBadge v={j?.v} />
          {j?.no && <span>근거 {j.no}{j.end ? ` (~${j.end})` : ''}</span>}
          {j?.v === 'free' && j.extra && <Badge tone="warn">{j.extra}</Badge>}
          {t.equipReq && <Badge tone="warn">장비 확인 필요</Badge>}
          {judgedOnTemp(t) && <Badge tone="warn">임시 정보로 판정</Badge>}
          {j?.manual && <span className="hint">변경 사유: {j.manual}</span>}
          {canJudge && !jEdit && <button type="button" className="linkbtn" data-judge-edit onClick={() => setJEdit({ to: j?.v ?? 'check', why: '' })}>판정 변경</button>}
          {canJudge && !jEdit && judgedOnTemp(t) && <button type="button" className="linkbtn" data-judge-keep onClick={() => upTicket(confirmVerdict(t, asOf))}>판정이 맞음</button>}
        </p>
        {jEdit && (
          <div className="actionbar__row" data-judge-form>
            <select className="input" value={jEdit.to} aria-label="바꿀 판정" onChange={(e) => setJEdit({ ...jEdit, to: e.target.value as Verdict })}>{VERDICTS.map((v) => <option key={v} value={v}>{VERDICT_LABEL[v]}</option>)}</select>
            <input className="input actionbar__memo" value={jEdit.why} aria-label="판정 변경 사유" placeholder="변경 사유 (필수)" onChange={(e) => setJEdit({ ...jEdit, why: e.target.value })} />
            <div className="row">
              <button type="button" className="btn btn--pri" disabled={!jEdit.why.trim() || jEdit.to === j?.v} onClick={() => { const n = changeVerdict(t, jEdit.to, jEdit.why, asOf); if (n) { upTicket(n); setJEdit(null); } }}>판정 변경</button>
              <button type="button" className="btn" onClick={() => setJEdit(null)}>취소</button>
            </div>
          </div>
        )}
        {(t.status === 'waiting' || t.status === 'held') && <p className="actionbar__off">지금은 흐름 밖 상태 <StatusBadge s={t.status} /> — 목표 기한 계산이 멈춰 있습니다.</p>}
        <div className="actionbar__row">
          <input className="input actionbar__date" type="date" value={on} aria-label="처리 날짜" title="상태를 변경하는 날짜" onChange={(e) => setOn(e.target.value)} />
          <input className="input actionbar__memo" value={note} aria-label="상태 메모" placeholder="메모 (고객 대기 · 보류 · 다시 열기 사유)" onChange={(e) => setNote(e.target.value)} />
          <div className="row" ref={btns}>
            {nexts.map((to) => <button key={to} type="button" className={'btn' + (to === fwd ? ' btn--pri' : '')} onClick={() => go(to)}>{label(to)}</button>)}
          </div>
        </div>
        <p className="actionbar__miss" data-next-miss>
          {t.status === 'done' ? <>처리완료된 요청입니다. 수정이 필요하면 다시 열어 주세요.</>
            : !fwd ? null
            : fwdMiss.length ? <>{STATUS_LABEL[fwd]}로 변경하려면 <strong>{fwdMiss.join(' · ')}</strong></>
            : <>{STATUS_LABEL[fwd]}로 변경할 수 있습니다 — 필수 항목이 모두 입력되었습니다.</>}
        </p>
        {err && <Notice tone="bad">{err.why}{err.missing.length > 0 && <> 미입력 항목: <strong>{err.missing.join(' · ')}</strong></>}</Notice>}
      </section>

      <Sec title="접수 정보" open={stage === 'received'} sum={[t.type, t.priority, t.kind || '구분 미입력', t.hw || t.sw ? [t.hw, t.sw].filter(Boolean).join(' / ') : '장비 미입력', `${t.date.slice(5)} ${t.receiver} 접수`].filter(Boolean).join(' · ')}>
        <IntakeFields t={t} set={set} data={data} asOf={asOf} />
      </Sec>

      <Sec title="배정" open={stage === 'received' || stage === 'assigned'} sum={t.dept ? `${t.dept} · ${t.assignee || '담당자 미정'}${t.coDepts.length ? ` · 협업 ${t.coDepts.join(', ')}` : ''}` : '배정 전'}>
        <div className="form form--3">
          <Field label="처리담당부서 (주관) *"><Sel label="처리담당부서" value={t.dept} options={m.depts.filter((d) => d.active !== false).map((d) => d.name)} onChange={(v) => set({ dept: v, coDepts: t.coDepts.filter((d) => d !== v) })} /></Field>
          <Field label="담당자 *" hint={t.dept ? `${t.dept} 사람만 표시합니다` : undefined}><Sel label="담당자" value={t.assignee} options={deptPeople} onChange={(v) => set({ assignee: v })} /></Field>
          <Field label={'구분' + gateMark(true)} hint="시스템 종류 · 배정할 때 필수"><Sel label="구분(배정)" value={t.kind} options={m.kinds} onChange={(v) => set({ kind: v })} /></Field>
        </div>
        <div className="field">
          <span className="field__label">협업 부서</span>
          <div className="row">
            {m.depts.filter((d) => d.name !== t.dept && (d.active !== false || t.coDepts.includes(d.name))).map((d) => (
              <label key={d.id} className="checkline"><input type="checkbox" checked={t.coDepts.includes(d.name)} onChange={(e) => set({ coDepts: e.target.checked ? [...t.coDepts, d.name] : t.coDepts.filter((x) => x !== d.name) })} />{d.name}</label>
            ))}
            {m.depts.length < 2 && <span className="hint">‘기준 정보’에 부서를 추가하면 선택할 수 있습니다.</span>}
          </div>
        </div>
      </Sec>

      <Sec title="처리" open={stage === 'working' || stage === 'done'} sum={t.result ? `${t.method || '방법 미입력'} · ${t.result}` : '처리 내용 미입력'}>
        <div className="form form--3">
          <Field label="처리시작일" hint={isYmd(t.startDate) ? '기본값은 접수일입니다(대장과 같음)' : '비어 있으면 접수일부터 셉니다'}><input className="input" type="date" value={t.startDate} aria-label="처리시작일" onChange={(e) => setDate('startDate', e.target.value)} /></Field>
          <Field label="처리완료일" hint="처리완료로 변경하면 자동 입력됩니다"><input className="input" type="date" value={t.doneDate} aria-label="처리완료일" disabled={t.status !== 'done'} onChange={(e) => e.target.value && set({ doneDate: e.target.value })} /></Field>
          <Field label="처리방법 *"><Sel label="처리방법" value={t.method} options={m.methods} onChange={(v) => set({ method: v })} /></Field>
          <Field label="처리 공수(시간) *"><input className="input input--num" inputMode="decimal" value={String(t.hours || '')} aria-label="처리 공수" placeholder="0" onChange={(e) => { const n = Number(e.target.value || 0); if (Number.isFinite(n) && n >= 0) set({ hours: n }); }} /></Field>
          <Field label={'확인자' + gateMark(true)} hint="고객 확인을 받은 사람"><Sel label="확인자" value={t.checker} options={people} onChange={(v) => set({ checker: v })} /></Field>
          <Field label={'H/W' + gateMark(true)} hint={hwList.length > 1 ? '여러 대 — 접수 정보에서 변경합니다' : '장비가 없는 요청은 ‘해당 없음’'}>
            {hwList.length > 1 ? <input className="input" value={t.hw} aria-label="H/W" readOnly /> : <Sel label="H/W" value={t.hw} options={hwOptions} onChange={(v) => set({ hw: v })} />}
          </Field>
        </div>
        <Field label="처리결과 *"><textarea className="input area" rows={2} value={t.result} aria-label="처리결과" placeholder="처리한 내용을 입력합니다" onChange={(e) => set({ result: e.target.value })} /></Field>
        <div className="field">
          <span className="field__label">재발방지{t.type === PREVENT_TYPE ? gateMark(true) : ''} <span className="hint">{t.ledgerFixed ? '선택' : t.type === PREVENT_TYPE ? '‘오류’ 유형은 완료할 때 필수' : '선택 · 오류 유형은 완료 시 필수'}</span></span>
          <div className="row chips" role="group" aria-label="재발방지 문구 틀">
            {PREVENT_TEMPLATES.map((x) => <button key={x} type="button" className="chip" onClick={() => set({ prevent: t.prevent.trim() ? `${t.prevent.trim()} / ${x}` : x })}>+ {x}</button>)}
          </div>
          <textarea className="input area" rows={2} value={t.prevent} aria-label="재발방지" placeholder="재발 방지를 위한 조치를 입력합니다" onChange={(e) => set({ prevent: e.target.value })} />
        </div>
        {isPaid(j?.v) && (
          <div className="form form--3" data-bill>
            <Field label="청구여부" hint="유상 판정 건 · 선택 입력"><label className="checkline"><input type="checkbox" checked={!!t.bill?.charge} onChange={(e) => set({ bill: { amount: '', sent: '', ...t.bill, charge: e.target.checked } })} />청구합니다</label></Field>
            <Field label="견적금액(원)"><input className="input input--num" inputMode="numeric" value={t.bill?.amount ?? ''} aria-label="견적금액" placeholder="0" onChange={(e) => set({ bill: { charge: false, sent: '', ...t.bill, amount: e.target.value.replace(/[^0-9,]/g, '') } })} /></Field>
            <Field label="견적발송일"><input className="input" type="date" value={t.bill?.sent ?? ''} aria-label="견적발송일" onChange={(e) => set({ bill: { charge: false, amount: '', ...t.bill, sent: e.target.value } })} /></Field>
          </div>
        )}
        <div className="form">
          <label className="checkline"><input type="checkbox" checked={t.fault} onChange={(e) => set({ fault: e.target.checked })} />고객사 귀책 (회신 지연 · 사용 잘못 등)</label>
          {t.fault && <Field label="귀책 사유"><input className="input" value={t.faultNote} aria-label="귀책 사유" onChange={(e) => set({ faultNote: e.target.value })} /></Field>}
        </div>
      </Sec>

      {spans.length > 0 && (
        <Sec title="고객 대기 · 보류 구간" open={openSpan} sum={`${spans.length}건${openSpan ? ' · 지금 멈춤' : ''}`}>
          <div className="tablewrap" data-card="spans">
            <table className="tbl">
              <thead><tr><th>종류</th><th className="l">시작</th><th className="l">해제일</th><th className="l">메모</th></tr></thead>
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
          <p className="hint">고객 대기와 보류는 건 다음 날부터 해제한 날까지를 목표 기한에서 뺍니다. AS대장의 ‘SLA(일)’에는 쓰지 않습니다.</p>
        </Sec>
      )}

      <section className="card">
        <div className="card__head"><h3>이력</h3><span className="hint">{t.logs.length}건</span></div>
        <ul className="logs">
          {t.logs.map((l, i) => <li key={i}><span className="nowrap">{l.at.slice(5)}</span><span>{l.text}</span></li>)}
          {t.logs.length === 0 && <li><span>기록이 없습니다.</span></li>}
        </ul>
        <div className="row">
          <input className="input" style={{ flex: 1, minWidth: 180 }} value={memo} aria-label="이력 메모" placeholder="통화 · 방문 내용 등을 기록합니다" onChange={(e) => setMemo(e.target.value)} />
          <button type="button" className="btn" disabled={!memo.trim()} onClick={() => { set({ logs: [...t.logs, { at: asOf, text: memo.trim() }] }); setMemo(''); }}>이력 추가</button>
        </div>
      </section>

      <Sec title="AS대장 반영 값 · 목표 기한" open={false} sum={`지연여부 ${lv.delay || '-'} · 고객확인 ${lv.ok} · 적합성 ${lv.fit} · 목표 ${r.sla}일 중 ${r.net}일`}>
        <div className="grid grid--2">
          <div className="stack" data-card="ledger">
            <div className="card__head"><h4>AS대장에 나가는 값</h4><span className="row"><KeptBadge t={t} /><Badge tone={delayTone(lv.delay)}>{lv.delay || '-'}</Badge></span></div>
            <dl className="kv">
              <dt>상태</dt><dd>{LEDGER_STATUS[t.status]}{LEDGER_STATUS[t.status] !== STATUS_LABEL[t.status] ? ` — 시스템의 ‘${STATUS_LABEL[t.status]}’` : ''}</dd>
              <dt>SLA(일)</dt><dd><strong>{lv.days == null ? '-' : lv.days + '일'}</strong> — {isYmd(t.startDate) ? '처리시작일' : '접수일(처리시작일 미입력)'}부터 처리완료일까지(주말 제외{s.ledgerHolidays ? ' · 휴일 제외' : ''}, 시작일과 완료일 포함)</dd>
              <dt>지연여부</dt><dd>{lv.delay || '날짜를 읽을 수 없어 정하지 못함'} — {DELAY_OK_MAX}일 이하 지연없음 · {DELAY_PARTIAL_MAX}일 이하 일부지연 · 그보다 길면 완전지연</dd>
              <dt>고객확인</dt><dd>{lv.ok} — 처리완료일과 확인자가 모두 있으면 ‘확인’</dd>
              <dt>적합성</dt><dd>{lv.fit} — 미확인이거나 완료일이 없거나 보류이면 ‘부적합’</dd>
            </dl>
            {lv.fixed && (
              <div className="stack">
                <p className="hint"><strong>대장 값 유지</strong> — 기존 대장에서 가져온 끝난 건이라, 대장에 입력되어 있던 ‘SLA(일)’ · ‘지연여부’ · ‘고객확인’ · ‘적합성’을 그대로 씁니다.</p>
                <div className="row"><ConfirmButton className="btn btn--sm" label="대장의 값을 놓고 다시 계산" confirm="보고한 실적과 숫자가 달라질 수 있습니다 — 다시 누르면 다시 계산" onConfirm={() => set({ ledgerFixed: false, logs: [...t.logs, { at: asOf, text: '기존 대장의 값을 놓고 다시 계산하도록 바꿈' }] })} /></div>
              </div>
            )}
          </div>
          <div className="stack" data-card="target">
            <div className="card__head"><h4>목표 기한 <span className="hint">내부 관리용</span></h4>{t.status !== 'done' && <DuePill t={t} s={s} asOf={asOf} />}</div>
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
        <ConfirmButton className="btn btn--ghost btn--sm btn--del" label="이 요청 삭제" confirm="다시 누르면 삭제됩니다" onConfirm={() => { setData((d) => ({ ...d, tickets: d.tickets.filter((x) => x.id !== t.id) })); back(); }} />
      </div>
    </div>
  );
}

/** 접었다 펴는 구역 — 닫혀 있을 때는 한 줄 요약을 보여 준다 */
function Sec({ title, sum, open, children }: { title: string; sum?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="card sec" open={open}>
      <summary className="sec__head"><h3>{title}</h3>{sum && <span className="sec__sum">{sum}</span>}<ChevronDown className="sec__chev" size={16} strokeWidth={1.7} aria-hidden="true" /></summary>
      <div className="sec__body">{children}</div>
    </details>
  );
}

type Filter = { status: string; dept: string; customer: string; q: string; late: boolean; blank: boolean; unchecked?: boolean; noKind?: boolean; paid?: boolean; judgeCheck?: boolean; equipReq?: boolean; onTemp?: boolean; verdict?: string; since?: string };
type Quick = 'late' | 'blank' | 'unchecked' | 'noKind' | 'paid' | 'judgeCheck' | 'equipReq' | 'onTemp';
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
  // 거르는 조건(기존과 같음). 상태 · 빠른 조건 버튼의 건수는 그 조건만 바꿔 넣고 센다.
  const quickOk: Record<Quick, (t: Ticket) => boolean> = {
    late: (t) => (t.status === 'done' ? slaOf(t, s, asOf).over > 0 : urgency(t, s, asOf) === 'late'),
    blank: (t) => missing(t).length > 0,
    unchecked: (t) => t.status === 'done' && ledgerVals(t, s).ok === CHECK.no,
    noKind: (t) => !t.kind.trim(),
    paid: (t) => isPaid(t.judge?.v),
    judgeCheck: (t) => !t.judge || t.judge.v === 'check',
    equipReq: (t) => !!t.equipReq?.trim(),
    onTemp: judgedOnTemp,
  };
  const statusOk = (st: string) => (t: Ticket) => st === '' || (st === 'open' ? t.status !== 'done' : t.status === st);
  const { rows, base, quickBase } = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    const common = data.tickets.filter((t) =>
      (!f.dept || t.dept === f.dept || t.coDepts.includes(f.dept)) &&
      (!f.customer || t.customer === f.customer) &&
      (!f.verdict || t.judge?.v === f.verdict) && (!f.since || t.date >= f.since) &&
      (!q || [t.no, t.customer, t.requester, t.content, t.kind, t.hw, t.sw, t.assignee, t.result].join(' ').toLowerCase().includes(q)));
    const quickOn = (Object.keys(quickOk) as Quick[]).filter((k) => f[k]);
    const base = common.filter((t) => quickOn.every((k) => quickOk[k](t)));          // 상태만 빼고 거른 것
    const quickBase = common.filter(statusOk(f.status));                               // 빠른 조건만 빼고 거른 것
    const list = base.filter(statusOk(f.status));
    const open = byUrgency(list.filter((t) => t.status !== 'done'), s, asOf);
    const done = list.filter((t) => t.status === 'done').sort((a, b) => b.doneDate.localeCompare(a.doneDate) || b.no.localeCompare(a.no));
    return { rows: [...open, ...done], base, quickBase };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.tickets, f, s, asOf]);
  const open = (id: string) => { setSel(id); window.scrollTo(0, 0); };
  // 넓은 화면에서는 왼쪽에 목록을 두고 오른쪽에 상세를 연다(목록을 오가지 않고 다음 건으로)
  if (cur) {
    const side = rows.some((t) => t.id === cur.id) ? rows : [cur, ...rows];
    return (
      <div className="split">
        <aside className="split__list" aria-label="요청 목록">
          <p className="split__count"><span>{f.status === 'open' ? '진행 중' : f.status ? STATUS_LABEL[f.status as Status] : '전체'} {rows.length}건</span><span>기한 순</span></p>
          {side.slice(0, 200).map((t) => (
            <button key={t.id} type="button" className={'mini' + (t.id === cur.id ? ' is-on' : '')} aria-current={t.id === cur.id ? 'true' : undefined} onClick={() => open(t.id)}>
              <span className="mini__top"><span>{t.no}</span><StatusBadge s={t.status} /></span>
              <span className="mini__cust">{t.customer}</span>
              <span className="mini__text">{t.content}</span>
              <span className="mini__due"><DueText t={t} s={s} asOf={asOf} /></span>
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
  const openAll = data.tickets.filter((t) => t.status !== 'done').length;
  const nums = (() => { const a = Math.max(0, Math.min(at - 3, pages - 7)); return Array.from({ length: Math.min(7, pages) }, (_, i) => a + i); })();
  const statusBtns: { id: string; label: string }[] = [{ id: 'open', label: '진행 중' }, { id: '', label: '전체' }, ...STATUSES.map((x) => ({ id: x as string, label: STATUS_LABEL[x] }))];
  const quicks: { id: Quick; label: string }[] = [
    { id: 'late', label: '기한 넘김만' }, { id: 'blank', label: '미입력 항목 있는 건만' }, { id: 'unchecked', label: '고객확인 전 완료 건만' }, { id: 'noKind', label: '구분 미입력만' },
    { id: 'paid', label: '유상 대상만' }, { id: 'judgeCheck', label: '판정 보류만' }, { id: 'equipReq', label: '장비 확인 필요만' }, { id: 'onTemp', label: '임시 정보로 판정만' },
  ];

  return (
    <>
      <PageHead title="요청 관리" lead={`진행 중 ${openAll}건 · 전체 ${data.tickets.length}건 · 기한 순 정렬`} right={<a className="btn btn--pri" href="#/new"><SquarePlus size={16} strokeWidth={1.7} aria-hidden="true" />신규 접수</a>} />
      <SaveAlert on={saveFailed} />
      <section className="card filters">
        <div className="choice" role="group" aria-label="상태">
          {statusBtns.map((b) => (
            <button key={b.id || 'all'} type="button" className={'choice__btn' + (f.status === b.id ? ' is-on' : '')} aria-pressed={f.status === b.id} onClick={() => setFilter({ ...f, status: b.id })}>
              {b.label} {base.filter(statusOk(b.id)).length}
            </button>
          ))}
        </div>
        <div className="form form--3">
          <Field label="주관 · 협업 부서"><Sel label="부서 필터" value={f.dept} options={data.master.depts.map((d) => d.name)} empty="전체" onChange={(v) => setFilter({ ...f, dept: v })} /></Field>
          <Field label="고객사"><CustomerPick data={data} asOf={asOf} filter label="고객사 필터" value={f.customer} onChange={(v) => setFilter({ ...f, customer: v })} /></Field>
          <Field label="검색"><input className="input" value={f.q} aria-label="찾기" placeholder="번호 · 내용 · 장비 · 담당자" onChange={(e) => setFilter({ ...f, q: e.target.value })} /></Field>
        </div>
        <div className="filters__quick">
          <span className="filters__label">빠른 조건</span>
          {quicks.map((x) => (
            <label key={x.id} className="checkline"><input type="checkbox" checked={!!f[x.id]} onChange={(e) => setFilter({ ...f, [x.id]: e.target.checked })} />{x.label} ({quickBase.filter(quickOk[x.id]).length})</label>
          ))}
        </div>
      </section>
      {(f.verdict || f.since) && <Notice tone="info">추가 조건: {f.verdict ? `판정 ${VERDICT_LABEL[f.verdict as Verdict] ?? f.verdict}` : ''}{f.verdict && f.since ? ' · ' : ''}{f.since ? `${f.since} 이후 접수` : ''} <button type="button" className="linkbtn" onClick={() => setFilter({ ...f, verdict: '', since: '' })}>조건 해제</button></Notice>}
      {f.noKind && rows.length > 0 && <Notice tone="info">‘구분’은 대장에서 가장 자주 빠지는 항목입니다. 요청내용 아래의 ‘구분 선택’에서 바로 선택하면 그 건은 이 목록에서 빠집니다.</Notice>}
      {rows.length === 0 ? <Notice tone="info">조건에 맞는 요청이 없습니다.</Notice> : (
        <section className="card card--table">
          <div className="tablewrap tablewrap--list">
            <table className="tbl tbl--req">
              <thead><tr><th className="l">접수번호</th><th className="l">접수일</th><th className="l">고객사</th><th className="l">요청내용</th><th className="l">주관 부서 · 담당자</th><th className="l">상태</th><th className="l">판정</th><th>목표 기한</th></tr></thead>
              <tbody>
                {shown.map((t) => {
                  const miss = missing(t);
                  return (
                    <tr key={t.id}>
                      <td className="l"><button type="button" className="linkbtn req__no" onClick={() => open(t.id)}>{t.no}</button></td>
                      <td className="l req__date">{t.date.slice(5)}</td>
                      <td className="l">{t.customer}</td>
                      <td className="l req__body">
                        <button type="button" className="req__title" onClick={() => open(t.id)}>{t.content}</button>
                        <span className="req__sub">
                          {t.kind.trim() ? t.kind : <span className="req__pick"><Sel label={`${t.no} 구분 선택`} value="" options={data.master.kinds} empty="구분 선택" onChange={(v) => v && upTicket({ ...t, kind: v })} /></span>}
                          {' · '}{t.type || '-'} · {t.priority || '-'}{isLedgerKept(t) && <> <KeptBadge t={t} /></>}
                        </span>
                        {miss.length > 0 && <span className="req__miss">미입력: {miss.join(' · ')}</span>}
                      </td>
                      <td className="l">
                        <span className="req__two">
                          {t.dept ? <span>{t.dept}</span> : <span className="due--soon">배정 전</span>}
                          <span className="req__sub">{t.assignee || '-'}{t.coDepts.length > 0 ? ` · 협업 ${t.coDepts.length}` : ''}</span>
                        </span>
                      </td>
                      <td className="l"><StatusBadge s={t.status} /></td>
                      <td className="l" data-judge-cell><VerdictBadge v={t.judge?.v} />{t.equipReq && <span className="req__sub">장비 확인 필요</span>}</td>
                      <td><DueText t={t} s={s} asOf={asOf} two /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {/* 모바일 — 표 대신 카드 */}
          <div className="tcards">
            {shown.map((t) => {
              const miss = missing(t);
              return (
                <button key={t.id} type="button" className="tcard" onClick={() => open(t.id)}>
                  <span className="tcard__top"><span>{t.no}</span><span className="row"><StatusBadge s={t.status} /><DueText t={t} s={s} asOf={asOf} /></span></span>
                  <span className="tcard__cust">{t.customer} · {t.kind || '구분 미입력'} <VerdictBadge v={t.judge?.v} /></span>
                  <span className="tcard__text">{t.content}</span>
                  <span className="tcard__meta">{t.date} · {t.dept || '배정 전'}{t.assignee ? ` · ${t.assignee}` : ''} · {slaLine(t, s, asOf)}</span>
                  {miss.length > 0 && <span className="tcard__miss">미입력: {miss.join(' · ')}</span>}
                </button>
              );
            })}
          </div>
          <div className="pager" role="group" aria-label="쪽 넘기기">
            <span className="hint">{at * PAGE + 1}-{Math.min(rows.length, (at + 1) * PAGE)} / {rows.length}건 · 한 페이지 {PAGE}건</span>
            <span className="row">
              <button type="button" className="btn btn--sm" disabled={at === 0} onClick={() => setPage(at - 1)}>이전</button>
              {nums.map((i) => <button key={i} type="button" className={'btn btn--sm pager__num' + (i === at ? ' is-on' : '')} aria-current={i === at ? 'page' : undefined} aria-label={`${i + 1}쪽`} onClick={() => setPage(i)}>{i + 1}</button>)}
              <button type="button" className="btn btn--sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>다음</button>
            </span>
          </div>
        </section>
      )}
    </>
  );
}
