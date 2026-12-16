// 리포트 — [주간 보고] [AS대장 내려받기] 두 탭(1안: ‘AS대장’ 메뉴를 리포트 안으로 합쳤다).
// 탭은 주소에 남긴다: #/weekly = 주간 보고, #/weekly/ledger = AS대장 내려받기. 자료(useData)는 보이는 탭 하나만 부른다.
import { useEffect, useState } from 'react';
import { PageHead, Tabs } from '../shell/ui';
import { Weekly } from './Weekly';
import { LedgerExport } from './Ledger';

type T = 'week' | 'ledger';
const tabOf = (): T => (location.hash.replace(/^#\/?/, '').split('/')[1] === 'ledger' ? 'ledger' : 'week');

export function Report() {
  const [tab, setTab] = useState<T>(tabOf);
  useEffect(() => {
    const on = () => setTab(tabOf());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const pick = (t: T) => { location.hash = t === 'ledger' ? '/weekly/ledger' : '/weekly'; };
  return (
    <>
      <PageHead title="리포트" lead="주간 보고서를 만들고, AS대장 양식의 엑셀 파일을 기간별로 받습니다." />
      <Tabs label="리포트 종류" value={tab} onChange={pick} tabs={[{ id: 'week', label: '주간 보고' }, { id: 'ledger', label: 'AS대장 내려받기' }]} />
      {tab === 'week' ? <Weekly /> : <LedgerExport />}
    </>
  );
}
