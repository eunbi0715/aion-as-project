// 검색형 고객사 선택(7판) — 신규 접수 · 요청 관리 필터 · 리포트 필터가 함께 쓴다.
// 대표 이름 · 다른 이름 · 코드 · 초성으로 거르고, 목록에 있는 것만 선택된다(입력한 글자는 저장하지 않는다).
// 사업장이 있으면 ‘고객사 > 사업장’ 두 단계로 고른다. 결과가 없으면 ‘신규 고객사 등록 요청’만 보인다(onRequest 가 있을 때).
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Badge } from '../shell/ui';
import type { Customer, Data } from '../domain/as';
import { CSTATUS_LABEL, CSTATUS_TONE, custState } from '../domain/contract';
import { matchText } from '../domain/search';

const RECENT = 5;
/** 최근에 접수한 고객사(접수일 · 번호가 늦은 순, 겹치지 않게) */
export function recentCustomers(data: Data, n = RECENT): string[] {
  const out: string[] = [];
  const names = new Set(data.master.customers.filter((c) => c.active !== false).map((c) => c.name));
  for (const t of [...data.tickets].sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no))) {
    if (names.has(t.customer) && !out.includes(t.customer)) out.push(t.customer);
    if (out.length >= n) break;
  }
  return out;
}

type Props = {
  data: Data;
  asOf: string;
  value: string;                     // 고객사 이름
  site?: string;                     // 사업장 id
  onChange: (name: string, site: string) => void;
  label?: string;
  filter?: boolean;                  // 필터용 — ‘전체’ 선택, 사용 안 함 고객사도 보인다, 등록 요청 없음
  onRequest?: (name: string) => void;
  placeholder?: string;
};

export function CustomerPick({ data, asOf, value, site = '', onChange, label = '고객사', filter = false, onRequest, placeholder }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const custs = data.master.customers.filter((c) => filter || c.active !== false);
  const cur = data.master.customers.find((c) => c.name === value);
  const recent = useMemo(() => (filter ? [] : recentCustomers(data)), [data, filter]);
  const status = useMemo(() => new Map(custs.map((c) => [c.id, custState(data, c.id, asOf).status])), [data, asOf]);   // eslint-disable-line react-hooks/exhaustive-deps
  const hit = (c: Customer) => matchText(q, [c.name, ...c.aliases, c.code ?? '']);
  const list: { c: Customer; group: string }[] = q.trim()
    ? custs.filter(hit).map((c) => ({ c, group: '' }))
    : [...recent.map((n) => ({ c: custs.find((c) => c.name === n)!, group: '최근 접수' })), ...custs.filter((c) => !recent.includes(c.name)).map((c) => ({ c, group: recent.length ? '전체' : '' }))];
  const items = filter && !q.trim() ? [{ c: null as Customer | null, group: '' }, ...list] : list;
  const pick = (c: Customer | null) => {
    onChange(c?.name ?? '', '');
    setQ(''); setOpen(false);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt(Math.min(items.length - 1, at + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)); }
    else if (e.key === 'Enter') { if (open && items[at]) { e.preventDefault(); pick(items[at].c); } }
    else if (e.key === 'Escape') { setOpen(false); setQ(''); }
  };
  const close = () => setTimeout(() => { if (!box.current?.contains(document.activeElement)) { setOpen(false); setQ(''); } }, 120);
  const shown = open ? q : value || '';
  const sites = cur?.sites ?? [];
  return (
    <div className="combo" ref={box} data-combo={label}>
      <div className="combo__row">
        <input
          className="input" role="combobox" aria-label={label} aria-expanded={open} aria-controls={id} aria-autocomplete="list"
          aria-activedescendant={open && items[at] ? `${id}-${at}` : undefined}
          value={shown} placeholder={placeholder ?? (filter ? '전체' : '이름 · 다른 이름 · 코드 · 초성으로 찾기')}
          onFocus={() => { setOpen(true); setAt(0); }} onBlur={close}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setAt(0); }} onKeyDown={onKey}
        />
        {sites.length > 0 && !filter && (
          <select className="input combo__site" value={site} aria-label={`${label} 사업장`} onChange={(e) => onChange(value, e.target.value)}>
            <option value="">사업장 전체</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>
      {open && (
        <ul className="combo__list" id={id} role="listbox" aria-label={`${label} 목록`}>
          {items.map((x, i) => (
            <li key={x.c?.id ?? 'all'} id={`${id}-${i}`} role="option" aria-selected={i === at} className={'combo__opt' + (i === at ? ' is-on' : '')}
              onMouseDown={(e) => { e.preventDefault(); pick(x.c); }} onMouseEnter={() => setAt(i)}>
              {x.group && (i === 0 || items[i - 1].group !== x.group) && <span className="combo__group">{x.group}</span>}
              {x.c ? (
                <span className="combo__line">
                  <span className="combo__name">{x.c.name}{x.c.active === false && ' (사용 안 함)'}</span>
                  <span className="combo__sub">{[x.c.code, x.c.aliases.join(', ')].filter(Boolean).join(' · ')}</span>
                  <Badge tone={CSTATUS_TONE[status.get(x.c.id) ?? 'none']}>{CSTATUS_LABEL[status.get(x.c.id) ?? 'none']}</Badge>
                </span>
              ) : <span className="combo__line"><span className="combo__name">전체</span></span>}
            </li>
          ))}
          {items.length === 0 && (
            <li className="combo__empty" role="option" aria-selected={false}>
              <span className="hint">‘{q}’와(과) 맞는 고객사가 없습니다.</span>
              {onRequest && q.trim() && <button type="button" className="btn btn--sm" data-cust-request onMouseDown={(e) => { e.preventDefault(); onRequest(q.trim()); setQ(''); setOpen(false); }}>신규 고객사 등록 요청</button>}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
