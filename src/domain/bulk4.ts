// 엑셀 일괄 등록 4종(6판) — 고객사 · 계약 · 품목 · 설치장비. 읽기(plan4) → 미리보기 → 넣기(apply4).
// 원칙: 있던 것은 바꾸지 않고 더하기만 한다. 넣는 순간에도 겹치는지 다시 본다. 3차의 bulk.ts(planBulk · applyBulk)는 그대로 둔다.
import { CYCLES, DEALS, HW_NONE, PARTS, USAGES, isYmd, type Contract, type Customer, type Data, type Equip, type Item, type Place } from './as';
import { dateIn, normName, resolve } from './ledger';
import { addItem, equipNameOf, itemInchLabel, itemLabel, itemsNamed, normKey, otherInch, sameItem, similarCustomers, withCodes, withMasterDefaults } from './items';
import { addContract, overlapping, withContractDefaults, type ContractDraft } from './contract';
import { hasComma } from './master';
import { linkOldNames, oldNamesOf, siblings } from './swver';
import { INCH_WHY, fixedInch, inchIn, placesOf, withPlaces } from './stock';

export type BulkKind = 'customer' | 'contract' | 'item' | 'install';
/** 등록 순서 — 뒤 양식이 앞에서 등록한 것을 이름으로 쓴다(설치장비 → 품목, 계약 → 사업장 · 설치장비) */
export const BULK_ORDER4: BulkKind[] = ['customer', 'item', 'install', 'contract'];
export const BULK_LABEL: Record<BulkKind, string> = { customer: '고객사', contract: '계약', item: '품목', install: '설치장비' };
/** 양식의 머리 줄 — 끝의 * 는 꼭 적는 칸. 읽을 때는 * · 빈칸을 떼고 견준다 */
export const BULK_HEADS: Record<BulkKind, string[]> = {
  customer: ['고객사명*', '다른 이름', '사업자번호', '영업담당', '고객 창구 부서', '고객 창구 직함', '메일 도메인', '사업장', '메모', '계약 창구 부서', '계약 창구 직함'],
  contract: ['고객사코드*', '유형*', '시작일*', '종료일*', '범위*', '지원방식', '포함 횟수 메모', '소모품 포함', '자동갱신', '첨부 파일명',
    '계약명', '계약구분', '이전 계약명', '계약 상대', '사업장', '대상 설치장비', 'S/W 점검 주기', 'S/W 점검 방식', 'H/W 점검 주기', 'H/W 점검 방식', '부품비', '무상 지원 한도', '장애 대응', '청구 방식', '과업 범위', '별도 청구 항목', '비고'],
  item: ['구분*', '제품군코드*', '품명*', '모델명', '제조사', '솔루션구분', '무상보증개월', '인치'],
  install: ['고객사코드*', '품목코드*', '장비 이름', '사업장', '수량', '위치', '상세위치', '시리얼', '설치일', '설치 버전', '인치', '용도'],
};
/** 양식 아래에 붙이는 한 줄 설명(화면에도 같은 글) */
export const BULK_HINT: Record<BulkKind, string> = {
  customer: '사업장은 쉼표로 여러 개(이름만). 다른 이름 · 메일 도메인도 쉼표로 구분합니다. 창구는 부서 · 직함만 적고 이름 · 연락처는 적지 않습니다.',
  contract: `고객사코드는 C-0001 형식 또는 고객사 이름. 범위는 H/W · S/W(쉼표로 둘 다), 소모품 포함 · 자동갱신은 Y 또는 N. 날짜는 2026-01-31 형식. 대상 설치장비는 장비 이름을 쉼표로 여러 개(비우면 범위 안 장비 전체). 계약구분은 ${DEALS.join(' · ')}, 점검 주기는 ${CYCLES.join(' · ')}, 부품비는 ${PARTS.join(' · ')}.`,
  item: '구분은 H/W 또는 S/W, 제품군코드는 설정 > 선택 항목의 영문 코드. 품목코드는 등록할 때 붙습니다. 인치는 화면 크기(예: 4.2, 43, 7.5+2.9)이고, 품명 · 모델명이 같아도 인치가 다르면 다른 품목으로 등록합니다.',
  install: `고객사코드 칸에는 고객사 이름, 품목코드 칸에는 품목 이름(품명 + 모델명)을 적어도 됩니다. 이름이 같고 인치만 다른 품목은 인치 칸도 적습니다. 장비 이름을 비우면 품목 이름(품명 + 모델명)으로 넣습니다. 사업장은 고객사에 등록된 이름이어야 합니다. 같은 장비가 여러 곳에 있으면 같은 장비 이름으로 위치마다 한 줄씩 적습니다(장비 하나에 설치 위치로 저장). 수량을 비우면 수량 미확인입니다. 인치는 품목과 다르거나 품목의 인치가 범위일 때 적고, 용도는 ${USAGES.join(' · ')} 가운데 하나입니다.`,
};

