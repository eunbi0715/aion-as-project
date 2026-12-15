import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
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

/** AI 요청문 — 복사해 사내에서 쓰는 AI 도구에 붙여 넣는다. 요청문 원문은 펼쳐 볼 때만 보인다(6차). */
export function PromptBox({ title, text, note, rows = 14, head }: { title: string; text: string; note?: ReactNode; rows?: number; head?: ReactNode }) {
  const [show, setShow] = useState(false);
  return (
    <section className="card prompt step">
      <div className="card__head">
        <h3 className="step__title">{head}{title}</h3>
        <div className="row">
          <button type="button" className="btn" aria-expanded={show} onClick={() => setShow(!show)}>{show ? '요청문 원문 닫기' : '요청문 원문 보기'}</button>
          <CopyButton text={text} label="AI 요청문 복사" className="btn btn--pri" />
          {CHATBOT_URL && <a className="btn" href={CHATBOT_URL} target="_blank" rel="noreferrer">AI 도구 열기</a>}
        </div>
      </div>
      {note && <p className="hint">{note}</p>}
      {show && <textarea className="prompt__text" readOnly rows={rows} value={text} aria-label={title} />}
    </section>
  );
}

/** 단계 번호 원 — 끝난 단계는 체크 */
export function StepNo({ n, done }: { n: number; done?: boolean }) {
  return <span className={'stepno' + (done ? ' is-done' : '')} aria-label={done ? `${n}단계 완료` : `${n}단계`}>{done ? '✓' : n}</span>;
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
export function ConfirmButton({ label, confirm = '다시 누르면 실행됩니다', onConfirm, className = 'btn btn--danger' }: { label: string; confirm?: string; onConfirm: () => void; className?: string }) {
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

/** 6차 — 긴 설명은 화면에 펼쳐 두지 않고 「도움말」을 눌러 볼 때만 보인다 */
export function Tip({ children, label = '도움말' }: { children: ReactNode; label?: string }) {
  return (
    <details className="tip">
      <summary>{label}</summary>
      <div className="tip__body">{children}</div>
    </details>
  );
}

// ── 1안 공통 컴포넌트 (docs/UI-개선-가이드.md 3.6) ──

const clamp = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));

/** KPI 막대 — 값 막대(0~100%) + 목표 눈금(0~100%) + 아래 한 줄(‘목표 95% 이상 · 미달’) */
export function KpiBar({ name, value, pct, target, sub }: { name: ReactNode; value: ReactNode; pct: number; target?: number; sub?: ReactNode }) {
  return (
    <div className="kpibar">
      <div className="kpibar__top"><span>{name}</span><span className="kpibar__val">{value}</span></div>
      <div className="kpibar__track" aria-hidden="true">
        <div className="kpibar__fill" style={{ width: clamp(pct) + '%' }} />
        {target != null && <div className="kpibar__target" style={{ left: clamp(target) + '%' }} />}
      </div>
      {sub && <span className="kpibar__sub">{sub}</span>}
    </div>
  );
}

/** 이름 · 막대 · 건수 한 줄(부서별 진행, 구성 막대) */
export function BarRow({ name, pct, value, tone }: { name: ReactNode; pct: number; value: ReactNode; tone?: 'soon' }) {
  return (
    <div className={'barrow' + (tone ? ' barrow--' + tone : '')}>
      <span className="barrow__name">{name}</span>
      <div className="barrow__track" aria-hidden="true"><div className="barrow__fill" style={{ width: clamp(pct) + '%' }} /></div>
      <span className="barrow__val">{value}</span>
    </div>
  );
}

/** 선택지 버튼 그룹(2~8개). 값 목록은 기존 select 와 같은 원천을 넘긴다. allowEmpty 면 선택한 버튼을 다시 눌러 비운다. */
export function ChoiceGroup({ label, value, options, onChange, allowEmpty = false, disabled }: { label: string; value: string; options: string[]; onChange: (v: string) => void; allowEmpty?: boolean; disabled?: boolean }) {
  const list = value && !options.includes(value) ? [...options, value] : options;   // 기준에 없는 옛 값도 잃지 않는다
  return (
    <div className="choice" role="group" aria-label={label}>
      {list.map((o) => (
        <button key={o} type="button" className={'choice__btn' + (o === value ? ' is-on' : '')} aria-pressed={o === value} disabled={disabled}
          onClick={() => onChange(o === value && allowEmpty ? '' : o)}>{o}</button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" className="toggle" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="toggle__track" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" className={o.id === value ? 'is-on' : ''} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

/** 탭 — 화살표 · Home · End 로 옮겨 다닌다 */
export function Tabs<T extends string>({ value, tabs, onChange, label }: { value: T; tabs: { id: T; label: ReactNode; sub?: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.id === value);
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (n == null) return;
    e.preventDefault();
    const t = tabs[(n + tabs.length) % tabs.length];
    onChange(t.id);
    (e.currentTarget.querySelector(`[data-tab="${t.id}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" data-tab={t.id} aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1} className="tabs__btn" onClick={() => onChange(t.id)}>
          {t.label}{t.sub && <span className="tabs__sub">{t.sub}</span>}
        </button>
      ))}
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 팝업 — 첫 입력칸에 포커스, 포커스 가두기, Esc · 바깥 클릭으로 닫기.
 * dirty 이면 닫기 전에 한 번 더 묻는다(입력 중인 내용을 잃지 않게). 닫히면 연 버튼으로 포커스를 돌려준다.
 */
export function Modal({ open, onClose, title, lead, children, footer, dirty = false, wide = false }: { open: boolean; onClose: () => void; title: ReactNode; lead?: ReactNode; children: ReactNode; footer?: ReactNode; dirty?: boolean; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const close = () => { if (dirty && !asking) { setAsking(true); return; } setAsking(false); onClose(); };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    const el = box.current;
    const first = el?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])') ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const a = items[0], z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); back?.focus?.(); };
  }, [open]);
  useEffect(() => { if (!open) setAsking(false); }, [open]);
  if (!open) return null;
  return (
    <div className="modal" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className={'modal__box' + (wide ? ' modal__box--wide' : '')} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} ref={box}>
        <div className="modal__head">
          <div><h3>{title}</h3>{lead && <p>{lead}</p>}</div>
          <button type="button" className="btn btn--ghost btn--sm" aria-label="닫기" onClick={close}>닫기</button>
        </div>
        {children}
        {asking && <Notice tone="warn">입력한 내용이 사라집니다. 닫으려면 닫기를 한 번 더 누르거나 Esc 를 누르세요.</Notice>}
        {footer && <div className="modal__foot">{footer}</div>}
      </div>
    </div>
  );
}
