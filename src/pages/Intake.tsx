import { useCallback, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { today } from '../lib/io';
import { uid, useStore } from '../lib/store';
import { Notice, PageHead, PromptBox, Segmented, StepNo } from '../shell/ui';
import { ResultCheck, type CheckState } from '../shell/ResultCheck';
import { blankTicket, missing, nextNo, slaFor, withStart, type Ticket } from '../domain/as';
import { mapPriority } from '../domain/migrate';
import { NONE, extractChecks, extractPrompt, fillFromExtract, parseExtract } from '../domain/intake';
import { useData } from '../useData';
import { CoreFields, MoreFields, SaveAlert, openTicket } from './parts';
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

/** AI 답변에서 채울 값 미리보기의 줄 — 비어 있으면 ‘확인 필요’로 두고 비운다 */
const PREVIEW: { label: string; val: (f: Partial<Ticket>) => string; keys?: string[] }[] = [
  { label: '고객사', val: (f) => f.customer ?? '' },
  { label: '요청자', val: (f) => f.requester ?? '' },
  { label: '요청유형 · 우선순위', val: (f) => [f.type, f.priority].filter(Boolean).join(' · ') },
  { label: '요청 경로', val: (f) => f.channel ?? '' },
  { label: '구분', val: (f) => f.kind ?? '' },
  { label: 'H/W', val: (f) => f.hw ?? '', keys: ['H/W'] },
  { label: 'S/W', val: (f) => f.sw ?? '', keys: ['S/W'] },
  { label: '위치 · 상세위치', val: (f) => [f.location, f.detail].filter(Boolean).join(' · '), keys: ['위치', '상세위치'] },
  { label: '요청내용', val: (f) => f.content ?? '' },
];

export function Intake() {
  const { data, setData, asOf, saveFailed } = useData();
  const [mode, setMode] = useStore<'form' | 'ai'>('intake_mode', 'form');
  const [raw, setRaw] = useStore<string>('intake_raw', '');
  const [draft, setDraft] = useStore<Ticket>('draft', () => blankTicket(asOf));
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string; id?: string } | null>(null);
  const [fill, setFill] = useState<Partial<Ticket> | null>(null);
  const [answer, setAnswer] = useState<Record<string, string>>({});   // AI 답변 원문 값 — ‘없음’과 ‘확인 필요’를 미리보기에서 가르는 데만 쓴다(채우는 값은 fillFromExtract 그대로)
  const [st, setSt] = useState<CheckState>({ hasText: false, passed: null });
  const onStatus = useCallback((x: CheckState) => setSt((p) => (p.hasText === x.hasText && p.passed === x.passed ? p : x)), []);
  const day = today();
  const prompt = useMemo(() => extractPrompt(raw, data, day), [raw, data, day]);
  const checks = useMemo(() => extractChecks(raw, data, day), [raw, data, day]);
  const set = (p: Partial<Ticket>) => setDraft((d) => ({ ...d, ...p }));
  const me = useMe();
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

  /** 미리보기를 확인한 뒤에만 접수 항목에 채운다 */
  const applyFill = () => {
    if (!fill) return;
    setDraft((d) => ({ ...d, ...fill, channel: fill.channel || d.channel, kind: fill.kind || d.kind }));
    setFill(null);
    setMode('form');
    setMsg({ tone: 'info', text: '점검을 통과한 값을 접수 항목에 채웠습니다. ‘확인 필요’였던 항목은 비워 두었으니 확인하고 입력한 뒤 접수해 주세요.' });
    window.scrollTo(0, 0);
  };

  const step1 = !!raw.trim();
  const step2 = step1 && st.hasText;
  const step3 = st.passed === true;
  const isNone = (x: (typeof PREVIEW)[number]) => !!x.keys && x.keys.every((k) => (answer[k] ?? '').trim() === NONE);
  const unsure = fill ? PREVIEW.filter((x) => !x.val(fill) && !isNone(x)).length : 0;

  return (
    <>
      <PageHead
        title="신규 접수"
        lead={mode === 'form' ? '* 표시는 필수 항목입니다. 접수자 · 접수일은 자동으로 입력됩니다.' : '받은 메일 · 문자를 붙여 넣으면 AI가 접수 항목을 정리합니다. 점검을 통과한 값만 채워집니다.'}
        right={<Segmented label="입력 방법" value={mode} onChange={setMode} options={[{ id: 'form', label: '직접 입력' }, { id: 'ai', label: 'AI로 자동 입력' }]} />}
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
            <section className="card step">
              <div className="card__head"><h3 className="step__title"><StepNo n={1} done={step1} />받은 요청 글 붙여 넣기</h3><button type="button" className="btn btn--ghost btn--sm" onClick={() => setRaw('')}>비우기</button></div>
              <textarea className="input area" rows={5} value={raw} aria-label="받은 요청 글" placeholder="여기에 받은 요청 글을 붙여 넣습니다" onChange={(e) => setRaw(e.target.value)} />
              <p className="hint">전화번호 · 메일 주소 같은 연락처는 지우고 붙여 넣어 주세요.</p>
            </section>
            <PromptBox
              head={<StepNo n={2} done={step2} />}
              title="AI 요청문 복사"
              text={prompt}
              rows={12}
              note="요청 글과 기준 정보(고객사 · 설치장비 · 구분 · 요청 경로)가 담긴 AI 요청문입니다. 사내 AI 도구에 붙여 넣고 받은 답변을 3번에 붙여 넣습니다."
            />
            <ResultCheck
              storeKey="intake"
              head={<StepNo n={3} done={step3} />}
              title="AI 답변 붙여 넣고 확인"
              checks={checks}
              onStatus={onStatus}
              onPass={(text) => { setAnswer(parseExtract(text)); setFill(fillFromExtract(text, data)); }}
            >
              {fill && (
                <div className="fillprev" data-fill-preview>
                  <div className="card__head"><h4>접수 항목에 채울 값</h4><span className="hint">{unsure ? `확인 필요 ${unsure}개는 비워 둡니다` : '모든 항목에 값이 있습니다'}</span></div>
                  <dl className="fillprev__list">
                    {PREVIEW.map((x) => {
                      const v = x.val(fill);
                      return <div key={x.label}><dt>{x.label}</dt><dd>{v || (isNone(x) ? <span className="hint">없음 (해당 없음)</span> : <span className="unsure">확인 필요 — 원문에 없거나 기준 정보와 다름</span>)}</dd></div>;
                    })}
                  </dl>
                  <div className="row">
                    <button type="button" className="btn btn--pri" onClick={applyFill}>접수 항목에 채우기 →</button>
                    <span className="hint">직접 입력 탭으로 이동해 내용을 한 번 더 확인한 뒤 접수합니다.</span>
                  </div>
                </div>
              )}
            </ResultCheck>
          </div>
          <aside className="stack stack--cards">
            <section className="card">
              <h3>진행 단계</h3>
              <ol className="progsteps">
                <li className={step1 ? 'is-done' : 'is-now'}><StepNo n={1} done={step1} />요청 글 붙여 넣기<span>{step1 ? '완료' : '지금'}</span></li>
                <li className={step2 ? 'is-done' : step1 ? 'is-now' : ''}><StepNo n={2} done={step2} />AI 요청문 복사<span>{step2 ? '완료' : step1 ? '지금' : '다음'}</span></li>
                <li className={step3 ? 'is-done' : step2 ? 'is-now' : ''}><StepNo n={3} done={step3} />AI 답변 확인<span>{step3 ? '점검 통과' : st.passed === false ? '수정 필요' : step2 ? '지금' : '다음'}</span></li>
                <li className={step3 ? 'is-now' : ''}><StepNo n={4} />접수 항목 채우기<span>{step3 ? '지금' : '다음'}</span></li>
              </ol>
            </section>
            <section className="card">
              <h3>알아 둘 점</h3>
              <ul className="notes">
                <li>AI가 선택한 고객사 · 장비는 기준 정보에 있는 이름만 통과합니다.</li>
                <li>원문에 없는 값은 ‘확인 필요’로 두고 항목을 비웁니다.</li>
                <li>점검에 실패하면 수정 요청문이 만들어집니다. 재요청은 2회까지입니다.</li>
                <li>최종 접수는 사람이 직접 입력 탭에서 확인한 뒤 진행합니다.</li>
              </ul>
            </section>
          </aside>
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
