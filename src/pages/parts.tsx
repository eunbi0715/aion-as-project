// 여러 화면이 함께 쓰는 조각 — 상태 · 기한 표시, 고르는 칸, 접수 칸 묶음.
import { useEffect, useState } from 'react';
import { save } from '../lib/store';
import { guessKind } from '../domain/master';
import { itemInchLabel } from '../domain/items';
import { atSite, contractsOf, covers, inPeriod, isPerCall } from '../domain/contract';
import { VERDICT_LABEL, VERDICT_TONE, type JudgeOut, type Verdict } from '../domain/judge';
import { CustomerPick } from './CustomerPick';
import { Badge, ChoiceGroup, Field, Notice } from '../shell/ui';
import { HW_NONE, LEDGER_DELAY, STATUS_LABEL, TYPES, URGENCY_LABEL, isYmd, joinEquip, ledgerVals, slaFor, slaOf, splitEquip, urgency, type Data, type Equip, type Settings, type Status, type Ticket, type Urgency } from '../domain/as';
import type { Kpi } from '../domain/kpi';

/** 데이터를 저장하지 못했을 때 화면 맨 위에 알린다(저장 공간이 찬 경우) */
export function SaveAlert({ on }: { on: boolean }) {
  if (!on) return null;
  return <Notice tone="bad"><strong>방금 바꾼 내용을 이 브라우저에 저장하지 못했습니다.</strong> 저장 공간이 가득 찼습니다. 이 창을 닫기 전에 ‘설정 &gt; 데이터 관리’에서 백업 파일을 받아 두고, 같은 곳의 ‘연도별 보관 · 정리’로 오래된 끝난 건을 정리한 뒤 다시 저장해 주세요.</Notice>;
}

/** 기존 대장에서 가져온 끝난 건 — 대장에 적혀 있던 값을 그대로 쓰고 있다는 표시 */
export const isLedgerKept = (t: Ticket) => t.ledgerFixed && isYmd(t.doneDate);
export const KeptBadge = ({ t }: { t: Ticket }) => (isLedgerKept(t) ? <Badge tone="blue">대장 값 유지</Badge> : null);

/** 1안 상태 점 색(가이드 3.2). 라벨은 언제나 STATUS_LABEL */
export const STATUS_DOT: Record<Status, string> = { received: '#94A3B8', assigned: '#38BDF8', working: '#2563EB', waiting: '#A855F7', held: '#78716C', done: '#16A34A' };
const UR_TONE: Record<Urgency, 'mute' | 'bad' | 'warn' | 'ok'> = { done: 'mute', paused: 'mute', late: 'bad', soon: 'warn', ok: 'ok' };

export const StatusBadge = ({ s }: { s: Status }) => (
  <span className="sbadge" data-status={s}><i className="sbadge__dot" style={{ background: STATUS_DOT[s] }} aria-hidden="true" />{STATUS_LABEL[s]}</span>
);

export const delayTone = (d: string): 'ok' | 'warn' | 'bad' | 'mute' => (d === LEDGER_DELAY.ok ? 'ok' : d === LEDGER_DELAY.partial ? 'warn' : d === LEDGER_DELAY.full ? 'bad' : 'mute');

/** 진행 중이면 목표 기한 표시(앱 안의 값), 끝났으면 대장의 지연여부 */
export function DueBadge({ t, s, asOf }: { t: Ticket; s: Settings; asOf: string }) {
  if (t.status === 'done') {
    const d = ledgerVals(t, s).delay;
    return <Badge tone={delayTone(d)}>{d || '-'}</Badge>;
  }
  const u = urgency(t, s, asOf);
  return <Badge tone={UR_TONE[u]}>{URGENCY_LABEL[u]}</Badge>;
}

/**
 * 1안 목표 기한 글자 — 1줄 판단(2일 넘김 / 오늘 마감 / 기한 임박 / 기한 내 / 기한 멈춤), 2줄 근거(‘3일 중 5일’).
 * 끝난 건은 대장의 지연여부를 쓴다. 계산은 slaOf · urgency · ledgerVals 그대로.
 */
