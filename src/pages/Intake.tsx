import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import okIcon from '../assets/source-ok.svg';
import warnIcon from '../assets/row-warn.svg';
import { today } from '../lib/io';
import { uid, useStore } from '../lib/store';
import { ChoiceGroup, Field, Modal, Notice, PageHead, PromptBox, Segmented, StepNo } from '../shell/ui';
import { ResultCheck } from '../shell/ResultCheck';
import { HW_NONE, TYPES, blankTicket, joinEquip, missing, nextNo, slaFor, splitEquip, withStart, type Data, type Ticket } from '../domain/as';
import { mapPriority } from '../domain/migrate';
import { autoFill, equipsIn, firstDomain, toDomains, withDomains, type Source } from '../domain/autofill';
import { extractChecks, extractOrig, extractPrompt, fillFromExtract, looksLikePrompt } from '../domain/intake';
import { resolve } from '../domain/ledger';
import { equipsFor } from '../domain/master';
import { withCodes } from '../domain/items';
import { useData } from '../useData';
import { CoreFields, EquipPick, MoreFields, SaveAlert, Sel, openTicket, useEquipSet } from './parts';
import { EquipModal, toList } from './EquipModal';
import { useMe } from '../me';

/** 접수 때 필수 일곱 항목 — missing(t, 'received') 의 이름과 같다 */
const RECEIVED: { label: string; val: (t: Ticket) => string }[] = [
  { label: '접수일', val: (t) => t.date },
  { label: '고객사', val: (t) => t.customer },
  { label: '요청자', val: (t) => t.requester },
  { label: '요청유형', val: (t) => t.type },
  { label: '요청내용', val: (t) => (t.content.trim() ? '입력됨' : '') },
  { label: '접수자', val: (t) => t.receiver },
  { label: '이관자', val: (t) => t.transferer },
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

function useNarrow(q = '(max-width: 768px)') {
  const [on, setOn] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setOn(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [q]);
  return on;
}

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

/** 고객사 바로 등록 — 넓은 화면은 버튼 아래 팝오버, 좁은 화면은 팝업 */
function CustomerAdd({ data, raw, init, narrow, onClose, onDone }: { data: Data; raw: string; init: string; narrow: boolean; onClose: () => void; onDone: (d: Data, name: string, existed: boolean) => void }) {
  const m = data.master;
  const [f, setF] = useState({ name: init, domain: firstDomain(raw), aliases: '' });
  const box = useRef<HTMLDivElement>(null);
  const name = f.name.trim();
  const save = () => {
    if (!name) return;
    const exist = resolve(name, m.customers);
    if (exist) { onDone(data, exist, true); return; }
    const c = withDomains({ id: uid(), name, aliases: toList(f.aliases) }, toDomains(f.domain));
    onDone(withCodes({ ...data, master: { ...m, customers: [...m.customers, { ...c, active: true }] } }), name, false);
  };
  useEffect(() => {
    if (narrow) return;
    box.current?.querySelector('input')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-cust-add]')) onClose(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, [narrow, onClose]);
  const lead = '원문 표기를 이름으로 채웠습니다. 등록하면 이 접수에 바로 선택되고, 기준 정보에도 저장됩니다.';
  const fields = (
    <>
      <Field label="고객사 이름 *"><input className="input" value={f.name} aria-label="고객사 이름" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="메일 도메인" hint="이 도메인에서 온 메일은 다음부터 이 고객사로 자동으로 채웁니다."><input className="input" value={f.domain} aria-label="메일 도메인" placeholder="예: company.co.kr" onChange={(e) => setF({ ...f, domain: e.target.value })} /></Field>
      <Field label="다른 이름 (선택)"><input className="input" value={f.aliases} aria-label="다른 이름" placeholder="쉼표로 구분합니다" onChange={(e) => setF({ ...f, aliases: e.target.value })} /></Field>
    </>
  );
  const actions = (
    <span className="row">
      <button type="button" className="btn" onClick={onClose}>취소</button>
      <button type="button" className="btn btn--pri" disabled={!name} onClick={save}>등록하고 선택</button>
    </span>
  );
  if (narrow) return <Modal open onClose={onClose} title="새 고객사 등록" lead={lead} footer={<><span />{actions}</>}>{fields}</Modal>;
  return (
    <div className="popover" ref={box} role="dialog" aria-label="새 고객사 등록" data-cust-pop>
      <h4>새 고객사 등록</h4>
      <p className="hint">{lead}</p>
      {fields}
      <div className="popover__foot">{actions}</div>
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
  const [aiFill, setAiFill] = useState<{ fill: Partial<Ticket>; orig: Record<string, string> } | null>(null);
  const [custAdd, setCustAdd] = useState(false);
  const [custNote, setCustNote] = useState('');
  const [eqAdd, setEqAdd] = useState(false);
  const day = today();
  const prompt = useMemo(() => extractPrompt(raw, data, day), [raw, data, day]);
  const checks = useMemo(() => extractChecks(raw, data, day), [raw, data, day]);
  const set = (p: Partial<Ticket>) => setDraft((d) => ({ ...d, ...p }));
  const me = useMe();
  const narrow = useNarrow();
  const [more, setMore] = useState(false);
  // 접수자 · 이관자는 지금 쓰는 사람으로 자동(비어 있을 때만), 접수일은 오늘
  const who = draft.receiver || me.name;
  const moreFilled = [draft.hw, draft.sw, draft.kind, draft.location, draft.detail].filter((x) => x.trim()).length;

  /** 접수할 때 실제로 저장되는 모양 — 접수 전 확인도 이 값으로 본다(저장 로직은 그대로) */
  const toTicket = (d: Ticket): Ticket => {
    const priority = mapPriority(d.priority, data.settings);
    return { ...blankTicket(asOf), ...d, receiver: d.receiver || me.name, transferer: d.transferer || d.receiver || me.name, priority, sla: d.sla || slaFor(data.settings, priority) };
  };
  const pending = toTicket(draft);
  const preMiss = missing(pending, 'received');

  const submit = () => {
    const t = toTicket(draft);
    const miss = missing(t, 'received');
    if (miss.length) {
      const noMe = !me.name && (miss.includes('접수자') || miss.includes('이관자'));
      setMsg({ tone: 'bad', text: `미입력 필수 항목이 있어 접수하지 않았습니다: ${miss.join(' · ')}${noMe ? ' — 사이드바 아래(모바일은 ‘메뉴’)에서 사용자를 선택하면 접수자 · 이관자가 자동으로 입력됩니다.' : ''}` });
      return;
    }
    const id = uid();
    const no = nextNo(data.tickets, t.date);
    // 처리시작일의 기본값은 접수일이다(대장은 처리시작일에 접수일을 자동으로 넣는다). 실제 시작한 날이 다르면 요청 상세에서 변경한다.
    setData((d) => ({ ...d, tickets: [...d.tickets, { ...withStart(t), id, no, status: 'received', prev: 'received', logs: [{ at: t.date, text: `접수 (${t.channel || '경로 미기재'})` }] }] }));
    setDraft(blankTicket(asOf));
    setMsg({ tone: 'ok', text: `${no} 로 접수했습니다.`, id });
  };

  // ── 자동 입력 ──
  /** 붙여 넣은 글로 접수 항목을 채운다 — 접수자 · 이관자만 그대로 두고 나머지는 새로 채운다 */
  const runAuto = (text: string) => {
    if (!text.trim()) return;
    const r = autoFill(text, data, asOf);
    setDraft((d) => ({ ...blankTicket(asOf), ...r.fill, receiver: d.receiver, transferer: d.transferer }));
    const filled = TAG_ROWS.filter((keys) => keys.some((k) => r.source[k] && String(r.fill[k] ?? '').trim())).length;
    setAuto({ source: r.source, rawCustomer: r.rawCustomer, removed: r.removedContacts, filled });
    setAiFill(null);
    setCustAdd(false);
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
  const pickCustomer = (name: string, d: Data = data) => {
    const eq = name ? equipsIn(raw, d, name) : { hw: '', sw: '', kind: '' };
    set({ customer: name, hw: eq.hw, sw: eq.sw, ...(eq.kind ? { kind: eq.kind } : {}) });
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
    setAiFill(null);
  };

  const src = auto?.source ?? {};
  const warn = {
    date: !draft.date, customer: !draft.customer, requester: !draft.requester.trim(), type: !draft.type,
    equip: !draft.hw.trim() && !draft.sw.trim(), content: !draft.content.trim(),
  };
  const unsure = Object.values(warn).filter(Boolean).length;
  const autoN = TAG_ROWS.filter((keys) => tagOf(src, draft, keys)).length;
  const custOpts = data.master.customers.filter((c) => c.active !== false).map((c) => c.name);   // 사용 안 함 고객사는 목록에서 숨긴다(5판)
  const eq = (k: 'hw' | 'sw') => equipsFor(data.master, draft.customer, k);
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
                      <Field label={draft.customer ? '고객사' : '기존 고객사에서 선택'}><Sel label="고객사" value={draft.customer} options={custOpts} empty="고객사 선택" onChange={(v) => { pickCustomer(v); setCustNote(''); }} /></Field>
                      {auto.rawCustomer && !draft.customer && (
                        <span className="popwrap">
                          <button type="button" className="btn" data-cust-add aria-expanded={custAdd} onClick={() => setCustAdd(!custAdd)}>+ ‘{auto.rawCustomer}’ 새로 등록</button>
                          {custAdd && (
                            <CustomerAdd data={data} raw={raw} init={auto.rawCustomer} narrow={narrow} onClose={() => setCustAdd(false)}
                              onDone={(d, name, existed) => { if (!existed) setData(d); pickCustomer(name, d); setCustAdd(false); setCustNote(existed ? `이미 등록된 고객사 ‘${name}’을(를) 선택했습니다.` : `‘${name}’을(를) 기준 정보에 등록하고 선택했습니다.`); }} />
                          )}
                        </span>
                      )}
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
                    {!draft.customer ? (
                      <>
                        <p className="arow__note">고객사를 고르면 그 고객사의 장비가 여기에 나옵니다.</p>
                        <div className="row">
                          <label className="checkline"><input type="checkbox" checked={draft.hw === HW_NONE} onChange={(e) => edit({ hw: e.target.checked ? HW_NONE : '' })} />{HW_NONE} <span className="hint">(장비와 무관)</span></label>
                          <button type="button" className="btn" disabled title="고객사를 먼저 선택합니다">+ 장비 추가</button>
                        </div>
                      </>
                    ) : (
                      <>
                        <EquipPick kind="hw" t={draft} set={editE} options={eq('hw')} />
                        <EquipPick kind="sw" t={draft} set={editE} options={eq('sw')} />
                        <div className="row"><button type="button" className="btn" data-equip-add onClick={() => setEqAdd(true)}>+ 장비 추가</button></div>
                      </>
                    )}
                  </ARow>
                  <ARow id="location" label="위치">
                    <div className="form form--2">
                      <Field label="위치"><input className="input" value={draft.location} aria-label="위치" placeholder="선택 입력" onChange={(e) => edit({ location: e.target.value })} /></Field>
                      <Field label="상세위치"><input className="input" value={draft.detail} aria-label="상세위치" placeholder="선택 입력" onChange={(e) => edit({ detail: e.target.value })} /></Field>
                    </div>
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
                          onPass={(text) => setAiFill({ fill: fillFromExtract(text, data), orig: extractOrig(text) })}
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
                <li>기준 정보에 없는 고객사 · 장비는 이 화면에서 바로 등록합니다. 기준 정보에도 함께 저장됩니다.</li>
                <li>요청내용 다듬기(AI)는 선택입니다. 사내 승인 후 서버 연동 단계에서 버튼 하나로 바뀝니다.</li>
              </ul>
            </section>
          </aside>
          {eqAdd && draft.customer && (
            <EquipModal data={data} edit={{ mode: 'add' }} defCustomer={draft.customer} onClose={() => setEqAdd(false)}
              apply={(d) => {
                const before = new Set(data.master.equips.map((e) => e.id));
                const added = d.master.equips.filter((e) => !before.has(e.id) && e.customer === draft.customer);
                setData(d);
                const p: Partial<Ticket> = {};
                for (const k of ['hw', 'sw'] as const) {
                  const names = added.filter((e) => e.kind === k).map((e) => e.name);
                  if (names.length) p[k] = joinEquip([...splitEquip(draft[k]).filter((x) => x !== HW_NONE), ...names]);
                }
                if (Object.keys(p).length) editE(p);
              }} />
          )}
        </div>
      )}

      {mode === 'form' && (
        <div className="grid grid--main">
          <section className="card">
            <div className="card__head"><h3>요청 정보</h3><button type="button" className="btn btn--ghost btn--sm" onClick={() => { setDraft(blankTicket(asOf)); setMsg(null); }}>초기화</button></div>
            <CoreFields t={draft} set={set} data={data} />
            <p className="autoline">
              <span>접수자 · 이관자 <strong>{who || '사용자 미선택'}</strong>{!draft.receiver && me.name ? ' (자동)' : ''}</span>
              <span>접수일 <strong>{draft.date}</strong></span>
              <span>처리시작일 <strong>접수일과 같음</strong></span>
            </p>
            <details className="more" open={more} onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}>
              <summary><strong>추가 정보</strong> <span className="hint">선택 · 장비 · 구분 · 위치 · 접수자 변경{moreFilled ? ` · ${moreFilled}개 입력됨` : ''}</span><span className="more__toggle">{more ? '접기' : '펼치기'}</span></summary>
              <div className="more__body"><MoreFields t={draft} set={set} data={data} /></div>
            </details>
            <div className="row">
              <button type="button" className="btn btn--pri btn--lg" onClick={submit}>접수하기</button>
              <span className="hint">접수 후 요청 관리에서 처리 부서를 배정합니다.</span>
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
            </section>
            <section className="card">
              <h3>다음 단계 필수 항목</h3>
              <dl className="nextreq">
                <dt>담당 배정</dt><dd>처리담당부서 · 담당자 · 구분</dd>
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
