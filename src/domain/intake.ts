// 메일 · 문자로 온 요청 글에서 접수 항목을 뽑는 AI 요청문과, AI 가 돌려준 결과의 검증 규칙.
// AI 는 글에서 값을 옮겨 적는 일만 맡고, 기준 정보에 있는 이름인지 · 지어낸 값이 없는지는 규칙으로 확인한다.
import type { Check } from '../lib/harness';
import { HW_NONE, TYPES, isYmd, joinEquip, slaFor, splitEquip, type Data, type Ticket } from './as';
import { resolve } from './ledger';

export const EXTRACT_KEYS = ['접수일', '고객사', '요청자', '요청내용', '위치', '상세위치', '요청 경로', '구분', 'H/W', 'S/W', '요청유형', '우선순위'];
export const UNSURE = '확인 필요';
export const NONE = '없음';

export function extractPrompt(raw: string, data: Data, today: string): string {
  const m = data.master;
  const equipLines = m.customers.map((c) => {
    const of = (k: 'hw' | 'sw') => m.equips.filter((e) => e.customer === c.name && e.kind === k).map((e) => e.name).join(', ') || NONE;
    return `- ${c.name} | H/W: ${of('hw')} | S/W: ${of('sw')}`;
  });
  return [
    '너는 고객 유지보수(AS) 요청을 접수 대장에 옮겨 적는 접수 정리 Agent 야.',
    `목적: 아래 [요청 원문]에서 접수 항목 ${EXTRACT_KEYS.length}가지를 뽑아, 사람이 확인만 하고 바로 접수할 수 있게 정리해줘.`,
    '읽는 사람: AS 접수 담당자. 원문을 다시 읽지 않고도 미입력 항목 없이 접수할 수 있어야 해.',
    `오늘 날짜: ${today}`,
    '',
    '[요청 원문]',
    '"""',
    raw.trim() || '(여기에 메일 · 문자 · 메신저로 받은 요청 글을 붙여 넣는다)',
    '"""',
    '',
    '[기준 정보] 아래 목록에 있는 이름만 쓸 수 있어.',
    `고객사: ${m.customers.map((c) => c.name).join(', ')}`,
    '고객사별 설치장비:',
    ...equipLines,
    `요청 경로: ${m.channels.join(', ')}`,
    `구분(시스템 종류): ${m.kinds.join(', ')}`,
    `요청유형: ${TYPES.join(', ')}`,
    `우선순위: ${data.settings.priorities.map((p) => p.name).join(', ')}`,
    '',
    '출력 형식(이 순서 · 이 이름 그대로, 한 줄에 하나씩 ‘항목: 값’):',
    ...EXTRACT_KEYS.map((k, i) => `${i + 1}. ${k}: `),
    `그 아래에 ‘${UNSURE} 목록’ 제목을 쓰고, ‘${UNSURE}’이라고 적은 항목마다 이유를 한 줄씩 적어줘. 없으면 ‘${NONE}’이라고 적어줘.`,
    '',
    '지킬 규칙:',
    '- 접수일은 YYYY-MM-DD 로 적어줘. 원문에 받은 날짜가 없으면 오늘 날짜를 써줘.',
    '- 고객사 · 구분 · H/W · S/W · 요청 경로 · 요청유형 · 우선순위는 [기준 정보]의 이름을 글자 그대로 써줘. 원문의 표기가 조금 달라도 같은 곳이 분명하면 기준 이름으로 바꿔 적어줘.',
    `- 목록에서 고를 수 없거나 원문에 없는 값은 지어내지 말고 ‘${UNSURE}’이라고 적어줘. 원문에 표기가 있는데 목록에서 고를 수 없으면 ‘${UNSURE}(원문: 원문의 표기)’처럼 원문 표기를 괄호 안에 같이 적어줘(예: 고객사: ${UNSURE}(원문: 가나다상사)). 해당 장비가 없는 요청이면 H/W · S/W 는 ‘${NONE}’이라고 적어줘.`,
    '- 한 요청에 H/W 나 S/W 가 여러 개면 [기준 정보]의 이름을 쉼표로 이어 한 줄에 적어줘(예: 장비 이름 1, 장비 이름 2). 원문에 나온 것만 적어줘.',
    '- 요청내용은 원문의 사실만으로 한두 문장(200자 이내)으로 줄여줘. 원인이나 처리 방법을 짐작해서 덧붙이지 마.',
    '- 전화번호 · 메일 주소 같은 연락처는 옮겨 적지 마.',
    '- 접수할지, 누구에게 배정할지는 사람이 정해. 너는 항목만 정리해줘.',
  ].join('\n');
}

