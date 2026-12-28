// 유지보수 판정(7판) — 접수일 · 고객사 · 선택 장비 · 요청유형으로 무상 · 유상 · 확인 필요를 정한다. 순수 함수.
// AS대장 · KPI 와 상관없다(판정은 대장 26항목에 나가지 않는다). 요청에는 접수 때의 판정을 스냅샷으로 남기고, 계약이 나중에 바뀌어도 다시 계산하지 않는다.
import { HW_NONE, isTemp, splitEquip, type Contract, type Data, type Equip, type Ticket } from './as';
import { DEFAULT_EXPIRE_SOON, contractsOf, covers, daysBetween, inPeriod, isPerCall, lapsedAutoRenew, withContractDefaults } from './contract';
import { resolve } from './ledger';

export type Verdict = 'free' | 'paidScope' | 'paidPeriod' | 'check';
export const VERDICTS: Verdict[] = ['free', 'paidScope', 'paidPeriod', 'check'];
export const VERDICT_LABEL: Record<Verdict, string> = { free: '무상(범위 내)', paidScope: '유상(범위 외)', paidPeriod: '유상(기간 외)', check: '확인 필요' };
export const VERDICT_TONE: Record<Verdict, 'ok' | 'warn' | 'bad' | 'mute'> = { free: 'ok', paidScope: 'warn', paidPeriod: 'bad', check: 'mute' };
export const isPaid = (v?: Verdict) => v === 'paidScope' || v === 'paidPeriod';
/** 장비와 상관없이 판정을 보류하는 요청유형 */
export const CHECK_TYPE = '문의';

export type JudgeIn = {
  customer: string;     // 고객사 id
  date: string;         // 접수일 = 판정 기준일
  equips: string[];     // 선택한 설치장비 id
  unknown?: number;     // 등록되지 않은 장비 수(기준에 없는 이름 · 장비 등록 요청)
  type: string;         // 요청유형
};
export type JudgeOut = {
  verdict: Verdict;
  contract: Contract | null;   // 근거 계약(유효 계약이 여럿이면 종료일이 늦은 것)
  out: Equip[];                // 범위 밖 장비(유상(범위 외)일 때)
  dday: number | null;         // 근거 계약 종료일까지 남은 날(접수일 기준)
  soon: boolean;               // 만료 임박(dday ≤ 만료 임박 기준일)
  why: string;
  extra?: string;              // 무상이어도 따로 받는 비용 안내(‘H/W 부품비 별도 · 한도’)
  temp?: boolean;              // 근거 계약이나 선택한 장비가 임시(확정 전)
};

const res = (verdict: Verdict, why: string, p: Partial<JudgeOut> = {}): JudgeOut => ({ verdict, contract: null, out: [], dday: null, soon: false, why, ...p });

/**
 * 판정 순서(요청 그대로):
 * 1) 접수일에 유효 계약 없음(건별 유상은 빼고 본다) → 건별 유상만 있으면 유상(범위 외), 종료일이 지난 자동갱신 계약이면 확인 필요, 아니면 유상(기간 외)
 * 2) 장비 미선택 · 미등록 장비 · 문의 유형 → 확인 필요
 * 3) 선택 장비 가운데 하나라도 계약 범위(H/W · S/W) 밖이거나 대상 장비가 아니면 → 유상(범위 외) + 범위 밖 장비
 * 4) 그 밖 → 무상(범위 내). 만료 임박이면 D-n 을, 근거 계약의 부품비가 별도이고 H/W 를 골랐으면 extra 를 함께 돌려준다
 */