export function dueOf(t: Ticket, s: Settings, asOf: string): { text: string; tone: 'late' | 'soon' | 'ok' | 'mute'; detail: string } {
  if (t.status === 'done') {
    const v = ledgerVals(t, s);
    const tone = v.delay === LEDGER_DELAY.full ? 'late' : v.delay === LEDGER_DELAY.partial ? 'soon' : 'mute';
    return { text: v.delay || '-', tone, detail: v.days == null ? '' : `소요 ${v.days}일` };
  }
  const r = slaOf(t, s, asOf);
  const u = urgency(t, s, asOf);
  const detail = `${r.sla}일 중 ${r.net}일`;
  if (u === 'late') return { text: `${r.over}일 넘김`, tone: 'late', detail };
  if (u === 'paused') return { text: URGENCY_LABEL.paused, tone: 'mute', detail };
  if (r.due === asOf) return { text: '오늘 마감', tone: 'soon', detail };
  if (u === 'soon') return { text: URGENCY_LABEL.soon, tone: 'soon', detail };
  return { text: '기한 내', tone: 'ok', detail };
}

export function DueText({ t, s, asOf, two = false }: { t: Ticket; s: Settings; asOf: string; two?: boolean }) {
  const d = dueOf(t, s, asOf);
  if (!two) return <span className={'due due--' + d.tone}>{d.text}</span>;
  return (
    <span className="due2">
      <span className={'due due--' + d.tone}>{d.text}</span>
      {d.detail && <span className="due2__detail">{d.detail}</span>}
    </span>
  );
}

/** ‘3일 가운데 2일 씀’ */
export function slaLine(t: Ticket, s: Settings, asOf: string): string {
  const r = slaOf(t, s, asOf);
  return `${r.sla}일 가운데 ${r.net}일${r.over ? ` (${r.over}일 넘김)` : ''}`;
}

/** 요청 목록의 그 건으로 간다 */
/** 요청 관리를 조건 하나로 연다(4단계) — 다른 빠른 조건은 모두 끄고 연다 */
export function openList(p: Record<string, unknown>) {
  save('filter', { status: '', dept: '', customer: '', q: '', late: false, blank: false, unchecked: false, noKind: false, paid: false, judgeCheck: false, equipReq: false, onTemp: false, verdict: '', since: '', ...p });
  save('sel', '');
  location.hash = '/list';
  window.scrollTo(0, 0);
}
/** 고객사 관리를 요약 카드 하나로 연다(4단계) — 한 번 읽고 지운다 */
export function openCustomers(card: string) {
  save('cust_card', card);
  location.hash = '/customers';
  window.scrollTo(0, 0);
}

export function openTicket(id: string) {
  save('sel', id);
  location.hash = '/list';
  window.scrollTo(0, 0);
}

