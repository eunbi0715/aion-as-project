import { Shell } from './shell/Shell';
import { Dashboard } from './pages/Dashboard';
import { Requests } from './pages/Requests';
import { Intake } from './pages/Intake';
import { Master } from './pages/Master';
import { Equipment } from './pages/Equipment';
import { Customers } from './pages/Customers';
import { Report } from './pages/Report';
import { Settings } from './pages/Settings';
import { Guide } from './pages/Guide';
import { UserBar } from './pages/UserBar';
import { useFixedDate } from './useData';
import { Building2, ChartColumn, CircleHelp, Database, House, List, Package, SlidersVertical, SquarePlus } from 'lucide-react';

// 메뉴 id(주소 #/id)는 그대로 둔다 — 북마크 · 화면 확인 스크립트가 쓰는 주소가 바뀌지 않게.
// 1안: ‘AS대장’ 메뉴는 ‘리포트’ 안의 탭이 됐다(#/weekly/ledger). 예전 주소 #/ledger 는 그리로 바꾼다.
/** 설정에서 기준일을 고정해 두면 사이드바 위쪽에 알린다(860px 이하는 본문 위 띠) — 테스트용 설정이 운영 중에 켜진 채 남지 않게 */
function FixedBadge({ bar = false }: { bar?: boolean }) {
  const fixed = useFixedDate();
  if (!fixed) return null;
  if (bar) return <div className="fixbar" role="status"><span className="fixbar__dot" aria-hidden="true" />기준일 고정 중 ({fixed}) <a href="#/settings">설정에서 해제</a></div>;
  return <a className="fixbadge" href="#/settings" title="설정에서 해제"><span className="fixbar__dot" aria-hidden="true" />기준일 고정 중 ({fixed})</a>;
}

export default function App() {
  return (
    <Shell
      user={<UserBar />}
      badge={<FixedBadge />}
      top={<FixedBadge bar />}
      redirects={{ ledger: 'weekly/ledger' }}
      tabs={[
        { id: 'home', label: '대시보드', short: '홈', el: <Dashboard />, group: 'work', icon: House },
        { id: 'list', label: '요청 관리', short: '요청', el: <Requests />, group: 'work', icon: List },
        { id: 'new', label: '신규 접수', short: '접수', el: <Intake />, group: 'work', icon: SquarePlus },
        { id: 'customers', label: '고객사 관리', el: <Customers />, group: 'admin', icon: Building2 },
        { id: 'equipment', label: '장비 관리', el: <Equipment />, group: 'admin', icon: Package },
        { id: 'master', label: '기준 정보', el: <Master />, group: 'admin', icon: Database },
        { id: 'weekly', label: '리포트', el: <Report />, group: 'admin', icon: ChartColumn },
        { id: 'settings', label: '설정', el: <Settings />, group: 'admin', icon: SlidersVertical },
        { id: 'guide', label: '사용 안내', el: <Guide />, group: 'help', icon: CircleHelp },
      ]}
    />
  );
}
