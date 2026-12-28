import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { download, today } from '../lib/io';
import { clearAll, load } from '../lib/store';
import { fmtSize, roomFor } from '../domain/storage';
import { usedChars } from '../saveRoom';
import { SaveAlert } from './parts';
import { BACKUP_NOTE } from '../domain/contact';
import { ConfirmButton, CopyButton, Notice, PageHead, Segmented, Tip, Toggle } from '../shell/ui';
import { JUDGE_COLS, expiringCustomers, expiryMessage, judgeOn } from '../domain/notify';
import { LEDGER_HEADERS, headersOf } from '../domain/ledger';
import { LedgerImport } from './LedgerImport';
import { ArchivePanel } from './Archive';
import { DEFAULT_KPI, DELAY_OK_MAX, DELAY_PARTIAL_MAX, TYPES, isYmd, type Data, type Family, type Settings as S } from '../domain/as';
import { KPI_NAMES, type KpiId } from '../domain/kpi';
import { looksLikeData, migrate } from '../domain/migrate';
import { parseFamilies, withMasterDefaults } from '../domain/items';
import { DEFAULT_EXPIRE_SOON, withContractDefaults } from '../domain/contract';
import { emptyData, sampleData } from '../data/sample';
import { useData } from '../useData';
import { useMe } from '../me';

const KPI_ROWS: { id: KpiId; unit: string; word: string }[] = [
  { id: 'avgDays', unit: '일', word: '이하' }, { id: 'doneRate', unit: '%', word: '이상' }, { id: 'okRate', unit: '%', word: '이상' },
  { id: 'checkRate', unit: '%', word: '이상' }, { id: 'fitRate', unit: '%', word: '이상' }, { id: 'preventRate', unit: '%', word: '이상' },
];
const SECTIONS = [
  { id: 'set-target', label: '목표 기한' }, { id: 'set-lists', label: '선택 항목' }, { id: 'set-ledger', label: 'AS대장 계산' }, { id: 'set-kpi', label: '분기 KPI 목표' }, { id: 'set-notify', label: '알림' },
  { id: 'set-data', label: '데이터 관리' }, { id: 'set-reset', label: '초기화 · 테스트', danger: true },
];

/** 설정 한 줄 — 제목 + 설명 | 입력 */
function Row({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return (
    <div className="srow">
      <div className="srow__text"><strong>{title}</strong>{desc && <span>{desc}</span>}</div>
      {children && <div className="srow__ctl">{children}</div>}
    </div>
  );
}

function Holidays({ value, onCommit }: { value: string[]; onCommit: (v: string[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState('');
  const add = () => { if (isYmd(v)) onCommit([...new Set([...value, v])].sort()); setV(''); setAdding(false); };
  return (
    <div className="hdays">
      {value.map((d) => (
        <span key={d} className="hday">{d}<button type="button" aria-label={`${d} 휴일 삭제`} onClick={() => onCommit(value.filter((x) => x !== d))}><X size={12} strokeWidth={2} /></button></span>
      ))}
      {adding ? (
        <span className="row">
          <input className="input input--sm input--auto" type="date" aria-label="추가할 휴일" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') setAdding(false); }} />
          <button type="button" className="btn btn--sm" disabled={!isYmd(v)} onClick={add}>추가</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setAdding(false); setV(''); }}>취소</button>
        </span>
      ) : <button type="button" className="btn btn--sm" onClick={() => setAdding(true)}>+ 휴일 추가</button>}
    </div>
  );
}

/** 쉼표로 구분한 목록 입력(기준 정보에서 옮겨 옴) — 입력란을 벗어날 때 나눈다(입력 도중에 쉼표가 사라지지 않게). onDraft 는 저장 버튼이 쓸 지금의 글. */
const toList = (s: string) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))];
function ListInput({ value, label, onCommit, onDraft }: { value: string[]; label: string; onCommit: (v: string[]) => void; onDraft?: (text: string) => void }) {
  const joined = value.join(', ');
  const [v, setV] = useState(joined);
  useEffect(() => setV(joined), [joined]);
  return <input className="input" aria-label={label} value={v} onChange={(e) => { setV(e.target.value); onDraft?.(e.target.value); }} onBlur={() => { if (toList(v).join(', ') !== joined) onCommit(toList(v)); }} />;
}