const clean = (v: string) => v.replace(/^[「‘『"'`*\s]+|[」’』"'`*\s]+$/g, '').trim();

/** ‘확인 필요(원문: 표기)’ — 값은 ‘확인 필요’, 괄호 안은 원문 표기 */
const UNSURE_ORIG = /^확인\s*필요\s*[(（]\s*원문\s*[:：]\s*(.*?)\s*[)）]$/;

function parseLines(text: string): { val: Record<string, string>; orig: Record<string, string> } {
  const val: Record<string, string> = {};
  const orig: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.replace(/^[\s>|]*(?:[-*•]|\d+[.)])?\s*/, '').replace(/\*\*/g, '').match(/^([^:：|]{1,12}?)\s*[:：|]\s*(.*)$/);
    if (!m) continue;
    const key = EXTRACT_KEYS.find((k) => k.replace(/\s/g, '') === m[1].replace(/\s/g, ''));
    if (!key || key in val) continue;
    const v = clean(m[2].replace(/\|\s*$/, ''));
    const u = v.match(UNSURE_ORIG);
    val[key] = u ? UNSURE : v;
    if (u && clean(u[1])) orig[key] = clean(u[1]);
  }
  return { val, orig };
}

/** ‘항목: 값’ 줄을 읽는다(번호 · 글머리표 · 굵은 글씨 표시는 걷어 낸다). 같은 항목이 두 번 나오면 처음 것. ‘확인 필요(원문: X)’는 ‘확인 필요’로 읽는다. */
export function parseExtract(text: string): Record<string, string> {
  return parseLines(text).val;
}

/** ‘확인 필요(원문: X)’로 적힌 항목의 원문 표기 X — 고객사면 자동 입력의 원문 표기(rawCustomer)로 쓴다 */
export function extractOrig(text: string): Record<string, string> {
  return parseLines(text).orig;
}

/** AI 답변 칸에 답변 대신 AI 요청문을 붙여 넣었는지 */
export const looksLikePrompt = (text: string) => text.includes('[기준 정보]') || text.includes('출력 형식(');

const blank = (v: string | undefined) => !v || v === UNSURE || v === NONE || v === '-';

/** 검증을 통과한 결과를 접수 칸에 채울 값으로 바꾼다. ‘확인 필요’ · ‘없음’은 미입력 항목으로 둔다. */
export function fillFromExtract(text: string, data: Data): Partial<Ticket> {
  const r = parseExtract(text);
  const v = (k: string) => (blank(r[k]) ? '' : r[k]);
  const customer = resolve(v('고객사'), data.master.customers) ?? '';
  const eq = (k: 'hw' | 'sw', raw: string) => resolve(raw, data.master.equips.filter((e) => e.customer === customer && e.kind === k)) ?? '';
  // H/W · S/W 는 여러 개일 수 있다 — 기준 정보에 있는 것만 남긴다
  const many = (k: 'hw' | 'sw', raw: string) => joinEquip(splitEquip(raw).map((x) => eq(k, x)).filter(Boolean));
  const hw = many('hw', v('H/W'));
  const priority = data.settings.priorities.find((p) => p.name === v('우선순위'))?.name ?? '';
  const out: Partial<Ticket> = {
    customer, requester: v('요청자'), content: v('요청내용'), location: v('위치'), detail: v('상세위치'),
    channel: data.master.channels.includes(v('요청 경로')) ? v('요청 경로') : '',
    kind: data.master.kinds.includes(v('구분')) ? v('구분') : '',
    hw, sw: many('sw', v('S/W')), type: TYPES.includes(v('요청유형')) ? v('요청유형') : '', priority,
  };
  if (isYmd(v('접수일'))) out.date = v('접수일');
  if (priority) out.sla = slaFor(data.settings, priority);
  return out;
}

