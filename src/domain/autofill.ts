// 붙여 넣은 메일 · 문자에서 접수 항목을 AI 없이 규칙으로 채운다(신규 접수 > 자동 입력).
// 원칙: 확실한 것만 채우고, 모르면 비워 둔다. 요청유형 · 위치 · 상세위치는 채우지 않는다.
import { isYmd, joinEquip, slaFor, type Customer, type Data, type Ticket } from './as';
import { normName } from './ledger';
import { guessKind } from './master';

export type Source = 'today' | 'mailDate' | 'mail' | 'masterName' | 'domain' | 'signature' | 'default' | 'urgentWord' | 'equipName' | 'body';
export type AutoResult = {
  fill: Partial<Ticket>;                         // 채운 값(customer, requester, content, channel, priority, hw, sw, kind, date, sla)
  source: Partial<Record<keyof Ticket, Source>>; // 각 값의 근거
  rawCustomer?: string;                          // 기준 정보에 없을 때 원문 표기(자기소개 줄의 첫 낱말)
  removedContacts: number;                       // 요청내용에서 지운 전화번호 · 메일 주소 개수
};

const DATE_LINES = 15;
const INTRO_LINES = 15;
const MIN_CONTENT = 10;

const MAIL_RE = /안녕하세요|드림\s*\.?$|보낸 사람\s*:|From\s*:|[\w.+-]+@[\w-]+\.[\w.]+/m;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const PHONE_RE = /\d{2,4}[-.\s]\d{3,4}[-.\s]\d{4}/g;
const URGENT_RE = /긴급|급히|장애|전체\s*중단|운영\s*중단/;
const INTRO_RE = /^(.+?)\s+([가-힣]{2,4}|[가-힣]○○)\s*입니다/;
const SIGN_RE = /([가-힣]{2,4}|[가-힣]○○)\s*드림/;
/** 줄 앞의 인사말 — 떼어 내고 남은 글이 없으면 그 줄은 인사말 줄이다 */
const GREETING_RE = /^(안녕하세요|안녕하십니까|수고\s*많으십니다|수고\s*많으세요|수고하십니다)[\s.,!~]*/;
/** 인사말 뒤에 부르는 말만 남은 줄(○○님 · 담당자님) */
const ADDRESS_RE = /^\S{0,12}님\s*[.,!~]*$/;
/** 맺음말 줄 — 여기서부터는 서명으로 보고 요청내용에 넣지 않는다 */
const CLOSING_RE = /^(감사합니다|고맙습니다|수고하세요|수고하십시오|잘\s*부탁드립니다|부탁드립니다)[\s.!~]*$|드림\s*\.?$/;
/** 인용 시작 줄 — 여기서부터는 앞서 주고받은 메일이다 */
const QUOTE_RE = /^-{2,}\s*Original Message\s*-{2,}|^>/i;
/** 메일 머리 줄 — 본문 앞이면 건너뛰고, 본문 뒤면 인용 시작으로 본다 */
const HEADER_RE = /^(보낸 사람|받는 사람|참조|날짜|보낸 날짜|제목|From|To|Cc|Date|Sent|Subject)\s*:/i;

const pad = (n: string) => n.padStart(2, '0');

/** 인용이 시작되는 줄 번호(없으면 줄 수) — 인용 시작 줄, 또는 본문이 나온 뒤의 메일 머리 줄 */
function quoteAt(lines: string[]): number {
  let started = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (QUOTE_RE.test(t) || (started && HEADER_RE.test(t))) return i;
    if (t && !HEADER_RE.test(t)) started = true;
  }
  return lines.length;
}

function mailDate(lines: string[]): string {
  for (const line of lines.slice(0, DATE_LINES)) {
    const a = line.match(/(\d{4})-(\d{2})-(\d{2})/);
    const b = line.match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\./);
    const d = a ? `${a[1]}-${a[2]}-${a[3]}` : b ? `${b[1]}-${pad(b[2])}-${pad(b[3])}` : '';
    if (d && isYmd(d)) return d;
  }
  return '';
}

/** 자기소개 줄(‘○○ 총무팀 홍길동입니다’) — 앞 15줄 안, 인사말을 떼고 본다 */
function introOf(lines: string[]): { index: number; words: string[]; name: string } | null {
  for (let i = 0; i < Math.min(lines.length, INTRO_LINES); i++) {
    const line = lines[i].trim().replace(GREETING_RE, '');
    const m = line.match(INTRO_RE);
    if (m) return { index: i, words: m[1].split(/[\s,]+/).filter(Boolean), name: m[2] };
  }
  return null;
}

const namesOf = (x: { name: string; aliases: string[] }) => [x.name, ...x.aliases].map(normName).filter(Boolean);

/** 고객사를 정한 뒤 장비만 다시 찾는다 — 이번 메일(인용 제외)에 그 고객사 장비의 이름 · 다른 이름이 있으면. 구분은 직접 입력과 같은 guessKind. */
export function equipsIn(raw: string, data: Data, customer: string): { hw: string; sw: string; kind: string } {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const ownBody = normName(lines.slice(0, quoteAt(lines)).join('\n'));
  const found = { hw: [] as string[], sw: [] as string[] };
  if (customer) for (const e of data.master.equips) if (e.customer === customer && namesOf(e).some((n) => ownBody.includes(n))) found[e.kind].push(e.name);
  return { hw: joinEquip(found.hw), sw: joinEquip(found.sw), kind: guessKind(data, [...found.hw, ...found.sw]) };
}

