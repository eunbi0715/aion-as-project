// 기준 정보(고객사 · 설치장비 · 부서 · 사람)를 고칠 때 요청 기록도 함께 맞춘다.
import { NEW, resolve, suggest, type UnknownKind } from './ledger';
import { HW_NONE, joinEquip, splitEquip, type Data, type Equip, type Ticket } from './as';

/** 그 요청에 적힌 장비 이름들 — H/W · S/W 모두 여러 개일 수 있다(4차부터 S/W 도) */
export const equipNames = (t: Pick<Ticket, 'hw' | 'sw'>, kind: 'hw' | 'sw'): string[] => splitEquip(t[kind]);
/** 그 요청의 장비 이름 하나를 다른 이름으로 바꾼다(여러 개 가운데 그것만). 그 이름이 없는 요청은 한 글자도 바꾸지 않는다. */
export const swapEquip = (t: Ticket, kind: 'hw' | 'sw', from: string, to: string): Ticket => (splitEquip(t[kind]).includes(from) ? { ...t, [kind]: joinEquip(splitEquip(t[kind]).map((x) => (x === from ? to : x))) } : t);
/** 장비 이름에 쉼표를 쓸 수 없는 사유(H/W · S/W 공통) */
export const COMMA_WHY = '장비 이름에는 쉼표를 쓸 수 없습니다(AS대장의 한 항목에 여러 장비를 쉼표로 이어 입력하기 때문입니다).';
export const hasComma = (name: string) => /[,，]/.test(name);

export type Stray = { key: string; kind: UnknownKind; name: string; scope: string; suggest: string | null; options: string[]; ids: string[] };

/** 요청에 적힌 이름 가운데 기준 정보에 없는 것(기존 대장에서 가져온 건, 지운 기준 정보 등) */
export function strays(data: Data): Stray[] {
  const m = data.master;
  const out = new Map<string, Stray>();
  const add = (kind: UnknownKind, name: string, scope: string, options: string[], id: string) => {
    const key = [kind, scope, name].join('|');
    const s = out.get(key);
    if (s) s.ids.push(id);
    else out.set(key, { key, kind, name, scope, suggest: suggest(name, options), options, ids: [id] });
  };
  for (const t of data.tickets) {
    if (t.customer && !m.customers.some((c) => c.name === t.customer)) add('customer', t.customer, '', m.customers.map((c) => c.name), t.id);
    if (t.dept && !m.depts.some((d) => d.name === t.dept)) add('dept', t.dept, '', m.depts.map((d) => d.name), t.id);
    for (const kind of ['hw', 'sw'] as const) {
      const names = equipNames(t, kind);
      if (!names.length) continue;
      const mine = m.equips.filter((e) => e.kind === kind && e.customer === t.customer);
      for (const name of names) if (name !== HW_NONE && !mine.some((e) => e.name === name)) add(kind, name, t.customer, mine.map((e) => e.name), t.id);
    }
  }
  return [...out.values()];
}

/** 기준과 다른 이름을 기준 이름으로 맞추거나(to = 기준 이름), 기준 정보에 새로 올린다(to = NEW). */
export function fixStray(data: Data, s: Stray, to: string, uid: () => string): Data {
  const ids = new Set(s.ids);
  const m = { ...data.master };
  if (to === NEW) {
    if (s.kind === 'customer') m.customers = [...m.customers, { id: uid(), name: s.name, aliases: [] }];
    else if (s.kind === 'dept') m.depts = [...m.depts, { id: uid(), name: s.name, aliases: [] }];
    else m.equips = [...m.equips, { id: uid(), customer: s.scope, kind: s.kind, name: s.name, location: '', detail: '', aliases: [], item: '' }];   // 품목은 부른 쪽이 withCodes 로 붙인다
    return { ...data, master: m };
  }
  const alias = <T extends { name: string; aliases: string[] }>(list: T[], ok: (x: T) => boolean) => list.map((x) => (ok(x) && x.name === to && !x.aliases.includes(s.name) ? { ...x, aliases: [...x.aliases, s.name] } : x));
  if (s.kind === 'customer') m.customers = alias(m.customers, () => true);
  else if (s.kind === 'dept') m.depts = alias(m.depts, () => true);
  else m.equips = alias(m.equips, (e) => e.customer === s.scope && e.kind === s.kind);
  const kind = s.kind;
  const fix = (t: Ticket): Ticket => (kind === 'customer' ? { ...t, customer: to } : kind === 'dept' ? { ...t, dept: to } : swapEquip(t, kind, s.name, to));
  return { ...data, master: m, tickets: data.tickets.map((t) => (ids.has(t.id) ? fix(t) : t)) };
}

export type Renamed = { ok: true; data: Data } | { ok: false; why: string };