type ListKey = 'channels' | 'kinds' | 'methods' | 'contractTypes';
const LIST_ROWS: { k: ListKey; field: 'channel' | 'kind' | 'method'; label: string }[] = [
  { k: 'channels', field: 'channel', label: '요청 경로' }, { k: 'kinds', field: 'kind', label: '구분' }, { k: 'methods', field: 'method', label: '처리방법' },
];

/** 선택 항목 한 줄 — 읽기는 칩, [편집]이면 입력칸 + 저장 · 취소. 쓴 요청이 있는 값을 빼면 저장 전에 한 번 알린다(요청은 바꾸지 않는다). */
function ChoiceRow({ data, k, field, label, onSave }: { data: Data; k: ListKey; field?: 'channel' | 'kind' | 'method'; label: string; onSave: (v: string[]) => void }) {
  const value = data.master[k] ?? [];
  // 6판: 계약 유형은 계약이 쓰는 값을 센다
  const count = (x: string) => (field ? data.tickets.filter((t) => t[field] === x).length : (data.master.contracts ?? []).filter((c) => c.type === x).length);
  const what = field ? '요청' : '계약';
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState('');
  const [warn, setWarn] = useState<string[] | null>(null);
  const next = toList(text);
  const open = () => { setText(value.join(', ')); setWarn(null); setEdit(true); };
  const close = () => { setEdit(false); setWarn(null); };
  const save = () => {
    if (!warn) {
      const used = value.filter((x) => !next.includes(x)).map((x) => [x, count(x)] as const).filter(([, n]) => n > 0);
      if (used.length) { setWarn(used.map(([x, n]) => `‘${x}’을(를) 쓴 ${what} ${n}건이 있습니다. 목록에서 빼도 지난 ${what}의 값은 그대로 남습니다.`)); return; }
    }
    onSave(next); close();
  };
  return (
    <div className="srow" data-choice={k}>
      <div className="srow__text">
        <strong>{label}</strong>
        {edit ? (
          <div className="stack stack--tight">
            <ListInput value={value} label={`${label} 선택 값`} onCommit={(v) => setText(v.join(', '))} onDraft={(t) => { setText(t); setWarn(null); }} />
            <span>쉼표로 구분해 입력합니다.</span>
            {warn && <Notice tone="warn">{warn.map((w) => <div key={w}>{w}</div>)}</Notice>}
          </div>
        ) : <div className="chips chips--ro">{value.map((x) => <span key={x} className="chip">{x}</span>)}</div>}
      </div>
      <div className="srow__ctl">
        {edit ? <>
          <button type="button" className="btn btn--pri btn--sm" disabled={!next.length} onClick={save}>{warn ? '그래도 저장' : '저장'}</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={close}>취소</button>
        </> : <button type="button" className="btn btn--sm" aria-label={`${label} 편집`} onClick={open}>편집</button>}
      </div>
    </div>
  );
}