/** 좁은 화면인가(768px 이하) — 표 대신 카드를 그릴 때 */
export function useNarrow(): boolean {
  const [on, setOn] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => { const q = window.matchMedia(NARROW); const f = () => setOn(q.matches); f(); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return on;
}
const NARROW = '(max-width: 768px)';

export function Sel({ value, onChange, options, empty = '선택', label }: { value: string; onChange: (v: string) => void; options: string[]; empty?: string; label?: string }) {
  const list = value && !options.includes(value) ? [value, ...options] : options;   // 기준에 없는 옛 값도 잃지 않는다
  return (
    <select className="input" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {list.map((o) => <option key={o} value={o}>{o}{o === value && !options.includes(o) ? ' (기준에 없음)' : ''}</option>)}
    </select>
  );
}

/** 장비를 선택하면 비어 있는 ‘구분’ · 위치 · 상세위치를 채운다 — 구분은 품목의 솔루션 구분, 없으면 지난 요청에서 짐작(6차) */
export function useEquipSet(t: Ticket, set: (p: Partial<Ticket>) => void, data: Data) {
  return (p: Partial<Ticket>) => {
    const next = { ...t, ...p };
    if (!next.kind.trim() && (p.hw !== undefined || p.sw !== undefined)) {
      const names = [...splitEquip(next.hw), ...splitEquip(next.sw)];
      const fromItem = names.map((n) => data.master.equips.find((e) => e.customer === next.customer && e.name === n)).map((e) => data.master.items?.find((it) => it.code === e?.item)?.solution ?? '').find((x) => x && data.master.kinds.includes(x));
      const k = fromItem || guessKind(data, names);
      if (k) p = { ...p, kind: k };
    }
    set(p);
  };
}

/** 6차 — 접수 때 사람이 꼭 적는 칸(고객사 · 요청자 · 요청유형 · 요청 경로 · 우선순위 · 요청내용). 7판: 고객사는 검색형 선택 */
export function CoreFields({ t, set, data, asOf, onRequest }: { t: Ticket; set: (p: Partial<Ticket>) => void; data: Data; asOf?: string; onRequest?: (name: string) => void }) {
  const m = data.master;
  return (
    <>
      <div className="form form--2">
        <Field label="고객사 *"><CustomerPick data={data} asOf={asOf || t.date} value={t.customer} site={t.site} onRequest={onRequest} onChange={(name, site) => set(name === t.customer ? { site } : { customer: name, site, hw: '', sw: '' })} /></Field>
        <Field label="요청자 *"><input className="input" value={t.requester} aria-label="요청자" placeholder="부서 · 직함 (연락처는 입력하지 않음)" onChange={(e) => set({ requester: e.target.value })} /></Field>
      </div>
      {/* 1안: 요청유형 · 우선순위 · 요청 경로는 버튼 그룹. 값 목록은 기존 select 와 같은 원천(TYPES · 설정 우선순위 · 설정 > 선택 항목의 요청 경로) */}
      <div className="choices">
        <div className="field"><span className="field__label">요청유형 *</span><ChoiceGroup label="요청유형" value={t.type} options={TYPES} allowEmpty onChange={(v) => set({ type: v })} /></div>
        <div className="field"><span className="field__label">우선순위</span><ChoiceGroup label="우선순위" value={t.priority} options={data.settings.priorities.map((p) => p.name)} allowEmpty onChange={(v) => set({ priority: v, sla: v ? slaFor(data.settings, v) : t.sla })} /></div>
        <div className="field"><span className="field__label">요청 경로</span><ChoiceGroup label="요청 경로" value={t.channel} options={m.channels} allowEmpty onChange={(v) => set({ channel: v })} /></div>
      </div>
      <Field label="요청내용 *"><textarea className="input area" rows={4} value={t.content} aria-label="요청내용" placeholder="고객이 요청한 내용을 그대로 입력합니다" onChange={(e) => set({ content: e.target.value })} /></Field>
    </>
  );
}

/** 6차 — 나중에 채워도 되는 칸(장비 · 구분 · 위치 · 기한 · 접수일 · 접수자). 이관자는 접수자와 같은 값으로 저장한다(화면 칸 없음) */
export function MoreFields({ t, set, data }: { t: Ticket; set: (p: Partial<Ticket>) => void; data: Data }) {
  const m = data.master;
  const people = m.people.filter((p) => p.active !== false).map((p) => p.name);
  const setE = useEquipSet(t, set, data);
  return (
    <>
      <EquipChips t={t} set={setE} data={data} />
      <div className="form">
        <Field label="구분 (장비 선택 시 자동)" hint="배정할 때 필수"><Sel label="구분" value={t.kind} options={m.kinds} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="위치"><input className="input" value={t.location} onChange={(e) => set({ location: e.target.value })} /></Field>
        <Field label="상세위치"><input className="input" value={t.detail} onChange={(e) => set({ detail: e.target.value })} /></Field>
        <Field label="목표 기한(일)" hint="우선순위를 선택하면 채워집니다"><input className="input input--num" inputMode="numeric" value={String(t.sla)} aria-label="목표 기한(일)" onChange={(e) => { const n = Number(e.target.value || 0); if (Number.isFinite(n) && n >= 0) set({ sla: Math.floor(n) }); }} /></Field>
        <Field label="접수일 *"><input className="input" type="date" value={t.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label="접수자 *" hint="AS대장의 이관자도 같은 사람으로 기록됩니다"><Sel label="접수자" value={t.receiver} options={people} onChange={(v) => set({ receiver: v, transferer: v })} /></Field>
      </div>
    </>
  );
}

/** 접수하면서 배정 — 처리담당부서는 필수, 담당자는 선택(부서를 고르면 그 부서 사람만) */
export function AssignFields({ t, set, data }: { t: Ticket; set: (p: Partial<Ticket>) => void; data: Data }) {
  const m = data.master;
  const depts = m.depts.filter((d) => d.active !== false).map((d) => d.name);
  const people = m.people.filter((p) => p.active !== false && (!t.dept || p.dept === t.dept)).map((p) => p.name);
  return (
    <div className="form form--2" data-assign>
      <Field label="처리담당부서 *"><Sel label="처리담당부서" value={t.dept} options={depts} onChange={(v) => set({ dept: v, coDepts: t.coDepts.filter((d) => d !== v), ...(t.assignee && !m.people.some((p) => p.name === t.assignee && p.dept === v) ? { assignee: '' } : {}) })} /></Field>
      <Field label="담당자" hint={t.dept ? `선택 · ${t.dept} 사람만 표시합니다` : '선택 · 모르면 비워 둡니다'}><Sel label="담당자" value={t.assignee} options={people} empty="나중에 지정" onChange={(v) => set({ assignee: v })} /></Field>
    </div>
  );
}

/** 접수 칸 전체 — 요청 상세의 ‘접수 내용’이 쓴다 */
export function IntakeFields({ t, set, data, asOf }: { t: Ticket; set: (p: Partial<Ticket>) => void; data: Data; asOf?: string }) {
  return <><CoreFields t={t} set={set} data={data} asOf={asOf} /><MoreFields t={t} set={set} data={data} /></>;
}

/** 그 고객사(사업장을 골랐으면 그 사업장 + 사업장 미지정)의 사용 중인 설치장비 */
export function equipsOfSite(data: Data, customer: string, site = ''): Equip[] {
  return data.master.equips.filter((e) => e.customer === customer && e.active !== false && (!site || atSite(e, site)));
}
/** 접수일에 유효한 계약이 있는데 그 장비를 덮는 계약이 없으면 ‘범위 외’ — 판정(judge)처럼 건별 유상은 덮는 계약으로 보지 않는다 */
function outOfScope(data: Data, customer: string, date: string, e: Equip): boolean {
  const c = data.master.customers.find((x) => x.name === customer);
  if (!c) return false;
  const valid = contractsOf(data, c.id).filter((k) => inPeriod(k, date));
  return valid.length > 0 && !valid.some((k) => !isPerCall(k) && covers(k, e));
}

/**
 * 7판 장비 선택 — 그 고객사(· 사업장)의 설치장비만 칩으로 고른다(직접 입력 없음). 칩: ‘품목코드 품명 · 위치’.
 * 목록에 없는 장비는 ‘등록 요청’(품명 · 위치 메모)만 — 요청에 ‘장비 확인 필요’가 붙고, 장비 관리의 등록 요청 목록에 보인다.
 * 요청과 AS대장에는 지금처럼 장비 이름(쉼표로 이은 글)이 들어간다.
 */
export function EquipChips({ t, set, data }: { t: Ticket; set: (p: Partial<Ticket>) => void; data: Data }) {
  const [req, setReq] = useState<{ name: string; place: string } | null>(null);
  const items = data.master.items ?? [];
  const list = t.customer ? equipsOfSite(data, t.customer, t.site) : [];
  const none = splitEquip(t.hw).includes(HW_NONE);
  const toggle = (e: Equip, on: boolean) => {
    const cur = splitEquip(t[e.kind]).filter((x) => x !== HW_NONE);
    const place = on ? { ...(!t.location && e.location ? { location: e.location } : {}), ...(!t.detail && e.detail ? { detail: e.detail } : {}) } : {};
    set({ [e.kind]: joinEquip(on ? [...cur, e.name] : cur.filter((x) => x !== e.name)), ...place });
  };
  const drop = (kind: 'hw' | 'sw', name: string) => set({ [kind]: joinEquip(splitEquip(t[kind]).filter((x) => x !== name)) });
  const group = (kind: 'hw' | 'sw') => {
    const picked = splitEquip(t[kind]).filter((x) => x !== HW_NONE);
    const eqs = list.filter((e) => e.kind === kind);
    const stray = picked.filter((n) => !eqs.some((e) => e.name === n));
    return (
      <div className="field" data-field={kind}>
        <span className="field__label">{kind === 'hw' ? 'H/W' : 'S/W'} <span className="hint">{kind === 'hw' ? '여러 대면 모두 선택 · 완료 시 필수' : '설치 버전은 장비 관리 · 고객사 관리에서'}</span></span>
        <div className="row eqchips" role="group" aria-label={kind === 'hw' ? 'H/W' : 'S/W'}>
          {eqs.map((e) => {
            const it = items.find((x) => x.code === e.item);
            const on = picked.includes(e.name);
            const out = outOfScope(data, t.customer, t.date, e);
            return (
              <button key={e.id} type="button" className={'eqchip' + (on ? ' is-on' : '')} aria-pressed={on} title={e.name} data-equip-chip={e.name} disabled={kind === 'hw' && none} onClick={() => toggle(e, !on)}>
                <span className="eqchip__code">{e.item || '품목 미연결'}</span>
                <span>{it ? itemInchLabel(it) : e.name}{[e.location, e.detail].filter(Boolean).length ? ` · ${[e.location, e.detail].filter(Boolean).join(' ')}` : ''}</span>
                {out && <Badge tone="warn">범위 외</Badge>}
              </button>
            );
          })}
          {stray.map((n) => <button key={n} type="button" className="eqchip is-on" aria-pressed title="기준 정보에 없는 이름 — 누르면 뺍니다" onClick={() => drop(kind, n)}><span>{n}</span><Badge>기준에 없음</Badge></button>)}
          {eqs.length === 0 && stray.length === 0 && <span className="hint">{t.customer ? `이 고객사${t.site ? '(사업장)' : ''}에 등록된 ${kind === 'hw' ? 'H/W' : 'S/W'}가 없습니다.` : '고객사를 먼저 선택하면 그 고객사의 장비가 보입니다.'}</span>}
          {kind === 'hw' && <label className="checkline checkline--none"><input type="checkbox" checked={none} onChange={(e) => set({ hw: e.target.checked ? HW_NONE : '' })} />{HW_NONE} <span className="hint">(장비와 무관)</span></label>}
        </div>
      </div>
    );
  };
  return (
    <div className="stack stack--tight" data-equip-chips>
      {group('hw')}
      {group('sw')}
      {t.equipReq ? (
        <p className="infoline" data-equip-req><Badge tone="warn">장비 확인 필요</Badge> 등록 요청: {t.equipReq} <button type="button" className="linkbtn" onClick={() => set({ equipReq: '' })}>요청 취소</button></p>
      ) : req ? (
        <div className="row" data-equip-req-form>
          <input className="input" style={{ flex: 1, minWidth: 140 }} value={req.name} aria-label="요청할 장비 품명" placeholder="품명 (예: 키오스크 3층)" onChange={(e) => setReq({ ...req, name: e.target.value })} />
          <input className="input" style={{ flex: 1, minWidth: 120 }} value={req.place} aria-label="요청할 장비 위치" placeholder="위치 메모" onChange={(e) => setReq({ ...req, place: e.target.value })} />
          <button type="button" className="btn btn--sm" disabled={!req.name.trim() || !t.customer} onClick={() => { set({ equipReq: [req.name.trim(), req.place.trim()].filter(Boolean).join(' · ') }); setReq(null); }}>요청</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setReq(null)}>취소</button>
        </div>
      ) : (
        <div className="row"><button type="button" className="btn btn--ghost btn--sm" disabled={!t.customer} data-equip-request onClick={() => setReq({ name: '', place: '' })}>목록에 없는 장비 등록 요청</button><span className="hint">관리자가 장비를 등록하면 이 요청에서 선택합니다.</span></div>
      )}
    </div>
  );
}

/** 판정 배지 — 근거 계약번호를 함께 */
export function VerdictBadge({ v }: { v?: Verdict }) {
  return v ? <Badge tone={VERDICT_TONE[v]}>{VERDICT_LABEL[v]}</Badge> : <Badge>판정 없음</Badge>;
}
const BANNER_TONE: Record<Verdict, 'ok' | 'warn' | 'bad' | 'info'> = { free: 'ok', paidScope: 'warn', paidPeriod: 'bad', check: 'info' };
/** 유지보수 판정 배너 — 무상 초록 / 유상 범위 외 주황 / 유상 기간 외 빨강 / 확인 필요 회색. 접수를 막지 않는다 */
export function JudgeBanner({ r }: { r: JudgeOut }) {
  const k = r.contract;
  return (
    <div data-judge={r.verdict}>
      <Notice tone={BANNER_TONE[r.verdict]}>
        <strong>유지보수 판정: {VERDICT_LABEL[r.verdict]}</strong>
        {k && <> · 근거 {k.no} (~{k.end}{r.soon && r.dday != null ? `, D-${r.dday} 만료 임박` : ''})</>}
        <br />{r.why}{r.verdict === 'paidScope' || r.verdict === 'paidPeriod' ? ' 유상 대상일 수 있습니다 — 접수는 그대로 진행합니다.' : ''}
        {r.temp && <><br /><strong data-judge-temp>임시 정보로 판정했습니다.</strong> 근거 계약이나 선택한 장비가 아직 확정되지 않았습니다.</>}
        {r.extra && <><br /><strong data-judge-extra>{r.extra}</strong></>}
      </Notice>
    </div>
  );
}

/** KPI 막대 — % 지표는 값 그대로, 일 지표는 목표의 두 배를 끝으로 본다 */
export function kpiBarOf(k: Kpi): { pct: number; target: number } {
  if (k.unit === '%') return { pct: k.value ?? 0, target: k.target };
  const max = Math.max(1, k.target * 2);
  return { pct: ((k.value ?? 0) / max) * 100, target: (k.target / max) * 100 };
}

/** 바이트로 된 파일 받기(엑셀) — 공용 lib/io 의 download 는 글자만 받는다. 리포트 > AS대장 내려받기 · 설정 > 연도별 보관이 쓴다. */
export function downloadBytes(name: string, bytes: Uint8Array, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
