// 엑셀 일괄 등록 4종(6판) — 고객사 · 계약 · 품목 · 설치장비. 읽기(plan4) → 미리보기 → 넣기(apply4).
// 원칙: 있던 것은 바꾸지 않고 더하기만 한다. 넣는 순간에도 겹치는지 다시 본다. 3차의 bulk.ts(planBulk · applyBulk)는 그대로 둔다.
import { HW_NONE, isYmd, type Data, type Equip, type Item } from './as';
import { dateIn, normName, resolve } from './ledger';
import { addItem, itemLabel, sameItem, similarCustomers, withCodes, withMasterDefaults } from './items';
import { addContract, overlapping, withContractDefaults, type ContractDraft } from './contract';
import { hasComma } from './master';

export type BulkKind = 'customer' | 'contract' | 'item' | 'install';
export const BULK_LABEL: Record<BulkKind, string> = { customer: '고객사', contract: '계약', item: '품목', install: '설치장비' };
/** 양식의 머리 줄 — 끝의 * 는 꼭 적는 칸. 읽을 때는 * · 빈칸을 떼고 견준다 */
export const BULK_HEADS: Record<BulkKind, string[]> = {
  customer: ['고객사명*', '다른 이름', '사업자번호', '영업담당', '고객 창구 부서', '고객 창구 직함', '메일 도메인', '사업장', '메모'],
  contract: ['고객사코드*', '유형*', '시작일*', '종료일*', '범위*', '지원방식', '포함 횟수 메모', '소모품 포함', '자동갱신', '첨부 파일명'],
  item: ['구분*', '제품군코드*', '품명*', '모델명', '제조사', '솔루션구분', '무상보증개월'],
  install: ['고객사코드*', '품목코드*', '장비 이름', '사업장', '수량', '위치', '상세위치', '시리얼', '설치일', '설치 버전'],
};
/** 양식 아래에 붙이는 한 줄 설명(화면에도 같은 글) */
export const BULK_HINT: Record<BulkKind, string> = {
  customer: '사업장은 쉼표로 여러 개(이름만). 다른 이름 · 메일 도메인도 쉼표로 구분합니다. 연락처는 적지 않습니다.',
  contract: '고객사코드는 C-0001 형식. 범위는 H/W · S/W(쉼표로 둘 다), 소모품 포함 · 자동갱신은 Y 또는 N. 날짜는 2026-01-31 형식.',
  item: '구분은 H/W 또는 S/W, 제품군코드는 설정 > 선택 항목의 영문 코드. 품목코드는 등록할 때 붙습니다.',
  install: '장비 이름을 비우면 품목 이름(품명 + 모델명)으로 넣습니다. 사업장은 고객사에 등록된 이름이어야 합니다.',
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
const custBy = (d: Data, v: string) => { const m = d.master; const x = v.trim(); return m.customers.find((c) => c.code === x.toUpperCase()) ?? (resolve(x, m.customers) ? m.customers.find((c) => c.name === resolve(x, m.customers)) : undefined); };

/** 시트의 줄을 읽는다 — 머리 줄은 처음 10줄 안에서 그 양식의 칸 이름이 반 이상 있는 줄. lines = 엑셀 줄 번호 */
export function plan4(kind: BulkKind, table: string[][], data: Data, opts: { lines?: number[]; date1904?: boolean } = {}): Plan4 {
  const d: Data = { ...data, master: withContractDefaults(withMasterDefaults(data.master)) };
  const heads = BULK_HEADS[kind].map(key);
  let hi = -1;
  for (let i = 0; i < Math.min(table.length, 10); i++) {
    const hit = table[i].map((c) => key(String(c ?? ''))).filter((c) => heads.includes(c)).length;
    if (hit >= Math.ceil(heads.length / 2)) { hi = i; break; }
  }
  const lineOf = (i: number) => opts.lines?.[i] ?? i + 1;
  if (hi < 0) return { kind, headerFound: false, headerLine: 0, rows: [] };
  const col = new Map<string, number>();
  table[hi].forEach((c, i) => { const k = key(String(c ?? '')); if (heads.includes(k) && !col.has(k)) col.set(k, i); });
  const rows: PlanRow[] = [];
  const seen = new Set<string>();
  for (let i = hi + 1; i < table.length; i++) {
    const cells: Record<string, string> = {};
    for (const h of BULK_HEADS[kind]) cells[h.replace(/[*＊]$/, '')] = String(table[i][col.get(key(h)) ?? -1] ?? '').trim();   // 칸 이름은 * 만 뗀 글(빈칸 그대로)
    if (Object.values(cells).every((v) => !v)) continue;
    rows.push(check(kind, cells, d, seen, lineOf(i), !!opts.date1904));
  }
  return { kind, headerFound: true, headerLine: lineOf(hi), rows };
}

function check(kind: BulkKind, c: Record<string, string>, d: Data, seen: Set<string>, line: number, d1904: boolean): PlanRow {
  const m = d.master;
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
    const k = [cu.id, start, end].join('|');
    if (seen.has(k)) return row('skip', title, '파일 안에서 겹칩니다.');
    seen.add(k);
    const same = m.contracts.find((x) => x.customer === cu.id && x.start === start && x.end === end && x.type === c['유형']);
    if (same) return row('skip', title, `같은 계약이 이미 있습니다(${same.no}).`);
    const over = overlapping(m, { customer: cu.id, start, end });
    if (over.length) return row('dup', `${title} · ${start} ~ ${end}`, `기간이 겹치는 계약이 있습니다: ${over.map((x) => x.no).join(', ')}`);
    return row('ok', `${title} · ${start} ~ ${end}`, '');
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
    const k = [kd, normName(title)].join('|');
    if (seen.has(k)) return row('skip', title, '파일 안에서 겹칩니다.');
    seen.add(k);
    const same = sameItem(m.items, { kind: kd, name, model: c['모델명'] });
    if (same) return row('skip', title, `같은 품목이 이미 있습니다(${same.code}).`);
    const near = m.items.find((it) => it.kind === kd && (normName(itemLabel(it)).includes(normName(title)) || normName(title).includes(normName(itemLabel(it)))));
    if (near) return row('dup', title, `비슷한 품목이 있습니다: ${near.code} ${itemLabel(near)}`);
    return row('ok', title, '');
  }
  // install
  const cu = custBy(d, c['고객사코드']);
  const it = m.items.find((x) => x.code === c['품목코드'].toUpperCase());
  const name = c['장비 이름'] || (it ? itemLabel(it) : '');
  const title = cu ? `${cu.name} · ${name}` : name;
  if (!cu) return row('error', title, c['고객사코드'] ? `없는 고객사코드입니다: ${c['고객사코드']}` : '고객사코드가 비어 있습니다.');
  if (!it) return row('error', title, c['품목코드'] ? `없는 품목코드입니다: ${c['품목코드']}` : '품목코드가 비어 있습니다.');
  if (hasComma(name) || name === HW_NONE) return row('error', title, '장비 이름에는 쉼표를 쓸 수 없습니다.');
  if (c['사업장'] && !(cu.sites ?? []).some((s) => s.name === c['사업장'])) return row('error', title, `${cu.name}에 없는 사업장입니다: ${c['사업장']}`);
  if (c['수량'] && !/^[1-9]\d*$/.test(c['수량'])) return row('error', title, '수량은 1 이상의 정수입니다.');
  if (c['설치일'] && !isYmd(day(c['설치일'], d1904))) return row('error', title, '설치일을 읽을 수 없습니다(2026-01-31 형식).');
  const k = [cu.id, it.kind, normName(name)].join('|');
  if (seen.has(k)) return row('skip', title, '파일 안에서 겹칩니다.');
  seen.add(k);
  const have = m.equips.filter((e) => e.customer === cu.name && e.kind === it.kind);
  if (resolve(name, have)) return row('skip', title, '그 고객사에 같은 이름의 장비가 이미 있습니다.');
  return row('ok', title, '');
}