/** 5판: 제품군 — ‘이름(코드)’ 를 쉼표로 이어 고친다(읽는 규칙은 items.ts parseFamilies). 품목이 쓰는 코드는 뺄 수 없다 */
function FamilyRow({ data, onSave }: { data: Data; onSave: (v: Family[]) => void }) {
  const value = withMasterDefaults(data.master).families;
  const items = withMasterDefaults(data.master).items;
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState('');
  const { list, bad } = parseFamilies(text);
  const lost = value.filter((f) => !list.some((x) => x.code === f.code) && items.some((it) => it.family === f.code));
  const ok = edit && list.length > 0 && !bad.length && !lost.length;
  return (
    <div className="srow" data-choice="families">
      <div className="srow__text">
        <strong>제품군</strong>
        {edit ? (
          <div className="stack stack--tight">
            <input className="input" aria-label="제품군 선택 값" value={text} onChange={(e) => setText(e.target.value)} />
            <span>‘이름(영문 코드 2~4자)’를 쉼표로 구분해 입력합니다. 코드는 품목코드에 들어가며, 품목이 쓰는 코드는 뺄 수 없습니다.</span>
            {bad.length > 0 && <Notice tone="warn">형식을 확인해 주세요: {bad.join(', ')}</Notice>}
            {lost.length > 0 && <Notice tone="warn">품목이 쓰는 제품군이라 뺄 수 없습니다: {lost.map((f) => `${f.name}(${f.code})`).join(', ')}</Notice>}
          </div>
        ) : <div className="chips chips--ro">{value.map((f) => <span key={f.code} className="chip">{f.name} ({f.code})</span>)}</div>}
      </div>
      <div className="srow__ctl">
        {edit ? <>
          <button type="button" className="btn btn--pri btn--sm" disabled={!ok} onClick={() => { onSave(list); setEdit(false); }}>저장</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEdit(false)}>취소</button>
        </> : <button type="button" className="btn btn--sm" aria-label="제품군 편집" onClick={() => { setText(value.map((f) => `${f.name}(${f.code})`).join(', ')); setEdit(true); }}>편집</button>}
      </div>
    </div>
  );
}

