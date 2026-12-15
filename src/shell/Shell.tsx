import { useEffect, useState, type ReactNode } from 'react';
import { SITE } from '../site';

/** group: work = 업무 메뉴, admin = 관리 메뉴, help = 제목 행 오른쪽 도움말 */
export type Tab = { id: string; label: string; el: ReactNode; group?: 'work' | 'admin' | 'help'; short?: string };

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

/** 제목 행(이름 · 업무 메뉴 | 관리 메뉴 · 사용자) + 본문 + 바닥 줄. 모바일은 아래 탭 막대. */
export function Shell({ tabs, user }: { tabs: Tab[]; user?: ReactNode }) {
  const [id, go] = useHashTab(tabs);
  const [sheet, setSheet] = useState(false);
  const cur = tabs.find((t) => t.id === id) ?? tabs[0];
  const work = tabs.filter((t) => (t.group ?? 'work') === 'work');
  const admin = tabs.filter((t) => t.group === 'admin');
  const help = tabs.filter((t) => t.group === 'help');
  const pick = (n: string) => { setSheet(false); go(n); };
  const tab = (t: Tab) => (
    <button key={t.id} type="button" className={'band__tab' + (t.id === cur.id ? ' is-on' : '')} aria-current={t.id === cur.id ? 'page' : undefined} onClick={() => pick(t.id)}>
      {t.label}
    </button>
  );
  return (
    <div className="app">
      <header className="band">
        <div className="band__in">
          <a className="band__name" href="#/" onClick={(e) => { e.preventDefault(); pick(tabs[0].id); }}>
            <span className="band__eyebrow">ATENSYSTEM · AIO:N CS</span>
            <span className="band__title">{SITE.title}</span>
          </a>
          <nav className="band__tabs" aria-label="메뉴">
            <span className="band__group" aria-label="업무">{work.map(tab)}</span>
            {admin.length > 0 && <span className="band__sep" aria-hidden="true" />}
            <span className="band__group band__group--admin" aria-label="관리">{admin.map(tab)}</span>
          </nav>
          <div className="band__right">
            {user}
            {help.map((t) => (
              <button key={t.id} type="button" className={'band__help' + (t.id === cur.id ? ' is-on' : '')} title={t.label} aria-label={t.label} onClick={() => pick(t.id)}>?</button>
            ))}
          </div>
        </div>
      </header>
      <main className="main" key={cur.id}>
        <div className="wrap">{cur.el}</div>
      </main>
      <footer className="foot">
        <div className="wrap foot__in">
          <span>© {new Date().getFullYear()} ATENSYSTEM. 사내 업무용 시스템</span>
          <span className="foot__sep">|</span><span>문의: 경영지원팀</span>
        </div>
      </footer>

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
