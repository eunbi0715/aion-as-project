import { useMemo, useState } from 'react';
import { today } from '../lib/io';
import { uid, useStore } from '../lib/store';
import { Notice, PageHead, PromptBox } from '../shell/ui';
import { ResultCheck } from '../shell/ResultCheck';
import { blankTicket, missing, nextNo, slaFor, withStart, type Ticket } from '../domain/as';
import { mapPriority } from '../domain/migrate';
import { extractChecks, extractPrompt, fillFromExtract } from '../domain/intake';
import { useData } from '../useData';
import { CoreFields, MoreFields, SaveAlert, openTicket } from './parts';
import { useMe } from '../me';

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
  const me = useMe();
  const [more, setMore] = useState(false);
  // 6차: 접수자 · 이관자는 지금 쓰는 사람으로 자동(비어 있을 때만), 접수일은 오늘
  const who = draft.receiver || me.name;
  const moreFilled = [draft.hw, draft.sw, draft.kind, draft.location, draft.detail].filter((x) => x.trim()).length;

  const submit = () => {
    const priority = mapPriority(draft.priority, data.settings);
    const t: Ticket = { ...blankTicket(asOf), ...draft, receiver: draft.receiver || me.name, transferer: draft.transferer || draft.receiver || me.name, priority, sla: draft.sla || slaFor(data.settings, priority) };
    const miss = missing(t, 'received');
    if (miss.length) {
      const noMe = !me.name && (miss.includes('접수자') || miss.includes('이관자'));
      setMsg({ tone: 'bad', text: `입력하지 않은 필수 항목이 있어 접수하지 않았습니다: ${miss.join(' · ')}${noMe ? ' — 오른쪽 위(모바일은 ‘메뉴’)에서 사용자를 선택하면 접수자 · 이관자가 자동으로 들어갑니다.' : ''}` });
      return;
    }
    const id = uid();
    const no = nextNo(data.tickets, t.date);
    // 처리시작일의 기본값은 접수일이다(대장은 처리시작일에 접수일을 자동으로 넣는다). 실제 시작한 날이 다르면 요청 상세에서 고친다.
    setData((d) => ({ ...d, tickets: [...d.tickets, { ...withStart(t), id, no, status: 'received', prev: 'received', logs: [{ at: t.date, text: `접수 (${t.channel || '경로 미기재'})` }] }] }));
    setDraft(blankTicket(asOf));
    setMsg({ tone: 'ok', text: `${no} 로 접수했습니다.`, id });
  };

  return (
    <>
      <PageHead
        title="신규 접수"
        lead="* 표시는 필수 항목입니다. 접수자 · 접수일은 자동으로 입력됩니다."
        right={(
          <div className="seg" role="group" aria-label="적는 방법">
            <button type="button" className={mode === 'form' ? 'is-on' : ''} onClick={() => setMode('form')}>직접 입력</button>
            <button type="button" className={mode === 'ai' ? 'is-on' : ''} onClick={() => setMode('ai')}>AI로 자동 입력</button>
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
            <div className="card__head"><h3>1. 받은 요청 글 붙여 넣기</h3><button type="button" className="btn btn--sm" onClick={() => setRaw('')}>비우기</button></div>
            <p className="hint">메일 본문이나 문자를 그대로 붙여 넣습니다. 전화번호 같은 연락처는 지우고 붙여 주세요.</p>
            <textarea className="input area" rows={6} value={raw} aria-label="받은 요청 글" placeholder="여기에 받은 요청 글을 붙여 넣습니다" onChange={(e) => setRaw(e.target.value)} />
          </section>
          <PromptBox
            title="2. AI 요청문 복사"
            text={prompt}
            rows={12}
            note="받은 요청 글과 기준 정보가 담긴 요청문입니다. 사내 AI 도구에 붙여 넣고, 받은 답변을 아래 3번에 붙여 넣으면 접수 항목이 자동으로 채워집니다."
          />
          <ResultCheck
            storeKey="intake"
            title="3. AI 답변 붙여 넣기"
            checks={checks}
            onPass={(text) => {
              const f = fillFromExtract(text, data);
              setDraft((d) => ({ ...d, ...f, channel: f.channel || d.channel, kind: f.kind || d.kind }));
              setMode('form');
              setMsg({ tone: 'info', text: '검증을 통과한 값을 접수 칸에 채웠습니다. ‘확인 필요’로 온 칸은 비워 두었으니 읽어 보고 채운 뒤 접수해 주세요.' });
              window.scrollTo(0, 0);
            }}
          />
        </>
      )}

      {mode === 'form' && (
        <section className="card">
          <div className="card__head"><h3>요청 정보</h3><button type="button" className="btn btn--sm" onClick={() => { setDraft(blankTicket(asOf)); setMsg(null); }}>초기화</button></div>
          <CoreFields t={draft} set={set} data={data} />
          <p className="autoline">
            <span>접수자 · 이관자 <strong>{who || '사용자 미선택'}</strong>{!draft.receiver && me.name ? ' (자동)' : ''}</span>
            <span>접수일 <strong>{draft.date}</strong></span>
            <span>처리시작일 = 접수일 (대장과 같음)</span>
          </p>
          <details className="more" open={more} onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}>
            <summary>추가 정보 (선택) — 장비 · 구분 · 위치 · 접수자 변경{moreFilled ? ` · ${moreFilled}개 입력됨` : ''}</summary>
            <div className="more__body"><MoreFields t={draft} set={set} data={data} /></div>
          </details>
          <div className="row">
            <button type="button" className="btn btn--pri btn--lg" onClick={submit}>접수하기</button>
            <span className="hint">구분은 배정할 때, H/W · 확인자(오류 유형은 재발방지까지)는 완료할 때 필수입니다.</span>
          </div>
        </section>
      )}
    </>
  );
}
