import { Shell } from './shell/Shell';
import { Dashboard } from './pages/Dashboard';
import { Requests } from './pages/Requests';
import { Intake } from './pages/Intake';
import { Master } from './pages/Master';
import { Weekly } from './pages/Weekly';
import { Ledger } from './pages/Ledger';
import { Settings } from './pages/Settings';
import { Guide } from './pages/Guide';
import { UserBar } from './pages/UserBar';
import { ChartColumn, CircleHelp, Database, House, List, SlidersVertical, SquarePlus, Table } from 'lucide-react';

// 메뉴 id(주소 #/id)는 그대로 둔다 — 북마크 · 화면 확인 스크립트가 쓰는 주소가 바뀌지 않게.
export default function App() {
  return (
    <Shell
      user={<UserBar />}
      tabs={[
        { id: 'home', label: '대시보드', short: '홈', el: <Dashboard />, group: 'work', icon: House },
        { id: 'list', label: '요청 관리', short: '요청', el: <Requests />, group: 'work', icon: List },
        { id: 'new', label: '신규 접수', short: '접수', el: <Intake />, group: 'work', icon: SquarePlus },
        { id: 'master', label: '기준 정보', el: <Master />, group: 'admin', icon: Database },
        { id: 'weekly', label: '리포트', el: <Weekly />, group: 'admin', icon: ChartColumn },
        { id: 'ledger', label: 'AS대장', el: <Ledger />, group: 'admin', icon: Table },
        { id: 'settings', label: '설정', el: <Settings />, group: 'admin', icon: SlidersVertical },
        { id: 'guide', label: '사용 안내', el: <Guide />, group: 'help', icon: CircleHelp },
      ]}
    />
  );
}
