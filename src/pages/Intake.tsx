import { useMemo, useState, type ClipboardEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import okIcon from '../assets/source-ok.svg';
import warnIcon from '../assets/row-warn.svg';
import { today } from '../lib/io';
import { uid, useStore } from '../lib/store';
import { ChoiceGroup, Field, Notice, PageHead, PromptBox, Segmented, StepNo } from '../shell/ui';
import { ResultCheck } from '../shell/ResultCheck';
import { TYPES, blankTicket, missing, move, nextNo, slaFor, withStart, type Data, type Ticket } from '../domain/as';
import { mapPriority } from '../domain/migrate';
import { autoFill, equipsIn, type Source } from '../domain/autofill';
import { extractChecks, extractOrig, extractPrompt, fillFromExtract, looksLikePrompt, unmatchedOf } from '../domain/intake';
import { VERDICT_LABEL, judgeTicket, snapshotOf } from '../domain/judge';
import { useData } from '../useData';
import { AssignFields, CoreFields, EquipChips, JudgeBanner, MoreFields, SaveAlert, openTicket, useEquipSet } from './parts';
import { CustomerPick } from './CustomerPick';
import { useMe } from '../me';

/** 접수 때 필수 항목 — missing(t, 'received') 의 이름 + 처리담당부서(접수하면서 배정). 이관자는 접수자와 같게 자동 */
const RECEIVED: { label: string; val: (t: Ticket) => string }[] = [
  { label: '접수일', val: (t) => t.date },
  { label: '고객사', val: (t) => t.customer },
  { label: '요청자', val: (t) => t.requester },
  { label: '요청유형', val: (t) => t.type },
  { label: '요청내용', val: (t) => (t.content.trim() ? '입력됨' : '') },
  { label: '접수자', val: (t) => t.receiver },
  { label: '처리담당부서', val: (t) => t.dept },
];

/** 자동 채움의 근거 — 줄 오른쪽 태그 */
const SOURCE_LABEL: Record<Source, string> = {
  today: '오늘 날짜', mailDate: '메일 날짜', mail: '메일 형식', masterName: '기준 정보 이름', domain: '메일 도메인',
  signature: '메일 서명', default: '기본값', urgentWord: '‘긴급’ 표현', equipName: '장비 이름', body: '원문 본문',
};

type Sources = Partial<Record<keyof Ticket, Source>>;
/** 자동 채움 결과 — 화면 상태(데이터 구조와 무관). 접수하면 지운다. */
type AutoState = { source: Sources; rawCustomer?: string; removed: number; filled: number };

const PASTED_PROMPT = 'AI 요청문을 붙여 넣으셨어요. 요청문을 AI 도구에 보낸 뒤, 돌아온 답변을 붙여 넣어 주세요.';

/** 근거 태그를 붙이는 줄(한 줄에 근거 하나) */
const TAG_ROWS: (keyof Ticket)[][] = [['date'], ['channel'], ['customer'], ['requester'], ['priority'], ['hw', 'sw'], ['content']];
const tagOf = (src: Sources, t: Ticket, keys: (keyof Ticket)[]): Source | undefined => keys.map((k) => (String(t[k] ?? '').trim() ? src[k] : undefined)).find(Boolean);

/** 자동 입력의 한 줄 — 라벨 | 내용 | 근거 태그. warn 이면 주황 줄(확인 필요). */
function ARow({ label, warn, tag, children, id }: { label: string; warn?: boolean; tag?: Source; children: ReactNode; id: string }) {
  return (
    <div className={'arow' + (warn ? ' is-warn' : '')} data-arow={id}>
      <div className="arow__label">{warn && <img src={warnIcon} width={16} height={16} alt="확인 필요" />}{label}</div>
      <div className="arow__body">{children}</div>
      {tag && !warn && <span className="arow__tag"><img src={okIcon} width={12} height={12} alt="" />{SOURCE_LABEL[tag]}</span>}
    </div>
  );
}

export function Intake() {
  const { data, setData, asOf, saveFailed } = useData();
  const [mode, setMode] = useStore<'form' | 'ai'>('intake_mode', 'form');
  const [raw, setRaw] = useStore<string>('intake_raw', '');
  const [draft, setDraft] = useStore<Ticket>('draft', () => blankTicket(asOf));
  const [auto, setAuto] = useStore<AutoState | null>('intake_auto', null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string; id?: string } | null>(null);
  const [aiFill, setAiFill] = useState<{ fill: Partial<Ticket>; orig: Record<string, string>; miss: { key: string; value: string }[] } | null>(null);
  const [custNote, setCustNote] = useState('');
  const day = today();
  const prompt = useMemo(() => extractPrompt(raw, data, day), [raw, data, day]);
  const checks = useMemo(() => extractChecks(raw, data, day), [raw, data, day]);
  const set = (p: Partial<Ticket>) => setDraft((d) => ({ ...d, ...p }));
  const me = useMe();
  const [more, setMore] = useState(false);
  // 접수자는 지금 쓰는 사람으로 자동(비어 있을 때만), 이관자는 늘 접수자와 같다, 접수일은 오늘
  const who = draft.receiver || me.name;
  const moreFilled = [draft.hw, draft.sw, draft.kind, draft.location, draft.detail].filter((x) => x.trim()).length;

  /** 접수할 때 실제로 저장되는 모양 — 접수 전 확인도 이 값으로 본다(저장 로직은 그대로) */
  const toTicket = (d: Ticket): Ticket => {
    const priority = mapPriority(d.priority, data.settings);
    return { ...blankTicket(asOf), ...d, receiver: d.receiver || me.name, transferer: d.receiver || me.name, priority, sla: d.sla || slaFor(data.settings, priority) };
  };
  const pending = toTicket(draft);
  /** 접수 게이트 — missing() 그대로 + 처리담당부서(화면에서만 더한다, 계산 로직은 그대로) */
  const intakeMiss = (t: Ticket) => [...missing(t, 'received').filter((x) => x !== '이관자'), ...(t.dept.trim() ? [] : ['처리담당부서'])];   // 이관자는 접수자에서 따라온다
  const preMiss = intakeMiss(pending);
  // 7판: 유지보수 판정 — 고객사를 고르면 늘 계산해 보여 준다(접수를 막지 않는다)
  const verdict = draft.customer ? judgeTicket(data, pending) : null;
  /** 목록에 없는 고객사 — 관리자에게 등록 요청을 남긴다(고객사 관리에서 처리) */
  const requestCustomer = (name: string) => {
    const n = name.trim();
    if (!n) return;
    setData((d) => ({ ...d, master: { ...d.master, custReqs: [...(d.master.custReqs ?? []).filter((r) => r.done || r.name !== n), { id: uid(), name: n, memo: draft.content.slice(0, 80), at: day, by: me.name }] } }));
    setCustNote(`‘${n}’ 신규 고객사 등록을 요청했습니다. 관리자가 고객사 관리에서 등록하면 여기서 선택합니다.`);
  };

  const submit = () => {
    const t = toTicket(draft);
    const miss = intakeMiss(t);
    if (miss.length) {
      const noMe = !me.name && miss.includes('접수자');
      setMsg({ tone: 'bad', text: `미입력 필수 항목이 있어 접수하지 않았습니다: ${miss.join(' · ')}${noMe ? ' — 사이드바 아래(모바일은 ‘메뉴’)에서 사용자를 선택하면 접수자가 자동으로 입력됩니다.' : ''}` });
      return;
    }
    const id = uid();
    const no = nextNo(data.tickets, t.date);
    // 처리시작일의 기본값은 접수일이다(대장은 처리시작일에 접수일을 자동으로 넣는다). 실제 시작한 날이 다르면 요청 상세에서 변경한다.
    // 7판: 접수 시점의 판정 · 고객사명 · 품목코드를 스냅샷으로 남긴다(계약이 바뀌어도 다시 계산하지 않는다)
    const judge = snapshotOf(data, t, day);
    const made: Ticket = { ...withStart(t), id, no, status: 'received', prev: 'received', judge, logs: [{ at: t.date, text: `접수 (${t.channel || '경로 미기재'})` }, { at: t.date, text: `판정: ${VERDICT_LABEL[judge.v]}${judge.no ? ` (근거 ${judge.no})` : ''}` }] };
    // 담당자까지 골랐으면 상태 흐름(move)대로 바로 ‘담당 배정’ — 배정 단계 필수(구분 · 부서 · 담당자)가 비면 ‘접수’로 둔다
    const moved = t.assignee.trim() ? move(made, 'assigned', t.date, `접수 시 배정: ${t.dept} · ${t.assignee}`) : null;
    const saved = moved?.ok ? moved.t : made;
    setData((d) => ({ ...d, tickets: [...d.tickets, saved] }));
    setDraft(blankTicket(asOf));
    const tail = moved?.ok ? ` ${t.dept} · ${t.assignee}에게 배정했습니다.` : t.assignee.trim() ? ` 구분이 비어 있어 ‘접수’ 상태로 두었습니다 — 요청 관리에서 구분을 입력하고 담당 배정으로 변경합니다.` : ` ${t.dept}에 넘겼습니다. 담당자는 요청 관리에서 지정합니다.`;
    setMsg({ tone: 'ok', text: `${no} 로 접수했습니다.${tail}`, id });
  };

  // ── 자동 입력 ──
  /** 붙여 넣은 글로 접수 항목을 채운다 — 접수자 · 배정(부서 · 담당자)만 그대로 두고 나머지는 새로 채운다 */
  const runAuto = (text: string) => {
    if (!text.trim()) return;
    const r = autoFill(text, data, asOf);
    setDraft((d) => ({ ...blankTicket(asOf), ...r.fill, receiver: d.receiver, transferer: d.receiver, dept: d.dept, assignee: d.assignee }));
    const filled = TAG_ROWS.filter((keys) => keys.some((k) => r.source[k] && String(r.fill[k] ?? '').trim())).length;
    setAuto({ source: r.source, rawCustomer: r.rawCustomer, removed: r.removedContacts, filled });
    setAiFill(null);
    setCustNote('');
    setMsg(null);
  };
  /** 사람이 고친 값 — 그 항목의 근거 태그는 숨긴다 */
  const edit = (p: Partial<Ticket>) => {
    set(p);
    setAuto((a) => { if (!a) return a; const source = { ...a.source }; for (const k of Object.keys(p) as (keyof Ticket)[]) delete source[k]; return { ...a, source }; });
  };
  const editE = useEquipSet(draft, edit, data);
  /** 고객사를 정하면 그 고객사의 장비를 원문에서 다시 찾는다 */
  const pickCustomer = (name: string, site = '', d: Data = data) => {
    if (name === draft.customer) { set({ site }); return; }
    const eq = name ? equipsIn(raw, d, name) : { hw: '', sw: '', kind: '' };
    set({ customer: name, site, hw: eq.hw, sw: eq.sw, ...(eq.kind ? { kind: eq.kind } : {}) });
    setAuto((a) => {
      if (!a) return a;
      const source = { ...a.source };
      delete source.customer;
      for (const k of ['hw', 'sw', 'kind'] as const) { if (eq[k]) source[k] = 'equipName'; else delete source[k]; }
      return { ...a, source };
    });
  };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => { const el = e.currentTarget; setTimeout(() => runAuto(el.value)); };
  const doSubmit = () => {
    if (preMiss.length) return;
    submit();
    setRaw('');
    setAuto(null);
    setAiFill(null);
    setCustNote('');
  };
  /** AI 답변(점검 통과)으로 요청내용을 넣고, 비어 있는 항목만 채운다 — 사람이 고른 값은 덮어쓰지 않는다 */
  const applyAi = () => {
    if (!aiFill) return;
    const f = aiFill.fill;
    const p: Partial<Ticket> = {};
    if (f.content?.trim()) p.content = f.content;
    for (const k of ['customer', 'requester', 'channel', 'type', 'priority', 'kind', 'location', 'detail'] as const) if (f[k] && !String(draft[k] ?? '').trim()) p[k] = f[k];
    // 장비는 그 고객사 것만 — 고객사를 이번에 채웠거나 같은 고객사일 때
    const cust = p.customer ?? draft.customer;
    if (cust && (f.customer === cust)) for (const k of ['hw', 'sw'] as const) if (f[k] && !draft[k].trim()) p[k] = f[k];
    if (p.priority) p.sla = slaFor(data.settings, p.priority);
    edit(p);
    const orig = aiFill.orig['고객사'];
    if (orig && !cust) setAuto((a) => (a ? { ...a, rawCustomer: orig } : a));
    if (aiFill.miss.length) setCustNote(`등록 목록과 맞추지 못해 빈칸으로 두었습니다: ${aiFill.miss.map((x) => `${x.key} ‘${x.value}’`).join(', ')}. 목록에서 선택하거나 등록을 요청해 주세요.`);
    setAiFill(null);
  };

  const src = auto?.source ?? {};
  const warn = {
    date: !draft.date, customer: !draft.customer, requester: !draft.requester.trim(), type: !draft.type,
    equip: !draft.hw.trim() && !draft.sw.trim(), content: !draft.content.trim(), assign: !draft.dept,
  };
  const unsure = Object.values(warn).filter(Boolean).length;
  const autoN = TAG_ROWS.filter((keys) => tagOf(src, draft, keys)).length;
  const step1 = !!raw.trim();
  const step2 = !!auto;
  const step3 = step2 && preMiss.length === 0;

  return (
    <>
      <PageHead
        title="신규 접수"
        lead={mode === 'form' ? '* 표시는 필수 항목입니다. 접수자 · 접수일은 자동으로 입력됩니다.' : '받은 메일 · 문자를 붙여 넣으면 접수 항목을 자동으로 채웁니다. 주황색 항목만 고르고 바로 접수합니다.'}
        right={<Segmented label="입력 방법" value={mode} onChange={setMode} options={[{ id: 'form', label: '직접 입력' }, { id: 'ai', label: '자동 입력' }]} />}
      />
      <SaveAlert on={saveFailed} />
      {msg && (
        <Notice tone={msg.tone}>
          {msg.text} {msg.id && <button type="button" className="linkbtn" onClick={() => openTicket(msg.id!)}>이 건 열기</button>}
        </Notice>
      )}

      {mode === 'ai' && (
        <div className="grid grid--main">
          <div className="stack stack--cards">
            <section className="card step" data-card="auto-raw">
              <div className="card__head"><h3 className="step__title"><StepNo n={1} done={step1} />받은 요청 글 붙여 넣기</h3><button type="button" className="btn btn--ghost btn--sm" onClick={() => setRaw('')}>비우기</button></div>
              <textarea className="input area" rows={8} value={raw} aria-label="받은 요청 글" placeholder="여기에 받은 메일 · 문자를 붙여 넣습니다" onChange={(e) => setRaw(e.target.value)} onPaste={onPaste} />
              <div className="row">
                <button type="button" className="btn btn--pri" disabled={!raw.trim()} data-autofill onClick={() => runAuto(raw)}>자동 채우기</button>
                <span className="hint">AI 없이 기준 정보와 규칙으로 채웁니다. 붙여 넣은 글은 밖으로 보내지 않습니다.</span>
              </div>
              {auto && auto.removed > 0 && <Notice tone="info">연락처 {auto.removed}개를 지우고 채웠습니다.</Notice>}
            </section>

            {auto && (
              <section className="card step" data-card="auto-check">
                <div className="card__head">
                  <h3 className="step__title"><StepNo n={2} done={step3} />접수 항목 확인</h3>
                  <span className="asum">자동 {autoN}<span className="asum__dot">·</span><span className={unsure ? 'asum__warn' : ''}>확인 필요 {unsure}</span></span>
                </div>
                <p className="hint">자동으로 채운 값은 오른쪽에 근거가 보입니다. 주황색 줄만 선택하면 바로 접수할 수 있습니다.</p>
                {verdict && <JudgeBanner r={verdict} />}
                <div className="arows">
                  <ARow id="date" label="접수일 *" warn={warn.date} tag={tagOf(src, draft, ['date'])}>
                    <input className="input input--date" type="date" value={draft.date} aria-label="접수일" onChange={(e) => edit({ date: e.target.value })} />
                  </ARow>
                  <ARow id="channel" label="요청 경로" tag={tagOf(src, draft, ['channel'])}>
                    <ChoiceGroup label="요청 경로" value={draft.channel} options={data.master.channels} allowEmpty onChange={(v) => edit({ channel: v })} />
                  </ARow>
                  <ARow id="customer" label="고객사 *" warn={warn.customer} tag={tagOf(src, draft, ['customer'])}>
                    {auto.rawCustomer && !draft.customer && (
                      <p className="arow__line">원문 표기 <strong>{auto.rawCustomer}</strong> <span className="arow__note">· 기준 정보에 없음</span></p>
                    )}
                    <div className="arow__ctl">
                      <Field label={draft.customer ? '고객사' : '등록된 고객사에서 선택'}><CustomerPick data={data} asOf={draft.date || asOf} value={draft.customer} site={draft.site} onRequest={requestCustomer} onChange={(v, site) => { pickCustomer(v, site); setCustNote(''); }} /></Field>
                      {auto.rawCustomer && !draft.customer && <button type="button" className="btn" data-cust-request onClick={() => requestCustomer(auto.rawCustomer!)}>‘{auto.rawCustomer}’ 등록 요청</button>}
                    </div>
                    {custNote && <p className="hint" role="status">{custNote}</p>}
                  </ARow>
                  <ARow id="requester" label="요청자 *" warn={warn.requester} tag={tagOf(src, draft, ['requester'])}>
                    <input className="input" value={draft.requester} aria-label="요청자" placeholder="부서 · 이름 (연락처는 입력하지 않음)" onChange={(e) => edit({ requester: e.target.value })} />
                  </ARow>
                  <ARow id="type" label="요청유형 *" warn={warn.type}>
                    <ChoiceGroup label="요청유형" value={draft.type} options={TYPES} allowEmpty onChange={(v) => edit({ type: v })} />
                    {warn.type && <p className="arow__note">글만으로는 정할 수 없어 직접 선택합니다.</p>}
                  </ARow>
                  <ARow id="priority" label="우선순위" tag={tagOf(src, draft, ['priority'])}>
                    <ChoiceGroup label="우선순위" value={draft.priority} options={data.settings.priorities.map((p) => p.name)} allowEmpty onChange={(v) => edit({ priority: v, sla: v ? slaFor(data.settings, v) : draft.sla })} />
                  </ARow>
                  <ARow id="equip" label="H/W · S/W" warn={warn.equip} tag={tagOf(src, draft, ['hw', 'sw'])}>
                    <EquipChips t={draft} set={editE} data={data} />
                  </ARow>
                  <ARow id="location" label="위치">
                    <div className="form form--2">
                      <Field label="위치"><input className="input" value={draft.location} aria-label="위치" placeholder="선택 입력" onChange={(e) => edit({ location: e.target.value })} /></Field>
                      <Field label="상세위치"><input className="input" value={draft.detail} aria-label="상세위치" placeholder="선택 입력" onChange={(e) => edit({ detail: e.target.value })} /></Field>
                    </div>
                  </ARow>
                  <ARow id="assign" label="배정 *" warn={warn.assign}>
                    <AssignFields t={draft} set={edit} data={data} />
                  </ARow>
                  <ARow id="content" label="요청내용 *" warn={warn.content} tag={tagOf(src, draft, ['content'])}>
                    <textarea className="input area" rows={4} value={draft.content} aria-label="요청내용" placeholder="고객이 요청한 내용을 입력합니다" onChange={(e) => edit({ content: e.target.value })} />
                    <details className="refine" data-refine>
                      <summary>요청내용 다듬기(AI, 선택) <span className="hint">· 인사말 · 서명 · 인용 메일은 뺐습니다</span></summary>
                      <div className="refine__body">
                        <PromptBox
                          title="AI 요청문 복사"
                          text={prompt}
                          rows={12}
                          note="요청 글과 기준 정보(고객사 · 설치장비 · 구분 · 요청 경로)가 담긴 AI 요청문입니다. 사내 AI 도구에 붙여 넣고 받은 답변을 아래에 붙여 넣습니다."
                        />
                        <ResultCheck
                          bare
                          storeKey="intake"
                          title="AI 답변 붙여 넣고 확인"
                          checks={checks}
                          guard={(text) => (looksLikePrompt(text) ? PASTED_PROMPT : null)}
                          onPass={(text) => setAiFill({ fill: fillFromExtract(text, data), orig: extractOrig(text), miss: unmatchedOf(text, data) })}
                        >
                          {aiFill && (
                            <div className="row" data-ai-apply>
                              <button type="button" className="btn btn--pri" onClick={applyAi}>요청내용에 넣기</button>
                              <span className="hint">요청내용을 바꾸고, 비어 있는 항목만 채웁니다. 이미 선택한 값은 그대로 둡니다.</span>
                            </div>
                          )}
                        </ResultCheck>
                      </div>
                    </details>
                  </ARow>
                </div>
                <div className="subbar" data-subbar>
                  <p className={'subbar__msg' + (preMiss.length ? '' : ' is-ok')} role="status">
                    {preMiss.length ? `접수에 필요한 항목 ${preMiss.length}개가 남았습니다 — ${preMiss.join(' · ')}` : '바로 접수할 수 있습니다.'}
                  </p>
                  <span className="row">
                    <button type="button" className="btn" onClick={() => { setMode('form'); window.scrollTo(0, 0); }}>직접 입력에서 열기</button>
                    <button type="button" className="btn btn--pri" disabled={preMiss.length > 0} data-auto-submit onClick={doSubmit}>접수하기</button>
                  </span>
                </div>
              </section>
            )}
          </div>
          <aside className="stack stack--cards">
            <section className="card">
              <h3>진행 단계</h3>
              <ol className="progsteps">
                <li className={step1 ? 'is-done' : 'is-now'}><StepNo n={1} done={step1} />요청 글 붙여 넣기<span>{step1 ? '완료' : '지금'}</span></li>
                <li className={step2 ? 'is-done' : step1 ? 'is-now' : ''}><StepNo n={2} done={step2} />자동 채움<span>{step2 ? `${auto!.filled}개 채움` : step1 ? '지금' : '다음'}</span></li>
                <li className={step3 ? 'is-done' : step2 ? 'is-now' : ''}><StepNo n={3} done={step3} />확인 필요 항목 고르기<span>{step3 ? '완료' : step2 ? `${preMiss.length}개 남음` : '다음'}</span></li>
                <li className={step3 ? 'is-now' : ''}><StepNo n={4} />접수<span>{step3 ? '지금' : '다음'}</span></li>
              </ol>
            </section>
            <section className="card">
              <h3>알아 둘 점</h3>
              <ul className="notes">
                <li>자동 채움은 AI를 쓰지 않습니다. 기준 정보의 이름 · 다른 이름 · 메일 도메인과 메일 서명으로 찾고, 글은 밖으로 보내지 않습니다.</li>
                <li>근거가 없는 값은 채우지 않고 주황색으로 남깁니다. 채운 값 옆에는 근거가 표시됩니다.</li>
                <li>고객사 · 장비는 등록 목록에서만 선택합니다. 목록에 없으면 등록을 요청하고, 관리자가 고객사 관리 · 장비 관리에서 등록합니다.</li>
                <li>요청내용 다듬기(AI)는 선택입니다. 사내 승인 후 서버 연동 단계에서 버튼 하나로 바뀝니다.</li>
              </ul>
            </section>
          </aside>
        </div>
      )}

      {mode === 'form' && (
        <div className="grid grid--main">
          <section className="card">
            <div className="card__head"><h3>요청 정보</h3><button type="button" className="btn btn--ghost btn--sm" onClick={() => { setDraft(blankTicket(asOf)); setMsg(null); }}>초기화</button></div>
            {verdict && <JudgeBanner r={verdict} />}
            {custNote && <Notice tone="info">{custNote}</Notice>}
            <CoreFields t={draft} set={set} data={data} asOf={draft.date || asOf} onRequest={requestCustomer} />
            <AssignFields t={draft} set={set} data={data} />
            <p className="autoline">
              <span>접수자 <strong>{who || '사용자 미선택'}</strong>{!draft.receiver && me.name ? ' (자동)' : ''}</span>
              <span>접수일 <strong>{draft.date}</strong></span>
              <span>처리시작일 <strong>접수일과 같음</strong></span>
            </p>
            <details className="more" open={more} onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}>
              <summary><strong>추가 정보</strong> <span className="hint">선택 · 장비 · 구분 · 위치 · 접수자 변경{moreFilled ? ` · ${moreFilled}개 입력됨` : ''}</span><span className="more__toggle">{more ? '접기' : '펼치기'}</span></summary>
              <div className="more__body"><MoreFields t={draft} set={set} data={data} /></div>
            </details>
            <div className="row">
              <button type="button" className="btn btn--pri btn--lg" onClick={submit}>접수하기</button>
              <span className="hint">담당자까지 선택하면 담당 배정 상태로 접수합니다.</span>
            </div>
          </section>
          <aside className="stack stack--cards">
            <section className="card" data-card="precheck">
              <div className="card__head"><h3>접수 전 확인</h3><span className="hint">{RECEIVED.length - preMiss.length} / {RECEIVED.length}</span></div>
              <ul className="prechk">
                {RECEIVED.map((x) => {
                  const ok = !preMiss.includes(x.label);
                  return (
                    <li key={x.label} className={ok ? 'is-ok' : ''}>
                      <span className="prechk__mark" aria-hidden="true">{ok && <Check size={12} strokeWidth={3} />}</span>
                      <span>{x.label}</span>
                      <span className="prechk__val">{ok ? x.val(pending) : '미입력'}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="infoline" data-precheck-judge>유지보수 판정 <strong>{verdict ? VERDICT_LABEL[verdict.verdict] : '고객사 선택 후 표시'}</strong>{verdict?.contract ? ` · ${verdict.contract.no}` : ''}{draft.equipReq ? ' · 장비 확인 필요' : ''} — 접수를 막지 않습니다.</p>
            </section>
            <section className="card">
              <h3>다음 단계 필수 항목</h3>
              <dl className="nextreq">
                <dt>담당 배정</dt><dd>담당자 · 구분 (부서는 접수 때 선택)</dd>
                <dt>처리 중</dt><dd>처리시작일 (기본값: 접수일)</dd>
                <dt>처리완료</dt><dd>처리방법 · 처리결과 · 처리 공수 · H/W · 확인자</dd>
                <dt>오류 유형</dt><dd>재발방지 추가</dd>
              </dl>
            </section>
          </aside>
        </div>
      )}
    </>
  );
}