export function judge(data: Data, inp: JudgeIn): JudgeOut {
  const r = verdictOf(data, inp);
  return isTemp(r.contract ?? undefined) || data.master.equips.some((e) => inp.equips.includes(e.id) && isTemp(e)) ? { ...r, temp: true } : r;
}
function verdictOf(data: Data, inp: JudgeIn): JudgeOut {
  const m = withContractDefaults(data.master);
  const c = m.customers.find((x) => x.id === inp.customer);
  if (!c) return res('check', '고객사를 선택하지 않았습니다.');
  const all = contractsOf(data, c.id);
  const valid = all.filter((k) => inPeriod(k, inp.date)).sort((a, b) => b.end.localeCompare(a.end) || b.start.localeCompare(a.start));
  const active = valid.filter((k) => !isPerCall(k));
  if (!active.length && valid.length) return res('paidScope', '건별 유상 계약입니다. 처리 전에 견적을 확인합니다.', { contract: valid[0] });
  const lapsed = active.length ? null : lapsedAutoRenew(all, inp.date);
  if (lapsed) return res('check', `자동갱신 계약(${lapsed.no})의 종료일이 지났습니다. 갱신 여부를 확인해 주세요.`, { contract: lapsed });
  if (!active.length) return res('paidPeriod', `접수일(${inp.date})에 유효한 유지보수 계약이 없습니다.`);
  const soonDays = data.settings.expireSoon ?? DEFAULT_EXPIRE_SOON;
  const withDday = (k: Contract) => { const dday = daysBetween(inp.date, k.end); return { contract: k, dday, soon: dday <= soonDays }; };
  if (!inp.equips.length && !inp.unknown) return res('check', '장비를 선택하지 않았습니다.', withDday(active[0]));
  if (inp.unknown) return res('check', '등록되지 않은 장비가 있습니다.', withDday(active[0]));
  if (inp.type === CHECK_TYPE) return res('check', '‘문의’ 유형은 내용을 보고 판정합니다.', withDday(active[0]));
  const eqs = inp.equips.map((id) => m.equips.find((e) => e.id === id && e.customer === c.name));
  if (eqs.some((e) => !e)) return res('check', '등록되지 않은 장비가 있습니다.', withDday(active[0]));
  const list = eqs as Equip[];
  const out = list.filter((e) => !active.some((k) => covers(k, e)));
  if (out.length) return res('paidScope', `계약 범위 밖 장비: ${out.map((e) => e.name).join(', ')}.`, { ...withDday(active[0]), out });
  const basis = active.find((k) => list.every((e) => covers(k, e))) ?? active.find((k) => list.some((e) => covers(k, e))) ?? active[0];
  const extra = basis.parts === '별도' && list.some((e) => e.kind === 'hw') ? ['H/W 부품비 별도', basis.freeLimit?.trim()].filter(Boolean).join(' · ') : '';
  return res('free', '선택한 장비가 모두 유효 계약의 범위 안입니다.', { ...withDday(basis), ...(extra ? { extra } : {}) });
}

/** 요청의 장비 이름 → 그 고객사의 설치장비(종류까지 같은 것). 찾지 못한 이름 수도 센다. ‘해당 없음’은 장비가 아니다 */
export function equipsOfTicket(data: Data, t: Pick<Ticket, 'customer' | 'hw' | 'sw'>): { ids: string[]; unknown: string[] } {
  const m = data.master;
  const cust = resolve(t.customer, m.customers) ?? t.customer;
  const ids: string[] = [];
  const unknown: string[] = [];
  for (const kind of ['hw', 'sw'] as const) {
    for (const name of splitEquip(t[kind])) {
      if (name === HW_NONE) continue;
      const e = m.equips.find((x) => x.customer === cust && x.kind === kind && (x.name === name || x.aliases.includes(name)));
      if (e) ids.push(e.id); else unknown.push(name);
    }
  }
  return { ids, unknown };
}

/** 요청 한 건의 판정(지금 데이터 기준). 장비 등록 요청(equipReq)이 있으면 미등록 장비로 센다 */
export function judgeTicket(data: Data, t: Pick<Ticket, 'customer' | 'hw' | 'sw' | 'type' | 'date'> & { equipReq?: string }): JudgeOut {
  const m = data.master;
  const name = resolve(t.customer, m.customers);
  const c = m.customers.find((x) => x.name === name);
  const eq = equipsOfTicket(data, t);
  return judge(data, { customer: c?.id ?? '', date: t.date, equips: eq.ids, unknown: eq.unknown.length + (t.equipReq?.trim() ? 1 : 0), type: t.type });
}

