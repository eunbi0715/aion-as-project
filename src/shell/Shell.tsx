import { useEffect, useState, type ReactNode } from 'react';
import { SITE, COURSE_URL } from '../site';

export type Tab = { id: string; label: string; el: ReactNode };

/** 주소의 # 뒤 글로 탭을 기억한다(새로고침 · 주소 공유에도 같은 탭). */
export function useHashTab(tabs: Tab[]): [string, (id: string) => void] {
  const read = () => {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    return tabs.some((t) => t.id === h) ? h : tabs[0].id;
  };
  const [id, setId] = useState(read);
  useEffect(() => {
    const on = () => setId(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const go = (n: string) => { location.hash = '/' + n; window.scrollTo(0, 0); };
  return [id, go];
}

/** 파란 띠 한 줄(이름 · 1차 탭) + 본문 + 맨 아래 줄. */
export function Shell({ tabs }: { tabs: Tab[] }) {
  const [id, go] = useHashTab(tabs);
  const cur = tabs.find((t) => t.id === id) ?? tabs[0];
  return (
    <div className="app">
      <header className="band">
        <div className="band__in">
          <a className="band__name" href="#/" onClick={(e) => { e.preventDefault(); go(tabs[0].id); }}>
            <span className="band__eyebrow">AGENT HARNESS LAB · 프로젝트 {SITE.no}</span>
            <span className="band__title">{SITE.title}</span>
          </a>
          <nav className="band__tabs" aria-label="메뉴">
            {tabs.map((t) => (
              <button key={t.id} type="button" className={'band__tab' + (t.id === cur.id ? ' is-on' : '')} aria-current={t.id === cur.id ? 'page' : undefined} onClick={() => go(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="main" key={cur.id}>
        <div className="wrap">{cur.el}</div>
      </main>
      <footer className="foot">
        <div className="wrap foot__in">
          <span>© {new Date().getFullYear()} 드림아이티비즈(DreamIT Biz). All rights reserved.</span>
          <span>Designed &amp; Developed by Aebon, Ph.D</span>
          <span><span className="foot__sep">|</span> aebon@dreamitbiz.com</span>
          <span><span className="foot__sep">·</span> 카카오톡ID : aebon</span>
          <a className="foot__course" href={COURSE_URL} target="_blank" rel="noreferrer">AGENT HARNESS LAB 수업 사이트</a>
        </div>
      </footer>
    </div>
  );
}