export type RowState = 'ok' | 'dup' | 'skip' | 'error';
export const STATE_LABEL: Record<RowState, string> = { ok: '등록', dup: '중복 의심', skip: '건너뜀', error: '오류' };
export type PlanRow = { line: number; state: RowState; title: string; msg: string; cells: Record<string, string> };
export type Plan4 = { kind: BulkKind; headerFound: boolean; headerLine: number; rows: PlanRow[] };

const key = (h: string) => h.replace(/[*＊\s]/g, '');
const yes = (v: string) => /^(y|yes|예|o|포함|true|1)$/i.test(v.trim());
const list = (v: string) => v.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
const day = (v: string, date1904: boolean) => (v.trim() ? dateIn(v, date1904) : '');
const scopeOf = (v: string) => { const s = new Set<'hw' | 'sw'>(); for (const x of list(v.toUpperCase().replace(/\s/g, ''))) { if (/^H\/?W$/.test(x)) s.add('hw'); else if (/^S\/?W$/.test(x)) s.add('sw'); else return null; } return [...s]; };
const kindOf = (v: string): 'hw' | 'sw' | null => { const x = v.toUpperCase().replace(/\s/g, ''); return /^H\/?W$/.test(x) ? 'hw' : /^S\/?W$/.test(x) ? 'sw' : null; };
const REQUIRED = Object.fromEntries(Object.entries(BULK_HEADS).map(([k, v]) => [k, v.filter((h) => h.endsWith('*')).map(key)])) as Record<BulkKind, string[]>;
/** 그 양식의 제목 행인가 — * 필수 열이 모두 있는 행. 선택 열이 적은 예전 양식도 읽힌다 */
const isHead = (kind: BulkKind, r: string[]) => { const have = new Set(r.map((c) => key(String(c ?? '')))); return REQUIRED[kind].every((h) => have.has(h)); };
const headRow = (kind: BulkKind, table: string[][]) => table.slice(0, 10).findIndex((r) => isHead(kind, r));
/** 품목코드 칸 — 코드, 또는 품목 이름(품명 + 모델명)이 같은 품목. 인치만 다른 품목이 여럿이면 그 줄의 인치로 고른다 */
function itemBy(items: Item[], v: string, inch = ''): { item?: Item; why: string } {
  if (!v) return { why: '품목코드가 비어 있습니다.' };
  const byCode = items.find((x) => x.code === v.toUpperCase());
  if (byCode) return { item: byCode, why: '' };
  const same = itemsNamed(items, v);
  if (same.length > 1) {
    const hit = inch ? same.filter((x) => x.inch === inch) : [];
    if (hit.length === 1) return { item: hit[0], why: '' };
    return { why: `이름이 같은 품목이 ${same.length}개입니다(${same.map((x) => x.code + (x.inch ? ` ${x.inch}인치` : '')).join(', ')}). ${same.every((x) => x.inch) ? '인치를 맞게 적거나 ' : ''}품목코드로 적어 주세요.` };
  }
  // 이름만으로 찾은 품목과 줄의 인치가 다르면 다른 품목일 수 있다 — 엉뚱한 품목에 수량을 넣지 않는다
  if (same.length && inch && fixedInch(same[0]) && same[0].inch !== inch) return { why: `${v} 품목은 ${same[0].inch}인치입니다(적힌 인치 ${inch}). ${inch}인치 품목을 먼저 등록하거나 품목코드로 적어 주세요.` };
  return same.length ? { item: same[0], why: '' } : { why: `없는 품목입니다: ${v}. 품목코드 또는 품명 + 모델명을 적습니다.` };
}
/** 설치 위치에 적을 인치 — 품목의 인치와 같으면 비운다(품목에서 읽는다) */
const placeInch = (c: Record<string, string>, it: Item) => { const x = inchIn(c['인치']) ?? ''; return x === (it.inch ?? '') ? '' : x; };
/** 대상 설치장비 칸의 이름 → 그 고객사의 범위 안 장비 id. 찾지 못한 이름은 miss */
function equipsBy(d: Data, cu: Customer, scope: ('hw' | 'sw')[], v: string): { ids: string[]; miss: string[] } {
  const own = d.master.equips.filter((e) => e.customer === cu.name && scope.includes(e.kind));
  const ids: string[] = [], miss: string[] = [];
  for (const n of list(v)) {
    const hit = own.filter((e) => [e.name, ...e.aliases].some((a) => normName(a) === normName(n)));
    if (hit.length) ids.push(...hit.map((e) => e.id)); else miss.push(n);
  }
  return { ids: [...new Set(ids)], miss };
}
/** 이전 계약 — 같은 고객사에서 계약명이 같고 이 계약보다 먼저 시작한 것. 여럿이면(해마다 같은 이름) 가장 나중에 끝난 것 */
const prevBy = <T extends Pick<Contract, 'customer' | 'title' | 'start' | 'end'>>(from: T[], cu: string, title: string, start: string): T | undefined =>
  from.filter((x) => x.customer === cu && x.title && normName(x.title) === normName(title) && x.start < start).sort((a, b) => b.end.localeCompare(a.end))[0];