export function Settings() {
  const { data, setData, asOf, saveFailed } = useData();
  const s = data.settings;
  const me = useMe();
  const admin = me.role === 'admin';
  const [msg, setMsg] = useState('');
  const [prio, setPrio] = useState(false);
  const [askAsOf, setAskAsOf] = useState<boolean | null>(null);   // 기준일 고정을 켜거나 끄기 전 확인(가이드 SET-01 — 위험 작업은 확인 단계)
  const [restore, setRestore] = useState<{ name: string; data: Data; notes: string[] } | null>(null);   // 복원 전 확인
  const file = useRef<HTMLInputElement>(null);
  // 시스템이 새 버전으로 바뀔 때 따로 남겨 둔, 변환 전 데이터
  const olds = ([['data_v1', '1차 버전'], ['data_v2', '2차 버전'], ['data_v3', '3차 버전'], ['data_v4', '4차 버전'], ['data_v5', '5판'], ['data_v6', '6판'], ['data_v7', '7판'], ['data_v8', '8판']] as const).map(([k, label]) => ({ label, raw: load<unknown>(k, null) })).filter((x) => x.raw != null);
  const room = roomFor(usedChars(), 0, 0);
  const [notice, setNotice] = useState(false);
  const expiring = expiringCustomers(data, asOf);
  const expiryText = expiryMessage(expiring, asOf, s.expireSoon ?? DEFAULT_EXPIRE_SOON);
  const up = (p: Partial<S>) => setData((d) => ({ ...d, settings: { ...d.settings, ...p } }));
  const setHead = (i: number, v: string) => setData((d) => ({ ...d, settings: { ...d.settings, headers: headersOf(d.settings).map((h, k) => (k === i ? v : h)) } }));
  const num = (v: string, min = 0) => { const n = Math.floor(Number(v || 0)); return Number.isFinite(n) && n >= min ? n : null; };
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const importJson = async (f: File) => {
    try {
      const raw: unknown = JSON.parse(await f.text());
      if (!looksLikeData(raw)) throw new Error('형식');
      const m = migrate(raw, today());   // 이전 버전에서 내보낸 파일이면 지금 판으로 변환해서 넣는다
      setMsg('');
      setRestore({ name: f.name, data: m.data, notes: m.changed ? m.notes : [] });   // 바로 바꾸지 않고 확인을 받는다
    } catch {
      setMsg('이 시스템에서 내보낸 JSON 파일이 아닙니다. 복원하지 않았습니다.');
    }
  };

  return (
    <>
      <PageHead title="설정" lead="변경하면 바로 저장되고, 모든 사용자의 계산에 적용됩니다." right={<span className="pill">관리자만 변경 가능</span>} />
      <SaveAlert on={saveFailed} />
      {!admin && <Notice tone="info">지금 역할은 ‘{me.role === 'intake' ? '접수 담당' : '처리 담당'}’이라 설정을 볼 수만 있습니다. 변경하려면 사이드바 아래에서 관리자 역할을 선택하세요.</Notice>}
      {msg && <Notice tone={msg.includes('아닙니다') ? 'bad' : 'ok'}>{msg}</Notice>}

      <div className="setgrid">
        <nav className="setnav" aria-label="설정 구역">
          {SECTIONS.map((x) => <button key={x.id} type="button" className={'setnav__item' + (x.danger ? ' is-danger' : '')} onClick={() => go(x.id)}>{x.label}</button>)}
        </nav>

        <div className="stack stack--cards">
          <fieldset className="card setcard" id="set-target" data-card="target-rule" disabled={!admin}>
            <h3>목표 기한</h3>
            <p className="setcard__lead">화면의 ‘기한 넘김 · 오늘 마감’ 표시에만 쓰이는 시스템 내부 기준입니다. <strong>AS대장의 SLA(일) · 지연여부에는 영향을 주지 않습니다.</strong></p>
            <Row title="우선순위별 목표 기한" desc="바꿔도 이미 접수한 요청의 기한은 그대로입니다. 새로 접수하는 요청부터 적용됩니다.">
              <span className="prio">
                {s.priorities.map((p, i) => (
                  <label key={i} className="prio__item"><span>{p.name}</span><input className="input input--sm input--num" inputMode="numeric" aria-label={`${p.name} 목표 기한(일)`} value={String(p.sla)} onChange={(e) => { const n = num(e.target.value); if (n != null) up({ priorities: s.priorities.map((x, k) => (k === i ? { ...x, sla: n } : x)) }); }} /><span className="hint">일</span></label>
                ))}
                <button type="button" className="linkbtn" aria-expanded={prio} onClick={() => setPrio(!prio)}>{prio ? '닫기' : '편집'}</button>
              </span>
            </Row>
            {prio && (
              <div className="subpanel">
                {s.priorities.map((p, i) => (
                  <div key={i} className="row">
                    <input className="input input--sm" style={{ maxWidth: 200 }} aria-label={`우선순위 ${i + 1} 이름`} value={p.name} onChange={(e) => up({ priorities: s.priorities.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })} />
                    {s.priorities.length > 1 && <ConfirmButton className="btn btn--ghost btn--sm btn--del" label="삭제" confirm="삭제 확인" onConfirm={() => up({ priorities: s.priorities.filter((_, k) => k !== i) })} />}
                  </div>
                ))}
                <div className="row"><button type="button" className="btn btn--sm" onClick={() => up({ priorities: [...s.priorities, { name: `우선순위 ${s.priorities.length + 1}`, sla: 3 }] })}>우선순위 추가</button></div>
                <p className="hint">대장의 우선순위는 ‘긴급’ · ‘일반’ 두 가지입니다.</p>
              </div>
            )}
            <Row title="날짜 세는 방법" desc="영업일은 주말과 아래 휴일을 세지 않습니다.">
              <Segmented label="날짜 세는 방법" value={s.bizDays ? 'biz' : 'cal'} onChange={(v) => up({ bizDays: v === 'biz' })} options={[{ id: 'biz', label: '영업일' }, { id: 'cal', label: '달력일' }]} />
            </Row>
            <Row title="‘오늘 마감 · 임박’ 기준" desc="남은 날이 이 값 이하이면 임박으로 표시합니다.">
              <span className="row"><input className="input input--sm input--num" inputMode="numeric" aria-label="기한 임박 기준" value={String(s.soon)} onChange={(e) => { const n = num(e.target.value); if (n != null) up({ soon: n }); }} /><span className="hint">일 이하</span></span>
            </Row>
            <Row title="휴일" desc="목표 기한 계산에서 제외할 날입니다. 주말은 입력하지 않아도 됩니다.">
              <Holidays value={s.holidays} onCommit={(v) => up({ holidays: v })} />
            </Row>
            <Tip label="목표 기한 계산 방법"><p>목표 기한은 <strong>접수 다음 날부터</strong> 처리완료일(진행 중이면 기준일 {asOf})까지 세고, ‘고객 대기’와 ‘보류’로 둔 기간은 뺍니다(건 다음 날부터 해제한 날까지, 겹친 날은 한 번만). 넘기면 ‘기한 넘김’으로 표시할 뿐, 대장의 ‘지연여부’와는 다른 값입니다.</p></Tip>
          </fieldset>

          <fieldset className="card setcard" id="set-lists" data-card="choice-lists" disabled={!admin}>
            <h3>선택 항목</h3>
            <p className="setcard__lead">접수 화면과 AS대장에서 쓰는 선택 값입니다. AS대장(QP-910-1)의 드롭다운 값과 같아야 합니다.</p>
            {LIST_ROWS.map((r) => <ChoiceRow key={r.k} data={data} k={r.k} field={r.field} label={r.label} onSave={(v) => setData((d) => ({ ...d, master: { ...d.master, [r.k]: v } }))} />)}
            <FamilyRow data={data} onSave={(v) => setData((d) => ({ ...d, master: { ...withMasterDefaults(d.master), families: v } }))} />
            <ChoiceRow data={data} k="contractTypes" label="계약 유형" onSave={(v) => setData((d) => ({ ...d, master: { ...withContractDefaults(d.master), contractTypes: v } }))} />
            <Row title="만료 임박 기준일(일)" desc="H/W · S/W 가운데 먼저 끝나는 쪽의 계약 종료일(갱신 계약 포함)까지 남은 날(달력일)이 이 값 이하면 고객사 관리에서 ‘만료 임박’으로 표시합니다.">
              <span className="row"><input className="input input--sm input--num" inputMode="numeric" aria-label="만료 임박 기준일" value={String(s.expireSoon ?? DEFAULT_EXPIRE_SOON)} onChange={(e) => { const n = num(e.target.value); if (n != null) up({ expireSoon: n }); }} /><span className="hint">일 이하</span></span>
            </Row>
            <Row title="요청유형" desc="고정 · AS대장 KPI 계산 기준"><div className="chips chips--ro">{TYPES.map((x) => <span key={x} className="chip">{x}</span>)}</div></Row>
          </fieldset>

          <fieldset className="card setcard" id="set-ledger" data-card="ledger-rule" disabled={!admin}>
            <h3>AS대장 계산</h3>
            <p className="setcard__lead">QP-910-1 AS대장 엑셀 수식과 같은 방식으로 SLA(일) · 지연여부 · 고객확인 · 적합성을 계산합니다.</p>
            <Row title="SLA(일) 계산 시 휴일 제외" desc="기본값은 사용 안 함입니다. 켜면 기존 대장(주말만 제외)과 값이 달라져 보고 실적이 바뀝니다.">
              <Toggle checked={s.ledgerHolidays} label="SLA(일) 계산 시 휴일 제외" onChange={(v) => up({ ledgerHolidays: v })} />
            </Row>
            {s.ledgerHolidays && <Notice tone="warn">켜 둔 동안에는 ‘SLA(일)’ · ‘지연여부’가 <strong>대장과 달라집니다</strong>. 대장은 주말만 빼기 때문입니다. 대장과 같은 값을 쓰려면 꺼 주세요.</Notice>}
            <Row title="판정 열 포함" desc={`AS대장 맨 오른쪽에 ${JUDGE_COLS.join(' · ')} 열을 붙입니다. 기본값은 사용 안 함이고, 끄면 기존 대장과 같은 양식입니다.`}>
              <Toggle checked={judgeOn(s)} label="판정 열 포함" onChange={(v) => up({ ledgerJudge: v })} />
            </Row>
            <Row title="계산 규칙" desc={`SLA(일) = 처리시작일~처리완료일, 주말 제외 · 양 끝 포함 / 지연여부 ${DELAY_OK_MAX}일 이하 지연없음 · ${DELAY_PARTIAL_MAX}일 이하 일부지연 · 그 이상 완전지연`} />
            <Tip label="자세히"><dl className="kv">
              <dt>SLA(일)</dt><dd>처리시작일부터 처리완료일까지 <strong>실제로 걸린 날</strong>. <strong>주말만 빼고</strong> 시작일과 완료일을 모두 넣어 셉니다(엑셀 NETWORKDAYS 와 같습니다 — 당일 처리 1일, 수요일에 시작해 다음 화요일에 끝내면 5일). 공휴일은 빼지 않습니다. 처리시작일이 비어 있으면 접수일부터 셉니다.</dd>
              <dt>지연여부</dt><dd>{DELAY_OK_MAX}일 이하 ‘지연없음’ · {DELAY_OK_MAX + 1}~{DELAY_PARTIAL_MAX}일 ‘일부지연’ · {DELAY_PARTIAL_MAX + 1}일 이상 ‘완전지연’ · 완료일이 없으면 ‘미처리’</dd>
              <dt>고객확인</dt><dd>처리완료일과 확인자가 모두 있으면 ‘확인’, 아니면 ‘미확인’</dd>
              <dt>적합성</dt><dd>미확인이거나 완료일이 없거나 보류이면 ‘부적합’, 나머지는 ‘적합’</dd>
              <dt>상태</dt><dd>접수 · 담당 배정 → ‘접수’, 처리 중 · 고객 대기 → ‘진행중’, 처리완료 → ‘처리완료’, 보류 → ‘보류’</dd>
              <dt>기존 대장의 끝난 건</dt><dd>대장에 입력되어 있던 ‘SLA(일)’ · ‘지연여부’ · ‘고객확인’ · ‘적합성’을 그대로 둡니다. 이미 보고한 실적과 숫자가 달라지지 않게 하려는 것이고, 그런 건에는 ‘대장 값 유지’ 표시가 붙습니다.</dd>
            </dl></Tip>
            <details className="more setmore" data-heads>
              <summary>항목명 변경<ChevronDown size={16} strokeWidth={1.7} aria-hidden="true" /></summary>
              <div className="stack more__body">
                <p className="hint">대장의 항목명과 글자 하나까지 같아야 가져올 때 항목을 찾습니다. 다르면 여기서 고쳐 주세요. 순서는 바꿀 수 없습니다.</p>
                <div className="heads">
                  {headersOf(s).map((h, i) => <label key={i} className="field"><span className="field__label">{String.fromCharCode(65 + i)}열</span><input className="input" value={h} aria-label={`${String.fromCharCode(65 + i)} 항목명`} onChange={(e) => setHead(i, e.target.value)} /></label>)}
                </div>
                <div className="row"><button type="button" className="btn btn--sm" onClick={() => up({ headers: [...LEDGER_HEADERS] })}>처음 이름으로</button></div>
              </div>
            </details>
          </fieldset>

          <fieldset className="card setcard" id="set-kpi" data-card="kpi-target" disabled={!admin}>
            <h3>분기 KPI 목표</h3>
            <p className="setcard__lead">QP-930 품질목표와 같은 값으로 유지합니다. 대시보드 · 리포트의 달성 여부에 쓰입니다.</p>
            <div className="kpiset">
              {KPI_ROWS.map((k) => (
                <label key={k.id} className="kpiset__item">
                  <span>{KPI_NAMES[k.id]}</span>
                  <input className="input input--sm input--num" inputMode="decimal" aria-label={`${KPI_NAMES[k.id]} 목표`} value={String(s.kpi[k.id])} onChange={(e) => { const n = Number(e.target.value || 0); if (Number.isFinite(n) && n >= 0 && (k.unit === '일' || n <= 100)) up({ kpi: { ...s.kpi, [k.id]: n } }); }} />
                  <span className="hint">{k.unit} {k.word}</span>
                </label>
              ))}
            </div>
            <div className="row"><ConfirmButton className="linkbtn" label="QP-930 기준값으로 되돌리기" confirm="다시 누르면 기준값으로" onConfirm={() => up({ kpi: { ...DEFAULT_KPI } })} /></div>
          </fieldset>

          <section className="card setcard" id="set-notify" data-card="notify">
            <h3>알림</h3>
            <p className="setcard__lead">유지보수 계약 만료 임박 고객사를 팀즈 채널에 알리는 메시지입니다. 아직 자동 발송은 연결되지 않아, 미리보기를 복사해 붙여 넣습니다.</p>
            <Row title="만료 임박 메시지" desc={`기준일 ${asOf} · 종료 ${s.expireSoon ?? DEFAULT_EXPIRE_SOON}일 이내 ${expiring.length}곳 · 고객사명 · 계약번호 · 종료일 · D-n · 영업담당`}>
              <span className="row"><button type="button" className="btn" aria-expanded={notice} onClick={() => setNotice(!notice)}>{notice ? '미리보기 닫기' : '메시지 미리보기'}</button><CopyButton text={expiryText} label="복사" className="btn btn--pri" /></span>
            </Row>
            {notice && <pre className="pre" data-notify-preview>{expiryText}</pre>}
          </section>

          <section className="card setcard" id="set-data" data-card="backup">
            <h3>데이터 관리</h3>
            <p className="setcard__lead">요청 · 기준 정보 · 설정 · 상태 이력이 모두 담긴 JSON 파일입니다. AS대장 파일은 상태 이력이 빠지므로 백업이 아닙니다.</p>
            <Row title="백업 파일 받기" desc={`주 1회 이상 받습니다. ${BACKUP_NOTE}`}>
              <button type="button" className="btn btn--pri" onClick={() => download(`AS관리_데이터_${today()}.json`, JSON.stringify(data, null, 2), 'application/json')}>백업 다운로드</button>
            </Row>
            <Row title="백업 파일로 복원" desc="현재 데이터를 파일 내용으로 통째로 바꿉니다. 복원 전 현재 데이터를 먼저 백업하세요.">
              <button type="button" className="btn" disabled={!admin} onClick={() => file.current?.click()}>파일 선택</button>
              <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJson(f); e.target.value = ''; }} />
            </Row>
            {restore && (
              <Notice tone="warn">
                <strong>{restore.name}</strong> — 요청 {restore.data.tickets.length}건 · 고객사 {restore.data.master.customers.length}곳 · 설치장비 {restore.data.master.equips.length}개. 복원하면 지금 데이터(요청 {data.tickets.length}건)를 이 파일 내용으로 통째로 바꿉니다.
                <span className="row">
                  <button type="button" className="btn btn--sm btn--danger-line" onClick={() => { setData(restore.data); setMsg(`복원했습니다. 요청 ${restore.data.tickets.length}건 · 고객사 ${restore.data.master.customers.length}곳 · 설치장비 ${restore.data.master.equips.length}개.${restore.notes.length ? ' 이전 버전 파일이라 지금 버전으로 변환했습니다: ' + restore.notes.join(' ') : ''}`); setRestore(null); }}>복원</button>
                  <button type="button" className="btn btn--sm" onClick={() => setRestore(null)}>취소</button>
                </span>
              </Notice>
            )}
            {olds.length > 0 && (
              <Row title="변환 전 데이터" desc="시스템이 새 버전으로 바뀌기 전의 데이터를 이 브라우저에 따로 남겨 두었습니다.">
                <span className="row">{olds.map((o) => <button key={o.label} type="button" className="btn btn--sm" onClick={() => download(`AS관리_데이터_변환전_${o.label.replace(' ', '')}.json`, JSON.stringify(o.raw, null, 2), 'application/json')}>{o.label} (JSON)</button>)}</span>
              </Row>
            )}
            <details className="more setmore" data-card="import-row">
              <summary>기존 대장 가져오기<span className="hint">처음 한 번</span><ChevronDown size={16} strokeWidth={1.7} aria-hidden="true" /></summary>
              <fieldset className="plainset more__body" disabled={!admin}><LedgerImport data={data} setData={setData} /></fieldset>
            </details>
            <details className="more setmore" data-card="archive-row">
              <summary>연도별 보관 · 정리<span className="hint">연 1회</span><ChevronDown size={16} strokeWidth={1.7} aria-hidden="true" /></summary>
              <fieldset className="plainset more__body" disabled={!admin}><ArchivePanel data={data} setData={setData} asOf={asOf} /></fieldset>
            </details>
            <Row title="사용 용량" desc={room.near ? '저장 공간이 거의 찼습니다. 백업 후 아래 연도별 보관 · 정리를 진행해 주세요.' : undefined}>
              <span className="hint" data-room>{fmtSize(room.now)} / {fmtSize(room.quota)} ({room.pct}%) · 요청 {data.tickets.length}건</span>
            </Row>
            <Tip label="여러 자리에서 사용할 때"><p data-shared-note>여러 부서가 함께 쓰는 공용 저장은 현재 버전에 없습니다. 회사 IT 담당의 확인(회사 계정 로그인 · 앱 등록 · 관리자 동의)이 나올 때까지는 <strong>한 자리에서만 접수</strong>합니다 — 데이터는 이 브라우저에만 있고, 다른 자리와는 위 JSON 파일로 주고받습니다(복원하면 그 자리의 데이터를 통째로 바꿉니다). 기존 대장 엑셀 파일은 위 ‘기존 대장 가져오기’에서 올립니다.</p></Tip>
          </section>

          <fieldset className="card setcard setcard--danger" id="set-reset" disabled={!admin}>
            <h3>초기화 · 테스트</h3>
            <p className="setcard__lead">되돌릴 수 없는 작업입니다. 실행 전 백업 파일을 받아 두세요.</p>
            <Row title="기준일 고정 (테스트용)" desc="기한 · KPI를 특정 날짜 기준으로 다시 계산합니다. 켜 둔 동안에는 실제 현황과 다르게 보이므로 운영 중에는 끄세요.">
              <span className="row">
                {s.asOf && <input className="input input--sm input--auto" type="date" aria-label="기준일" value={s.asOf} onChange={(e) => e.target.value && up({ asOf: e.target.value })} />}
                <Toggle checked={askAsOf ?? !!s.asOf} label="기준일 고정" onChange={(v) => setAskAsOf(v === !!s.asOf ? null : v)} />
                {!s.asOf && <span className="hint">오늘 날짜 사용</span>}
              </span>
            </Row>
            {askAsOf != null && (
              <Notice tone="warn">
                {askAsOf ? `기준일을 오늘(${today()})로 고정합니다. 기한 · KPI가 이 날짜 기준으로 다시 계산되고, 모든 화면에 ‘기준일 고정 중’ 표시가 나옵니다.` : '기준일 고정을 해제합니다. 오늘 날짜 기준으로 다시 계산합니다.'}
                <span className="row">
                  <button type="button" className="btn btn--sm btn--danger-line" onClick={() => { up({ asOf: askAsOf ? today() : '' }); setAskAsOf(null); }}>{askAsOf ? '고정' : '해제'}</button>
                  <button type="button" className="btn btn--sm" onClick={() => setAskAsOf(null)}>취소</button>
                </span>
              </Notice>
            )}
            <Row title="예시 데이터 불러오기" desc="현재 데이터를 지우고 교육용 예시 데이터를 넣습니다.">
              <ConfirmButton className="btn btn--danger-line" label="예시 데이터 불러오기" confirm="지금 데이터를 지우고 예시를 넣습니다" onConfirm={() => { clearAll(); setData(sampleData(today())); setMsg('예시 데이터를 다시 넣었습니다.'); }} />
            </Row>
            <Row title="전체 초기화" desc="요청 · 기준 정보를 모두 지웁니다. 선택 항목(구분 · 요청 경로 · 부서 · 처리방법)은 남습니다.">
              <ConfirmButton className="btn btn--danger-line" label="전체 초기화" confirm="지금 데이터를 모두 지웁니다" onConfirm={() => { clearAll(); setData(emptyData()); setMsg('모두 지웠습니다. ‘기준 정보’에서 고객사와 설치장비부터 등록해 주세요.'); }} />
            </Row>
          </fieldset>
        </div>
      </div>
    </>
  );
}
