import { useMemo, useState } from 'react';
import { today } from '../lib/io';
import { uid, useStore } from '../lib/store';
import { Notice, PageHead, PromptBox } from '../shell/ui';
import { ResultCheck } from '../shell/ResultCheck';
import { blankTicket, missing, nextNo, slaFor, withStart, type Ticket } from '../domain/as';
import { mapPriority } from '../domain/migrate';
import { extractChecks, extractPrompt, fillFromExtract } from '../domain/intake';
import { useData } from '../useData';
import { IntakeFields, SaveAlert, openTicket } from './parts';

export function Intake() {
  const { data, setData, asOf, saveFailed } = useData();
  const [mode, setMode] = useStore<'form' | 'ai'>('intake_mode', 'form');
  const [raw, setRaw] = useStore<string>('intake_raw', '');
  const [draft, setDraft] = useStore<Ticket>('draft', () => blankTicket(asOf));
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string; id?: string } | null>(null);
  const day = today();
  const prompt = useMemo(() => extractPrompt(raw, data, day), [raw, data, day]);
  const checks = useMemo(() => extractChecks(raw, data, day), [raw, data, day]);
  const set = (p: Partial<Ticket>) => setDraft((d) => ({ ...d, ...p }));

  const submit = () => {
    const priority = mapPriority(draft.priority, data.settings);
    const t: Ticket = { ...blankTicket(asOf), ...draft, priority, sla: draft.sla || slaFor(data.settings, priority) };
    const miss = missing(t, 'received');
    if (miss.length) { setMsg({ tone: 'bad', text: `빈 칸이 있어 접수하지 않았습니다: ${miss.join(' · ')}` }); return; }
    const id = uid();
    const no = nextNo(data.tickets, t.date);
    // 처리시작일의 처음 값은 접수일이다(대장은 처리시작일에 접수일을 자동으로 넣는다). 실제 시작한 날이 다르면 요청 상세에서 고친다.
    setData((d) => ({ ...d, tickets: [...d.tickets, { ...withStart(t), id, no, status: 'received', prev: 'received', logs: [{ at: t.date, text: `접수 (${t.channel || '경로 미기재'})` }] }] }));
    setDraft(blankTicket(asOf));
    setMsg({ tone: 'ok', text: `${no} 로 접수했습니다.`, id });
  };

  return (
    <>
      <PageHead
        title="접수"
        lead="메일 · 전화 · 문자 · 메신저로 들어온 요청을 받은 그 자리에서 적습니다. * 표시 칸이 비어 있으면 접수되지 않습니다."
        right={(
          <div className="seg" role="group" aria-label="적는 방법">
            <button type="button" className={mode === 'form' ? 'is-on' : ''} onClick={() => setMode('form')}>직접 적기</button>
            <button type="button" className={mode === 'ai' ? 'is-on' : ''} onClick={() => setMode('ai')}>요청 글에서 뽑기</button>
          </div>
        )}
      />
      <SaveAlert on={saveFailed} />
      {msg && (
        <Notice tone={msg.tone}>
          {msg.text} {msg.id && <button type="button" className="linkbtn" onClick={() => openTicket(msg.id!)}>이 건 열기</button>}
        </Notice>
      )}

      {mode === 'ai' && (
        <>
          <section className="card">
            <div className="card__head"><h3>1. 받은 요청 글</h3><button type="button" className="btn btn--sm" onClick={() => setRaw('')}>비우기</button></div>
            <p className="hint">메일 본문이나 문자를 그대로 붙여 넣습니다. 전화번호 같은 연락처는 지우고 붙여 주세요.</p>
            <textarea className="input area" rows={6} value={raw} aria-label="받은 요청 글" placeholder="여기에 받은 요청 글을 붙여 넣습니다" onChange={(e) => setRaw(e.target.value)} />
          </section>
          <PromptBox
            title="2. 항목 뽑기 지시문"
            text={prompt}
            rows={12}
            note="요청 글과 기준 정보(고객사 · 설치장비 · 구분 · 요청 경로 목록)가 들어간 지시문입니다. 복사해 AI 챗봇에 붙여 넣고, 돌아온 결과를 아래에 붙여 넣습니다. 대장에서 자주 빠지는 「구분」도 목록에서 골라 오고, 장비가 여러 대면 쉼표로 이어 옵니다."
          />
          <ResultCheck
            storeKey="intake"
            checks={checks}
            onPass={(text) => {
              const f = fillFromExtract(text, data);
              setDraft((d) => ({ ...d, ...f, channel: f.channel || d.channel, kind: f.kind || d.kind }));
              setMode('form');
              setMsg({ tone: 'info', text: '검증을 통과한 값을 접수 칸에 채웠습니다. 「확인 필요」로 온 칸은 비워 두었으니 읽어 보고 채운 뒤 접수해 주세요.' });
              window.scrollTo(0, 0);
            }}
          />
        </>
      )}

      {mode === 'form' && (
        <section className="card">
          <div className="card__head"><h3>접수 칸</h3><button type="button" className="btn btn--sm" onClick={() => { setDraft(blankTicket(asOf)); setMsg(null); }}>칸 비우기</button></div>
          <IntakeFields t={draft} set={set} data={data} />
          <div className="row">
            <button type="button" className="btn btn--pri" onClick={submit}>접수하기</button>
            <span className="hint">접수한 뒤 「요청 목록」에서 담당 부서를 정합니다. 처리시작일은 접수일로 들어갑니다(대장과 같음).</span>
          </div>
        </section>
      )}
    </>
  );
}