/**
 * 고른 줄을 넣는다 — state 가 ok 인 줄과, withDup 이면 중복 의심 줄까지. 넣는 순간에도 겹치는지 다시 본다(그 사이 데이터가 바뀌었을 수 있다).
 * 코드(고객사 · 품목 · 계약번호)는 여기서 붙는다. 돌려주는 n = 실제로 넣은 수
 */
export function apply4(data: Data, plan: Plan4, uid: () => string, withDup = false, date1904 = false): { data: Data; n: number } {
  let d: Data = withCodes({ ...data, master: withContractDefaults(withMasterDefaults(data.master)) });
  let n = 0;
  for (const r of plan.rows) {
    if (!(r.state === 'ok' || (withDup && r.state === 'dup'))) continue;
    const again = check(plan.kind, r.cells, d, new Set(), r.line, date1904);
    if (!(again.state === 'ok' || (withDup && again.state === 'dup'))) continue;
    const c = r.cells;
    const m = d.master;
    if (plan.kind === 'customer') {
      const sites = list(c['사업장']).map((name) => ({ id: uid(), name, address: '' }));
      const cu = { id: uid(), name: c['고객사명'], aliases: list(c['다른 이름']).filter((a) => normName(a) !== normName(c['고객사명'])), active: true,
        ...(list(c['메일 도메인']).length ? { domains: list(c['메일 도메인']).map((x) => x.toLowerCase()) } : {}), ...(sites.length ? { sites } : {}),
        ...(c['사업자번호'] ? { bizNo: c['사업자번호'] } : {}), ...(c['영업담당'] ? { sales: c['영업담당'] } : {}), ...(c['고객 창구 부서'] ? { contactDept: c['고객 창구 부서'] } : {}),
        ...(c['고객 창구 직함'] ? { contactTitle: c['고객 창구 직함'] } : {}), ...(c['메모'] ? { memo: c['메모'] } : {}) };
      d = withCodes({ ...d, master: { ...m, customers: [...m.customers, cu] } });
    } else if (plan.kind === 'contract') {
      const cu = custBy(d, c['고객사코드'])!;
      const draft: ContractDraft = { customer: cu.id, type: c['유형'], start: day(c['시작일'], date1904), end: day(c['종료일'], date1904), scope: scopeOf(c['범위']) ?? [], equips: [], methods: list(c['지원방식']), visits: c['포함 횟수 메모'], consumables: yes(c['소모품 포함']), autoRenew: yes(c['자동갱신']), file: c['첨부 파일명'] };
      const res = addContract(d, draft, uid());
      if (!res.ok) continue;
      d = res.data;
    } else if (plan.kind === 'item') {
      const draft: Omit<Item, 'code' | 'aliases'> = { kind: kindOf(c['구분'])!, family: c['제품군코드'].toUpperCase(), solution: c['솔루션구분'], name: c['품명'], model: c['모델명'], maker: c['제조사'], versions: [], warranty: Number(c['무상보증개월'] || 0), active: true };
      const res = addItem(d, draft);
      if (!res.ok) continue;
      d = res.data;
    } else {
      const cu = custBy(d, c['고객사코드'])!;
      const it = m.items.find((x) => x.code === c['품목코드'].toUpperCase())!;
      const e: Equip = { id: uid(), customer: cu.name, kind: it.kind, name: c['장비 이름'] || itemLabel(it), location: c['위치'], detail: c['상세위치'], aliases: [], item: it.code, qty: Number(c['수량'] || 1), active: true,
        ...(c['시리얼'] ? { serial: c['시리얼'] } : {}), ...(c['설치일'] ? { installed: day(c['설치일'], date1904) } : {}), ...(c['설치 버전'] ? { version: c['설치 버전'] } : {}),
        ...(c['사업장'] ? { site: cu.sites!.find((s) => s.name === c['사업장'])!.id } : {}) };
      d = { ...d, master: { ...m, equips: [...m.equips, e] } };
    }
    n++;
  }
  return { data: d, n };
}

/** 양식 파일의 줄 — 1행 머리 줄, 2행 설명(‘※’ 로 시작, 읽을 때 머리 줄 다음 첫 줄이 ※ 이면 건너뛴다) */
export const templateRows = (kind: BulkKind): string[][] => [BULK_HEADS[kind], ['※ ' + BULK_HINT[kind], ...BULK_HEADS[kind].slice(1).map(() => '')]];
/** 설명 줄(※)은 데이터로 읽지 않는다 */
export const dropHint = (table: string[][]) => table.filter((r) => !String(r[0] ?? '').trim().startsWith('※'));