/** 한 시트를 검사하는 동안 기억하는 것 — 파일 안에서 겹친 줄, 앞줄의 계약명, 앞줄에서 만든 장비(이름 → 품목 · 설치 위치), 이번에 넣은 장비 id */
type Ctx = { seen: Set<string>; ahead: Pick<Contract, 'customer' | 'title' | 'start' | 'end'>[]; equips: Map<string, { item: string; places: Set<string> }>; mine: Set<string> };
const newCtx = (mine: Set<string> = new Set()): Ctx => ({ seen: new Set(), ahead: [], equips: new Map(), mine });
const equipKey = (cu: Customer, it: Item, name: string) => [cu.id, it.kind, normName(name)].join('|');
const custBy = (d: Data, v: string) => { const m = d.master; const x = v.trim(); return m.customers.find((c) => c.code === x.toUpperCase()) ?? (resolve(x, m.customers) ? m.customers.find((c) => c.name === resolve(x, m.customers)) : undefined); };

/** 시트의 줄을 읽는다 — 머리 줄은 처음 10줄 안에서 그 양식의 필수 열(*)이 모두 있는 줄. lines = 엑셀 줄 번호 */
export function plan4(kind: BulkKind, table: string[][], data: Data, opts: { lines?: number[]; date1904?: boolean } = {}): Plan4 {
  const d: Data = { ...data, master: withContractDefaults(withMasterDefaults(data.master)) };
  const heads = BULK_HEADS[kind].map(key);
  const hi = headRow(kind, table);
  const lineOf = (i: number) => opts.lines?.[i] ?? i + 1;
  if (hi < 0) return { kind, headerFound: false, headerLine: 0, rows: [] };
  const col = new Map<string, number>();
  table[hi].forEach((c, i) => { const k = key(String(c ?? '')); if (heads.includes(k) && !col.has(k)) col.set(k, i); });
  const rows: PlanRow[] = [];
  const ctx = newCtx();
  for (let i = hi + 1; i < table.length; i++) {
    const cells: Record<string, string> = {};
    for (const h of BULK_HEADS[kind]) cells[h.replace(/[*＊]$/, '')] = String(table[i][col.get(key(h)) ?? -1] ?? '').trim();   // 칸 이름은 * 만 뗀 글(빈칸 그대로)
    if (Object.values(cells).every((v) => !v)) continue;
    rows.push(check(kind, cells, d, ctx, lineOf(i), !!opts.date1904));
  }
  return { kind, headerFound: true, headerLine: lineOf(hi), rows };
}

const NO_PREV = '이전 계약을 찾지 못해 연결 없이 등록합니다';

