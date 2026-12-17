import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { retryPrompt, runChecks, type Check } from '../lib/harness';
import { useStore } from '../lib/store';
import { CopyButton, Notice } from './ui';

export type CheckState = { hasText: boolean; passed: boolean | null };

/**
 * AI 답변 확인 — 붙여 넣은 답변을 규칙으로 점검하고, 수정이 필요한 항목만 모아 ‘수정 요청문’을 만든다.
 * 재요청은 max 회까지(넘기면 사람이 직접 고친다). 통과하면 onPass 를 부르고 children(예: 채울 값 미리보기)을 보여 준다.
 * guard 가 글을 돌려주면(예: 답변 대신 요청문을 붙여 넣음) 점검하지 않고 그 글을 경고로 보여 준다. bare 면 카드 없이 그린다(접힘 영역 안).
 */
export function ResultCheck({ storeKey, checks, max = 2, onPass, onStatus, title = 'AI 답변 확인', head, children, guard, bare = false }: {
  storeKey: string; checks: Check[]; max?: number; onPass?: (text: string) => void; onStatus?: (s: CheckState) => void; title?: ReactNode; head?: ReactNode; children?: ReactNode;
  guard?: (text: string) => ReactNode | null; bare?: boolean;
}) {
  const [text, setText] = useStore<string>(storeKey + '_result', '');
  const [tries, setTries] = useStore<number>(storeKey + '_tries', 0);
  const [ran, setRan] = useState(false);
  const results = useMemo(() => runChecks(text, checks), [text, checks]);
  const failed = results.filter((r) => !r.pass);
  const retry = retryPrompt(results, Math.min(tries + 1, max), max);
  const over = tries >= max && failed.length > 0;
  const passed = ran ? failed.length === 0 : null;
  useEffect(() => { onStatus?.({ hasText: !!text.trim(), passed }); }, [text, passed, onStatus]);
  const stop = text.trim() && guard ? guard(text) : null;
  const Box = bare ? 'div' : 'section';
  const ordered = [...results.filter((r) => !r.pass), ...results.filter((r) => r.pass)];   // 수정 필요 항목을 위로

  return (
    <Box className={bare ? 'stack' : 'card step'}>
      <div className="card__head">
        <h3 className="step__title">{head}{title}</h3>
        <span className="hint">재요청 {tries}회</span>
      </div>
      <textarea className="input area" rows={6} value={text} aria-label="AI 답변" placeholder="AI 답변을 붙여 넣고 확인을 누르면 항목별로 점검합니다" onChange={(e) => { setText(e.target.value); setRan(false); }} />
      <div className="row">
        <button type="button" className="btn btn--pri" disabled={!text.trim() || !!stop} onClick={() => { setRan(true); if (!failed.length) onPass?.(text); }}>확인</button>
        <button type="button" className="btn" onClick={() => { setText(''); setTries(0); setRan(false); }}>비우기</button>
      </div>
      {stop && <Notice tone="warn">{stop}</Notice>}
      {ran && !stop && (
        <>
          <div className="checkbox">
            <div className="card__head"><h4>점검 결과</h4><span className="hint">{results.length}개 중 {results.length - failed.length}개 정상</span></div>
            <ul className="checks">
              {ordered.map((r) => (
                <li key={r.id} className={r.pass ? 'is-pass' : 'is-fail'}>
                  {r.pass ? <CircleCheck size={18} strokeWidth={1.7} aria-hidden="true" /> : <CircleAlert size={18} strokeWidth={1.7} aria-hidden="true" />}
                  <span>{r.label}</span>
                  <span className="sr-only">{r.pass ? '정상' : '수정 필요'}</span>
                </li>
              ))}
            </ul>
          </div>
          {failed.length === 0 && children}
          {failed.length > 0 && !over && (
            <div className="retry">
              <div className="card__head">
                <h4>수정 요청문 <span className="hint">수정 필요 {failed.length}개</span></h4>
                <span className="row">
                  <CopyButton text={retry} label="수정 요청문 복사" className="btn btn--pri" />
                  <button type="button" className="btn" onClick={() => setTries(tries + 1)}>재요청함</button>
                </span>
              </div>
              <pre className="pre">{retry}</pre>
            </div>
          )}
          {over && <Notice tone="warn">재요청 {max}회를 넘었습니다. 직접 입력 탭에서 직접 수정해 주세요.</Notice>}
        </>
      )}
    </Box>
  );
}