/** 요청에 남기는 판정 — 접수 시점의 고객사명 · 고객사 코드 · 품목코드를 함께 적어 둔다 */
export type Judgement = {
  v: Verdict;
  contract: string;          // 근거 계약 id(없으면 빈 글, 자동 하자보수는 ‘auto-장비id’)
  no: string;                // 근거 계약번호
  end: string;               // 근거 계약 종료일
  dday: number | null;
  out: string[];             // 범위 밖 장비 이름
  customer: string;          // 접수 시점 고객사명
  code: string;              // 접수 시점 고객사 코드
  items: string[];           // 접수 시점 선택 장비의 품목코드
  at: string;                // 판정한 날
  why: string;
  extra?: string;            // 무상이어도 따로 받는 비용 안내(8판)
  temp?: true;               // 임시 정보로 판정했다 — 나중에 확정되어도 다시 계산하지 않고 사람이 고친다
  manual?: string;           // 사람이 바꾼 경우 그 사유
};

export function snapshotOf(data: Data, t: Pick<Ticket, 'customer' | 'hw' | 'sw' | 'type' | 'date'> & { equipReq?: string }, at: string): Judgement {
  const r = judgeTicket(data, t);
  const m = data.master;
  const c = m.customers.find((x) => x.name === (resolve(t.customer, m.customers) ?? t.customer));
  const eq = equipsOfTicket(data, t);
  const items = eq.ids.map((id) => m.equips.find((e) => e.id === id)?.item ?? '').filter(Boolean);
  return { v: r.verdict, contract: r.contract?.id ?? '', no: r.contract?.no ?? '', end: r.contract?.end ?? '', dday: r.dday, out: r.out.map((e) => e.name), customer: c?.name ?? t.customer, code: c?.code ?? '', items, at, why: r.why, ...(r.extra ? { extra: r.extra } : {}), ...(r.temp ? { temp: true as const } : {}) };
}
/** 임시 정보로 판정했고 사람이 아직 고치지 않은 요청 */
export const judgedOnTemp = (t: Ticket) => !!t.judge?.temp && !t.judge.manual;

/** 사람이 판정을 바꾼다 — 사유가 없으면 바꾸지 않는다. 이력에 ‘판정: A → B (사유)’ */
export function changeVerdict(t: Ticket, to: Verdict, reason: string, at: string): Ticket | null {
  const why = reason.trim();
  if (!why) return null;
  const from = t.judge?.v;
  if (from === to) return null;
  const base: Judgement = t.judge ?? { v: 'check', contract: '', no: '', end: '', dday: null, out: [], customer: t.customer, code: '', items: [], at, why: '' };
  return {
    ...t,
    judge: { ...base, v: to, manual: why },
    logs: [...t.logs, { at, text: `판정: ${from ? VERDICT_LABEL[from] : '없음'} → ${VERDICT_LABEL[to]} (${why})` }],
  };
}

/** 임시 정보로 한 판정이 확정 뒤에도 맞을 때 — 판정은 그대로 두고 확인했다는 것만 남긴다 */
export function confirmVerdict(t: Ticket, at: string): Ticket {
  if (!t.judge || !judgedOnTemp(t)) return t;
  return { ...t, judge: { ...t.judge, manual: '확정 정보로 확인' }, logs: [...t.logs, { at, text: `판정 확인: ${VERDICT_LABEL[t.judge.v]} (확정 정보로 확인)` }] };
}

/** 판정이 없는 요청에만 판정을 채운다(옮기기 · 예시 데이터). 계약 정보가 전혀 없는 고객사는 ‘확인 필요’ */
export function fillJudges(data: Data, at: string): Data {
  let changed = false;
  const tickets = data.tickets.map((t) => {
    if (t.judge) return t;
    changed = true;
    const c = data.master.customers.find((x) => x.name === (resolve(t.customer, data.master.customers) ?? t.customer));
    if (!c || !contractsOf(data, c.id).length) {
      return { ...t, judge: { v: 'check' as const, contract: '', no: '', end: '', dday: null, out: [], customer: t.customer, code: c?.code ?? '', items: [], at, why: '계약 정보가 없어 판정하지 못했습니다.' } };
    }
    return { ...t, judge: snapshotOf(data, t, at) };
  });
  return changed ? { ...data, tickets } : data;
}