function check(kind: BulkKind, c: Record<string, string>, d: Data, ctx: Ctx, line: number, d1904: boolean): PlanRow {
  const m = d.master;
  const seen = ctx.seen;
  const row = (state: RowState, title: string, msg: string): PlanRow => ({ line, state, title, msg, cells: c });
  if (kind === 'customer') {
    const name = c['고객사명'];
    if (!name) return row('error', '', '고객사명이 비어 있습니다.');
    const k = normName(name);
    if (seen.has(k)) return row('skip', name, '파일 안에서 겹칩니다.');
    seen.add(k);
    if (resolve(name, m.customers)) return row('skip', name, '이미 등록된 고객사입니다(같은 이름 또는 다른 이름).');
    if (c['영업담당'] && !m.people.some((p) => p.name === c['영업담당'])) return row('error', name, `영업담당 ‘${c['영업담당']}’이(가) 담당자 목록에 없습니다.`);
    const sim = similarCustomers(name, m.customers);
    if (sim.length) return row('dup', name, `이미 등록된 고객사일 수 있습니다: ${sim.map((x) => `${x.name}(${x.code ?? ''})`).join(', ')}`);
    return row('ok', name, '');
  }
  if (kind === 'contract') {
    const cu = custBy(d, c['고객사코드']);
    const title = cu ? `${cu.name} · ${c['유형']}` : c['고객사코드'];
    if (!cu) return row('error', title, c['고객사코드'] ? `없는 고객사코드입니다: ${c['고객사코드']}` : '고객사코드가 비어 있습니다.');
    if (!m.contractTypes.includes(c['유형'])) return row('error', title, `계약 유형은 ${m.contractTypes.join(' · ')} 가운데 하나입니다.`);
    const start = day(c['시작일'], d1904), end = day(c['종료일'], d1904);
    if (!isYmd(start) || !isYmd(end)) return row('error', title, '시작일 · 종료일을 읽을 수 없습니다(2026-01-31 형식).');
    if (end < start) return row('error', title, '종료일이 시작일보다 앞섭니다.');
    const scope = scopeOf(c['범위']);
    if (!scope || !scope.length) return row('error', title, '범위는 H/W · S/W 가운데 하나 이상입니다.');
    const bad = list(c['지원방식']).filter((x) => !m.methods.includes(x));
    if (bad.length) return row('error', title, `지원방식은 ${m.methods.join(' · ')} 가운데에서 고릅니다: ${bad.join(', ')}`);
    const site = c['사업장'] ? (cu.sites ?? []).find((s) => s.name === c['사업장']) : undefined;
    if (c['사업장'] && !site) return row('error', title, `${cu.name}에 없는 사업장입니다: ${c['사업장']}`);
    const eq = equipsBy(d, cu, scope, c['대상 설치장비']);
    if (eq.miss.length) return row('error', title, `${cu.name}의 범위 안 설치장비에 없는 이름입니다: ${eq.miss.join(', ')}`);
    for (const [h, ok] of [['계약구분', DEALS], ['S/W 점검 주기', CYCLES], ['H/W 점검 주기', CYCLES], ['부품비', PARTS]] as const) {
      if (c[h] && !(ok as readonly string[]).includes(c[h])) return row('error', title, `${h}은(는) ${ok.join(' · ')} 가운데 하나입니다: ${c[h]}`);
    }
    // 같은 기간이라도 계약명 · 사업장 · 범위가 다르면 다른 계약이다(H/W · S/W 를 따로 계약한 고객사)
    const k = [cu.id, start, end, normName(c['계약명']), site?.id ?? '', [...scope].sort().join()].join('|');
    if (seen.has(k)) return row('skip', title, '파일 안에서 겹칩니다.');
    seen.add(k);
    const same = m.contracts.find((x) => x.customer === cu.id && x.start === start && x.end === end && x.type === c['유형'] && [...x.scope].sort().join() === [...scope].sort().join()
      && (!c['계약명'] || normName(x.title ?? '') === normName(c['계약명'])) && (!site || x.site === site.id));
    if (same) return row('skip', title, `같은 계약이 이미 있습니다(${same.no}).`);
    const full = `${title} · ${start} ~ ${end}`;
    const noPrev = c['이전 계약명'] && !prevBy([...m.contracts, ...ctx.ahead], cu.id, c['이전 계약명'], start) ? `${NO_PREV}: ${c['이전 계약명']}` : '';
    ctx.ahead.push({ customer: cu.id, title: c['계약명'], start, end });
    const over = overlapping(m, { customer: cu.id, start, end });
    if (over.length) return row('dup', full, [`기간이 겹치는 계약이 있습니다: ${over.map((x) => x.no).join(', ')}`, noPrev].filter(Boolean).join(' · '));
    return row('ok', full, noPrev);
  }
  if (kind === 'item') {
    const kd = kindOf(c['구분']);
    const name = c['품명'];
    const title = [name, c['모델명']].filter(Boolean).join(' ');
    if (!kd) return row('error', title, '구분은 H/W 또는 S/W 입니다.');
    if (!name) return row('error', title, '품명이 비어 있습니다.');
    const fam = c['제품군코드'].toUpperCase();
    if (!m.families.some((f) => f.code === fam)) return row('error', title, `없는 제품군코드입니다: ${c['제품군코드'] || '(빈칸)'}. 설정 > 선택 항목에서 먼저 등록합니다.`);
    if (c['솔루션구분'] && !m.kinds.includes(c['솔루션구분'])) return row('error', title, `솔루션구분은 기준 정보의 구분 값이어야 합니다: ${c['솔루션구분']}`);
    if (c['무상보증개월'] && !/^\d+$/.test(c['무상보증개월'])) return row('error', title, '무상보증개월은 0 이상의 정수입니다.');
    if (inchIn(c['인치']) == null) return row('error', title, `${INCH_WHY}: ${c['인치']}`);
    const inch = kd === 'hw' ? inchIn(c['인치'])! : '';
    const k = [kd, normKey(title)].join('|');   // 등록할 때 막는 기준(sameItem)과 같다 — 둘 다 인치가 있고 서로 다를 때만 다른 품목
    if (seen.has(`${k}|${inch}`) || seen.has(`${k}|`) || (!inch && seen.has(k))) return row('skip', title, '파일 안에서 겹칩니다.');
    seen.add(k); seen.add(`${k}|${inch}`);
    const same = sameItem(m.items, { kind: kd, name, model: c['모델명'], inch });
    if (same) return row('skip', title, `같은 품목이 이미 있습니다(${same.code}).`);
    const near = m.items.find((it) => it.kind === kd && !otherInch(it, { kind: kd, inch }) && (normName(itemLabel(it)).includes(normName(title)) || normName(title).includes(normName(itemLabel(it)))));
    if (near) return row('dup', title, `비슷한 품목이 있습니다: ${near.code} ${itemInchLabel(near)}`);
    return row('ok', title, '');
  }
  // install
  const cu = custBy(d, c['고객사코드']);
  const { item: it, why: noItem } = itemBy(m.items, c['품목코드'], inchIn(c['인치']) ?? '');
  const name = c['장비 이름'] || (it ? equipNameOf(m.items, it) : '');
  const title = cu ? `${cu.name} · ${name}` : name;
  if (!cu) return row('error', title, c['고객사코드'] ? `없는 고객사코드입니다: ${c['고객사코드']}` : '고객사코드가 비어 있습니다.');
  if (!it) return row('error', title || c['품목코드'], noItem);
  if (hasComma(name) || name === HW_NONE) return row('error', title, '장비 이름에는 쉼표를 쓸 수 없습니다.');
  if (c['사업장'] && !(cu.sites ?? []).some((s) => s.name === c['사업장'])) return row('error', title, `${cu.name}에 없는 사업장입니다: ${c['사업장']}`);
  if (c['수량'] && !/^[1-9]\d*$/.test(c['수량'])) return row('error', title, '수량은 1 이상의 정수입니다.');
  if (c['설치일'] && !isYmd(day(c['설치일'], d1904))) return row('error', title, '설치일을 읽을 수 없습니다(2026-01-31 형식).');
  if (inchIn(c['인치']) == null) return row('error', title, `${INCH_WHY}: ${c['인치']}`);
  const inch = placeInch(c, it);
  if (c['용도'] && !USAGES.includes(c['용도'])) return row('error', title, `용도는 ${USAGES.join(' · ')} 가운데 하나입니다: ${c['용도']}`);
  const have = m.equips.filter((e) => e.customer === cu.name && e.kind === it.kind && !ctx.mine.has(e.id));
  if (resolve(name, have)) return row('skip', title, '그 고객사에 같은 이름의 장비가 이미 있습니다.');
  // 같은 파일에서 이름이 같은 줄은 장비 하나의 설치 위치로 모은다
  const k = equipKey(cu, it, name);
  const at = [c['사업장'], c['용도'], normName(c['위치']), normName(c['상세위치']), inch].join('|');
  const first = ctx.equips.get(k);
  if (!first) { ctx.equips.set(k, { item: it.code, places: new Set([at]) }); return row('ok', title, ''); }
  if (first.item !== it.code) return row('error', title, '같은 장비 이름에 다른 품목이 적혀 있습니다. 장비 이름을 나눠 적어 주세요.');
  if (first.places.has(at)) return row('skip', title, '파일 안에서 겹칩니다(사업장 · 용도 · 위치 · 상세위치 · 인치가 모두 같은 줄).');
  first.places.add(at);
  return row('ok', title, `앞줄과 같은 장비의 설치 위치로 더합니다(${first.places.size}번째 위치).`);
}

