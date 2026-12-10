import { useMemo, useState } from 'react';
import { retryPrompt, runChecks, type Check } from '../lib/harness';
import { useStore } from '../lib/store';
import { CopyButton, Badge, Notice } from './ui';

/**
 * Harness 의 검증 칸 — AI 가 돌려준 결과를 붙여 넣으면 규칙으로 확인하고,
 * 떨어진 규칙만 모아 「다시 시키는 지시문」을 만든다. 최대 횟수를 넘기면 사람이 본다.
 */
export function ResultCheck({ storeKey, checks, max = 2, onPass }: { storeKey: string; checks: Check[]; max?: number; onPass?: (text: string) => void }) {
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
        <h3>결과 검증</h3>
        <span className="hint">다시 시킨 횟수 {tries} / {max}</span>
      </div>
      <p className="hint">AI 챗봇이 돌려준 결과를 그대로 붙여 넣고 「검증하기」를 눌러 주세요.</p>
      <textarea className="input area" rows={8} value={text} placeholder="여기에 AI 결과를 붙여 넣습니다" onChange={(e) => { setText(e.target.value); setRan(false); }} />
      <div className="row">
        <button type="button" className="btn btn--pri" disabled={!text.trim()} onClick={() => { setRan(true); if (!failed.length) onPass?.(text); }}>검증하기</button>
        <button type="button" className="btn" onClick={() => { setText(''); setTries(0); setRan(false); }}>비우기</button>
      </div>
      {ran && (
        <>
          <ul className="checks">
            {results.map((r) => (
              <li key={r.id} className={r.pass ? 'is-pass' : 'is-fail'}>
                <Badge tone={r.pass ? 'ok' : 'bad'}>{r.pass ? '통과' : '다시'}</Badge>
                <span>{r.label}</span>
              </li>
            ))}
          </ul>
          {failed.length === 0 && <Notice tone="ok">모든 기준을 통과했습니다. 결과를 쓰기 전에 사람이 한 번 읽어 주세요.</Notice>}
          {failed.length > 0 && !over && (
            <div className="retry">
              <div className="card__head">
                <h4>다시 시키는 지시문</h4>
                <span className="row">
                  <CopyButton text={retry} label="복사" />
                  <button type="button" className="btn" onClick={() => setTries(tries + 1)}>다시 시켰습니다 (+1)</button>
                </span>
              </div>
              <pre className="pre">{retry}</pre>
            </div>
          )}
          {over && <Notice tone="warn">다시 시키는 횟수({max}회)를 다 썼습니다. 여기서부터는 사람이 직접 고치거나, 지시문 자체를 손봐 주세요.</Notice>}
        </>
      )}
    </section>
  );
}