const digitRuns = (s: string) => s.match(/\d{3,}/g) ?? [];

export function extractChecks(raw: string, data: Data, today: string): Check[] {
  const m = data.master;
  const rec = (t: string) => parseExtract(t);
  const inList = (key: string, list: string[], allowNone = false) => (t: string) => {
    const v = rec(t)[key];
    return v != null && (v === UNSURE || (allowNone && v === NONE) || list.includes(v));
  };
  const equipOk = (key: 'H/W' | 'S/W', kind: 'hw' | 'sw') => (t: string) => {
    const r = rec(t);
    const v = r[key];
    if (v == null) return false;
    if (v === UNSURE || v === NONE) return true;
    const cust = resolve(r['고객사'] ?? '', m.customers);
    const has = (name: string) => m.equips.some((e) => e.kind === kind && e.name === name && (!cust || e.customer === cust));
    const names = splitEquip(v);   // H/W · S/W 는 쉼표로 이어 여러 개를 적을 수 있다 — 하나하나가 기준 정보에 있어야 한다
    return names.length > 0 && names.every(has);
  };
  const source = raw + '\n' + today;
  return [
    { id: 'keys', label: `접수 항목 ${EXTRACT_KEYS.length}가지가 ‘항목: 값’ 줄로 모두 있다`, test: (t) => EXTRACT_KEYS.every((k) => k in rec(t)), fix: `빠진 항목 없이 ${EXTRACT_KEYS.join(' · ')} 를 한 줄에 하나씩 ‘항목: 값’으로 적어줘.` },
    { id: 'date', label: '접수일이 YYYY-MM-DD 이다', test: (t) => { const v = rec(t)['접수일']; return v != null && (v === UNSURE || isYmd(v)); }, fix: '접수일을 2026-12-09 같은 YYYY-MM-DD 로 적어줘.' },
    { id: 'customer', label: '고객사가 기준 정보에 있는 이름이다', test: inList('고객사', m.customers.map((c) => c.name)), fix: `고객사는 기준 정보의 이름(${m.customers.map((c) => c.name).join(', ')}) 그대로 적고, 고를 수 없으면 ‘${UNSURE}’이라고 적어줘.` },
    { id: 'hw', label: 'H/W 가 그 고객사의 설치장비(여러 대면 쉼표로 이음)이거나 ‘없음’이다', test: equipOk('H/W', 'hw'), fix: `H/W 는 그 고객사의 설치장비 이름 그대로 적고(여러 대면 쉼표로 이어서), 해당이 없으면 ‘${NONE}’, 알 수 없으면 ‘${UNSURE}’이라고 적어줘.` },
    { id: 'sw', label: 'S/W 가 그 고객사의 설치 프로그램(여러 개면 쉼표로 이음)이거나 ‘없음’이다', test: equipOk('S/W', 'sw'), fix: `S/W 는 그 고객사의 프로그램 이름 그대로 적고(여러 개면 쉼표로 이어서), 해당이 없으면 ‘${NONE}’, 알 수 없으면 ‘${UNSURE}’이라고 적어줘.` },
    { id: 'channel', label: '요청 경로가 정해 둔 값이다', test: inList('요청 경로', m.channels), fix: `요청 경로는 ${m.channels.join(' · ')} 가운데 하나로 적어줘.` },
    { id: 'kind', label: '구분이 정해 둔 시스템 종류다', test: inList('구분', m.kinds), fix: `구분은 ${m.kinds.join(' · ')} 가운데 하나로 적고, 고를 수 없으면 ‘${UNSURE}’이라고 적어줘.` },
    { id: 'type', label: `요청유형이 ${TYPES.join(' · ')} 가운데 하나다`, test: inList('요청유형', TYPES), fix: `요청유형은 ${TYPES.join(' · ')} 가운데 하나만 적어줘.` },
    { id: 'priority', label: '우선순위가 정해 둔 값이다', test: inList('우선순위', data.settings.priorities.map((p) => p.name)), fix: `우선순위는 ${data.settings.priorities.map((p) => p.name).join(' · ')} 가운데 하나로 적어줘.` },
    { id: 'content', label: '요청내용이 10자 이상 200자 이내다', test: (t) => { const v = rec(t)['요청내용'] ?? ''; return v.length >= 10 && v.length <= 200; }, fix: '요청내용을 원문의 사실만으로 한두 문장(10자 이상 200자 이내)으로 적어줘.' },
    { id: 'numbers', label: '원문에 없는 수(세 자리 이상)를 쓰지 않았다', test: (t) => { const r = rec(t); const body = EXTRACT_KEYS.filter((k) => k !== '접수일').map((k) => r[k] ?? '').join('\n'); const allowed = new Set(digitRuns(source + '\n' + m.equips.map((e) => e.name).join('\n'))); return digitRuns(body).every((n) => allowed.has(n)); }, fix: '원문에 없는 숫자(수량 · 번호 · 시각)를 지우고, 원문에 적힌 값만 그대로 옮겨줘.' },
    { id: 'contact', label: '전화번호 · 메일 주소를 그대로 입력하지 않았다', test: (t) => !/\d{2,4}[-.\s]\d{3,4}[-.\s]\d{4}/.test(t) && !/[\w.+-]+@[\w-]+\.[\w.]+/.test(t), fix: '전화번호와 메일 주소를 지워줘. 요청자는 이름과 직함만 적어줘.' },
    { id: 'guess', label: '짐작한 표현(추정 · 아마 · ~것 같)이 없다', test: (t) => !/추정|아마도?\s|것\s?같|듯합니다|듯하다|로 보입니다/.test(t), fix: `짐작한 문장을 지우고, 원문에서 알 수 없는 값은 ‘${UNSURE}’이라고 적어줘.` },
    { id: 'unsure', label: `‘${UNSURE} 목록’이 있다`, test: (t) => t.replace(/\s/g, '').includes(UNSURE.replace(/\s/g, '') + '목록'), fix: `맨 끝에 ‘${UNSURE} 목록’ 제목을 쓰고 이유를 한 줄씩 적어줘. 없으면 ‘${NONE}’이라고 적어줘.` },
  ];
}

/**
 * 7판 — AI 답변의 고객사 · H/W · S/W 가운데 등록 목록과 맞추지 못한 값(fillFromExtract 가 빈칸으로 둔 것).
 * 화면이 ‘매칭 실패 — 빈칸으로 두었습니다’로 알린다. ‘해당 없음’ · ‘확인 필요’ · ‘없음’은 세지 않는다
 */
export function unmatchedOf(text: string, data: Data): { key: string; value: string }[] {
  const r = parseExtract(text);
  const f = fillFromExtract(text, data);
  const out: { key: string; value: string }[] = [];
  const v = (k: string) => (blank(r[k]) ? '' : r[k].trim());
  if (v('고객사') && !f.customer) out.push({ key: '고객사', value: v('고객사') });
  for (const [k, kind] of [['H/W', 'hw'], ['S/W', 'sw']] as const) {
    const got = splitEquip(f[kind] ?? '');
    for (const name of splitEquip(v(k))) {
      if (name === HW_NONE) continue;
      const hit = data.master.equips.find((e) => e.customer === f.customer && e.kind === kind && got.includes(e.name) && (e.name === name || resolve(name, [e])));
      if (!hit) out.push({ key: k, value: name });
    }
  }
  return out;
}
