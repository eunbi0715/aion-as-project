import { Shell } from './shell/Shell';
import { Dashboard } from './pages/Dashboard';
import { Requests } from './pages/Requests';
import { Intake } from './pages/Intake';
import { Master } from './pages/Master';
import { Weekly } from './pages/Weekly';
import { Ledger } from './pages/Ledger';
import { Settings } from './pages/Settings';
import { Guide } from './pages/Guide';

export default function App() {
  return (
    <Shell
      tabs={[
        { id: 'home', label: '현황', el: <Dashboard /> },
        { id: 'list', label: '요청 목록', el: <Requests /> },
        { id: 'new', label: '접수', el: <Intake /> },
        { id: 'master', label: '기준 정보', el: <Master /> },
        { id: 'weekly', label: '주간 리포트', el: <Weekly /> },
        { id: 'ledger', label: '대장 내보내기', el: <Ledger /> },
        { id: 'settings', label: '설정 · 자료', el: <Settings /> },
        { id: 'guide', label: '사용 안내', el: <Guide /> },
      ]}
    />
  );
}