/** 기준 이름을 바꾸면 그 이름을 쓰던 요청도 함께 바꾼다. 이미 있는 이름으로는 바꾸지 않는다(두 곳이 합쳐져 되돌릴 수 없으므로). */
export function rename(data: Data, kind: 'customer' | 'dept' | 'person' | 'equip', id: string, to: string): Renamed {
  const name = to.trim();
  if (!name) return { ok: false, why: '이름을 비울 수 없습니다.' };
  const m = data.master;
  if (kind === 'customer') {
    const cur = m.customers.find((c) => c.id === id);
    if (!cur || cur.name === name) return { ok: true, data };
    if (resolve(name, m.customers.filter((c) => c.id !== id))) return { ok: false, why: `‘${name}’은(는) 이미 있는 고객사(또는 그 다른 이름)입니다.` };
    return { ok: true, data: { ...data, master: { ...m, customers: m.customers.map((c) => (c.id === id ? { ...c, name } : c)), equips: m.equips.map((e) => (e.customer === cur.name ? { ...e, customer: name } : e)) }, tickets: data.tickets.map((t) => (t.customer === cur.name ? { ...t, customer: name } : t)) } };
  }
  if (kind === 'dept') {
    const cur = m.depts.find((c) => c.id === id);
    if (!cur || cur.name === name) return { ok: true, data };
    if (resolve(name, m.depts.filter((c) => c.id !== id))) return { ok: false, why: `‘${name}’은(는) 이미 있는 부서(또는 그 다른 이름)입니다.` };
    return { ok: true, data: { ...data, master: { ...m, depts: m.depts.map((c) => (c.id === id ? { ...c, name } : c)), people: m.people.map((p) => (p.dept === cur.name ? { ...p, dept: name } : p)) }, tickets: data.tickets.map((t) => ({ ...t, dept: t.dept === cur.name ? name : t.dept, coDepts: t.coDepts.map((d) => (d === cur.name ? name : d)) })) } };
  }
  if (kind === 'person') {
    const cur = m.people.find((c) => c.id === id);
    if (!cur || cur.name === name) return { ok: true, data };
    if (m.people.some((p) => p.id !== id && p.name === name)) return { ok: false, why: `‘${name}’은(는) 이미 있는 이름입니다.` };
    const sw = (v: string) => (v === cur.name ? name : v);
    return { ok: true, data: { ...data, master: { ...m, people: m.people.map((c) => (c.id === id ? { ...c, name } : c)) }, tickets: data.tickets.map((t) => ({ ...t, assignee: sw(t.assignee), receiver: sw(t.receiver), transferer: sw(t.transferer), checker: sw(t.checker) })) } };
  }
  const cur = m.equips.find((c) => c.id === id);
  if (!cur || cur.name === name) return { ok: true, data };
  if (hasComma(name)) return { ok: false, why: COMMA_WHY };
  if (resolve(name, m.equips.filter((e) => e.id !== id && e.customer === cur.customer && e.kind === cur.kind))) return { ok: false, why: `‘${name}’은(는) 그 고객사에 이미 있는 장비(또는 그 다른 이름)입니다.` };
  return { ok: true, data: { ...data, master: { ...m, equips: m.equips.map((c) => (c.id === id ? { ...c, name } : c)) }, tickets: data.tickets.map((t) => (t.customer === cur.customer ? swapEquip(t, cur.kind, cur.name, name) : t)) } };
}

/** 접수에서 고를 장비 — 그 고객사에 올린 것만(5차, 요청자: S/W 버전이 고객사마다 다르다). 고객사를 선택 전에는 없다. ‘사용 안 함’ 장비는 뺀다(5판). */
export const equipsFor = (m: Data['master'], customer: string, kind: 'hw' | 'sw'): Equip[] => (customer ? m.equips.filter((e) => e.customer === customer && e.kind === kind && e.active !== false) : []);

/**
 * 새 버전 추가(5차, 요청자: 버전이 오르면 이름을 바꾸지 않고 새 값을 더한다).
 * 같은 고객사 · 종류 · 위치로 줄을 하나 더 만들고, 이전 버전과 지난 요청은 한 글자도 바꾸지 않는다.
 * 새 줄의 이름은 ‘옛 이름 새 버전’(겹치면 ‘새 버전 2’ …) — 이어서 이름 칸에서 새 버전으로 고친다.
 */
export function addVersion(data: Data, id: string, newId: string): Data | null {
  const m = data.master;
  const cur = m.equips.find((e) => e.id === id);
  if (!cur) return null;
  const mine = m.equips.filter((e) => e.customer === cur.customer && e.kind === cur.kind);
  let name = `${cur.name} 새 버전`;
  for (let k = 2; resolve(name, mine); k++) name = `${cur.name} 새 버전 ${k}`;
  const at = m.equips.findIndex((e) => e.id === id);
  const equips = [...m.equips.slice(0, at + 1), { ...cur, id: newId, name, aliases: [] }, ...m.equips.slice(at + 1)];
  return { ...data, master: { ...m, equips } };
}

/** 그 이름을 쓰는 요청 수(지워도 되는지 볼 때) */
export function usedBy(data: Data, kind: 'customer' | 'dept' | 'person' | 'equip', id: string): number {
  const m = data.master;
  if (kind === 'customer') { const c = m.customers.find((x) => x.id === id); return c ? data.tickets.filter((t) => t.customer === c.name).length : 0; }
  if (kind === 'dept') { const c = m.depts.find((x) => x.id === id); return c ? data.tickets.filter((t) => t.dept === c.name || t.coDepts.includes(c.name)).length : 0; }
  if (kind === 'person') { const c = m.people.find((x) => x.id === id); return c ? data.tickets.filter((t) => [t.assignee, t.receiver, t.transferer, t.checker].includes(c.name)).length : 0; }
  const e = m.equips.find((x) => x.id === id);
  return e ? data.tickets.filter((t) => t.customer === e.customer && equipNames(t, e.kind).includes(e.name)).length : 0;
}

/** 6차: 장비 이름으로 ‘구분’(시스템 종류)을 짐작한다 — 같은 장비가 적힌 지난 요청에서 가장 많이 쓴 구분. 없으면 빈 글 */
export function guessKind(data: Data, names: string[]): string {
  const want = names.filter((n) => n && n !== HW_NONE);
  if (!want.length) return '';
  const n = new Map<string, number>();
  for (const t of data.tickets) {
    if (!t.kind.trim()) continue;
    const has = [...splitEquip(t.hw), ...splitEquip(t.sw)];
    if (want.some((w) => has.includes(w))) n.set(t.kind, (n.get(t.kind) ?? 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