/**
 * 고른 줄을 넣는다 — state 가 ok 인 줄과, withDup 이면 중복 의심 줄까지. 넣는 순간에도 겹치는지 다시 본다(그 사이 데이터가 바뀌었을 수 있다).
 * 코드(고객사 · 품목 · 계약번호)는 여기서 붙는다.
 * 돌려주는 n = 실제로 넣은 줄 수, joined = 그 가운데 앞줄의 장비에 설치 위치로 더한 줄 수, missed = 등록하기로 했으나 넣지 못한 줄과 사유, notes = 넣었지만 알려야 할 줄
 */
export type BulkLine = { line: number; title: string; why: string };
export type Applied4 = { data: Data; n: number; joined: number; missed: BulkLine[]; notes: BulkLine[] };
export function apply4(data: Data, plan: Plan4, uid: () => string, withDup = false, date1904 = false): Applied4 {
  let d: Data = withCodes({ ...data, master: withContractDefaults(withMasterDefaults(data.master)) });
  let n = 0, joined = 0;
  const made = new Map<string, string>();   // 이번에 넣은 설치장비 — 이름 열쇠 → id
  const lines = new Map<string, number>();  // 그 장비의 줄 번호
  const missed: BulkLine[] = [], notes: BulkLine[] = [];
  for (const r of plan.rows) {
    if (!(r.state === 'ok' || (withDup && r.state === 'dup'))) continue;
    const again = check(plan.kind, r.cells, d, newCtx(new Set(made.values())), r.line, date1904);
    const miss = (why: string) => missed.push({ line: r.line, title: again.title || r.title, why });
    // 품목: 미리보기에서 ‘등록’이던 줄은 앞줄에서 비슷한 품목이 생겨도 넣는다(같은 이름은 addItem 이 막는다)
    const near = plan.kind === 'item' && r.state === 'ok' && again.state === 'dup';
    if (!(again.state === 'ok' || near || (withDup && again.state === 'dup'))) { miss(again.msg.split(` · ${NO_PREV}`)[0]); continue; }   // 넣지 않은 줄이니 ‘연결 없이 등록’ 안내는 뗀다
    const c = r.cells;
    const m = d.master;
    if (plan.kind === 'customer') {
      const sites = list(c['사업장']).map((name) => ({ id: uid(), name, address: '' }));
      const cu = { id: uid(), name: c['고객사명'], aliases: list(c['다른 이름']).filter((a) => normName(a) !== normName(c['고객사명'])), active: true,
        ...(list(c['메일 도메인']).length ? { domains: list(c['메일 도메인']).map((x) => x.toLowerCase()) } : {}), ...(sites.length ? { sites } : {}),
        ...(c['사업자번호'] ? { bizNo: c['사업자번호'] } : {}), ...(c['영업담당'] ? { sales: c['영업담당'] } : {}), ...(c['고객 창구 부서'] ? { contactDept: c['고객 창구 부서'] } : {}),
        ...(c['고객 창구 직함'] ? { contactTitle: c['고객 창구 직함'] } : {}), ...(c['계약 창구 부서'] ? { dealDept: c['계약 창구 부서'] } : {}), ...(c['계약 창구 직함'] ? { dealTitle: c['계약 창구 직함'] } : {}), ...(c['메모'] ? { memo: c['메모'] } : {}) };
      d = withCodes({ ...d, master: { ...m, customers: [...m.customers, cu] } });
    } else if (plan.kind === 'contract') {
      const cu = custBy(d, c['고객사코드'])!;
      const scope = scopeOf(c['범위']) ?? [], start = day(c['시작일'], date1904);
      const prev = c['이전 계약명'] ? prevBy(m.contracts, cu.id, c['이전 계약명'], start) : undefined;
      if (c['이전 계약명'] && !prev) notes.push({ line: r.line, title: again.title, why: `이전 계약을 찾지 못해 연결하지 않았습니다: ${c['이전 계약명']}` });
      // 빈 글은 addContract 가 저장하지 않는다. 정해진 값(계약구분 · 주기 · 부품비)은 위 check 가 확인했다
      const extra = { title: c['계약명'], deal: c['계약구분'], prev: prev?.id, party: c['계약 상대'], site: cu.sites?.find((s) => c['사업장'] && s.name === c['사업장'])?.id,
        swCycle: c['S/W 점검 주기'], swWay: c['S/W 점검 방식'], hwCycle: c['H/W 점검 주기'], hwWay: c['H/W 점검 방식'], parts: c['부품비'], freeLimit: c['무상 지원 한도'],
        response: c['장애 대응'], billing: c['청구 방식'], tasks: c['과업 범위'], paidItems: c['별도 청구 항목'], note: c['비고'] } as Partial<ContractDraft>;
      const draft: ContractDraft = { ...extra, customer: cu.id, type: c['유형'], start, end: day(c['종료일'], date1904), scope, equips: equipsBy(d, cu, scope, c['대상 설치장비']).ids, methods: list(c['지원방식']), visits: c['포함 횟수 메모'], consumables: yes(c['소모품 포함']), autoRenew: yes(c['자동갱신']), file: c['첨부 파일명'] };
      const res = addContract(d, draft, uid());
      if (!res.ok) { miss(res.why); continue; }
      d = res.data;
    } else if (plan.kind === 'item') {
      const draft: Omit<Item, 'code' | 'aliases'> = { kind: kindOf(c['구분'])!, family: c['제품군코드'].toUpperCase(), solution: c['솔루션구분'], name: c['품명'], model: c['모델명'], maker: c['제조사'], versions: [], warranty: Number(c['무상보증개월'] || 0), active: true, ...(inchIn(c['인치']) ? { inch: inchIn(c['인치'])! } : {}) };
      const res = addItem(d, draft);
      if (!res.ok) { miss(res.why); continue; }
      d = res.data;
    } else {
      const cu = custBy(d, c['고객사코드'])!;
      const it = itemBy(m.items, c['품목코드'], inchIn(c['인치']) ?? '').item!;
      const name = c['장비 이름'] || equipNameOf(m.items, it), k = equipKey(cu, it, name);
      const site = c['사업장'] ? cu.sites!.find((s) => s.name === c['사업장'])!.id : '', inch = placeInch(c, it);
      const place: Place = { site, usage: c['용도'], location: c['위치'], detail: c['상세위치'], qty: c['수량'] ? Number(c['수량']) : null, ...(inch ? { inch } : {}) };
      const own = { ...(c['시리얼'] ? { serial: c['시리얼'] } : {}), ...(c['설치일'] ? { installed: day(c['설치일'], date1904) } : {}), ...(c['설치 버전'] ? { version: c['설치 버전'] } : {}) };
      const cur = m.equips.find((e) => e.id === made.get(k));
      if (cur) {
        const lost = (['serial', 'installed', 'version'] as const).filter((x) => own[x] && cur[x] && own[x] !== cur[x]).map((x) => ({ serial: '시리얼', installed: '설치일', version: '설치 버전' })[x]);
        if (lost.length) notes.push({ line: r.line, title: again.title, why: `${lost.join(' · ')}은(는) 장비마다 하나라 앞줄의 값을 저장했습니다. 따로 관리하려면 장비 이름을 나눠 적습니다.` });
        d = { ...d, master: { ...m, equips: m.equips.map((e) => (e === cur ? { ...own, ...withPlaces(cur, [...placesOf(cur), place]) } : e)) } };
        joined++;
      } else {
        const e: Equip = { id: uid(), customer: cu.name, kind: it.kind, name, location: place.location, detail: place.detail, aliases: [], item: it.code, qty: place.qty, active: true, ...own, ...(site ? { site } : {}) };
        // 용도 · 인치는 설치 위치에만 있는 칸이라, 적혀 있으면 한 줄이어도 설치 위치로 저장한다
        if (place.usage || inch) { delete e.qty; e.places = [place]; }
        d = { ...d, master: { ...m, equips: [...m.equips, e] } };
        made.set(k, e.id); lines.set(e.id, r.line);
      }
    }
    n++;
  }
  // S/W: 기존 대장 이름을 다른 이름으로 — 그 고객사에 같은 품명의 버전이 하나일 때만. 둘 이상이면 넣지 않고 알린다
  for (const id of made.values()) {
    const e = d.master.equips.find((x) => x.id === id)!;
    const it = d.master.items.find((x) => x.code === e.item)!;
    if (!oldNamesOf(it).length) continue;
    if (!siblings(d, e.customer, it, id).length) d = linkOldNames(d, id);
    else notes.push({ line: lines.get(id)!, title: `${e.customer} · ${e.name}`, why: '같은 S/W의 버전이 둘 이상입니다. 기존 대장 이름을 어느 버전에 연결할지 장비 편집에서 선택해 주세요.' });
  }
  return { data: d, n, joined, missed, notes };
}

