import { useEffect, useState, type ReactNode } from 'react';
import { copyText } from '../lib/io';
import { CHATBOT_URL } from '../site';

export function CopyButton({ text, label = '복사', className = 'btn' }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button type="button" className={className} disabled={!text} onClick={async () => setDone(await copyText(text))}>
      {done ? '복사했습니다' : label}
    </button>
  );
}

/** AI 에게 줄 지시문 상자 — 복사해서 AI 챗봇에 붙여 넣는다. */
export function PromptBox({ title, text, note, rows = 14 }: { title: string; text: string; note?: ReactNode; rows?: number }) {
  return (
    <section className="card prompt">
      <div className="card__head">
        <h3>{title}</h3>
        <div className="row">
          <CopyButton text={text} label="지시문 복사" className="btn btn--pri" />
          <a className="btn" href={CHATBOT_URL} target="_blank" rel="noreferrer">AI 챗봇 열기</a>
        </div>
      </div>
      {note && <p className="hint">{note}</p>}
      <textarea className="prompt__text" readOnly rows={rows} value={text} aria-label={title} />
    </section>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode }) {
  return <div className={'notice notice--' + tone}>{children}</div>;
}

export function Badge({ tone = 'mute', children }: { tone?: 'ok' | 'warn' | 'bad' | 'mute' | 'blue'; children: ReactNode }) {
  return <span className={'badge badge--' + tone}>{children}</span>;
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className={'stat' + (tone ? ' stat--' + tone : '')}>
      <span className="stat__label">{label}</span>
      <strong className="stat__value">{value}</strong>
      {sub && <span className="stat__sub">{sub}</span>}
    </div>
  );
}

/** 되돌릴 수 없는 일은 두 번 눌러야 한다(브라우저 확인 창을 띄우지 않는다). */
export function ConfirmButton({ label, confirm = '한 번 더 누르면 실행합니다', onConfirm, className = 'btn btn--danger' }: { label: string; confirm?: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={className + (armed ? ' is-armed' : '')} onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? confirm : label}
    </button>
  );
}

export function PageHead({ title, lead, right }: { title: string; lead?: ReactNode; right?: ReactNode }) {
  return (
    <div className="phead">
      <div>
        <h2>{title}</h2>
        {lead && <p className="phead__lead">{lead}</p>}
      </div>
      {right && <div className="row phead__right">{right}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {hint && <span className="field__hint">{hint}</span>}
    </label>
  );
}
