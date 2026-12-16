import { useEffect, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { SITE } from '../site';

/** group: work = 업무 메뉴, admin = 관리 메뉴, help = 사이드바 아래(사용 안내) */
export type Tab = { id: string; label: string; el: ReactNode; group?: 'work' | 'admin' | 'help'; short?: string; icon?: LucideIcon };

/** 주소의 # 뒤 글로 탭을 기억한다(새로고침 · 주소 공유에도 같은 탭). 페이지는 첫 마디로 찾는다 — #/weekly/ledger 는 ‘weekly’ 페이지(뒤 마디는 그 페이지가 읽는다).
 *  redirects: 예전 주소 → 새 주소(# 뒤). 들어오면 location.replace 로 바꿔 뒤로 가기 기록에 남지 않게. */
export function useHashTab(tabs: Tab[], redirects: Record<string, string> = {}): [string, (id: string) => void] {
  const read = () => {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    if (redirects[h]) { location.replace('#/' + redirects[h]); return redirects[h].split('/')[0]; }
    const first = h.split('/')[0];
    return tabs.some((t) => t.id === first) ? first : tabs[0].id;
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

/** 1안 — 왼쪽 사이드바(로고 · 업무 · 관리 · 사용 안내 · 사용자) + 본문. 860px 이하는 위 이름 줄 + 아래 탭 막대 + ‘메뉴’ 시트. */
/** badge: 사이드바 로고 아래(넓은 화면), top: 본문 위 띠(860px 이하에서만 보인다) */
export function Shell({ tabs, user, top, badge, redirects }: { tabs: Tab[]; user?: ReactNode; top?: ReactNode; badge?: ReactNode; redirects?: Record<string, string> }) {
  const [id, go] = useHashTab(tabs, redirects);
  const [sheet, setSheet] = useState(false);
  const cur = tabs.find((t) => t.id === id) ?? tabs[0];
  const work = tabs.filter((t) => (t.group ?? 'work') === 'work');
  const admin = tabs.filter((t) => t.group === 'admin');
  const help = tabs.filter((t) => t.group === 'help');
  const pick = (n: string) => { setSheet(false); go(n); };
  const nav = (t: Tab) => {
    const Icon = t.icon;
    return (
      <button key={t.id} type="button" className={'nav__item' + (t.id === cur.id ? ' is-on' : '')} aria-current={t.id === cur.id ? 'page' : undefined} onClick={() => pick(t.id)}>
        {Icon && <Icon size={20} strokeWidth={1.7} aria-hidden="true" />}
        <span>{t.label}</span>
      </button>
    );
  };
  const logo = (
    <a className="logo" href="#/" onClick={(e) => { e.preventDefault(); pick(tabs[0].id); }}>
      <span className="logo__mark" aria-hidden="true">CS</span>
      <span className="logo__text"><strong>{SITE.title}</strong><span>ATENSYSTEM</span></span>
    </a>
  );
  return (
    <div className="app">
      <aside className="side">
        <div className="side__head">{logo}{badge}</div>
        <nav className="side__nav" aria-label="메뉴">
          <p className="nav__label" id="nav-work">업무</p>
          <div className="nav__group" aria-labelledby="nav-work">{work.map(nav)}</div>
          {admin.length > 0 && <p className="nav__label" id="nav-admin">관리</p>}
          <div className="nav__group" aria-labelledby="nav-admin">{admin.map(nav)}</div>
        </nav>
        <div className="side__foot">
          {help.length > 0 && <div className="nav__group">{help.map(nav)}</div>}
          {user && <div className="side__user">{user}</div>}
        </div>
      </aside>

      <header className="mtop">{logo}</header>

      <div className="body">
        {top && <div className="body__top">{top}</div>}
        <main className="main" key={cur.id}>
          <div className="wrap">{cur.el}</div>
        </main>
        <footer className="foot">
          <div className="wrap foot__in">
            <span>© {new Date().getFullYear()} ATENSYSTEM. 사내 업무용 시스템</span>
            <span className="foot__sep">|</span><span>문의: 경영지원팀</span>
          </div>
        </footer>
      </div>

      {/* 모바일 — 자주 쓰는 업무 메뉴는 아래 막대에, 나머지는 ‘메뉴’에서 */}
      <nav className="tabbar" aria-label="모바일 메뉴">
        {work.map((t) => (
          <button key={t.id} type="button" className={'tabbar__btn' + (t.id === cur.id ? ' is-on' : '')} onClick={() => pick(t.id)}>{t.short ?? t.label}</button>
        ))}
        <button type="button" className={'tabbar__btn' + (sheet || ![...work].some((t) => t.id === cur.id) ? ' is-on' : '')} aria-expanded={sheet} onClick={() => setSheet(!sheet)}>메뉴</button>
      </nav>
      {sheet && (
        <div className="sheet" role="dialog" aria-label="전체 메뉴" onClick={() => setSheet(false)}>
          <div className="sheet__in" onClick={(e) => e.stopPropagation()}>
            {user && <div className="sheet__user">{user}</div>}
            <p className="sheet__label">관리</p>
            {admin.map((t) => <button key={t.id} type="button" className={'sheet__item' + (t.id === cur.id ? ' is-on' : '')} onClick={() => pick(t.id)}>{t.label}</button>)}
            {help.map((t) => <button key={t.id} type="button" className={'sheet__item' + (t.id === cur.id ? ' is-on' : '')} onClick={() => pick(t.id)}>{t.label}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}