// ── 통합 등록 — 한 파일의 여러 시트를 한 번에 ─────────────────────────

export type BulkSheet = { kind: BulkKind; name: string; rows: string[][]; lines: number[] };
export type DupPick = Partial<Record<BulkKind, boolean>>;
/** 시트의 줄을 보고 어느 양식인지 — 시트 이름이 양식 이름과 같으면 그것부터, 아니면 필수 열이 많은 양식부터 견준다 */
export function kindOfSheet(name: string, rows: string[][]): BulkKind | null {
  const order = (['contract', 'item', 'install', 'customer'] as const).slice().sort((a, b) => Number(BULK_LABEL[b] === name.trim()) - Number(BULK_LABEL[a] === name.trim()));
  return order.find((k) => headRow(k, rows) >= 0) ?? null;
}
/**
 * 시트들을 등록 순서대로 검사한다. 뒤 시트는 앞 시트의 등록할 줄이 이미 들어간 상태로 본다
 * (같은 파일의 고객사를 계약 시트가 쓸 수 있게). 데이터는 바꾸지 않는다 — 가정한 데이터는 버린다.
 */
export function planAll(sheets: BulkSheet[], data: Data, dup: DupPick = {}, date1904 = false): Plan4[] {
  let d = data;
  let i = 0;
  const out: Plan4[] = [];
  for (const kind of BULK_ORDER4) {
    const s = sheets.find((x) => x.kind === kind);
    if (!s) continue;
    const plan = plan4(kind, s.rows, d, { lines: s.lines, date1904 });
    out.push(plan);
    d = apply4(d, plan, () => 'plan-' + ++i, dup[kind], date1904).data;
  }
  return out;
}
/** 미리보기대로 순서에 맞춰 넣는다 */
export function applyAll(data: Data, plans: Plan4[], uid: () => string, dup: DupPick = {}, date1904 = false): { data: Data; results: ({ kind: BulkKind } & Omit<Applied4, 'data'>)[] } {
  let d = data;
  const results = [];
  for (const kind of BULK_ORDER4) {
    const plan = plans.find((p) => p.kind === kind);
    if (!plan) continue;
    const { data: next, ...r } = apply4(d, plan, uid, dup[kind], date1904);
    d = next;
    results.push({ kind, ...r });
  }
  return { data: d, results };
}
/** 등록할 줄 수(중복 의심도 넣기로 했으면 함께) */
export const addsOf = (p: Plan4, dup?: boolean) => p.rows.filter((r) => r.state === 'ok' || (dup && r.state === 'dup')).length;

/** 양식 파일의 줄 — 1행 머리 줄, 2행 설명(‘※’ 로 시작, 읽을 때 머리 줄 다음 첫 줄이 ※ 이면 건너뛴다) */
export const templateRows = (kind: BulkKind): string[][] => [BULK_HEADS[kind], ['※ ' + BULK_HINT[kind], ...BULK_HEADS[kind].slice(1).map(() => '')]];
/** 설명 줄(※)은 데이터로 읽지 않는다 */
export const dropHint = (table: string[][]) => table.filter((r) => !String(r[0] ?? '').trim().startsWith('※'));