/** 입력한 ‘메일 도메인’(쉼표 구분)을 저장할 값으로 — 소문자, 앞의 @ · 메일 주소의 앞부분은 뗀다 */
export const toDomains = (s: string): string[] => [...new Set(s.split(/[,，\s]+/).map((x) => x.trim().toLowerCase().replace(/^.*@/, '').replace(/\.+$/, '')).filter(Boolean))];

/** 고객사에 domains 를 붙이거나(비면) 뗀다 — 없는 칸은 만들지 않는다 */
export function withDomains<T extends Customer>(c: T, domains: string[]): T {
  const { domains: _old, ...rest } = c;
  return (domains.length ? { ...rest, domains } : rest) as T;
}

/** 본문의 첫 메일 주소 도메인 — 고객사 바로 등록에서 ‘메일 도메인’을 미리 채운다 */
export const firstDomain = (raw: string): string => (raw.match(EMAIL_RE)?.[0].split('@')[1] ?? '').toLowerCase().replace(/\.+$/, '');

export function autoFill(raw: string, data: Data, today: string): AutoResult {
  const m = data.master;
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const cut = quoteAt(lines);
  const own = lines.slice(0, cut).join('\n');   // 인용 메일을 뺀 이번 메일
  const body = normName(raw);
  const fill: Partial<Ticket> = {};
  const source: AutoResult['source'] = {};
  let rawCustomer: string | undefined;

  // 접수일
  const d = mailDate(lines);
  fill.date = d || today;
  source.date = d ? 'mailDate' : 'today';

  // 요청 경로
  if (MAIL_RE.test(raw) && m.channels.includes('메일')) { fill.channel = '메일'; source.channel = 'mail'; }

  // 고객사 — ① 기준 정보의 이름 · 다른 이름(가장 긴 것) ② 메일 주소 도메인 ③ 자기소개 줄의 첫 낱말(원문 표기로만)
  let best = { name: '', len: 0 };
  for (const c of m.customers) for (const n of namesOf(c)) if (body.includes(n) && n.length > best.len) best = { name: c.name, len: n.length };
  if (best.name) { fill.customer = best.name; source.customer = 'masterName'; }
  else {
    const domains = (raw.match(EMAIL_RE) ?? []).map((e) => e.split('@')[1].toLowerCase().replace(/\.+$/, ''));
    const hit = m.customers.find((c) => (c.domains ?? []).some((x) => domains.includes(x.trim().toLowerCase())));
    if (hit) { fill.customer = hit.name; source.customer = 'domain'; }
  }
  const intro = introOf(lines);
  const cust = m.customers.find((c) => c.name === fill.customer);
  const isCustWord = (w: string) => !!cust && namesOf(cust).some((n) => normName(w) === n || (normName(w).length >= 2 && n.includes(normName(w))));
  if (!fill.customer && intro) rawCustomer = intro.words[0];

  // 요청자 — 자기소개 줄에서 고객사 낱말을 뺀 소속 + 이름, 없으면 ‘○○ 드림’의 이름
  if (intro) {
    const words = cust ? intro.words.filter((w) => !isCustWord(w)) : rawCustomer ? intro.words.slice(1) : intro.words;
    fill.requester = [...words, intro.name].join(' ');
    source.requester = 'signature';
  } else {
    const s = raw.match(SIGN_RE);
    if (s) { fill.requester = s[1]; source.requester = 'signature'; }
  }

  // 우선순위 — 기본 ‘일반’, 이번 메일(인용 제외)에 긴급한 낱말이 있으면 ‘긴급’
  const pr = data.settings.priorities.map((p) => p.name);
  if (URGENT_RE.test(own) && pr.includes('긴급')) { fill.priority = '긴급'; source.priority = 'urgentWord'; }
  else if (pr.includes('일반')) { fill.priority = '일반'; source.priority = 'default'; }
  if (fill.priority) { fill.sla = slaFor(data.settings, fill.priority); source.sla = source.priority; }

  // H/W · S/W — 고객사가 정해졌을 때만, 그 고객사 장비의 이름 · 다른 이름이 이번 메일(인용 제외)에 있으면
  if (fill.customer) {
    const eq = equipsIn(raw, data, fill.customer);
    for (const k of ['hw', 'sw', 'kind'] as const) if (eq[k]) { fill[k] = eq[k]; source[k] = 'equipName'; }
  }

  // 요청내용
  const keep: string[] = [];
  let removedContacts = 0;
  let started = false;
  for (let i = 0; i < cut; i++) {
    const t = lines[i].trim();
    if (HEADER_RE.test(t)) continue;
    if (CLOSING_RE.test(t)) { if (started) break; continue; }
    if (intro && i === intro.index) continue;
    const rest = t.replace(GREETING_RE, '');
    if (t && !rest) continue;
    if (rest !== t && ADDRESS_RE.test(rest)) continue;   // ‘안녕하세요, ○○님.’ — 인사말 뒤 부르는 말만 남은 줄
    let line = rest;
    line = line.replace(EMAIL_RE, () => { removedContacts++; return ''; });
    line = line.replace(PHONE_RE, () => { removedContacts++; return ''; });
    line = line.replace(/[ \t]{2,}/g, ' ').trim();
    if (line) started = true;
    if (started) keep.push(line);
  }
  const content = keep.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (content.replace(/\s/g, '').length >= MIN_CONTENT) { fill.content = content; source.content = 'body'; }

  return { fill, source, rawCustomer, removedContacts };
}
