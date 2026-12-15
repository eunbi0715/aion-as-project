import { useMemo, useState } from 'react';
import { retryPrompt, runChecks, type Check } from '../lib/harness';
import { useStore } from '../lib/store';
import { CopyButton, Badge, Notice } from './ui';

/**
 * Harness 의 검증 칸 — AI 가 돌려준 결과를 붙여 넣으면 규칙으로 확인하고,
 * 떨어진 규칙만 모아 ‘다시 시키는 AI 요청문’을 만든다. 최대 횟수를 넘기면 사람이 본다.
 */
export function ResultCheck({ storeKey, checks, max = 2, onPass, title = 'AI 답변 확인' }: { storeKey: string; checks: Check[]; max?: number; onPass?: (text: string) => void; title?: string }) {
  const [text, setText] = useStore<string>(storeKey + '_result', '');
  const [tries, setTries] = useStore<number>(storeKey + '_tries', 0);
  const [ran, setRan] = useState(false);
  const results = useMemo(() => runChecks(text, checks), [text, checks]);
  const failed = results.filter((r) => !r.pass);
  const retry = retryPrompt(results, Math.min(tries + 1, max), max);
  const over = tries >= max && failed.length > 0;

  return (
    <section className="card">
      <div className="card__head">
        <h3>{title}</h3>
        {tries > 0 && <span className="hint">재요청 {tries}회</span>}
      </div>
      <p className="hint">AI 답변을 붙여 넣고 확인을 누르면 항목별로 점검합니다.</p>
      <textarea className="input area" rows={6} value={text} placeholder="AI 답변 붙여 넣기" onChange={(e) => { setText(e.target.value); setRan(false); }} />
      <div className="row">
        <button type="button" className="btn btn--pri" disabled={!text.trim()} onClick={() => { setRan(true); if (!failed.length) onPass?.(text); }}>확인</button>
        <button type="button" className="btn" onClick={() => { setText(''); setTries(0); setRan(false); }}>비우기</button>
      </div>
      {ran && (
        <>
          <ul className="checks">
            {results.map((r) => (
              <li key={r.id} className={r.pass ? 'is-pass' : 'is-fail'}>
                <Badge tone={r.pass ? 'ok' : 'bad'}>{r.pass ? '정상' : '수정 필요'}</Badge>
                <span>{r.label}</span>
              </li>
            ))}
          </ul>
          {failed.length === 0 && <Notice tone="ok">점검을 통과했습니다. 사용 전에 내용을 한 번 확인해 주세요.</Notice>}
          {failed.length > 0 && !over && (
            <div className="retry">
              <div className="card__head">
                <h4>수정 요청문</h4>
                <span className="row">
                  <CopyButton text={retry} label="복사" />
                  <button type="button" className="btn" onClick={() => setTries(tries + 1)}>재요청함</button>
                </span>
              </div>
              <pre className="pre">{retry}</pre>
            </div>
          )}
          {over && <Notice tone="warn">재요청 {max}회를 넘었습니다. 직접 수정해 주세요.</Notice>}
        </>
      )}
    </section>
  );
}
