// 계산이 맞는지 직접 확인한다. 통과만 보지 않고, 떨어져야 할 경우와 일부러 깨뜨린 경우도 함께 넣는다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { addDays, parseTsv } from '../src/lib/io';
import { runChecks, retryPrompt } from '../src/lib/harness';
import { DATA_V, DEFAULT_CHANNELS, DEFAULT_DEPTS, DEFAULT_KINDS, DEFAULT_KPI, DEFAULT_METHODS, LEDGER_STATUS, STATUSES, TYPES, blankTicket, byUrgency, delayOf, isCounted, isYmd, joinEquip, ledgerVals, missing, move, networkDays, nextNo, nextOf, slaOf, splitEquip, stageOf, startOf, summarize, urgency, weekStart, withStart, type Data, type Equip, type Settings, type Ticket } from '../src/domain/as';
import { HEAD_SCAN, LEDGER_EXTRA, LEDGER_HEADERS, LEDGER_HEADERS_V3, NO_HEADER, REQUIRED_HEADS, REQUIRED_MARK, NEW, applyLedger, dateIn, ledgerHead, ledgerRow, ledgerRows, normDate, normName, parseLedger, parseLedgerTable, resolve, similarity, staleRows, STALE_WHY, statusFrom, suggest, toTsv, unknownKey } from '../src/domain/ledger';
import { XlsxError, isDateFormat, openXlsx, serialToYmd, unesc } from '../src/domain/xlsx';
import { QUOTA_CHARS, fmtBytes, fmtSize, roomFor, sizeOf } from '../src/domain/storage';
import { HEADERS as FIX_HEADERS, buildXlsx, ledgerRows as fixtureRows, ledgerWorkbook, toSerial, zip, type Cell } from './xlsx-fixture.mjs';
import { EXTRACT_KEYS, UNSURE, extractChecks, extractOrig, extractPrompt, fillFromExtract, looksLikePrompt, parseExtract, unmatchedOf } from '../src/domain/intake';
import { allowedNumbers, polishChecks, polishPrompt, strayNumbers, weekOf, weeklyText } from '../src/domain/report';
import { kpiMet, kpiOf, kpiTarget, kpiValue, quarterOf, quarterRange, quartersIn } from '../src/domain/kpi';
import { fixDraft, looksLikeData, mapPriority, migrate } from '../src/domain/migrate';
import { COMMA_WHY, addVersion, equipsFor, fixStray, rename, strays, usedBy } from '../src/domain/master';
import { BULK_ORDER, applyBulk, normHead, planBulk } from '../src/domain/bulk';
import { KEEP_YEARS, archiveHead, archiveName, archiveRows, archiveXlsx, closedOf, lastOldYear, markArchived, oldYears, prune } from '../src/domain/archive';
import { colName, isPlainNumber, makeXlsx, makeXlsxBook, sheetName, xmlText, ymdToSerial } from '../src/domain/xlsxWrite';
import { readZip } from '../src/domain/zip';
import { autoFill, equipsIn } from '../src/domain/autofill';
import { defaultSettings, emptyData, sampleData, shiftDays } from '../src/data/sample';
import { DEAL_KEYS, dealOf, emailOf, phoneOf, withDeal } from '../src/domain/contact';
import { DEFAULT_FAMILIES, addItem, assignCodes, changeVersion, equipNameOf, itemInchLabel, sameItem, guessFamily, itemStats, mergeClash, mergeCustomers, mergeImpact, nextCode, normCustomer, parseFamilies, removeItem, resolveReview, similarCustomers, splitName, updateItem, upgradeSw, withCodes } from '../src/domain/items';
import { snap, SNAP_ON } from './snap/snap';
import { atSite, cardOf, judgedBy, recentTickets, removeContract, renewalDraft, sortCustomers, splitContracts, contractDetails, linkedFrom, prevChoices, AUTO_NO, CONTRACT_EXTRA, draftOf, addContract, addMonths, autoWarranties, blankContract, contractsOf, coverOf, custState, plannedOf, plannedScope, daysBetween, historyOf, overlapping, setSites, updateContract } from '../src/domain/contract';
import { chosung, matchText } from '../src/domain/search';
import { custStock, custSummary, equipQty, familyTotals, fixedInch, hwStock, inchIn, inchNum, itemByCustomer, itemStock, logQty, placesOf, qtyText, samePlace, savePlaces, sortItems, stockSheet, stockTable } from '../src/domain/stock';
import { clearTempMemo, dropTemp, equipTickets, keepWhy, staleMemo, tempsOf } from '../src/domain/temp';
import { NEW_PICK, addsOf, BULK_HEADS, BULK_LABEL, BULK_ORDER4, apply4, applyAll, dropHint, kindOfSheet, plan4, planAll, templateRows, type BulkKind, type BulkSheet } from '../src/domain/bulk4';
import { JUDGE_COLS, byVerdict, contractWatch, expiringCustomers, expiryMessage, ledgerHeadJ, ledgerRowsJ, paidThisYear, weeklyJudgeText } from '../src/domain/notify';
import { autoNames, confirmSw, linkOldNames, swGroups } from '../src/domain/swver';
import { changeVerdict, confirmVerdict, judgedOnTemp, equipsOfTicket, fillJudges, judge, judgeTicket, snapshotOf } from '../src/domain/judge';

let n = 0;
const ok = (name: string, fn: () => void) => { fn(); n++; console.log('  통과', name); };
const okA = async (name: string, fn: () => Promise<void>) => { await fn(); n++; console.log('  통과', name); };
const S = (p: Partial<Settings> = {}): Settings => ({ ...defaultSettings(), ...p });
const T = (p: Partial<Ticket>): Ticket => ({ ...blankTicket('2026-12-07'), id: 'x', no: 'AS-2612-001', customer: '한빛정밀', requester: '담당자', content: '화면이 멈춥니다', type: '오류', priority: '일반', sla: 3, receiver: '김지훈', transferer: '김지훈', kind: '좌석예약시스템', hw: '좌석 예약 키오스크 K-200', ...p });   // 6차: 게이트 칸(구분 · H/W)은 기본으로 채운다
const BASE = '2026-12-09';   // 수요일
/** 5판이 기준 정보에 더한 것(고객사 코드 · 설치장비의 품목 연결 · 품목 목록)을 떼고 본다 — 4차까지의 시험이 견주던 모양 */
const strip5 = (mm: Record<string, unknown>) => {
  const { items: _i, families: _f, seq: _s, mapReview: _r, contracts: _k, contractTypes: _t, custReqs: _q, ...rest } = mm as Record<string, unknown[]>;   // 6판의 계약 · 계약 유형도 뗀다
  return { ...rest, customers: (rest.customers as Record<string, unknown>[]).map(({ code: _c, ...c }) => c), equips: (rest.equips as Record<string, unknown>[]).map(({ item: _a, qty: _b, active: _d, version: _e, ...e }) => e) };
};
/** 6판이 설정에 더한 만료 임박 기준일을 떼고 본다 */
const strip6 = <T extends object>(st: T) => { const { expireSoon: _e, ...r } = st as T & { expireSoon?: number }; return r; };
/** 7판이 요청에 더한 판정(judge)을 떼고 본다 — 옮기기는 판정만 채우고 다른 값은 그대로 둔다 */
const strip7 = <T extends object>(ts: T[]) => ts.map((t) => { const { judge: _j, ...r } = t as T & { judge?: unknown }; return r; });
let seq = 0;
const uid = () => 'u' + ++seq;

// ── ① 대장에 나가는 값 ──────────────────────────────────────────

ok('대장 소요일 — 엑셀 NETWORKDAYS 와 같다(주말 제외, 시작일 · 완료일 포함)', () => {
  assert.equal(networkDays('2026-11-04', '2026-11-10'), 5);          // 수 → 다음 화: 수 목 금 월 화
  assert.equal(networkDays('2026-12-07', '2026-12-07'), 1);          // 당일 처리 = 1
  assert.equal(networkDays('2026-12-04', '2026-12-07'), 2);          // 금 → 월
  assert.equal(networkDays('2026-12-05', '2026-12-06'), 0);          // 토 → 일
  assert.equal(networkDays('2026-12-10', '2026-12-07'), null);       // 완료일이 앞서면 세지 않는다
  assert.equal(networkDays('', '2026-12-07'), null);
  assert.equal(networkDays('2026-12-24', '2026-12-28'), 3);          // 쉬는 날을 넘기지 않으면 주말만 뺀다
  assert.equal(networkDays('2026-12-24', '2026-12-28', ['2026-12-25']), 2);
  const t = T({ status: 'done', startDate: '2026-12-24', doneDate: '2026-12-28', checker: '김지훈' });
  assert.equal(ledgerVals(t, S()).days, 3);                            // 기본은 주말만
  assert.equal(ledgerVals(t, S({ ledgerHolidays: true })).days, 2);    // 설정을 켜면 쉬는 날도
});

ok('대장 지연여부 — 실제 소요일 7 · 8 · 14 · 15 의 경계와 ‘미처리’', () => {
  assert.deepEqual([7, 8, 14, 15].map((d) => delayOf(d, true)), ['지연없음', '일부지연', '일부지연', '완전지연']);
  assert.equal(delayOf(1, true), '지연없음');
  assert.equal(delayOf(null, false), '미처리');
  assert.equal(delayOf(3, false), '미처리');
  assert.equal(delayOf(null, true), '');                              // 처리시작일이 없어 셀 수 없음
  const done = (d: string) => ledgerVals(T({ date: '2026-11-02', status: 'done', startDate: '2026-11-02', doneDate: d, checker: '김지훈' }), S());
  assert.deepEqual([done('2026-11-10').days, done('2026-11-10').delay], [7, '지연없음']);
  assert.deepEqual([done('2026-11-11').days, done('2026-11-11').delay], [8, '일부지연']);
  assert.deepEqual([done('2026-11-19').days, done('2026-11-19').delay], [14, '일부지연']);
  assert.deepEqual([done('2026-11-20').days, done('2026-11-20').delay], [15, '완전지연']);
  assert.deepEqual([ledgerVals(T({ status: 'working', startDate: '2026-12-07' }), S()).days, ledgerVals(T({ status: 'working', startDate: '2026-12-07' }), S()).delay], [null, '미처리']);
  // 대장 값은 기준일 · 고객 대기와 상관없다
  const waited = T({ status: 'done', startDate: '2026-12-07', doneDate: '2026-12-11', waits: [{ from: '2026-12-08', to: '2026-12-10', note: '' }] });
  assert.equal(ledgerVals(waited, S()).days, 5);
  assert.equal(slaOf(waited, S(), BASE).net, 2);                       // 앱 안의 목표 기한만 대기를 뺀다
});

ok('고객확인 · 적합성 — 자동 판정', () => {
  const v = (p: Partial<Ticket>) => { const x = ledgerVals(T(p), S()); return [x.ok, x.fit]; };
  assert.deepEqual(v({ status: 'done', startDate: '2026-12-07', doneDate: '2026-12-08', checker: '박준호' }), ['확인', '적합']);
  assert.deepEqual(v({ status: 'done', startDate: '2026-12-07', doneDate: '2026-12-08', checker: ' ' }), ['미확인', '부적합']);   // 확인자 없음
  assert.deepEqual(v({ status: 'working', startDate: '2026-12-07', checker: '박준호' }), ['미확인', '부적합']);                   // 완료일 없음
  assert.deepEqual(v({ status: 'held', holdPrev: 'working', checker: '박준호' }), ['미확인', '부적합']);                         // 보류
  // 보류인데 완료일 · 확인자가 적혀 있는(대장에서 온) 줄 — 확인이지만 부적합
  assert.deepEqual(v({ status: 'held', holdPrev: 'working', startDate: '2026-12-07', doneDate: '2026-12-08', checker: '박준호' }), ['확인', '부적합']);
  // 1차에서 손으로 선택한 값이 남아 있어도 쓰지 않는다(가져온 대장 값이 아니면)
  assert.deepEqual(v({ status: 'done', startDate: '2026-12-07', doneDate: '2026-12-08', customerOk: '확인', fit: '적합' }), ['미확인', '부적합']);
});

ok('기존 대장에서 가져온 끝난 건 — 대장에 적혀 있던 네 값을 그대로 둔다', () => {
  const t = T({ status: 'done', startDate: '', doneDate: '2026-12-08', ledgerFixed: true, daysFixed: 9, delayFixed: '일부지연', customerOk: '확인', fit: '적합' });
  assert.deepEqual(ledgerVals(t, S()), { days: 9, delay: '일부지연', ok: '확인', fit: '적합', fixed: true });
  // 대장 값을 놓으면 다시 계산한다 — 처리시작일이 없으므로 접수일(12-07)부터 센다: 월 · 화 = 2일
  assert.deepEqual(ledgerVals({ ...t, ledgerFixed: false }, S()), { days: 2, delay: '지연없음', ok: '미확인', fit: '부적합', fixed: false });
  // 적혀 있지 않은 값만 계산으로 채운다(소요일 20 → 완전지연, 확인 → 적합)
  assert.deepEqual(ledgerVals({ ...t, daysFixed: 20, delayFixed: '', fit: '' }, S()), { days: 20, delay: '완전지연', ok: '확인', fit: '적합', fixed: true });
  const re = move({ ...t, dept: '기술지원팀', assignee: '이수진', startDate: '2026-12-07' }, 'working', '2026-12-09');
  assert.ok(re.ok && re.t.ledgerFixed === false);                     // 다시 열면 옛 값은 더 쓰지 않는다
});

// ── ② 목표 기한(앱 안에서만) ─────────────────────────────────────

ok('목표 기한 — 영업일은 주말을 세지 않고, 달력일은 센다', () => {
  const t = T({ date: '2026-12-04', status: 'done', doneDate: '2026-12-07' });   // 금 → 월
  assert.equal(slaOf(t, S(), BASE).net, 1);
  assert.equal(slaOf(t, S({ bizDays: false }), BASE).net, 3);
  assert.equal(slaOf(T({ date: '2026-12-07', status: 'done', doneDate: '2026-12-07' }), S(), BASE).net, 0);   // 당일 처리
});

ok('목표 기한 — 쉬는 날은 세지 않는다(설정에서 빼면 센다)', () => {
  const t = T({ date: '2026-12-24', status: 'done', doneDate: '2026-12-28' });
  assert.equal(slaOf(t, S(), '2026-12-31').net, 1);
  assert.equal(slaOf(t, S({ holidays: [] }), '2026-12-31').net, 2);
});

ok('목표 기한 — 고객 대기 구간은 뺀다(대기가 없으면 그만큼 늘어난다)', () => {
  const waits = [{ from: '2026-12-08', to: '2026-12-10', note: '' }];
  const t = T({ status: 'done', doneDate: '2026-12-11', waits });
  const r = slaOf(t, S(), BASE);
  assert.deepEqual([r.elapsed, r.waited, r.net, r.over], [4, 2, 2, 0]);
  const broken = slaOf({ ...t, waits: [] }, S(), BASE);        // 일부러 대기를 지우면 기한을 넘긴다
  assert.deepEqual([broken.net, broken.over], [4, 1]);
});

ok('목표 기한 — 당일에 걸고 푼 대기는 빼지 않고, 겹친 대기는 한 번만 뺀다', () => {
  assert.equal(slaOf(T({ status: 'done', doneDate: '2026-12-11', waits: [{ from: '2026-12-09', to: '2026-12-09', note: '' }] }), S(), BASE).waited, 0);
  const two = [{ from: '2026-12-08', to: '2026-12-10', note: '' }, { from: '2026-12-09', to: '2026-12-10', note: '' }];
  assert.equal(slaOf(T({ status: 'done', doneDate: '2026-12-11', waits: two }), S(), BASE).waited, 2);
});

ok('목표 기한 — 고객 대기 · 보류면 날이 지나도 소요일이 늘지 않는다(보류도 멈추는 것은 4차부터)', () => {
  const t = T({ status: 'waiting', prev: 'working', waits: [{ from: '2026-12-08', to: '', note: '' }] });
  const a = slaOf(t, S(), '2026-12-09'), b = slaOf(t, S(), '2026-12-18');
  assert.deepEqual([a.net, b.net, b.paused, b.due], [1, 1, true, null]);
  assert.equal(urgency(t, S(), '2026-12-18'), 'paused');
  const running = slaOf({ ...t, status: 'working', waits: [] }, S(), '2026-12-18');   // 대기가 아니면 넘긴다
  assert.ok(running.over > 0 && running.net === 9);
  const held = T({ status: 'held', holdPrev: 'working', holds: [{ from: '2026-12-08', to: '', note: '' }] });
  const h = slaOf(held, S(), '2026-12-18');
  assert.deepEqual([h.net, h.paused, h.over, h.due], [1, true, 0, null]);   // 4차: 보류도 기한을 멈춘다(3차까지는 9일 · 6일 넘김이었다)
  assert.equal(urgency(held, S(), '2026-12-18'), 'paused');
});

ok('기한일 · 먼저 볼 순서', () => {
  assert.equal(slaOf(T({ date: '2026-12-09' }), S(), BASE).due, '2026-12-14');
  assert.equal(slaOf(T({ date: '2026-12-09', sla: 0 }), S(), BASE).due, '2026-12-09');
  assert.equal(slaOf(T({ date: '2026-12-09', waits: [{ from: '2026-12-09', to: '2026-12-11', note: '' }] }), S(), '2026-12-11').due, '2026-12-16');
  assert.equal(slaOf(T({ date: '2026-12-23' }), S(), '2026-12-23').due, '2026-12-29');   // 성탄절 · 주말을 건너뛴다
  const list = [T({ id: 'ok', date: '2026-12-09' }), T({ id: 'late', date: '2026-12-01' }), T({ id: 'soon', date: '2026-12-07' }), T({ id: 'p', date: '2026-12-01', status: 'waiting', waits: [{ from: '2026-12-01', to: '', note: '' }] })];
  assert.deepEqual(byUrgency(list, S(), BASE).map((t) => t.id), ['late', 'soon', 'ok', 'p']);
  assert.equal(slaOf(T({ date: '엉터리' }), S(), BASE).net, 0);
});

// ── 필수 항목 · 상태 흐름 ────────────────────────────────────────

ok('필수 항목 — 단계마다 미입력 항목을 잡는다', () => {
  assert.deepEqual(missing(T({})), []);
  assert.deepEqual(missing(T({ requester: ' ', transferer: '' })), ['요청자', '이관자']);
  assert.deepEqual(missing(T({ kind: '' }), 'assigned'), ['구분', '처리담당부서', '담당자']);   // 6차: 배정 때 구분 필수
  assert.deepEqual(missing(T({ hw: '', dept: '기술지원팀', assignee: '이수진', startDate: '2026-12-08' }), 'done'), ['처리완료일', '처리방법', '처리결과', '처리 공수', 'H/W', '재발방지', '확인자']);   // 6차: 완료 게이트
  assert.deepEqual(missing(T({ type: '문의', kind: 'x', hw: '해당 없음', dept: 'd', assignee: 'a', startDate: '2026-12-08', doneDate: '2026-12-08', method: '유선', result: 'r', hours: 1, checker: 'c' }), 'done'), []);   // 오류가 아니면 재발방지는 선택, H/W 는 ‘해당 없음’으로 통과
  assert.deepEqual(missing(T({ ledgerFixed: true, dept: 'd', assignee: 'a' }), 'assigned'), []);   // 기존 대장에서 가져온 건은 게이트를 보지 않는다
  assert.deepEqual(missing(T({ date: '2026-02-30' })), ['접수일']);
  assert.ok(!isYmd('2026-13-01') && isYmd('2026-12-31'));
  // 보류 · 고객 대기는 걸기 전 단계의 칸을 본다
  assert.deepEqual(missing(T({ status: 'held', holdPrev: 'assigned', kind: '' })), ['구분', '처리담당부서', '담당자']);
  assert.deepEqual(missing(T({ status: 'held', holdPrev: 'waiting', prev: 'working', kind: '좌석예약시스템', dept: '기술지원팀', assignee: '이수진' })), ['처리시작일']);
  assert.equal(stageOf({ status: 'held', holdPrev: 'waiting', prev: 'assigned' }), 'assigned');
  assert.deepEqual(TYPES, ['문의', '요청', '오류', '개선']);
});

ok('상태 흐름 — 순서를 건너뛰거나 미입력 항목이 있으면 옮기지 않는다', () => {
  const t = T({});
  assert.deepEqual(nextOf(t), ['assigned', 'waiting', 'held']);
  const skip = move(t, 'working', BASE);
  assert.ok(!skip.ok && skip.why.includes('바로 변경할 수 없습니다'));
  const noDept = move(t, 'assigned', BASE);
  assert.ok(!noDept.ok && noDept.missing.includes('처리담당부서'));
  const before = move(T({ dept: '기술지원팀', assignee: '이수진' }), 'assigned', '2026-12-01');
  assert.ok(!before.ok && before.why.includes('접수일보다'));
  let cur = T({ dept: '기술지원팀', assignee: '이수진' });
  for (const to of ['assigned', 'working'] as const) { const r = move(cur, to, '2026-12-08'); assert.ok(r.ok); if (r.ok) cur = r.t; }
  assert.equal(cur.startDate, '2026-12-08');
  const noResult = move(cur, 'done', BASE);
  assert.ok(!noResult.ok && noResult.missing.join() === '처리방법,처리결과,처리 공수,재발방지,확인자');   // 6차: 오류 유형은 재발방지 · 확인자도
  assert.equal(cur.status, 'working');
  const w = move(cur, 'waiting', '2026-12-08', '회신 대기');
  assert.ok(w.ok && w.t.status === 'waiting' && w.t.prev === 'working' && w.t.waits[0].to === '');
  if (!w.ok) return;
  assert.deepEqual(nextOf(w.t), ['working', 'held']);
  assert.ok(!move(w.t, 'done', BASE).ok);                       // 대기 중에는 바로 끝낼 수 없다
  const back = move(w.t, 'working', '2026-12-10');
  assert.ok(back.ok && back.t.waits[0].to === '2026-12-10');
  if (!back.ok) return;
  const fin = move({ ...back.t, method: '원격', result: '고침', hours: 1, prevent: '점검 항목 추가', checker: '박준호' }, 'done', '2026-12-11');
  assert.ok(fin.ok && fin.t.doneDate === '2026-12-11' && slaOf(fin.t, S(), BASE).net === 2);
  if (!fin.ok) return;
  assert.equal(fin.t.logs.length, 5);
  assert.deepEqual(nextOf(fin.t), ['working']);                 // 끝난 건은 보류로 둘 수 없다
  assert.ok(!move(fin.t, 'held', '2026-12-14').ok);
  const re = move(fin.t, 'working', '2026-12-14');
  assert.ok(re.ok && re.t.doneDate === '' && re.t.status === 'working');
});

ok('보류 — 어느 단계에서든 걸고, 풀면 걸기 전 단계로 돌아간다', () => {
  for (const from of ['received', 'assigned', 'working'] as const) {
    const h = move(T({ status: from, dept: '기술지원팀', assignee: '이수진', startDate: '2026-12-08' }), 'held', '2026-12-08', '부품 견적 승인 대기');
    assert.ok(h.ok && h.t.status === 'held' && h.t.holdPrev === from && h.t.holds[0].note === '부품 견적 승인 대기' && h.t.holds[0].to === '');
    if (!h.ok) return;
    assert.deepEqual(nextOf(h.t), [from]);                      // 보류 중에는 푸는 것만 된다
    assert.ok(!move(h.t, 'done', BASE).ok && !move(h.t, 'waiting', BASE).ok);
    assert.ok(h.t.logs.at(-1)!.text.includes('→ 보류') && h.t.logs.at(-1)!.text.includes('부품 견적'));
    const early = move(h.t, from, '2026-12-07');
    assert.ok(!early.ok && early.why.includes('보류를 건 날보다'));
    const r = move(h.t, from, '2026-12-10');
    assert.ok(r.ok && r.t.status === from && r.t.holds[0].to === '2026-12-10' && r.t.logs.at(-1)!.text.includes('보류 →'));
  }
  // 고객 대기 중에 보류를 걸면 대기 구간은 열린 채로 남고(기한은 계속 멈춤), 풀면 고객 대기로 돌아간다
  const w = move(T({ status: 'working', dept: '기술지원팀', assignee: '이수진', startDate: '2026-12-08' }), 'waiting', '2026-12-08');
  assert.ok(w.ok);
  if (!w.ok) return;
  const h = move(w.t, 'held', '2026-12-09');
  assert.ok(h.ok && h.t.holdPrev === 'waiting' && h.t.waits[0].to === '' && slaOf(h.t, S(), '2026-12-18').paused);
  if (!h.ok) return;
  const r = move(h.t, 'waiting', '2026-12-11');
  assert.ok(r.ok && r.t.status === 'waiting' && r.t.prev === 'working');
  if (!r.ok) return;
  const b = move(r.t, 'working', '2026-12-14');
  assert.ok(b.ok && b.t.waits[0].to === '2026-12-14' && b.t.holds[0].to === '2026-12-11');
  assert.equal(STATUSES.length, 6);
});

ok('접수번호 — 달마다 001 부터', () => {
  const list = [T({ no: 'AS-2612-001' }), T({ no: 'AS-2612-007' }), T({ no: 'AS-2611-020' })];
  assert.equal(nextNo(list, '2026-12-09'), 'AS-2612-008');
  assert.equal(nextNo(list, '2027-01-04'), 'AS-2701-001');
  assert.equal(weekStart('2026-12-13'), '2026-12-07');
  assert.equal(weekStart('2026-12-07'), '2026-12-07');
});

ok('예시 데이터 — 흐름 규칙을 어기지 않고, 현황 수치가 손으로 센 값과 같다', () => {
  const d = sampleData(BASE);
  assert.equal(d.v, DATA_V);
  assert.equal(d.tickets.length, 23);
  assert.ok(d.tickets.every((t) => !t.doneDate || t.doneDate <= BASE), '기준일 뒤에 끝난 건이 없어야 한다');
  assert.ok(d.tickets.every((t) => resolve(t.customer, d.master.customers) === t.customer));
  assert.equal(new Set(d.tickets.map((t) => t.no)).size, 23);
  // 선택 항목은 모두 기준 정보(대장의 값) 안에 있다
  assert.ok(d.tickets.every((t) => d.master.kinds.includes(t.kind) && d.master.channels.includes(t.channel) && (!t.type || TYPES.includes(t.type))));
  assert.ok(d.tickets.every((t) => ['긴급', '일반'].includes(t.priority) && (!t.dept || DEFAULT_DEPTS.includes(t.dept)) && t.coDepts.every((c) => DEFAULT_DEPTS.includes(c))));
  assert.deepEqual([d.master.kinds, d.master.channels, d.master.depts.map((x) => x.name)], [DEFAULT_KINDS, DEFAULT_CHANNELS, DEFAULT_DEPTS]);
  assert.deepEqual(d.settings.priorities.map((p) => p.name), ['긴급', '일반']);
  const s = summarize(d, BASE);
  // 진행 7(넘김 2 · 임박 2 · 고객 대기 1 · 보류 1 · 여유 1), 미입력 항목 2, 확인자 없는 완료 2. 4차부터 보류 건은 기한이 멈춰 ‘임박’에서 빠진다(3차까지는 임박 3)
  assert.deepEqual([s.open.length, s.late.length, s.soon.length, s.paused.length, s.held.length, s.incomplete.length, s.unchecked.length], [7, 2, 2, 1, 1, 2, 0]);   // 6차: 확인자 없이는 완료되지 않아 ‘확인자 없는 완료’ 예시는 0
  assert.ok(s.held.every((t) => urgency(t, d.settings, BASE) === 'paused') && s.paused.every((t) => t.status === 'waiting'));
  assert.equal(strays(d).length, 0);
  assert.equal(shiftDays('2026-12-09', -3, d.settings), '2026-12-04');
  assert.equal(shiftDays('2026-12-24', 1, d.settings), '2026-12-28');
  const e = emptyData();
  assert.deepEqual([e.tickets.length, e.master.kinds, e.master.depts.length, e.v], [0, DEFAULT_KINDS, 7, DATA_V]);
});

// ── 대장 내보내기 · 가져오기 ─────────────────────────────────────

ok('대장 — 26개 항목, 대장 순서, 대장의 값 모양', () => {
  assert.equal(LEDGER_HEADERS.length, 26);
  assert.deepEqual([LEDGER_HEADERS[0], LEDGER_HEADERS[2], LEDGER_HEADERS[19], LEDGER_HEADERS[25]], ['접수일*', '요청자*', 'SLA(일)', '적합성']);
  const d = sampleData(BASE);
  const rows = ledgerRows(d, BASE);
  assert.ok(rows.every((r) => r.length === 26));
  // 상태는 대장의 네 가지 값으로만 나간다: 접수 2(접수 · 담당 배정) · 진행중 4(처리 중 3 · 고객 대기 1) · 보류 1 · 처리완료 16
  const st = (x: string) => rows.filter((r) => r[15] === x).length;
  assert.deepEqual([st('접수'), st('진행중'), st('보류'), st('처리완료')], [2, 4, 1, 16]);
  assert.deepEqual(LEDGER_STATUS, { received: '접수', assigned: '접수', working: '진행중', waiting: '진행중', held: '보류', done: '처리완료' });
  // SLA(일)은 숫자(실제 소요일)만, 끝나지 않은 건은 미입력 항목
  assert.ok(rows.every((r) => (r[15] === '처리완료' ? /^\d+$/.test(r[19]) : r[19] === '')));
  assert.ok(rows.every((r) => ['지연없음', '일부지연', '완전지연', '미처리'].includes(r[20])));
  assert.ok(rows.every((r) => (r[15] === '처리완료') === (r[20] !== '미처리')));
  assert.ok(rows.every((r) => ['확인', '미확인'].includes(r[23]) && ['적합', '부적합'].includes(r[25])));
  // 부품을 기다린 한 건: 처리시작 뒤 영업일 10일 → 일부지연
  const slow = rows.find((r) => r[3] === '방문증이 한 줄씩 밀려서 인쇄됩니다.')!;
  assert.deepEqual([slow[19], slow[20], slow[23], slow[25]], ['10', '일부지연', '확인', '적합']);
  const first = rows.find((r) => r[3].startsWith('로비 좌석 예약 키오스크'))!;
  assert.deepEqual([first[16], first[17], first[19], first[20]], ['2026-10-30', '2026-11-02', '2', '지연없음']);   // 금 → 월 = 2
  const noCheck = rows.find((r) => r[3] === '키오스크에서 방문증이 흐리게 나옵니다.')!;
  assert.deepEqual([noCheck[15], noCheck[22], noCheck[23], noCheck[25]], ['처리완료', '박준호', '확인', '적합']);   // 6차: 확인자 게이트로 이 예시도 확인자가 있다
  assert.equal(ledgerRows(d, BASE, '2026-12-01', '2026-12-09').length, d.tickets.filter((t) => t.date >= '2026-12-01').length);
});

ok('대장 — 추가 항목을 뒤에 붙이면 32개 항목(접수번호가 그 첫 칸), 끄면 26개 항목', () => {
  const d = sampleData(BASE);
  assert.deepEqual(ledgerHead(d.settings), d.settings.headers);
  assert.deepEqual(ledgerHead({ ...d.settings, ledgerExtra: true }), [...d.settings.headers, ...LEDGER_EXTRA]);
  assert.deepEqual(LEDGER_EXTRA, ['접수번호', '담당자', '협업 부서', '처리 공수(시간)', '고객사 귀책', '기한 멈춤(일)']);
  assert.ok(!d.settings.headers.some((h) => h.includes('접수번호')), '접수번호는 AS대장 26개 항목에 넣지 않는다');
  const rows = ledgerRows(d, BASE, '', '', true);
  assert.ok(rows.every((r) => r.length === 32));
  assert.deepEqual(rows.map((r) => r[26]), d.tickets.map((t) => t.no));
  assert.deepEqual(rows.map((r) => r.slice(0, 26)), ledgerRows(d, BASE));        // 앞의 26개 항목은 그대로
  const portal = rows.find((r) => r[3].startsWith('새 학기 조직 개편'))!;
  assert.deepEqual(portal.slice(27), ['최민석', '', '2', '부서 이름 목록 회신이 3일 늦음', '3']);
  const kiosk = rows.find((r) => r[3].startsWith('방문자 등록 키오스크 화면이'))!;
  assert.deepEqual(kiosk.slice(27), ['이수진', 'SO개발팀', '6', '', '0']);
  const t = d.tickets.find((x) => x.fault)!;
  assert.equal(ledgerRow({ ...t, faultNote: ' ' }, d.settings, BASE, true)[30], '해당');
});

ok('대장 — 내보낸 글을 다시 읽어 내보내면 같은 줄이 나온다(26개 항목은 모든 건, 32개 항목은 끝난 건)', () => {
  const d = sampleData(BASE);
  const empty = { ...d, tickets: [] };
  const rows = ledgerRows(d, BASE);
  const text = toTsv([d.settings.headers, ...rows]);
  assert.deepEqual(parseTsv(text).length, rows.length + 1);
  const p = parseLedger(text, empty);
  assert.ok(p.headerFound);
  assert.deepEqual([p.rows.length, p.skipped.length, p.unknown.length], [rows.length, 0, 0]);
  const back = applyLedger(empty, p, {}, uid);
  assert.deepEqual(ledgerRows(back, BASE), rows);
  // 대장의 상태는 네 가지뿐이라 앱의 상태는 그만큼만 되살아난다
  assert.deepEqual(STATUSES.map((s) => back.tickets.filter((t) => t.status === s).length), [2, 0, 4, 0, 1, 16]);
  assert.ok(back.tickets.filter((t) => t.status === 'done').every((t) => t.ledgerFixed));
  // 같은 글을 한 번 더 넣으면 모두 ‘이미 있음’으로 건너뛴다
  const again = parseLedger(text, back);
  assert.deepEqual([again.rows.length, again.skipped.length], [0, rows.length]);
  // 32개 항목: 접수번호 · 담당자 · 협업 부서 · 공수 · 귀책이 되살아난다
  const doneOnly = { ...d, tickets: d.tickets.filter((t) => t.status === 'done'), settings: { ...d.settings, ledgerExtra: true } };
  const wide = ledgerRows(doneOnly, BASE, '', '', true);
  const p2 = parseLedger(toTsv([ledgerHead(doneOnly.settings), ...wide]), { ...doneOnly, tickets: [] });
  const back2 = applyLedger({ ...doneOnly, tickets: [] }, p2, {}, uid);
  assert.deepEqual(ledgerRows(back2, BASE, '', '', true).map((r) => r.slice(0, 31)), wide.map((r) => r.slice(0, 31)));
  const k = back2.tickets.find((t) => t.content.startsWith('방문자 등록 키오스크 화면이'))!;
  assert.deepEqual([k.assignee, k.coDepts, k.hours, k.fault], ['이수진', ['SO개발팀'], 6, false]);
  const f = back2.tickets.find((t) => t.content.startsWith('새 학기 조직 개편'))!;
  assert.deepEqual([f.fault, f.faultNote, f.hours], [true, '부서 이름 목록 회신이 3일 늦음', 2]);
  // 제목 행 없이 32개 항목을 붙여도 자리로 읽는다(27번째 칸이 접수번호 모양이면 4차 모양)
  const bare = parseLedger(toTsv(wide.slice(0, 1)), { ...doneOnly, tickets: [] });
  assert.deepEqual([bare.headerFound, bare.rows[0].assignee, bare.rows[0].no], [false, '이수진', wide[0][26]]);
  // 3차까지의 31개 항목(접수번호 없이 담당자부터)을 제목 행 없이 붙여도 그대로 읽는다
  const wk = wide.find((r) => r[3].startsWith('방문자 등록 키오스크 화면이'))!;
  const bare3 = parseLedger(toTsv([[...wk.slice(0, 26), ...wk.slice(27)]]), { ...doneOnly, tickets: [] });
  assert.deepEqual([bare3.headerFound, bare3.rows[0].assignee, bare3.rows[0].coDepts, bare3.rows[0].hours, bare3.rows[0].no], [false, '이수진', ['SO개발팀'], 6, '']);
});

ok('날짜 읽기 — 여러 모양, 없는 날짜는 버린다', () => {
  assert.equal(normDate('2026.12.1'), '2026-12-01');
  assert.equal(normDate('2026/12/01'), '2026-12-01');
  assert.equal(normDate('2026년 12월 1일'), '2026-12-01');
  assert.equal(normDate('12/1/2026'), '2026-12-01');
  assert.equal(normDate('26.12.01'), '2026-12-01');
  assert.equal(normDate('2026-02-30'), '');
  assert.equal(normDate('12월 초'), '');
});

ok('이름 맞추기 — 띄어쓰기 · (주) 차이는 같은 이름, 닮은 이름은 권하고, 다른 이름은 권하지 않는다', () => {
  const m = sampleData(BASE).master;
  assert.equal(normName('(주) 한빛정밀'), normName('한빛정밀'));
  assert.equal(resolve('주식회사 한빛정밀', m.customers), '한빛정밀');
  assert.equal(resolve('대성로지스 물류센터', m.customers), '대성로지스');
  assert.equal(resolve('한빛정밀소', m.customers), null);
  assert.equal(suggest('한빛정밀소', m.customers.map((c) => c.name)), '한빛정밀');
  assert.equal(suggest('기술지원부', m.depts.map((c) => c.name)), '기술지원팀');
  assert.equal(resolve('UI·UX 디자인팀', m.depts), 'UI/UX디자인팀');
  assert.equal(suggest('한마음 상사', m.customers.map((c) => c.name)), null);
  assert.ok(similarity('미래내과의원', '그랜드오션호텔') < 0.5);
});

ok('대장 읽기 — 상태 네 가지와 옛 이름을 앱의 상태로', () => {
  assert.deepEqual(['접수', '진행중', '처리완료', '보류'].map(statusFrom), ['received', 'working', 'done', 'held']);
  assert.deepEqual(['담당 배정', '처리 중', '고객 대기', '완료', '진행 중'].map(statusFrom), ['assigned', 'working', 'waiting', 'done', 'working']);
  assert.deepEqual([statusFrom(''), statusFrom('검토')], [null, null]);
});

ok('대장 읽기 — 건너뛴 줄의 이유, 기준에 없는 이름, 맞추기, 대장 값 지키기', () => {
  const d = sampleData(BASE);
  const H = LEDGER_HEADERS.join('\t');
  const row = (o: Record<string, string>) => LEDGER_HEADERS.map((h) => o[h] ?? o[h.replace('*', '')] ?? '').join('\t');
  const text = [
    H,
    row({ 접수일: '2026.11.02', 고객사: '한빛정밀소', '요청자*': '담당자', 요청내용: '키오스크 소리가 나지 않음', 'H/W': '좌석예약키오스크 K200', 처리담당부서: '기술지원부', 상태: '처리완료', 처리완료일: '2026-11-03', 'SLA(일)': '2', 지연여부: '지연없음', 확인자: '담당자', 고객확인: '확인', 적합성: '적합' }),
    row({ 접수일: '2026-11-03', 고객사: '한마음 상사', '요청자*': '담당자', 요청내용: '프로그램 설치 문의', 'S/W': '재고 프로그램', 상태: '보류' }),
    row({ 접수일: '11월 초', 고객사: '미래내과의원', 요청내용: '날짜가 엉터리' }),
    row({ 접수일: '2026-11-04', 요청내용: '고객사가 없음' }),
    row({ 접수일: '2026-11-05', 고객사: '미래내과의원', '요청자*': '담당자', 요청내용: '끝났는데 완료일이 없음', 상태: '처리완료' }),
    row({ 접수일: '2026-11-02', 고객사: '(주)한빛정밀소', '요청자*': '담당자', 요청내용: '키오스크 소리가 나지 않음' }),
    row({ 접수일: '2026-11-06', 고객사: '미래내과의원', '요청자*': '담당자', 요청내용: '처리 중인 줄', 우선순위: '높음', 상태: '진행중', 처리시작일: '2026-11-09' }),
    row({ 접수일: '2026-11-09', 고객사: '미래내과의원', '요청자*': '담당자', 요청내용: '1차 앱이 내보낸 줄', 우선순위: '일반', 상태: '완료', 처리시작일: '2026-11-09', 처리완료일: '2026-11-20', 'SLA(일)': '3D', 지연여부: '' }),
  ].join('\n');
  const p = parseLedger(text, d);
  assert.equal(p.rows.length, 4);
  assert.deepEqual(p.skipped.map((s) => s.line), [4, 5, 6, 7]);
  assert.ok(p.skipped[0].why.includes('접수일') && p.skipped[1].why.includes('고객사') && p.skipped[2].why.includes('처리완료일') && p.skipped[3].why.includes('이미 같은'));
  const u = (k: string) => p.unknown.find((x) => x.key === k)!;
  assert.equal(u(unknownKey('customer', '한빛정밀소')).suggest, '한빛정밀');
  assert.equal(u(unknownKey('dept', '기술지원부')).suggest, '기술지원팀');
  assert.equal(u(unknownKey('customer', '한마음 상사')).suggest, null);
  assert.equal(u(unknownKey('sw', '재고 프로그램', '한마음 상사')).options.length, 0);
  assert.equal(p.unknown.some((x) => x.kind === 'hw'), false);            // ‘좌석예약키오스크 K200’은 띄어쓰기만 다른 같은 이름
  const out = applyLedger(d, p, { [unknownKey('customer', '한마음 상사')]: NEW }, uid);
  const a = out.tickets.find((t) => t.content === '키오스크 소리가 나지 않음')!;
  assert.deepEqual([a.customer, a.dept, a.hw, a.status, a.sla], ['한빛정밀', '기술지원팀', '좌석 예약 키오스크 K-200', 'done', 3]);   // 목표 기한은 우선순위 기준
  assert.deepEqual(ledgerVals(a, out.settings), { days: 2, delay: '지연없음', ok: '확인', fit: '적합', fixed: true });               // 처리시작일이 없어도 대장의 값 그대로
  assert.ok(out.master.customers.find((c) => c.name === '한빛정밀')!.aliases.includes('한빛정밀소'));
  const b = out.tickets.find((t) => t.customer === '한마음 상사')!;
  assert.ok(out.master.customers.some((c) => c.name === '한마음 상사') && out.master.equips.some((e) => e.customer === '한마음 상사' && e.name === '재고 프로그램'));
  assert.deepEqual([b.status, b.holdPrev, b.holds.length, b.holds[0].to, slaOf(b, out.settings, BASE).paused], ['held', 'received', 1, '', true]);   // 4차: 보류 건은 기한이 멈춘다
  const c = out.tickets.find((t) => t.content === '처리 중인 줄')!;
  assert.deepEqual([c.status, c.priority, c.sla, c.ledgerFixed], ['working', '긴급', 1, false]);
  assert.ok(c.logs.some((l) => l.text.includes('‘높음’ → ‘긴급’')));
  const e = out.tickets.find((t) => t.content === '1차 앱이 내보낸 줄')!;
  assert.deepEqual([e.status, e.daysFixed], ['done', null]);                 // ‘3D’는 목표 기한이었으므로 실제 소요일로 읽지 않는다
  assert.deepEqual([ledgerVals(e, out.settings).days, ledgerVals(e, out.settings).delay], [10, '일부지연']);
  assert.equal(strays(out).length, 0);
  assert.equal(d.tickets.length + 4, out.tickets.length);
  // 제목 행이 없어도 대장 순서대로 읽는다
  const bare = parseLedger(row({ 접수일: '2026-11-09', 고객사: '미래내과의원', '요청자*': '담당자', 요청내용: '제목 행 없이 붙여 넣음' }), d);
  assert.deepEqual([bare.headerFound, bare.rows.length, bare.rows[0].customer, bare.rows[0].requester], [false, 1, '미래내과의원', '담당자']);
  // 제목 행의 ‘요청자*’는 별표가 없어도 같은 칸으로 읽는다
  const plain = parseLedger([H.replace('요청자*', '요청자'), row({ 접수일: '2026-11-10', 고객사: '미래내과의원', '요청자*': '별표 없는 머리', 요청내용: '제목 행 이름이 조금 다름' })].join('\n'), d);
  assert.deepEqual([plain.headerFound, plain.rows[0].requester], [true, '별표 없는 머리']);
});

ok('기준 정보 — 이름을 바꾸면 요청도 바뀌고, 이미 있는 이름으로는 바꾸지 않는다', () => {
  const d = sampleData(BASE);
  const before = d.tickets.filter((t) => t.customer === '미래내과의원').length;
  assert.equal(usedBy(d, 'customer', 'c3'), before);
  const r = rename(d, 'customer', 'c3', '달빛 내과');
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.data.tickets.filter((t) => t.customer === '달빛 내과').length, before);
    assert.equal(r.data.master.equips.filter((e) => e.customer === '달빛 내과').length, 2);
    assert.equal(strays(r.data).length, 0);
  }
  const clash = rename(d, 'customer', 'c3', '한빛');
  assert.ok(!clash.ok && clash.why.includes('이미 있는'));
  assert.ok(!rename(d, 'dept', 'd1', '  ').ok);
  const dp = rename(d, 'dept', 'd3', 'SO개발1팀');
  assert.ok(dp.ok && dp.data.tickets.every((t) => t.dept !== 'SO개발팀' && !t.coDepts.includes('SO개발팀')) && dp.data.master.people.some((x) => x.dept === 'SO개발1팀'));
  const p = rename(d, 'person', 'p1', '강겨울');
  assert.ok(p.ok && p.data.tickets.every((t) => t.receiver !== '김지훈') && p.data.tickets.some((t) => t.receiver === '강겨울'));
  // 기준 정보에서 지운 장비는 ‘기준과 다른 이름’으로 잡히고, 맞추면 사라진다
  const cut = { ...d, master: { ...d.master, equips: d.master.equips.filter((e) => e.id !== 'e7') } };
  const s = strays(cut);
  assert.deepEqual([s.length, s[0].kind, s[0].name, s[0].ids.length], [1, 'hw', '방문자 등록 키오스크 V-5', 3]);
  assert.equal(strays(fixStray(cut, s[0], NEW, uid)).length, 0);
});

// ── 분기 KPI ────────────────────────────────────────────────────

ok('분기 — 접수일로 가른다', () => {
  assert.deepEqual(['2026-01-01', '2026-03-31', '2026-04-01', '2026-09-30', '2026-10-01', '2026-12-31'].map(quarterOf), ['2026-Q1', '2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4', '2026-Q4']);
  assert.deepEqual(quarterRange('2026-Q4'), { from: '2026-10-01', to: '2026-12-31' });
  assert.deepEqual(quarterRange('2027-Q2'), { from: '2027-04-01', to: '2027-06-30' });
  const d = sampleData(BASE);
  assert.deepEqual(quartersIn(d, BASE), ['2026-Q4']);
  assert.deepEqual(quartersIn(d, '2027-01-04'), ['2027-Q1', '2026-Q4']);
});

ok('분기 KPI — 예시 데이터의 여섯 값이 손으로 센 값과 같다', () => {
  const d = sampleData(BASE);
  const k = kpiOf(d, '2026-Q4');
  const by = Object.fromEntries(k.map((x) => [x.id, x]));
  // 접수 23건 · 끝난 16건. 실제 소요일 합 58 → 58/16 = 3.625
  assert.deepEqual([by.avgDays.num, by.avgDays.den, by.avgDays.value, by.avgDays.met], [58, 16, 3.6, false]);
  assert.deepEqual([by.doneRate.num, by.doneRate.den, by.doneRate.value, by.doneRate.met], [16, 23, 69.6, false]);
  assert.deepEqual([by.okRate.num, by.okRate.value], [15, 65.2]);                 // 끝난 16건 가운데 일부지연 1건
  assert.deepEqual([by.checkRate.num, by.checkRate.value], [16, 69.6]);           // 6차: 확인자 게이트 — 끝난 16건 모두 확인
  assert.deepEqual([by.fitRate.num, by.fitRate.value], [16, 69.6]);
  assert.deepEqual([by.preventRate.num, by.preventRate.value, by.preventRate.met], [8, 34.8, false]);   // 6차: 오류 유형 완료 건은 재발방지 필수
  assert.deepEqual(k.map((x) => x.target), [3, 95, 90, 95, 98, 80]);
  assert.deepEqual([kpiValue(by.avgDays), kpiTarget(by.avgDays), kpiMet(by.avgDays), kpiTarget(by.doneRate)], ['3.6일', '3일 이하', '미달', '95% 이상']);
  // 목표를 바꾸면 달성 여부가 바뀐다. 경계값은 달성이다.
  const loose = kpiOf({ ...d, settings: { ...d.settings, kpi: { ...DEFAULT_KPI, avgDays: 3.6, doneRate: 69.6, preventRate: 34.9 } } }, '2026-Q4');
  assert.deepEqual([loose[0].met, loose[1].met, loose[5].met], [true, true, false]);
  // 다른 분기의 접수는 넣지 않는다
  const q3 = { ...d, tickets: [...d.tickets, { ...d.tickets[0], id: 'q3', date: '2026-09-30', prevent: '' }] };
  assert.equal(kpiOf(q3, '2026-Q4')[1].den, 23);
  assert.deepEqual([kpiOf(q3, '2026-Q3')[1].den, kpiOf(q3, '2026-Q3')[1].value, kpiOf(q3, '2026-Q3')[5].value], [1, 100, 0]);
  // 접수가 없으면 값도 달성 여부도 없다
  const none = kpiOf(emptyData(), '2026-Q4');
  assert.ok(none.every((x) => x.value === null && x.met === null));
  assert.equal(kpiMet(none[0]), '해당 없음');
});

ok('분기 KPI — 한 건씩 바꾸면 그 지표만 움직인다', () => {
  const base = { ...emptyData(), tickets: [
    T({ id: 'a', date: '2026-12-01', status: 'done', startDate: '2026-12-01', doneDate: '2026-12-01', checker: '김지훈', prevent: '점검 항목 추가' }),
    T({ id: 'b', date: '2026-12-01', status: 'done', startDate: '2026-12-01', doneDate: '2026-12-11', checker: '김지훈' }),      // 9일 → 일부지연
    T({ id: 'c', date: '2026-12-02', status: 'done', startDate: '2026-12-02', doneDate: '2026-12-03' }),                        // 확인자 없음
    T({ id: 'd', date: '2026-12-03', status: 'held', holdPrev: 'working', startDate: '2026-12-03' }),
  ] };
  const v = (d: typeof base) => kpiOf(d, '2026-Q4').map((x) => x.value);
  assert.deepEqual(v(base), [4, 75, 50, 50, 50, 25]);     // (1+9+2)/3 = 4 · 3/4 · 2/4 · 2/4 · 2/4 · 1/4
  const withChecker = { ...base, tickets: base.tickets.map((t) => (t.id === 'c' ? { ...t, checker: '이수진' } : t)) };
  assert.deepEqual(v(withChecker), [4, 75, 50, 75, 75, 25]);
  const withPrevent = { ...base, tickets: base.tickets.map((t) => (t.id === 'b' ? { ...t, prevent: '부품 재고 확보' } : t)) };
  assert.deepEqual(v(withPrevent), [4, 75, 50, 50, 50, 50]);
});

// ── 1차 데이터 옮기기 ─────────────────────────────────────────────

const V1_HEADERS = LEDGER_HEADERS.map((h) => h.replace('*', ''));
const v1Ticket = (p: Record<string, unknown>) => {
  const { holdPrev: _a, holds: _b, ledgerFixed: _c, daysFixed: _d, ...rest } = blankTicket('2026-12-01');
  return { ...rest, customer: '한빛정밀', requester: '담당자', content: '이전 버전에서 적은 요청', type: '오류', priority: '일반', sla: 3, receiver: '김지훈', transferer: '김지훈', ...p };
};
const v1Data = () => ({
  tickets: [
    v1Ticket({ id: 'a', no: 'AS-2612-001', priority: '높음', sla: 2, status: 'working', dept: '개발팀', assignee: '최민석', startDate: '2026-12-02', logs: [{ at: '2026-12-01', text: '접수' }] }),
    v1Ticket({ id: 'b', no: 'AS-2611-001', date: '2026-11-02', status: 'done', doneDate: '2026-11-10', sla: 5, delayFixed: '지연', customerOk: '확인', fit: '적합', logs: [{ at: '2026-11-02', text: '기존 대장에서 가져옴' }] }),
    v1Ticket({ id: 'c', no: 'AS-2611-002', date: '2026-11-02', status: 'done', startDate: '2026-11-02', doneDate: '2026-11-04', sla: 9, delayFixed: '지연없음', logs: [{ at: '2026-11-02', text: '기존 대장에서 가져옴' }] }),
    v1Ticket({ id: 'd', no: 'AS-2612-002', status: 'done', startDate: '2026-12-01', doneDate: '2026-12-02', method: '원격', result: '고침', hours: 1, customerOk: '확인', fit: '적합', waits: [{ from: '2026-12-01', to: '2026-12-02', note: '회신 대기' }] }),
  ],
  master: {
    customers: [{ id: 'c1', name: '한빛정밀', aliases: ['한빛'] }], equips: [],
    depts: [{ id: 'd1', name: '기술지원팀', aliases: ['기술지원'] }, { id: 'd2', name: '개발팀', aliases: [] }],
    people: [{ id: 'p4', name: '최민석', dept: '개발팀' }],
    channels: ['메일', '전화', '문자', 'Teams'], kinds: ['유지보수', '하자보수', '계약 외'], methods: ['원격', '유선', '방문'],
  },
  settings: { priorities: [{ name: '긴급', sla: 1 }, { name: '높음', sla: 2 }, { name: '일반', sla: 4 }], bizDays: false, holidays: ['2026-12-25'], partial: 2, soon: 2, headers: V1_HEADERS, asOf: '2026-12-09' },
});

ok('1차 데이터 옮기기 — 적혀 있던 값은 그대로, 없는 칸만 채운다', () => {
  const raw = v1Data();
  const frozen = JSON.stringify(raw);
  const m = migrate(raw, BASE);
  assert.equal(JSON.stringify(raw), frozen);                             // 넘겨받은 데이터를 고치지 않는다
  assert.ok(m.changed && m.data.v === DATA_V && m.data.tickets.length === 4);
  // 요청의 내용 칸은 한 글자도 바뀌지 않는다
  for (const [i, o] of raw.tickets.entries()) {
    const t = m.data.tickets[i];
    for (const k of ['id', 'no', 'date', 'customer', 'requester', 'content', 'type', 'receiver', 'transferer', 'status', 'startDate', 'doneDate', 'dept', 'assignee', 'method', 'result', 'hours'] as const) assert.deepEqual(t[k], (o as Record<string, unknown>)[k], `${o.id}.${k}`);
    assert.deepEqual([t.holdPrev, t.holds, Array.isArray(t.coDepts)], ['received', [], true]);
  }
  assert.deepEqual(m.data.tickets[3].waits, [{ from: '2026-12-01', to: '2026-12-02', note: '회신 대기' }]);
  // 설정: 쓰던 값은 그대로, 새 칸은 기본값
  const s = m.data.settings;
  assert.deepEqual([s.bizDays, s.holidays, s.soon, s.asOf, s.ledgerHolidays, s.ledgerExtra, s.kpi], [false, ['2026-12-25'], 2, '2026-12-09', false, false, DEFAULT_KPI]);
  assert.deepEqual(s.priorities, [{ name: '긴급', sla: 1 }, { name: '일반', sla: 4 }]);     // 고쳐 쓰던 일수(4)는 그대로
  assert.deepEqual([s.headers.length, s.headers[2], s.headers[25]], [26, '요청자*', '적합성']);
  // 기준 정보: 대장의 값을 더하고, 쓰던 값은 지우지 않는다
  const mm = m.data.master;
  assert.deepEqual(mm.kinds, [...DEFAULT_KINDS, '유지보수', '하자보수', '계약 외']);
  assert.deepEqual(mm.channels, ['전화', '문자', '메일', '현장접수', '기타', 'Teams']);
  assert.deepEqual(mm.depts.map((d) => d.name), ['기술지원팀', '개발팀', '사업수행팀', 'SI개발팀', 'SO개발팀', 'SO사업팀', 'UI/UX디자인팀', '경영지원팀']);
  assert.deepEqual([mm.depts[0].id, mm.depts[0].aliases, mm.customers.map(({ code: _c, ...c }) => c), mm.people], ['d1', ['기술지원'], raw.master.customers, raw.master.people]);   // 5판: 고객사 코드만 더해진다
  assert.deepEqual(mm.customers.map((c) => c.code), raw.master.customers.map((_, i) => `C-${String(i + 1).padStart(4, '0')}`));
  assert.equal(strays(m.data).length, 0);
  // 한 번 더 불러도 바뀌지 않는다
  const again = migrate(m.data, '2027-01-01');
  assert.ok(!again.changed && again.notes.length === 0 && again.data === m.data);
});

ok('1차 데이터 옮기기 — 뜻이 바뀐 값: 우선순위 ‘높음’, 지연 ‘지연’, 가져온 건의 SLA(일)', () => {
  const m = migrate(v1Data(), BASE);
  const [a, b, c, d] = m.data.tickets;
  // ‘높음’ → ‘긴급’, 그 건의 목표 기한 2일은 당기지 않는다. 옮긴 건을 이력과 안내에 남긴다.
  assert.deepEqual([a.priority, a.sla], ['긴급', 2]);
  assert.deepEqual(a.logs.at(-1), { at: BASE, text: '우선순위 ‘높음’ → ‘긴급’ (우선순위를 두 가지로 줄이며 옮김, 목표 기한 2일은 그대로)' });
  assert.ok(m.notes.some((x) => x.includes('1건') && x.includes('AS-2612-001') && x.includes('‘긴급’')));
  // 가져온 건(처리시작일 없음): 대장의 SLA(일) 5 를 실제 소요일로, ‘지연’은 ‘완전지연’으로, 목표 기한은 우선순위 기준(4)으로
  assert.deepEqual([b.ledgerFixed, b.daysFixed, b.delayFixed, b.sla], [true, 5, '완전지연', 4]);
  assert.deepEqual(ledgerVals(b, m.data.settings), { days: 5, delay: '완전지연', ok: '확인', fit: '적합', fixed: true });
  assert.ok(b.logs.some((l) => l.text.includes('SLA(일)') && l.text.includes('확인 필요')));
  // 가져온 건(날짜로 셀 수 있음): 소요일은 날짜로 다시 세고(월~수 = 3), 지연여부는 대장 값
  assert.deepEqual([c.ledgerFixed, c.daysFixed, c.sla], [true, null, 4]);
  assert.deepEqual([ledgerVals(c, m.data.settings).days, ledgerVals(c, m.data.settings).delay], [3, '지연없음']);
  assert.ok(m.notes.some((x) => x.includes('AS-2611-001') && x.includes('AS-2611-002') && x.includes('목표 기한')));
  assert.ok(m.notes.some((x) => x.includes('‘완전지연’') && x.includes('AS-2611-001')));
  // 앱에서 접수한 끝난 건: 손으로 선택한 ‘확인’ · ‘적합’은 지우지 않되 쓰지 않는다(확인자가 없으므로 미확인)
  assert.deepEqual([d.customerOk, d.fit, d.ledgerFixed, d.sla], ['확인', '적합', false, 3]);
  assert.deepEqual([ledgerVals(d, m.data.settings).ok, ledgerVals(d, m.data.settings).fit, ledgerVals(d, m.data.settings).days], ['미확인', '부적합', 2]);
  // ‘긴급’이 없는 목록이면 ‘높음’을 옮기지 않고 그대로 둔다
  const odd = v1Data();
  odd.settings.priorities = [{ name: '최우선', sla: 1 }, { name: '높음', sla: 2 }, { name: '일반', sla: 3 }];
  const o = migrate(odd, BASE);
  assert.deepEqual([o.data.tickets[0].priority, o.data.settings.priorities.length], ['높음', 3]);
  assert.ok(o.notes.some((x) => x.includes('그대로 두었습니다')));
  assert.equal(mapPriority('높음', defaultSettings()), '긴급');
  assert.equal(mapPriority('일반', defaultSettings()), '일반');
  // 이 앱의 데이터가 아니면 손대지 않는다
  assert.ok(!looksLikeData({ tickets: [] }) && !looksLikeData(null) && !looksLikeData([1]));
  assert.throws(() => migrate({ hello: 1 }, BASE));
  // 적다 만 접수 초안도 지금 모양으로
  const draft = fixDraft({ customer: '한빛정밀', priority: '높음', sla: 2 }, defaultSettings(), BASE);
  assert.deepEqual([draft.priority, draft.sla, draft.customer, draft.holds, draft.date], ['긴급', 2, '한빛정밀', [], BASE]);
});

ok('1차 데이터 옮기기 — 1차 판이 실제로 만든 데이터(예시 23건)를 옮겨도 쓸 수 있다', () => {
  // scripts/fixtures/v1-sample.json = 1차 커밋(9da4d2c)의 sampleData('2026-12-09') 를 그대로 떠 둔 것
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v1-sample.json', import.meta.url), 'utf-8'));
  assert.ok(looksLikeData(raw) && raw.v === undefined && raw.tickets.length === 23);
  const m = migrate(raw, BASE);
  const d = m.data;
  assert.deepEqual([d.v, d.tickets.length], [DATA_V, 23]);
  const keep = ['id', 'no', 'date', 'customer', 'requester', 'content', 'location', 'detail', 'channel', 'kind', 'hw', 'sw', 'type', 'dept', 'coDepts', 'assignee', 'receiver', 'transferer', 'status', 'prev', 'startDate', 'doneDate', 'method', 'result', 'checker', 'prevent', 'hours', 'fault', 'faultNote', 'waits', 'customerOk', 'fit'] as const;
  for (const [i, o] of raw.tickets.entries()) for (const k of keep) assert.deepEqual(d.tickets[i][k], o[k], `${o.no}.${k}`);
  // ‘높음’ 6건 → ‘긴급’, 목표 기한 2일은 그대로. 나머지 17건의 우선순위 · 목표 기한 · 이력은 그대로.
  const high = raw.tickets.filter((t: Ticket) => t.priority === '높음').map((t: Ticket) => t.no);
  assert.equal(high.length, 6);
  for (const [i, o] of raw.tickets.entries()) {
    const t = d.tickets[i];
    if (o.priority === '높음') assert.deepEqual([t.priority, t.sla, t.logs.length], ['긴급', 2, o.logs.length + 1]);
    else assert.deepEqual([t.priority, t.sla, t.logs], [o.priority, o.sla, o.logs]);
  }
  assert.ok(m.notes.some((x) => x.includes('6건') && high.every((no: string) => x.includes(no))));
  assert.deepEqual(d.settings.priorities, [{ name: '긴급', sla: 1 }, { name: '일반', sla: 3 }]);
  // 기존 대장에서 온 두 건은 대장의 지연여부를 그대로
  const old = d.tickets.filter((t) => t.ledgerFixed);
  assert.deepEqual([old.length, old.map((t) => ledgerVals(t, d.settings).delay)], [2, ['지연없음', '지연없음']]);
  // 옮긴 데이터로 현황 · 대장 · KPI 가 모두 계산된다
  const s = summarize(d, BASE);
  assert.deepEqual([s.open.length, s.held.length, s.paused.length, s.incomplete.length], [7, 0, 1, 10]);   // 6차: 게이트 칸(구분 · H/W · 재발방지 · 확인자)이 빈 옛 완료 건도 ‘필수 항목이 빈 건’에 잡힌다
  const rows = ledgerRows(d, BASE);
  assert.ok(rows.length === 23 && rows.every((r) => r.length === 26 && ['접수', '진행중', '처리완료'].includes(r[15]) && ['지연없음', '일부지연', '완전지연', '미처리'].includes(r[20])));
  assert.equal(rows.filter((r) => r[15] === '처리완료').length, 16);
  assert.deepEqual(kpiOf(d, '2026-Q4').map((k) => k.den), [16, 23, 23, 23, 23, 23]);
  assert.equal(strays(d).length, 0);                                   // 쓰던 부서 · 구분은 기준 정보에 남아 있다
  assert.ok(d.master.kinds.includes('유지보수') && d.master.kinds.includes('ESL시스템') && d.master.depts.some((x) => x.name === '인프라팀') && d.master.depts.some((x) => x.name === 'SI개발팀'));
  assert.equal(d.master.depts.filter((x) => x.name === '기술지원팀').length, 1);
});

// ── AI 결과 검증 ────────────────────────────────────────────────

const RAW = '안녕하세요, 미래내과의원 원무과 한 주임입니다.\n오늘 아침부터 1층 안내 데스크 옆 방문자 등록 키오스크가 방문증을 2장씩 뽑습니다. 방문객분들이 헷갈려 하셔서 빨리 봐 주시면 좋겠습니다.\n연락처 010-0000-0000';
const GOOD = ['접수일: 2026-12-09', '고객사: 미래내과의원', '요청자: 원무과 한 주임', '요청내용: 1층 안내 데스크 옆 방문자 등록 키오스크가 방문증을 2장씩 뽑는다.', '위치: 1층', '상세위치: 안내 데스크 옆', '요청 경로: 메일', '구분: 방문자예약시스템', 'H/W: 방문자 등록 키오스크 V-5', 'S/W: 없음', '요청유형: 오류', '우선순위: 확인 필요', '', '확인 필요 목록', '- 우선순위: 원문에 급한 정도가 분명하지 않음'].join('\n');

ok('항목 뽑기 — 결과 읽기와 접수 칸 채우기', () => {
  const d = sampleData(BASE);
  const r = parseExtract('1. **접수일**: 2026-12-09\n- 고객사 : ‘미래내과의원’\n| 요청 경로 | 메일 |\n요청유형：오류\n고객사: 두 번째는 버린다');
  assert.deepEqual(r, { 접수일: '2026-12-09', 고객사: '미래내과의원', '요청 경로': '메일', 요청유형: '오류' });
  const f = fillFromExtract(GOOD, d);
  assert.deepEqual([f.date, f.customer, f.hw, f.sw, f.type, f.priority, f.channel, f.kind, f.detail], ['2026-12-09', '미래내과의원', '방문자 등록 키오스크 V-5', '', '오류', '', '메일', '방문자예약시스템', '안내 데스크 옆']);
  assert.equal(fillFromExtract(GOOD.replace('우선순위: 확인 필요', '우선순위: 긴급'), d).sla, 1);
  assert.equal(fillFromExtract(GOOD.replace('요청유형: 오류', '요청유형: 개선'), d).type, '개선');
  assert.equal(fillFromExtract(GOOD.replace('구분: 방문자예약시스템', '구분: 주차관제'), d).kind, '');
});

ok('항목 뽑기 검증 — 좋은 결과는 통과, 엉터리는 기준마다 떨어진다', () => {
  const d = sampleData(BASE);
  const checks = extractChecks(RAW, d, BASE);
  const failed = (t: string) => runChecks(t, checks).filter((r) => !r.pass).map((r) => r.id);
  assert.deepEqual(failed(GOOD), []);
  assert.equal(retryPrompt(runChecks(GOOD, checks), 1, 2), '');
  assert.deepEqual(failed(GOOD.replace('고객사: 미래내과의원', '고객사: 달빛 병원')), ['customer']);
  assert.deepEqual(failed(GOOD.replace('H/W: 방문자 등록 키오스크 V-5', 'H/W: 좌석 예약 키오스크 K-200')), ['hw']);           // 다른 고객사의 장비
  assert.deepEqual(failed(GOOD.replace('구분: 방문자예약시스템', '구분: 유지보수')), ['kind']);                             // 1차의 예시 값은 이제 떨어진다
  assert.deepEqual(failed(GOOD.replace('요청 경로: 메일', '요청 경로: Teams')), ['channel']);
  assert.deepEqual(failed(GOOD.replace('요청 경로: 메일', '요청 경로: 현장접수')), []);
  assert.deepEqual(failed(GOOD.replace('우선순위: 확인 필요', '우선순위: 높음')), ['priority']);
  assert.deepEqual(failed(GOOD.replace('요청유형: 오류', '요청유형: 개선')), []);
  assert.deepEqual(failed(GOOD.replace('2장씩', '250장씩')), ['numbers']);
  assert.deepEqual(failed(GOOD.replace('원무과 한 주임', '원무과 한 주임 010-0000-0000')), ['contact']);
  assert.deepEqual(failed(GOOD.replace('요청유형: 오류', '요청유형: 장애')), ['type']);
  assert.deepEqual(failed(GOOD.replace('접수일: 2026-12-09', '접수일: 12월 9일')), ['date']);
  assert.deepEqual(failed(GOOD.replace('뽑는다.', '뽑는다. 용지 센서 문제로 추정된다.')), ['guess']);
  assert.deepEqual(failed(GOOD.replace('S/W: 없음\n', '')), ['keys', 'sw']);
  assert.deepEqual(failed(GOOD.split('\n').slice(0, 12).join('\n')), ['unsure']);
  const junk = runChecks('키오스크 고장 같습니다. 달빛 병원입니다.', checks);
  assert.ok(junk.filter((r) => !r.pass).length >= 9);
  assert.ok(retryPrompt(junk, 1, 2).includes('다시 써줘'));
  const prompt = extractPrompt(RAW, d, BASE);
  assert.ok(prompt.includes('미래내과의원 | H/W: 방문자 등록 키오스크 V-5') && EXTRACT_KEYS.length === 12);
  // AI 요청문의 선택 항목이 기준 정보 · 설정을 그대로 따라간다
  assert.ok(prompt.includes('요청 경로: 전화, 문자, 메일, 현장접수, 기타') && prompt.includes('요청유형: 문의, 요청, 오류, 개선') && prompt.includes('우선순위: 긴급, 일반'));
  assert.ok(prompt.includes('구분(시스템 종류): 스마트오피스, 좌석예약시스템, 회의실예약시스템, 방문자예약시스템, 팀즈포탈, ESL시스템, 기타') && !prompt.includes('높음'));
  const changed = extractPrompt(RAW, { ...d, master: { ...d.master, kinds: ['출입통제'] } }, BASE);
  assert.ok(changed.includes('구분(시스템 종류): 출입통제') && !changed.includes('ESL시스템'));
});

ok('주간 리포트 — 집계가 서로 맞고, 글에 든 수는 모두 데이터의 수다', () => {
  const d = sampleData(BASE);
  for (const from of ['2026-12-07', '2026-11-30', '2026-11-23', '2026-11-02']) {
    const w = weekOf(d, from, BASE);
    assert.equal(w.done.length, w.ok + w.partial + w.full + w.unknown);
    assert.equal(w.byType.reduce((a, [, c]) => a + c, 0), w.received.length);
    assert.equal(w.byKind.reduce((a, [, c]) => a + c, 0), w.received.length);
    assert.equal(w.byReceiver.reduce((a, [, c]) => a + c, 0), w.received.length);
    assert.deepEqual(strayNumbers(weeklyText(w, d, BASE), allowedNumbers(w, d, BASE)), []);
  }
  const w = weekOf(d, '2026-12-07', BASE);
  // 12-07 한 건 · 12-08 두 건 · 12-09 한 건 접수, 12-08 에 한 건 완료(소요일 6 · 목표 3일을 3일 넘김)
  assert.deepEqual([w.received.length, w.done.length, w.carried.length, w.waiting.length, w.held.length, w.overdue.length], [4, 1, 7, 1, 1, 2]);
  assert.deepEqual([w.ok, w.partial, w.full, w.unknown, w.rate, w.avgDays, w.overTarget.length], [1, 0, 0, 0, 100, 6, 1]);
  assert.deepEqual([w.quarter, w.kpi.length, w.kpi[1].value], ['2026-Q4', 6, 69.6]);
  const text = weeklyText(w, d, BASE);
  assert.ok(text.includes('8. 분기 KPI — 2026년 4분기 접수 건 기준') && text.includes('- AS 평균처리 소요일: 3.6일 (목표 3일 이하, 끝난 16건) — 미달'));
  assert.ok(text.includes('- AS 처리완료율: 69.6% (목표 95% 이상, 16건 / 접수 23건) — 미달') && text.includes('5. 보류 1건'));
  assert.ok(text.includes('지연없음 1건, 일부지연 0건, 완전지연 0건') && !text.includes('기한 지킴'));
  // 부품을 기다린 건이 끝난 주(11-23 주)에는 일부지연 1건
  const slow = weekOf(d, '2026-11-23', BASE);
  assert.deepEqual([slow.partial, slow.done.some((t) => t.content.startsWith('방문증이'))], [1, true]);
  const last = weekOf(d, '2026-11-30', BASE);            // 지난 주는 주말 기준으로 본다
  assert.equal(last.to, '2026-12-06');
  assert.ok(last.carried.every((t) => t.date <= '2026-12-06'));
  const none = weekOf(emptyData(), '2026-12-07', BASE);
  assert.deepEqual([none.rate, none.avgDays, none.topShare], [null, null, null]);
  assert.ok(weeklyText(none, emptyData(), BASE).includes('해당 없음'));
});

ok('리포트 다듬기 검증 — 데이터에 없는 수 · 번호 · 짐작 · 빠진 KPI 를 잡는다', () => {
  const d = sampleData(BASE);
  const w = weekOf(d, '2026-12-07', BASE);
  const checks = polishChecks(w, d, BASE);
  const open = w.overdue[0];
  const kpi = w.kpi.map((k) => `| ${k.name} | ${kpiValue(k)} | ${kpiTarget(k)} | ${kpiMet(k)} |`).join('\n');
  const good = `한 줄 요약\n이번 주에는 접수가 완료보다 많았습니다. 목표 기한을 넘긴 진행 건을 먼저 챙겨야 합니다.\n\n이번 주 숫자\n| 항목 | 값 |\n|---|---|\n| 접수 | ${w.received.length}건 |\n| 처리완료 | ${w.done.length}건 |\n| 진행 중 | ${w.carried.length}건 |\n\n분기 KPI\n| 지표 | 값 | 목표 | 달성 여부 |\n|---|---|---|---|\n${kpi}\n\n먼저 볼 건\n- ${open.no} ${open.customer} 요청이 목표 기한을 넘겼습니다. 담당 부서의 진행 상황을 확인해 주세요.\n\n다음 주 제안\n1. 목표 기한을 넘긴 건의 담당자와 처리 일정을 다시 정합니다. (승인 필요)\n2. 고객 대기 건은 고객사에 회신을 다시 요청합니다. (승인 필요)\n\n확인 필요\n- 기한을 넘긴 사유은 데이터만으로 알 수 없습니다. 담당자에게 확인해 주세요.`;
  const failed = (t: string) => runChecks(t, checks).filter((r) => !r.pass).map((r) => r.id);
  assert.deepEqual(failed(good), []);
  assert.deepEqual(failed(good.replace(`접수 | ${w.received.length}건`, '접수 | 4321건')), ['numbers']);
  assert.deepEqual(failed(good.replace(open.no, 'AS-2612-999')), ['numbers', 'nos']);
  assert.deepEqual(failed(good.replace('다시 정합니다. (승인 필요)', '다시 정합니다.')), ['approve']);
  assert.deepEqual(failed(good.replace('먼저 챙겨야 합니다.', '인력이 부족한 것 같습니다.')), ['guess']);
  assert.deepEqual(failed(good.replace('| 재발방지 조치 기록률 |', '| 재발방지 |')), ['kpi']);
  assert.deepEqual(failed(good.replace('69.6%', '96.9%')), ['numbers']);                // KPI 값을 바꿔 입력하면 잡힌다
  assert.deepEqual(failed(good.replace('분기 KPI\n', 'KPI 표\n')), ['titles']);
  assert.ok(failed('접수가 많았습니다.').length >= 4);
});

// ── 3차: 요청자 답 8가지 ────────────────────────────────────────

ok('3차 ① — ‘SLA(일)’은 주말만 뺀다(공휴일 설정은 꺼 둔 것이 기본값)', () => {
  assert.equal(defaultSettings().ledgerHolidays, false);
  assert.equal(emptyData().settings.ledgerHolidays, false);
  // 금요일이 쉬는 날이어도 기본값으로는 빼지 않는다: 목 금 월 = 3
  const t = T({ date: '2026-12-24', status: 'done', startDate: '2026-12-24', doneDate: '2026-12-28', checker: '김지훈' });
  assert.equal(ledgerVals(t, S({ holidays: ['2026-12-25'] })).days, 3);
  assert.equal(ledgerRow(t, S({ holidays: ['2026-12-25'] }), BASE)[19], '3');
});

ok('3차 ⑥ — 처리시작일이 없으면 접수일부터 센다, 새 접수의 기본값도 접수일', () => {
  // 접수 12-02(수), 완료 12-08(화): 수 목 금 월 화 = 5
  const t = T({ date: '2026-12-02', status: 'done', startDate: '', doneDate: '2026-12-08', checker: '김지훈' });
  assert.equal(startOf(t), '2026-12-02');
  assert.deepEqual(ledgerVals(t, S()), { days: 5, delay: '지연없음', ok: '확인', fit: '적합', fixed: false });
  // 처리시작일이 있으면 그 날부터: 12-07(월) ~ 12-08(화) = 2
  assert.equal(ledgerVals({ ...t, startDate: '2026-12-07' }, S()).days, 2);
  assert.equal(startOf({ date: '2026-12-02', startDate: '2026-12-07' }), '2026-12-07');
  // 대장의 ‘처리시작일’ 칸에도 접수일이 나간다(대장은 접수일을 자동으로 넣는다)
  assert.equal(ledgerRow(t, S(), BASE)[16], '2026-12-02');
  assert.equal(ledgerRow({ ...t, startDate: '2026-12-07' }, S(), BASE)[16], '2026-12-07');
  // 접수일보다 완료일이 앞서면 세지 않는다
  assert.equal(ledgerVals({ ...t, doneDate: '2026-12-01' }, S()).days, null);
  // 새 접수 — 기본값은 접수일, 적어 둔 값은 건드리지 않는다
  assert.equal(withStart(T({ date: '2026-12-09', startDate: '' })).startDate, '2026-12-09');
  assert.equal(withStart(T({ date: '2026-12-09', startDate: '2026-12-10' })).startDate, '2026-12-10');
  assert.equal(withStart(T({ date: '', startDate: '' })).startDate, '');
  // 접수일이 들어간 건은 ‘처리 중’으로 옮겨도 처리시작일이 바뀌지 않는다
  const moved = move(withStart(T({ date: '2026-12-07', status: 'assigned', dept: '기술지원팀', assignee: '이수진' })), 'working', '2026-12-09');
  assert.ok(moved.ok && moved.t.startDate === '2026-12-07');
  // 가져올 때 처리시작일이 빈 줄은 접수일로 넣는다
  const d = emptyData();
  const row = (start: string) => ['2026-12-02', '가상 상사', '담당자', '화면이 멈춥니다', '', '', '전화', '기타', '', '', '오류', '일반', '', '', '', '진행중', start, '', '', '', '', '', '', '', '', ''];
  const p = parseLedger(toTsv([LEDGER_HEADERS, row(''), row('2026-12-03').map((c, i) => (i === 3 ? '다른 요청' : c))]), d);
  assert.deepEqual(p.rows.map((x) => x.startDate), ['2026-12-02', '2026-12-03']);
  assert.equal(p.startFilled, 1);
});

ok('3차 ⑤ — 기존 대장에서 가져온 끝난 건은 날짜를 고쳐도 대장 값 그대로', () => {
  const d = emptyData();
  const line = ['2026-11-02', '가상 상사', '담당자', '키오스크가 켜지지 않습니다', '', '', '전화', '기타', '', '', '오류', '일반', '기술지원팀', '김지훈', '김지훈', '처리완료', '2026-11-02', '2026-11-04', '방문', '9', '일부지연', '교체', '', '확인', '', '적합'];
  const back = applyLedger(d, parseLedger(toTsv([LEDGER_HEADERS, line]), d), {}, uid);
  const t = back.tickets[0];
  // 날짜로 다시 세면 3일 · 지연없음 · 미확인(확인자 없음) · 부적합이지만, 대장에 적힌 값을 쓴다
  assert.deepEqual(ledgerVals(t, back.settings), { days: 9, delay: '일부지연', ok: '확인', fit: '적합', fixed: true });
  assert.deepEqual(ledgerVals({ ...t, startDate: '2026-11-03', doneDate: '2026-11-30', checker: '' }, back.settings), { days: 9, delay: '일부지연', ok: '확인', fit: '적합', fixed: true });
  assert.deepEqual(ledgerVals({ ...t, ledgerFixed: false }, back.settings), { days: 3, delay: '지연없음', ok: '미확인', fit: '부적합', fixed: false });
  assert.deepEqual([19, 20, 23, 25].map((i) => ledgerRow(t, back.settings, BASE)[i]), ['9', '일부지연', '확인', '적합']);
  // 끝나지 않은 줄은 대장 값을 붙들지 않는다
  const open = applyLedger(d, parseLedger(toTsv([LEDGER_HEADERS, line.map((c, i) => (i === 15 ? '진행중' : i === 17 ? '' : c))]), d), {}, uid).tickets[0];
  assert.equal(open.ledgerFixed, false);
});

ok('3차 ⑧ — H/W 여러 대: 쉼표로 이어 한 칸에 내보내고, 쉼표로 나눠 읽는다', () => {
  assert.deepEqual(splitEquip('키오스크, 월패드'), ['키오스크', '월패드']);
  assert.deepEqual(splitEquip(' 키오스크 ,, 월패드，키오스크 '), ['키오스크', '월패드']);   // 빈 조각 · 겹친 이름 · 전각 쉼표
  assert.deepEqual(splitEquip(''), []);
  assert.equal(joinEquip(['키오스크', '월패드']), '키오스크, 월패드');
  assert.equal(joinEquip(['키오스크']), '키오스크');
  assert.equal(joinEquip([]), '');
  // 내보내기 — 한 칸
  const s = S();
  assert.equal(ledgerRow(T({ hw: joinEquip(['키오스크', '월패드']) }), s, BASE)[8], '키오스크, 월패드');
  assert.equal(parseTsv(toTsv([ledgerRow(T({ hw: '키오스크, 월패드' }), s, BASE)]))[0][8], '키오스크, 월패드');
  // 가져오기 — 나눠 읽어 장비마다 기준 정보에 맞춘다
  const d = emptyData();
  d.master.customers = [{ id: 'c1', name: '가상 상사', aliases: [] }];
  d.master.equips = [{ id: 'e1', customer: '가상 상사', kind: 'hw', name: '키오스크', location: '본관', detail: '로비', aliases: ['KIOSK'] }];
  const line = (hw: string, text: string) => ['2026-12-01', '가상 상사', '담당자', text, '', '', '전화', '기타', hw, '', '오류', '일반', '', '', '', '접수', '', '', '', '', '', '', '', '', '', ''];
  const p = parseLedger(toTsv([LEDGER_HEADERS, line('kiosk , 월패드', '두 대'), line('월패드', '한 대'), line('', '없음')]), d);
  assert.deepEqual(p.rows.map((x) => x.hw), ['kiosk, 월패드', '월패드', '']);
  assert.deepEqual(p.unknown.map((u) => [u.kind, u.name, u.count]), [['hw', '월패드', 2]]);   // ‘kiosk’는 다른 이름으로 이미 안다
  const back = applyLedger(d, p, {}, uid);
  assert.deepEqual(back.tickets.map((t) => t.hw), ['키오스크, 월패드', '월패드', '']);
  assert.deepEqual(back.master.equips.map((e) => e.name), ['키오스크', '월패드']);              // ‘키오스크, 월패드’라는 장비가 생기지 않는다
  assert.equal(ledgerRows(back, BASE)[0][8], '키오스크, 월패드');
  // 다시 내보내 읽어도 같은 줄
  const again = applyLedger({ ...back, tickets: [] }, parseLedger(toTsv([LEDGER_HEADERS, ...ledgerRows(back, BASE)]), { ...back, tickets: [] }), {}, uid);
  assert.deepEqual(ledgerRows(again, BASE), ledgerRows(back, BASE));
  // 기준 정보 — 여러 대 가운데 그 장비만 센다 · 바꾼다
  const kiosk = back.master.equips[0];
  const pad = back.master.equips[1];
  assert.deepEqual([usedBy(back, 'equip', kiosk.id), usedBy(back, 'equip', pad.id)], [1, 2]);
  const r = rename(back, 'equip', pad.id, '월패드 W-1');
  assert.ok(r.ok && r.data.tickets.map((t) => t.hw).join(' | ') === '키오스크, 월패드 W-1 | 월패드 W-1 | ');
  const comma = rename(back, 'equip', pad.id, '월패드, 대형');
  assert.ok(!comma.ok && comma.why.includes('쉼표'));
  // 기준에 없는 장비가 여러 대 가운데 하나여도 그것만 잡아 맞춘다
  const odd = { ...back, tickets: [{ ...back.tickets[0], hw: '키오스크, 벽 패드' }] };
  const st = strays(odd);
  assert.deepEqual(st.map((x) => [x.kind, x.name]), [['hw', '벽 패드']]);
  assert.equal(fixStray(odd, st[0], '월패드', uid).tickets[0].hw, '키오스크, 월패드');
  // AI 결과 — 여러 대를 쉼표로 적어도 통과하고, 한 대라도 기준에 없으면 떨어진다
  const sd = sampleData(BASE);
  const two = GOOD.replace('H/W: 방문자 등록 키오스크 V-5', 'H/W: 방문자 등록 키오스크 V-5, 방문자 등록 키오스크 V-5');
  assert.equal(fillFromExtract(two, sd).hw, '방문자 등록 키오스크 V-5');
  const hwCheck = (text: string) => runChecks(text, extractChecks(RAW, sd, BASE)).find((c) => c.id === 'hw')!.pass;
  assert.equal(hwCheck(GOOD), true);
  assert.equal(hwCheck(GOOD.replace('H/W: 방문자 등록 키오스크 V-5', 'H/W: 방문자 등록 키오스크 V-5, 없는 장비 Z-9')), false);
  const c0 = sd.master.customers[0].name;
  const multi = ['접수일: 2026-12-09', `고객사: ${c0}`, '요청자: 전산 담당', '요청내용: 예약 패널과 키오스크에 저장 공간 경고가 떴다.', '위치: 본관', '상세위치: 확인 필요', '요청 경로: 메일', '구분: 회의실예약시스템', 'H/W: 회의실 예약 패널 R-10, 좌석 예약 키오스크 K-200', 'S/W: 없음', '요청유형: 요청', '우선순위: 일반', '확인 필요 목록', '- 상세위치: 원문에 없음'].join('\n');
  assert.equal(fillFromExtract(multi, sd).hw, '회의실 예약 패널 R-10, 좌석 예약 키오스크 K-200');
  assert.ok(extractPrompt(RAW, sd, BASE).includes('쉼표로 이어'));
});

ok('3차 ⑧ — ‘처리방법’ 기본값은 방문 · 원격 · 유선 · 메일회신', () => {
  assert.deepEqual(DEFAULT_METHODS, ['방문', '원격', '유선', '메일회신']);
  assert.deepEqual(emptyData().master.methods, ['방문', '원격', '유선', '메일회신']);
  assert.deepEqual(sampleData(BASE).master.methods, ['방문', '원격', '유선', '메일회신']);
});

ok('3차 ⑦ — ‘구분’이 빈 건을 센다', () => {
  const d = sampleData(BASE);
  assert.equal(summarize(d, BASE).noKind.length, 0);
  const blanked = { ...d, tickets: d.tickets.map((t, i) => (i < 3 ? { ...t, kind: i === 0 ? ' ' : '' } : t)) };
  assert.deepEqual(summarize(blanked, BASE).noKind.map((t) => t.id), d.tickets.slice(0, 3).map((t) => t.id));
});

ok('3차 ③ — KPI 분모: 비율은 접수 건 전체, 평균처리 소요일은 끝난 건만', () => {
  const d = emptyData();
  const mk = (id: string, p: Partial<Ticket>) => T({ id, date: '2026-12-01', ...p });
  d.tickets = [
    mk('a', { status: 'done', startDate: '2026-12-01', doneDate: '2026-12-01', checker: '김지훈', prevent: '점검' }),   // 1일
    mk('b', { status: 'done', startDate: '2026-12-01', doneDate: '2026-12-07', checker: '김지훈' }),                   // 5일
    mk('c', { status: 'working', startDate: '2026-12-01' }),                                                            // 끝나지 않음
    mk('d', { status: 'received' }),                                                                                    // 끝나지 않음
  ];
  const k = Object.fromEntries(kpiOf(d, '2026-Q4').map((x) => [x.id, x]));
  assert.deepEqual([k.avgDays.value, k.avgDays.num, k.avgDays.den], [3, 6, 2]);        // (1 + 5) ÷ 끝난 2건 — 미완료 건을 1일로 넣으면 (1+5+1+1) ÷ 4 = 2 가 되어 낮게 나온다
  assert.deepEqual([k.doneRate.value, k.doneRate.den], [50, 4]);
  assert.deepEqual([k.okRate.value, k.okRate.den, k.checkRate.value, k.fitRate.value, k.preventRate.value], [50, 4, 50, 50, 25]);
  assert.ok(k.avgDays.how.includes('끝난 건수') && k.doneRate.how.includes('접수 건'));
});

ok('3차 — 먼저 볼 순서를 한 번씩만 세어도 순서는 같다', () => {
  const d = sampleData(BASE);
  const s = d.settings;
  const rank = { late: 0, soon: 1, ok: 2, paused: 3, done: 4 } as const;
  const naive = [...d.tickets].sort((a, b) => rank[urgency(a, s, BASE)] - rank[urgency(b, s, BASE)] || slaOf(a, s, BASE).left - slaOf(b, s, BASE).left || a.date.localeCompare(b.date));
  assert.deepEqual(byUrgency(d.tickets, s, BASE).map((t) => t.id), naive.map((t) => t.id));
});

ok('3차 · 4차 — 날을 수로 바꿔 세어도 목표 기한 계산은 하루씩 센 값과 같다(보류가 없는 건은 2차와 한 글자도 다르지 않다)', () => {
  // 2차 판의 계산(날짜를 하루씩 글로 넘기며 센다)을 그대로 옮겨 놓고 견준다. withHolds 를 끄면 2차 판 그대로, 켜면 보류 구간도 고객 대기처럼 뺀다(4차).
  const ref = (t: Ticket, s: Settings, asOf: string, withHolds = true) => {
    const spans = withHolds ? [...t.waits, ...t.holds] : t.waits;
    const inWait = (d: string, end: string) => spans.some((w) => w.from < d && d <= (w.to || end));
    const sla = Math.max(0, t.sla);
    const done = t.status === 'done' && isYmd(t.doneDate);
    const end = done ? t.doneDate : asOf;
    let elapsed = 0, waited = 0;
    if (isYmd(t.date) && isYmd(end)) for (let d = addDays(t.date, 1), i = 0; d <= end && i < 3660; d = addDays(d, 1), i++) { if (!isCounted(d, s)) continue; elapsed++; if (inWait(d, end)) waited++; }
    const net = elapsed - waited;
    const paused = !done && spans.some((w) => !w.to);
    let due: string | null = null;
    if (!paused && isYmd(t.date)) {
      if (sla === 0) due = t.date;
      else for (let i = 0, k = 0, d = t.date; i < 3660; i++) { d = addDays(d, 1); if (!isCounted(d, s) || inWait(d, end)) continue; if (++k === sla) { due = d; break; } }
    }
    return { elapsed, waited, net, sla, left: sla - net, over: Math.max(0, net - sla), paused, due };
  };
  const d = sampleData(BASE);
  const extra: Ticket[] = [
    T({ date: '2024-02-27', sla: 5 }),                                                   // 윤년의 2월 29일을 지난다
    T({ date: '2023-12-29', sla: 400 }),                                                 // 해를 두 번 넘긴다
    T({ date: '2026-12-01', sla: 3, waits: [{ from: '2026-12-02', to: '2026-12-04', note: '' }, { from: '2026-12-03', to: '', note: '' }], status: 'waiting' }),
    T({ date: '2026-12-01', sla: 0 }),
    T({ date: '2026-12-01', sla: 2, status: 'done', doneDate: '2026-11-30' }),           // 완료일이 접수일보다 앞
    T({ date: '', sla: 2 }),
    T({ date: '2026-12-05', sla: 1 }),                                                   // 토요일 접수
    // 4차: 보류 구간 — 풀린 보류, 걸려 있는 보류, 고객 대기와 겹친 보류, 끝난 건의 보류
    T({ date: '2026-12-01', sla: 3, holds: [{ from: '2026-12-02', to: '2026-12-04', note: '' }] }),
    T({ date: '2026-12-01', sla: 3, holds: [{ from: '2026-12-03', to: '', note: '' }], status: 'held', holdPrev: 'working' }),
    T({ date: '2026-11-23', sla: 5, waits: [{ from: '2026-11-24', to: '2026-11-27', note: '' }], holds: [{ from: '2026-11-26', to: '2026-12-02', note: '' }] }),
    T({ date: '2026-11-23', sla: 3, holds: [{ from: '2026-11-24', to: '2026-11-30', note: '' }], status: 'done', doneDate: '2026-12-03' }),
  ];
  const rules = [S(), S({ bizDays: false }), S({ holidays: ['2026-12-25', '2026-11-03', '2024-03-01'] }), S({ bizDays: false, holidays: ['2026-12-25'] })];
  let compared = 0;
  for (const s of rules) for (const asOf of ['2026-12-09', '2026-12-26', '2026-10-01', '2027-03-02']) for (const t of [...d.tickets, ...extra]) {
    assert.deepEqual(slaOf(t, s, asOf), ref(t, s, asOf), `${t.id} ${asOf}`); compared++;
    if (!t.holds.length) assert.deepEqual(slaOf(t, s, asOf), ref(t, s, asOf, false), `2차와 같아야 한다 ${t.id} ${asOf}`);
  }
  assert.equal(compared, 4 * 4 * (d.tickets.length + extra.length));
  assert.ok([...d.tickets, ...extra].filter((t) => t.holds.length).length >= 5, '보류 구간이 있는 건으로도 견줬다');
  // 겹친 날은 한 번만 뺀다: 대기 11-25~27(3일) + 보류 11-27~12-02(영업일 11-27, 11-30, 12-01, 12-02) → 겹친 11-27 은 한 번 = 6일
  const both = extra[extra.length - 2];
  assert.deepEqual([slaOf(both, S(), '2026-12-09').waited, slaOf({ ...both, holds: [] }, S(), '2026-12-09').waited, slaOf({ ...both, waits: [] }, S(), '2026-12-09').waited], [6, 3, 4]);
});

// ── 3차: 2차 데이터 옮기기 ─────────────────────────────────────────

ok('2차 데이터 옮기기 — 요청 · 설정은 한 칸도 바뀌지 않고, 처리방법에 없는 값만 더한다(5판까지 한 번에 온다)', () => {
  assert.equal(DATA_V, 10);
  // scripts/fixtures/v2-sample.json = 2차 커밋(8936d0d)의 sampleData('2026-12-09') 를 그대로 떠 둔 것
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v2-sample.json', import.meta.url), 'utf-8'));
  const before = JSON.parse(JSON.stringify(raw));
  assert.equal(raw.v, 2);
  const m = migrate(raw, BASE);
  assert.ok(m.changed);
  assert.deepEqual(raw, before);                                     // 넣은 데이터를 고치지 않는다
  assert.equal(m.data.v, DATA_V);
  assert.deepEqual(strip7(m.data.tickets), before.tickets);          // 요청 23건 그대로(7판 판정만 더해진다)
  // 설정 그대로 — 4차가 더한 것(제목 행의 필수 표시, 보관 · 덜어 낸 기록 빈 목록)과 6판의 만료 임박 기준일만 다르다
  assert.deepEqual({ ...strip6(m.data.settings), headers: null, archives: null, pruned: null }, { ...before.settings, headers: null, archives: null, pruned: null });
  assert.deepEqual([m.data.settings.headers, m.data.settings.archives, m.data.settings.pruned], [LEDGER_HEADERS, [], []]);
  assert.deepEqual({ ...strip5(m.data.master), methods: null }, { ...before.master, methods: null });
  assert.deepEqual(before.master.methods, ['원격', '유선', '방문']);
  assert.deepEqual(m.data.master.methods, ['방문', '원격', '유선', '메일회신']);
  assert.ok(m.notes.some((x) => x.includes('‘메일회신’') && !x.includes('‘방문’')));   // 더한 값만 알린다
  // 다시 옮기면 그대로다
  const again = migrate(m.data, BASE);
  assert.deepEqual([again.changed, again.notes.length], [false, 0]);
  assert.equal(again.data, m.data);
  // 대장에 나가는 줄 — 처리시작일이 빈 건의 ‘처리시작일’ 칸만 접수일로 채워진다(나머지 칸은 같다)
  const out = ledgerRows(m.data, BASE);
  const sorted = [...before.tickets].sort((a: Ticket, b: Ticket) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));
  sorted.forEach((t: Ticket, i: number) => { assert.equal(out[i][16], t.startDate || t.date); assert.equal(out[i][8], t.hw); });
});

ok('2차 데이터 옮기기 — 쓰던 처리방법은 남고, 처리시작일이 빈 끝난 건과 공휴일 설정을 알린다', () => {
  const d = JSON.parse(JSON.stringify({ ...emptyData(), v: 2 }));
  d.master.methods = ['원격', '택배', '유선'];
  d.settings.ledgerHolidays = true;
  d.tickets = [
    T({ id: 'a', no: 'AS-2612-001', date: '2026-12-01', status: 'done', startDate: '', doneDate: '2026-12-03', method: '택배', result: '교체', hours: 1, dept: '기술지원팀', assignee: '이수진' }),
    T({ id: 'b', no: 'AS-2612-002', date: '2026-12-01', status: 'done', startDate: '', doneDate: '2026-12-03', ledgerFixed: true, daysFixed: 8, delayFixed: '일부지연' }),   // 대장 값 유지 — 다시 세지 않는다
    T({ id: 'c', no: 'AS-2612-003', date: '2026-12-01', status: 'working', startDate: '' }),
  ];
  const m = migrate(d, BASE);
  assert.deepEqual(m.data.master.methods, ['방문', '원격', '유선', '메일회신', '택배']);
  assert.deepEqual(strip7(m.data.tickets), d.tickets);
  assert.equal(m.data.settings.ledgerHolidays, true);                // 켜 둔 설정을 몰래 끄지 않는다
  const recount = m.notes.find((x) => x.includes('접수일부터'))!;
  assert.ok(recount.includes('1건') && recount.includes('AS-2612-001') && !recount.includes('AS-2612-002') && !recount.includes('AS-2612-003'));
  assert.ok(m.notes.some((x) => x.includes('쉬는 날') && x.includes('달라집니다')));
  assert.deepEqual([ledgerVals(m.data.tickets[0], S()).days, ledgerVals(m.data.tickets[1], S()).days], [3, 8]);
  // 처리방법이 이미 네 가지면 그 알림은 없다
  const full = migrate({ ...JSON.parse(JSON.stringify({ ...emptyData(), v: 2 })) }, BASE);
  assert.ok(!full.notes.some((x) => x.includes('처리방법')));
  // 1차 데이터도 한 번에 4차까지 온다
  const v1 = JSON.parse(readFileSync(new URL('./fixtures/v1-sample.json', import.meta.url), 'utf-8'));
  const m1 = migrate(v1, BASE);
  assert.deepEqual([m1.data.v, m1.data.master.methods.includes('메일회신'), m1.data.tickets.length, m1.data.settings.headers], [DATA_V, true, v1.tickets.length, LEDGER_HEADERS]);
});

// ── 3차: 엑셀 파일 읽기 ──────────────────────────────────────────

ok('엑셀 날짜 일련번호 — 1900 체계 · 1904 체계 · 없는 날', () => {
  assert.equal(serialToYmd(1), '1900-01-01');
  assert.equal(serialToYmd(59), '1900-02-28');
  assert.equal(serialToYmd(60), '');                    // 엑셀에만 있는 1900-02-29
  assert.equal(serialToYmd(61), '1900-03-01');
  assert.equal(serialToYmd(45292), '2024-01-01');
  assert.equal(serialToYmd(46365), '2026-12-09');
  assert.equal(serialToYmd(46365.75), '2026-12-09');    // 시각이 붙어 있어도 날짜만
  assert.equal(serialToYmd(45292 - 1462, true), '2024-01-01');
  assert.equal(serialToYmd(0), '');
  assert.equal(serialToYmd(NaN), '');
  assert.equal(toSerial('2026-12-09'), 46365);          // 시험용 파일을 만드는 쪽의 계산과 맞는다
  assert.deepEqual(['yyyy-mm-dd', 'yyyy"년" m"월" d"일"', 'm/d/yyyy', 'h:mm', '[$-412]yyyy.mm.dd'].map(isDateFormat), [true, true, true, true, true]);
  assert.deepEqual(['General', '0', '#,##0.00', '0%', '#,##0 "일"', '@', '[Red]0.0', '0.00E+00'].map(isDateFormat), [false, false, false, false, false, false, false, false]);
  assert.equal(unesc('A &amp; B &lt;C&gt; &quot;D&quot; &#44032;&#xB098; 줄_x000D_&#10;끝'), 'A & B <C> "D" 가나 줄\n끝');
  // 날짜 칸에 일련번호가 글로 들어 있을 때
  assert.deepEqual(['2026-12-09', '46365', '46365.5', '2026-12-09 14:30:00', '2026.12.9 오후 2:30', '120', '99999', ''].map((x) => dateIn(x)), ['2026-12-09', '2026-12-09', '2026-12-09', '2026-12-09', '2026-12-09', '', '', '']);
  assert.equal(dateIn(String(46365 - 1462), true), '2026-12-09');
});

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const FIX_HW = { ...emptyData() };

await okA('엑셀 읽기 — 다른 프로그램이 만든 파일 두 가지(openpyxl · LibreOffice)', async () => {
  for (const name of ['ledger-openpyxl.xlsx', 'ledger-libreoffice.xlsx']) {
    const wb = await openXlsx(fixture(name));
    assert.deepEqual(wb.sheets.map((s) => s.name), ['메모', 'AS대장'], name);
    assert.equal(wb.date1904, false);
    const memo = await wb.read(0);
    assert.deepEqual(memo.rows, [['시험용으로 지어낸 대장입니다'], ['123']], name);
    const sh = await wb.read(1);
    assert.deepEqual(sh.lines, [1, 3, 4, 5, 6, 7, 8, 9], name);              // 2번째 줄은 빈 줄
    assert.deepEqual(sh.rows[1], LEDGER_HEADERS_V3, name);          // 시험용 파일의 제목 행은 3차 모양(‘요청자’에만 표시) 그대로 둔다 — 표시가 달라도 읽히는지 본다
    // 날짜 서식 세 가지(yyyy-mm-dd · yyyy"년" m"월" d"일" · m/d/yyyy)가 모두 날짜로 읽힌다
    assert.deepEqual(sh.rows.slice(2, 7).map((r) => r[0]), ['2026-11-02', '2026-11-04', '2026-11-09', '2026-11-16', '2026-11-20'], name);
    assert.equal(sh.rows[2][8], '키오스크, 월패드', name);
    assert.equal(sh.rows[3][3], '좌석 예약 화면 글자가 작습니다.\n크게 볼 수 있나요?', name);   // 칸 안의 줄바꿈
    assert.equal(sh.rows[4][3], '방문증이 두 장씩 나옵니다 <급함> & 확인 부탁', name);
    assert.deepEqual([sh.rows[2][16], sh.rows[2][17], sh.rows[2][19], sh.rows[2][20]], ['2026-11-02', '2026-11-04', '3', '지연없음'], name);
    assert.deepEqual([sh.rows[3][16] ?? '', sh.rows[3][19], sh.rows[3][20]], ['', '5', '지연없음'], name);   // LibreOffice 판은 수식이 계산해 둔 값
    // 대장으로 읽기
    const p = parseLedgerTable(sh.rows, FIX_HW, { lines: sh.lines, date1904: wb.date1904 });
    assert.deepEqual([p.headerFound, p.headerLine, p.total, p.rows.length], [true, 3, 6, 5], name);
    assert.deepEqual(p.skipped.map((s) => [s.line, s.kind]), [[9, 'date']], name);
    assert.deepEqual(p.rows.map((t) => t.status), ['done', 'done', 'working', 'held', 'done'], name);
    assert.deepEqual(p.rows.filter((t) => t.ledgerFixed).map((t) => [t.daysFixed, t.delayFixed, t.customerOk, t.fit]), [[3, '지연없음', '확인', '적합'], [5, '지연없음', '미확인', '부적합'], [1, '지연없음', '확인', '적합']], name);
    assert.equal(p.startFilled, 1, name);
    assert.deepEqual(p.unknown.filter((u) => u.kind === 'hw').map((u) => [u.name, u.scope, u.count]), [['키오스크', '가상 상사', 1], ['월패드', '가상 상사', 1], ['키오스크', '가상 병원', 1], ['회의실 패널', '가상 학원', 1]], name);
    const back = applyLedger(FIX_HW, p, {}, uid);
    assert.deepEqual(back.tickets.map((t) => t.no), ['AS-2611-001', 'AS-2611-002', 'AS-2611-003', 'AS-2611-004', 'AS-2611-005'], name);
    assert.deepEqual(back.tickets.map((t) => t.method), ['방문', '원격', '', '', '메일회신'], name);
    assert.equal(ledgerRows(back, BASE)[0][8], '키오스크, 월패드', name);
  }
});

await okA('엑셀 읽기 — 가상 대장 1,500줄: 건수 · 날짜 · 쉼표 장비 · 미입력 항목 · 대장 값 · 번호 · 저장 크기', async () => {
  const N = 1500;
  const made = ledgerWorkbook(N);
  const t0 = performance.now();
  const wb = await openXlsx(new Uint8Array(made));
  assert.deepEqual(wb.sheets.map((s) => s.name), ['안내', 'AS대장']);
  // 첫 시트는 대장이 아니다(제목 행 없음) — 화면은 제목 행이 있는 첫 시트를 고른다
  const guide = await wb.read(0);
  assert.equal(parseLedgerTable(guide.rows, emptyData(), { lines: guide.lines }).headerFound, false);
  const sh = await wb.read(1);
  const t1 = performance.now();
  assert.equal(sh.rows.length, N + 2);                               // 제목 줄 + 제목 행 + 1,500줄(빈 줄은 뺀다)
  assert.deepEqual([sh.lines[0], sh.lines[1], sh.lines[2], sh.lines[N + 1]], [1, 3, 4, N + 3]);
  const d = emptyData();
  const p = parseLedgerTable(sh.rows, d, { lines: sh.lines, date1904: wb.date1904 });
  const t2 = performance.now();
  assert.deepEqual([p.headerFound, p.headerLine, p.total, p.rows.length, p.skipped.length, p.renumbered.length], [true, 3, N, N, 0, 0]);
  const src = fixtureRows(N);
  const cellText = (c: Cell): string => (c == null ? '' : typeof c === 'object' ? ('date' in c ? c.date : c.inline) : String(c));
  // 날짜 — 서식이 날짜인 일련번호든, 글(2024.1.5)로 적은 줄이든 같은 모양으로
  p.rows.forEach((t, i) => {
    const want = cellText(src[i][0]);
    assert.equal(t.date, /^\d{4}-/.test(want) ? want : normDate(want), `${i}번째 줄 접수일`);
    assert.equal(t.doneDate, cellText(src[i][17]), `${i}번째 줄 처리완료일`);
    assert.equal(t.startDate, cellText(src[i][16]) || t.date, `${i}번째 줄 처리시작일`);
    assert.equal(t.content, cellText(src[i][3]), `${i}번째 줄 요청내용`);   // 줄바꿈 · & · < 가 든 글, 공유 글자를 쓰지 않은 글
    assert.equal(t.hw, cellText(src[i][8]), `${i}번째 줄 H/W`);
    assert.equal(t.kind, cellText(src[i][7]), `${i}번째 줄 구분`);
  });
  assert.equal(p.rows.filter((t) => /^\d{4}\.\d/.test(cellText(src[p.rows.indexOf(t)][0]))).length, 115);   // 글로 적은 날짜 115줄
  assert.equal(p.rows.filter((t) => splitEquip(t.hw).length === 2).length, 150);                              // 쉼표로 이은 두 대
  assert.equal(p.rows.filter((t) => !t.hw).length, 375);                                                      // H/W 미입력 항목
  assert.equal(p.rows.filter((t) => !t.kind).length, 214);                                                    // ‘구분’ 미입력 항목
  assert.equal(p.startFilled, 167);                                                                          // 처리시작일 미입력 항목
  assert.deepEqual(['done', 'working', 'held'].map((s) => p.rows.filter((t) => t.status === s).length), [1440, 30, 30]);
  // 끝난 1,440건은 대장에 적혀 있던 ‘SLA(일)’을 그대로 둔다(날짜로 다시 센 값과 다른 줄이 있다)
  const done = p.rows.filter((t) => t.status === 'done');
  assert.ok(done.every((t) => t.ledgerFixed && t.daysFixed === (p.rows.indexOf(t) % 6) + 1));
  assert.ok(done.some((t) => networkDays(t.startDate, t.doneDate) !== t.daysFixed));
  assert.ok(done.every((t) => ledgerVals(t, d.settings).days === t.daysFixed && ledgerVals(t, d.settings).fixed));
  // 기준에 없는 이름 — 고객사 40곳, 장비는 고객사마다 따로
  assert.equal(p.unknown.filter((u) => u.kind === 'customer').length, 40);
  assert.equal(p.unknown.filter((u) => u.kind === 'dept').length, 0);
  // 넣기
  const back = applyLedger(d, p, {}, uid);
  const t3 = performance.now();
  assert.equal(back.tickets.length, N);
  assert.equal(new Set(back.tickets.map((t) => t.no)).size, N);                                              // 번호가 겹치지 않는다
  assert.equal(new Set(back.tickets.map((t) => t.id)).size, N);
  assert.equal(back.master.customers.length, 40);
  assert.ok(back.master.equips.every((e) => !/[,，]/.test(e.name)));                                          // 쉼표가 든 장비 이름이 생기지 않는다
  assert.equal(strays(back).length, 0);
  // 번호 — 한 건씩 nextNo 로 붙인 것과 같다
  const slow: Ticket[] = [];
  for (const t of p.rows.slice(0, 120)) slow.push({ ...t, no: nextNo(slow, t.date) });
  assert.deepEqual(back.tickets.slice(0, 120).map((t) => t.no), slow.map((t) => t.no));
  // 대장으로 다시 내보내면 1,500줄, H/W 는 한 칸
  const out = ledgerRows(back, BASE);
  assert.equal(out.length, N);
  assert.equal(out.filter((r) => r[8].includes(', ')).length, 150);
  // 같은 파일을 한 번 더 올리면 모두 ‘이미 있음’
  const again = parseLedgerTable(sh.rows, back, { lines: sh.lines });
  assert.deepEqual([again.rows.length, again.skipped.length, again.skipped.every((s) => s.kind === 'dup')], [0, N, true]);
  // 저장 크기 — 최대 용량 안에 든다
  const chars = sizeOf('ahp05_data', back);
  const room = roomFor(0, 0, chars);
  assert.ok(room.fits && !room.near, `저장 크기 ${chars}`);
  const sum0 = performance.now();
  summarize(back, BASE); kpiOf(back, '2025-Q3'); byUrgency(back.tickets.filter((t) => t.status !== 'done'), back.settings, BASE);
  const sum1 = performance.now();
  console.log(`    1,500줄: 파일 ${made.length}바이트 · 풀어 읽기 ${Math.round(t1 - t0)}ms · 대장으로 읽기 ${Math.round(t2 - t1)}ms · 넣기 ${Math.round(t3 - t2)}ms · 집계 ${Math.round(sum1 - sum0)}ms · 저장 ${chars}자(${fmtSize(chars)}, 최대 용량의 ${room.pct}%)`);
});

await okA('엑셀 읽기 — 제목 행 찾기 · 접수번호 겹침 · 건너뛴 사유 · 1904 날짜 체계', async () => {
  const d = emptyData();
  d.tickets = [T({ id: 'old', no: 'AS-2612-001', date: '2026-12-01', content: '이미 있는 요청' })];
  const row = (date: Cell, text: string, extra: Partial<Record<number, Cell>> = {}): Cell[] => { const r: Cell[] = [date, '가상 상사', '담당자', text, null, null, '전화', '기타', null, null, '오류', '일반', null, null, null, '접수', null, null, null, null, null, null, null, null, null, null, null]; for (const [k, v] of Object.entries(extra)) r[Number(k)] = v as Cell; return r; };
  const head = [...FIX_HEADERS, '접수번호'];
  const made = buildXlsx([{ name: '대장', rows: [
    ['AS 대장'], ['2026년'], null, head,
    row({ date: '2026-12-01' }, '번호가 이미 있는 줄', { 26: 'AS-2612-001' }),
    row({ date: '2026-12-01' }, '새 번호', { 26: 'AS-2612-007' }),
    row({ date: '2026-12-02' }, '파일 안에서 번호가 겹침', { 26: 'AS-2612-007' }),
    row({ date: '2026-12-02' }, '번호 없음'),
    row('날짜 아님', '접수일을 읽을 수 없는 줄'),
    row({ date: '2026-12-03' }, '고객사가 빈 줄', { 1: null }),
    row({ date: '2026-12-03' }, '', {}),
    row({ date: '2026-12-03' }, '완료인데 완료일 없음', { 15: '처리완료' }),
    row({ date: '2026-12-01' }, '이미 있는 요청', { 1: '한빛정밀' }),
  ] }], { date1904: true });
  const wb = await openXlsx(new Uint8Array(made));
  assert.equal(wb.date1904, true);
  const sh = await wb.read(0);
  const p = parseLedgerTable(sh.rows, d, { lines: sh.lines, date1904: wb.date1904 });
  assert.deepEqual([p.headerFound, p.headerLine, p.total, p.rows.length], [true, 4, 9, 4]);   // 제목 두 줄 · 빈 줄 아래의 제목 행
  assert.deepEqual(p.rows.map((t) => t.date), ['2026-12-01', '2026-12-01', '2026-12-02', '2026-12-02']);   // 1904 체계의 일련번호
  assert.deepEqual(p.skipped.map((s) => [s.line, s.kind]), [[9, 'date'], [10, 'customer'], [11, 'content'], [12, 'done'], [13, 'dup']]);
  assert.deepEqual(p.renumbered, [{ line: 5, no: 'AS-2612-001' }, { line: 7, no: 'AS-2612-007' }]);
  const back = applyLedger(d, p, {}, uid);
  assert.deepEqual(back.tickets.map((t) => t.no), ['AS-2612-001', 'AS-2612-008', 'AS-2612-007', 'AS-2612-009', 'AS-2612-010']);   // 겹친 번호는 새 번호, 파일의 번호는 그대로
  // 붙여 넣은 글도 같은 규칙으로 제목 행을 찾는다
  const pasted = parseLedger(toTsv([['AS 대장'], LEDGER_HEADERS, ['2026-12-05', '가상 상사', '담당자', '붙여 넣은 줄']]), d);
  assert.deepEqual([pasted.headerFound, pasted.headerLine, pasted.rows.length], [true, 2, 1]);
  // 제목 행이 처음 20줄 안에 없으면 찾지 않는다(칸 순서대로 읽는다)
  const far = parseLedgerTable([...Array.from({ length: HEAD_SCAN }, () => ['안내']), LEDGER_HEADERS], d);
  assert.equal(far.headerFound, false);
});

await okA('엑셀 읽기 — 엑셀 파일이 아니면 사유을 알리고 멈춘다', async () => {
  const fails = async (buf: Uint8Array, word: string) => { await assert.rejects(() => openXlsx(buf), (e: unknown) => e instanceof XlsxError && e.message.includes(word)); };
  await fails(new TextEncoder().encode('접수일\t고객사\n2026-12-01\t가상 상사\n'), '엑셀 파일(.xlsx)이 아닙니다');
  await fails(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]), '옛 형식(.xls)');
  await fails(new Uint8Array(0), '엑셀 파일(.xlsx)이 아닙니다');
  const good = new Uint8Array(ledgerWorkbook(3));
  await fails(good.slice(0, good.length - 40), '엑셀 파일(.xlsx)이 아닙니다');             // 끝이 잘린 파일
  // zip 이지만 엑셀 통합 문서가 아닌 것
  await fails(new Uint8Array(zip([{ name: 'memo.txt', data: Buffer.from('메모') }])), '시트 목록을 찾지 못했습니다');
  assert.equal((await (await openXlsx(good)).read(1)).rows.length, 5);
});

ok('저장 공간 — 크기를 계산해 들어가는지 · 가까운지 · 넘는지 가른다', () => {
  assert.equal(sizeOf('k', { a: 1 }), 1 + '{"a":1}'.length);
  assert.equal(sizeOf('ahp05_data', '가나다'), 10 + 5);              // 한글도 한 글자로 센다(따옴표 2개 포함)
  assert.deepEqual(roomFor(1000, 400, 900, 2000), { now: 1000, after: 1500, quota: 2000, pct: 75, fits: true, near: false });
  assert.deepEqual([roomFor(1000, 400, 1100, 2000).near, roomFor(1000, 400, 1100, 2000).fits], [true, true]);
  assert.deepEqual([roomFor(1000, 400, 1400, 2000).fits, roomFor(1000, 400, 1401, 2000).fits], [true, false]);   // 한도 바로 그 값까지
  assert.equal(roomFor(100, 500, 50, 2000).after, 50);                // 옛 값이 더 커도 음수가 되지 않는다
  assert.equal(QUOTA_CHARS, 5 * 1024 * 1024);
  assert.deepEqual([fmtSize(1048576), fmtSize(524288), fmtSize(1024), fmtSize(1)], ['2MB', '1MB', '2KB', '1KB']);
  assert.deepEqual([fmtBytes(137804), fmtBytes(9614)], ['0.1MB', '9KB']);
});

// 화면에 내는 AI 요청문은 채점기 60점 이상(수업 사이트의 엔진을 시험에서만 빌려 쓴다)
// ── 4차 ─────────────────────────────────────────────────────────

ok('4차 — ‘보류’도 목표 기한을 멈춘다(고객 대기와 같은 방식), 대장에 나가는 값은 그대로', () => {
  const s = S();
  // 12-01(화) 접수 · 목표 3일. 12-09(수) 기준 영업일 6일이 지났다
  const t0 = T({ date: '2026-12-01', sla: 3 });
  assert.deepEqual([slaOf(t0, s, BASE).net, slaOf(t0, s, BASE).over, slaOf(t0, s, BASE).due], [6, 3, '2026-12-04']);
  // 12-02 에 보류 → 건 다음 날부터 멈춘다
  const h = move(t0, 'held', '2026-12-02', '부품 대기');
  assert.ok(h.ok);
  if (!h.ok) return;
  const held = slaOf(h.t, s, BASE);
  assert.deepEqual([held.elapsed, held.waited, held.net, held.over, held.paused, held.due], [6, 5, 1, 0, true, null]);
  assert.equal(urgency(h.t, s, BASE), 'paused');
  assert.deepEqual(slaOf(h.t, s, '2026-12-30').net, 1);                     // 날이 더 지나도 소요일은 늘지 않는다
  assert.equal(ledgerRow(h.t, s, BASE)[15], '보류');                         // 대장의 상태는 그대로 ‘보류’
  // 12-04 에 풀면 12-03 · 12-04 이틀을 빼고 다시 센다 → 기한은 12-08
  const r = move(h.t, 'received', '2026-12-04');
  assert.ok(r.ok);
  if (!r.ok) return;
  const rel = slaOf(r.t, s, BASE);
  assert.deepEqual([rel.elapsed, rel.waited, rel.net, rel.over, rel.paused, rel.due], [6, 2, 4, 1, false, '2026-12-08']);
  assert.equal(urgency(r.t, s, BASE), 'late');
  assert.equal(ledgerRow(r.t, s, BASE, true)[31], '2');                     // 추가 항목 ‘기한 멈춤(일)’
  assert.equal(LEDGER_EXTRA[5], '기한 멈춤(일)');
  // 끝난 건 — 보류로 둔 날을 빼고 넘겼는지 본다. 대장의 ‘SLA(일)’ · ‘지연여부’는 보류와 상관없다
  const done = T({ date: '2026-11-23', sla: 3, status: 'done', startDate: '2026-11-23', doneDate: '2026-12-03', holds: [{ from: '2026-11-24', to: '2026-11-30', note: '' }] });
  assert.deepEqual([slaOf(done, s, BASE).waited, slaOf(done, s, BASE).over, slaOf({ ...done, holds: [] }, s, BASE).over], [4, 1, 5]);
  assert.deepEqual(ledgerVals(done, s), ledgerVals({ ...done, holds: [] }, s));
  assert.deepEqual(ledgerRow(done, s, BASE), ledgerRow({ ...done, holds: [] }, s, BASE));
  // 고객 대기 중에 보류를 걸어도(두 구간이 함께 열려 있어도) 하루를 두 번 빼지 않는다
  const w = move(t0, 'waiting', '2026-12-02');
  const wh = w.ok ? move(w.t, 'held', '2026-12-03') : w;
  assert.ok(wh.ok);
  if (wh.ok) assert.deepEqual([slaOf(wh.t, s, BASE).waited, slaOf(wh.t, s, BASE).net, slaOf(wh.t, s, BASE).paused], [5, 1, true]);
  // 현황 — 보류 건은 ‘고객 대기’ 수에 섞이지 않는다
  const sum = summarize({ ...emptyData(), tickets: [{ ...h.t, id: 'h' }, ...(w.ok ? [{ ...w.t, id: 'w', no: 'AS-2612-002' }] : [])] }, BASE);
  assert.deepEqual([sum.paused.map((x) => x.id), sum.held.map((x) => x.id), sum.late.length], [['w'], ['h'], 0]);
  // 주간 리포트 글도 같은 말을 한다
  const text = weeklyText(weekOf(sampleData(BASE), '2026-12-07', BASE), sampleData(BASE), BASE);
  assert.ok(/5\. 보류 \d+건 \(목표 기한 계산을 멈춘 건\)/.test(text) && text.includes('고객 대기 · 보류 기간 제외') && !text.includes('목표 기한은 계속'));
});

ok('4차 — 대장 제목 행: 필수 일곱 칸에 모두 같은 표시(*), 표시가 있든 없든 읽는다', () => {
  assert.equal(REQUIRED_MARK, '*');
  assert.deepEqual(REQUIRED_HEADS, ['접수일', '고객사', '요청자', '요청내용', '요청유형', '접수자', '이관자']);
  const starred = LEDGER_HEADERS.filter((h) => h.endsWith('*'));
  assert.deepEqual(starred, REQUIRED_HEADS.map((h) => h + '*'));
  assert.ok(LEDGER_HEADERS.every((h) => !h.slice(0, -1).includes('*')));
  assert.deepEqual(LEDGER_HEADERS.map((h) => h.replace('*', '')), LEDGER_HEADERS_V3.map((h) => h.replace('*', '')));   // 항목명과 순서는 그대로
  assert.deepEqual([defaultSettings().headers, emptyData().settings.headers, sampleData(BASE).settings.headers], [LEDGER_HEADERS, LEDGER_HEADERS, LEDGER_HEADERS]);
  assert.deepEqual(ledgerHead(S()).slice(0, 4), ['접수일*', '고객사*', '요청자*', '요청내용*']);
  const d = sampleData(BASE);
  const empty = { ...d, tickets: [] };
  const rows = ledgerRows(d, BASE);
  const plain = LEDGER_HEADERS.map((h) => h.replace('*', ''));
  const variants: Record<string, string[]> = {
    '4차(일곱 칸에 *)': LEDGER_HEADERS,
    '3차(요청자에만 *)': LEDGER_HEADERS_V3,
    '표시 없음': plain,
    '모든 칸에 *': plain.map((h) => h + '*'),
    '전각 ＊ · 띄어 씀': plain.map((h) => (REQUIRED_HEADS.includes(h) ? `${h} ＊` : h)),
  };
  for (const [name, head] of Object.entries(variants)) {
    const p = parseLedger(toTsv([head, ...rows]), empty);
    assert.deepEqual([p.headerFound, p.rows.length, p.skipped.length], [true, rows.length, 0], name);
    assert.deepEqual(ledgerRows(applyLedger(empty, p, {}, uid), BASE), rows, name);
  }
});

ok('4차 — 접수번호는 AS대장 26개 항목 뒤 추가 항목의 첫 칸, 다시 올리면 같은 건으로 알아본다', () => {
  const d = sampleData(BASE);
  const wideSet = { ...d.settings, ledgerExtra: true };
  const head = ledgerHead(wideSet);
  assert.deepEqual([head.length, head.indexOf(NO_HEADER), NO_HEADER], [32, 26, '접수번호']);
  assert.ok(!ledgerHead(d.settings).includes(NO_HEADER));
  assert.ok(ledgerRows(d, BASE).every((r) => !r.some((c) => /^AS-\d{4}-\d{3}$/.test(c))));   // 26개 항목에는 번호가 없다
  const wide = ledgerRows(d, BASE, '', '', true);
  // ① 그대로 다시 올리면 한 건도 늘지 않는다
  const same = parseLedger(toTsv([head, ...wide]), d);
  assert.deepEqual([same.rows.length, same.skipped.length, new Set(same.skipped.map((x) => x.kind)).size, same.skipped[0].kind, same.renumbered.length], [0, 23, 1, 'same', 0]);
  assert.deepEqual(applyLedger(d, same, {}, uid).tickets, d.tickets);
  // ② 파일에서 요청내용 · 요청자를 고쳐 올려도 같은 건이다(겹쳐 들어가지 않고, 덮어쓰지도 않는다)
  const edited = wide.map((r) => r.map((c, i) => (i === 3 ? c + ' (파일에서 고침)' : i === 2 ? c + ' 님' : c)));
  const p2 = parseLedger(toTsv([head, ...edited]), d);
  assert.deepEqual([p2.rows.length, p2.skipped.filter((x) => x.kind === 'same').length], [0, 23]);
  assert.ok(p2.skipped.every((x) => x.why.includes('덮어쓰지 않습니다') && x.why.includes('요청내용이 지금 데이터와 다릅니다')));
  assert.ok(!same.skipped.some((x) => x.why.includes('다릅니다')));
  assert.deepEqual(applyLedger(d, p2, {}, uid).tickets, d.tickets);
  // 견줌: 접수번호 칸이 없으면(26개 항목) 고친 줄은 새 건으로 읽힌다 — 번호가 있어야 같은 건임을 안다
  const p26 = parseLedger(toTsv([ledgerHead(d.settings), ...edited.map((r) => r.slice(0, 26))]), d);
  assert.equal(p26.rows.length, 23);
  // ③ 제목 행 없이 32개 항목을 붙여도 27번째 칸의 번호를 읽는다
  const bare = parseLedger(toTsv(edited), d);
  assert.deepEqual([bare.headerFound, bare.rows.length, bare.skipped.filter((x) => x.kind === 'same').length], [false, 0, 23]);
  // ④ 번호는 같은데 접수일이나 고객사가 다르면 다른 건이다 — 넣되 새 번호를 붙인다(3차와 같다)
  const one = wide[0];
  const otherDay = one.map((c, i) => (i === 0 ? '2026-12-08' : i === 3 ? '다른 날의 다른 요청' : c));
  const otherCust = one.map((c, i) => (i === 1 ? d.master.customers.find((x) => x.name !== one[1])!.name : i === 3 ? '다른 고객사의 요청' : i === 8 || i === 9 ? '' : c));
  const p4 = parseLedger(toTsv([head, otherDay, otherCust]), d);
  assert.deepEqual([p4.rows.length, p4.skipped.length, p4.renumbered.map((x) => x.no)], [2, 0, [one[26], one[26]]]);
  const b4 = applyLedger(d, p4, {}, uid);
  assert.deepEqual([b4.tickets.length, new Set(b4.tickets.map((t) => t.no)).size], [25, 25]);
  // ⑤ 고객사를 다른 이름(별칭)으로 적어 둔 줄도 같은 건으로 본다
  const c0 = d.master.customers.find((x) => x.name === one[1])!;
  const withAlias = { ...d, master: { ...d.master, customers: d.master.customers.map((x) => (x.id === c0.id ? { ...x, aliases: [...x.aliases, '옛 이름 상사'] } : x)) } };
  const p5 = parseLedger(toTsv([head, one.map((c, i) => (i === 1 ? '옛 이름 상사' : c))]), withAlias);
  assert.deepEqual([p5.rows.length, p5.skipped[0].kind], [0, 'same']);
  // ⑥ 빈 대장에 올리면 번호가 그대로 되살아난다
  const empty = { ...d, tickets: [] };
  const back = applyLedger(empty, parseLedger(toTsv([head, ...wide]), empty), {}, uid);
  assert.deepEqual(back.tickets.map((t) => t.no).sort(), d.tickets.map((t) => t.no).sort());
  assert.deepEqual(parseLedger(toTsv([head, ...ledgerRows(back, BASE, '', '', true)]), back).rows.length, 0);
});

ok('4차 — S/W 도 여러 개: 쉼표로 이어 한 칸에 내보내고, 쉼표로 나눠 읽는다(옛 한 개짜리 값은 한 개 목록)', () => {
  const s = S();
  // 옛 데이터의 한 개짜리 값은 그대로 한 개 목록이다
  assert.deepEqual([splitEquip('좌석예약 관리자 웹'), joinEquip(['좌석예약 관리자 웹']), ledgerRow(T({ sw: '좌석예약 관리자 웹' }), s, BASE)[9]], [['좌석예약 관리자 웹'], '좌석예약 관리자 웹', '좌석예약 관리자 웹']);
  assert.equal(ledgerRow(T({ sw: joinEquip(['관리자 웹 2.0', '알림 앱 1.3']) }), s, BASE)[9], '관리자 웹 2.0, 알림 앱 1.3');
  // 예시 데이터에 S/W 두 개짜리 요청이 있고, 대장에 한 칸으로 나간다
  const sd = sampleData(BASE);
  const two = sd.tickets.filter((t) => splitEquip(t.sw).length === 2);
  assert.equal(two.length, 1);
  assert.equal(ledgerRows(sd, BASE).find((r) => r[3] === two[0].content)![9], '좌석예약 관리자 웹, 좌석예약 알림 앱 2.1');
  assert.equal(strays(sd).length, 0);
  // 가져오기 — 나눠 읽어 S/W 마다 기준 정보에 맞춘다
  const d = emptyData();
  d.master.customers = [{ id: 'c1', name: '가상 상사', aliases: [] }];
  d.master.equips = [{ id: 'e1', customer: '가상 상사', kind: 'sw', name: '관리자 웹 2.0', location: '', detail: '', aliases: ['webadmin 2.0'] }];
  const line = (sw: string, text: string) => ['2026-12-01', '가상 상사', '담당자', text, '', '', '전화', '기타', '', sw, '오류', '일반', '', '', '', '접수', '', '', '', '', '', '', '', '', '', ''];
  const p = parseLedger(toTsv([LEDGER_HEADERS, line('WebAdmin 2.0 , 알림 앱 1.3', '두 개'), line('알림 앱 1.3', '한 개'), line('', '없음')]), d);
  assert.deepEqual(p.rows.map((x) => x.sw), ['WebAdmin 2.0, 알림 앱 1.3', '알림 앱 1.3', '']);
  assert.deepEqual(p.unknown.map((u) => [u.kind, u.name, u.count]), [['sw', '알림 앱 1.3', 2]]);
  const back = applyLedger(d, p, {}, uid);
  assert.deepEqual(back.tickets.map((t) => t.sw), ['관리자 웹 2.0, 알림 앱 1.3', '알림 앱 1.3', '']);
  assert.deepEqual(back.master.equips.map((e) => [e.kind, e.name]), [['sw', '관리자 웹 2.0'], ['sw', '알림 앱 1.3']]);   // ‘관리자 웹 2.0, 알림 앱 1.3’이라는 S/W 가 생기지 않는다
  assert.equal(ledgerRows(back, BASE)[0][9], '관리자 웹 2.0, 알림 앱 1.3');
  // 기준 정보 — 여러 개 가운데 그 S/W 만 센다 · 바꾼다, 이름에 쉼표는 받지 않는다
  const [web, app] = back.master.equips;
  assert.deepEqual([usedBy(back, 'equip', web.id), usedBy(back, 'equip', app.id)], [1, 2]);
  const r = rename(back, 'equip', app.id, '알림 앱 1.4');
  assert.ok(r.ok && r.data.tickets.map((t) => t.sw).join(' | ') === '관리자 웹 2.0, 알림 앱 1.4 | 알림 앱 1.4 | ');
  const comma = rename(back, 'equip', app.id, '알림 앱, 1.4');
  assert.ok(!comma.ok && comma.why === COMMA_WHY && COMMA_WHY.includes('쉼표'));
  const odd = { ...back, tickets: [{ ...back.tickets[0], sw: '관리자 웹 2.0, 모르는 앱 9' }] };
  const st = strays(odd);
  assert.deepEqual(st.map((x) => [x.kind, x.name]), [['sw', '모르는 앱 9']]);
  assert.equal(fixStray(odd, st[0], '알림 앱 1.3', uid).tickets[0].sw, '관리자 웹 2.0, 알림 앱 1.3');
  // AI 결과 — 여러 개를 쉼표로 적어도 통과하고, 하나라도 기준에 없으면 떨어진다
  const c0 = sd.master.customers[0].name;
  const multi = (sw: string) => ['접수일: 2026-12-09', `고객사: ${c0}`, '요청자: 전산 담당', '요청내용: 관리자 웹과 알림 앱에서 예약 알림이 가지 않는다.', '위치: 본관', '상세위치: 확인 필요', '요청 경로: 메일', '구분: 좌석예약시스템', 'H/W: 없음', `S/W: ${sw}`, '요청유형: 오류', '우선순위: 일반', '확인 필요 목록', '- 상세위치: 원문에 없음'].join('\n');
  const swCheck = (text: string) => runChecks(text, extractChecks(RAW, sd, BASE)).find((c) => c.id === 'sw')!.pass;
  assert.deepEqual([swCheck(multi('좌석예약 관리자 웹, 좌석예약 알림 앱 2.1')), swCheck(multi('좌석예약 관리자 웹')), swCheck(multi('없음')), swCheck(multi('좌석예약 관리자 웹, 없는 앱 7')), swCheck(multi('회의실예약 관리자 웹'))], [true, true, true, false, false]);
  assert.equal(fillFromExtract(multi('좌석예약 관리자 웹, 좌석예약 알림 앱 2.1'), sd).sw, '좌석예약 관리자 웹, 좌석예약 알림 앱 2.1');
  assert.equal(fillFromExtract(multi('좌석예약 관리자 웹, 없는 앱 7'), sd).sw, '좌석예약 관리자 웹');
  assert.ok(extractPrompt(RAW, sd, BASE).includes('H/W 나 S/W 가 여러 개면'));
});

ok('4차 — 기준 정보 일괄 등록: 새로 · 이미 있음 · 건너뜀을 가르고, 있던 값은 바꾸지 않는다', () => {
  const d = emptyData();
  d.master.customers = [{ id: 'c1', name: '가상 상사', aliases: [] }];
  d.master.equips = [{ id: 'e1', customer: '가상 상사', kind: 'hw', name: '키오스크 K-1', location: '본관', detail: '로비', aliases: ['KIOSK'] }];
  d.tickets = [T({ customer: '가상 상사', hw: '키오스크 K-1' })];
  const before = JSON.parse(JSON.stringify(d));
  assert.deepEqual(BULK_ORDER, ['고객사', '종류', '장비 이름', '위치', '상세위치', '다른 이름']);
  const table = [
    ['설치장비 목록'],
    BULK_ORDER,
    ['가상 상사', 'H/W', '키오스크 K-1', '별관', '2층', ''],          // 이미 있음(위치가 달라도 고치지 않는다)
    ['(주)가상상사', 'hw', 'kiosk', '', '', ''],                       // 고객사 · 장비 모두 다른 표기 — 이미 있음
    ['가상 상사', 'S/W', '예약 관리자 웹 2.1', '', '', '관리자웹, 예약 관리자 웹 2.1'],
    ['가상 상사', 'S/W', '예약 관리자 웹 2.1', '', '', ''],            // 이 표의 앞 줄과 겹침
    ['새 학원', '', '출입 패널 P-3', '1층', '현관', ''],               // 종류가 비면 H/W, 고객사도 새로
    ['새 학원', 'S/W', '', '', '', ''],                                // 장비 이름이 비면 고객사만 — 앞 줄에서 이미 올림
    ['두 번째 의원', '', '', '', '', ''],                              // 고객사만 새로
    ['가상 상사', 'H/W', '패널, 대형', '', '', ''],                    // 이름에 쉼표
    ['가상 상사', '펌웨어', '제어 모듈', '', '', ''],                  // 읽을 수 없는 종류
    ['', 'H/W', '주인 없는 장비', '', '', ''],                         // 고객사가 빈 줄
    ['', '', '', '', '', ''],                                          // 빈 줄은 세지 않는다
    ['가상 상사', 'S/W', '키오스크 K-1', '', '', ''],                  // 같은 이름이라도 종류가 다르면 다른 장비
  ];
  const plan = planBulk(table, d);
  assert.deepEqual([plan.headerFound, plan.headerLine, plan.total, plan.newCustomers, plan.newEquips, plan.exists, plan.skipped, plan.kindGuessed], [true, 2, 11, ['새 학원', '두 번째 의원'], 3, 4, 3, 1]);
  assert.deepEqual(plan.rows.map((r) => [r.line, r.action]), [[3, 'exists'], [4, 'exists'], [5, 'equip'], [6, 'exists'], [7, 'equip'], [8, 'exists'], [9, 'customer'], [10, 'skip'], [11, 'skip'], [12, 'skip'], [14, 'equip']]);
  const why = (line: number) => plan.rows.find((r) => r.line === line)!.why;
  assert.ok(why(3).includes('이미 있는 H/W') && why(4).includes('다른 이름') && why(6).includes('앞 줄') && why(8).includes('앞 줄'));
  assert.ok(why(10).includes('쉼표') && why(11).includes('종류') && why(11).includes('펌웨어') && why(12).includes('고객사가 비어'));
  assert.deepEqual(plan.rows.find((r) => r.line === 4)!.customer, '가상 상사');
  assert.deepEqual([plan.rows.find((r) => r.line === 7)!.newCustomer, plan.rows.find((r) => r.line === 5)!.newCustomer], [true, false]);
  assert.deepEqual(d, before);                                           // 읽기만으로는 데이터가 바뀌지 않는다
  const out = applyBulk(d, plan, uid);
  assert.deepEqual(d, before);
  assert.deepEqual(out.master.customers.map((c) => c.name), ['가상 상사', '새 학원', '두 번째 의원']);
  assert.deepEqual(out.master.customers[0], before.master.customers[0]);
  assert.deepEqual(out.master.equips[0], before.master.equips[0]);       // 있던 장비는 위치도 그대로
  assert.deepEqual(out.master.equips.slice(1).map((e) => [e.customer, e.kind, e.name, e.location, e.detail, e.aliases]), [
    ['가상 상사', 'sw', '예약 관리자 웹 2.1', '', '', ['관리자웹']],       // 제 이름과 같은 ‘다른 이름’은 버린다
    ['새 학원', 'hw', '출입 패널 P-3', '1층', '현관', []],
    ['가상 상사', 'sw', '키오스크 K-1', '', '', []],
  ]);
  assert.equal(new Set([...out.master.customers, ...out.master.equips].map((x) => x.id)).size, out.master.customers.length + out.master.equips.length);
  assert.deepEqual([out.tickets, out.settings, out.master.depts, out.master.kinds], [d.tickets, d.settings, d.master.depts, d.master.kinds]);
  assert.equal(strays(out).length, 0);
  // 같은 표를 한 번 더 올려도 늘지 않는다 — 미리보기에서도, 미리 본 뒤 넣는 순간에도
  const again = planBulk(table, out);
  assert.deepEqual([again.newCustomers, again.newEquips, again.exists, again.skipped], [[], 0, 8, 3]);
  assert.deepEqual(applyBulk(out, plan, uid).master, out.master);
  // 제목 행이 없으면 정해 둔 순서로, 제목 행이 있으면 항목명으로(순서가 달라도) 읽는다
  const bare = planBulk([['가상 상사', 'S/W', '알림 앱 3.0']], d);
  assert.deepEqual([bare.headerFound, bare.newEquips, bare.rows[0].kind, bare.rows[0].line], [false, 1, 'sw', 1]);
  const swapped = planBulk([['장비명', '고객사명', '구분'], ['알림 앱 3.0', '가상 상사', '소프트웨어']], d);
  assert.deepEqual([swapped.headerFound, swapped.newEquips, swapped.rows[0].kind, swapped.rows[0].name, swapped.rows[0].customer], [true, 1, 'sw', '알림 앱 3.0', '가상 상사']);
  // 엑셀에서 온 줄 번호를 그대로 쓴다(빈 줄이 빠져도 사람이 보는 줄 번호)
  const xl = planBulk([BULK_ORDER, ['가상 상사', 'H/W', '패널, 대형']], d, { lines: [3, 7] });
  assert.deepEqual([xl.headerLine, xl.rows[0].line, xl.rows[0].action], [3, 7, 'skip']);
  assert.deepEqual(planBulk([], d).total, 0);
});

await okA('4차 — 기준 정보 일괄 등록: 엑셀 파일(.xlsx)로도 같은 결과', async () => {
  const d = emptyData();
  d.master.customers = [{ id: 'c1', name: '가상 상사', aliases: [] }];
  const made = buildXlsx([{ name: '안내', rows: [['지어낸 목록입니다']] }, { name: '설치장비', rows: [['설치장비 목록'], null, BULK_ORDER, ['가상 상사', 'S/W', '예약 관리자 웹 2.1', null, null, null], ['새 학원', 'H/W', '출입 패널 P-3', '1층', '현관', 'P3'], ['새 학원', 'H/W', '패널, 대형', null, null, null]] }]);
  const wb = await openXlsx(new Uint8Array(made));
  assert.equal(planBulk((await wb.read(0)).rows, d).headerFound, false);     // 첫 시트는 목록이 아니다 — 화면은 ‘고객사’ 칸이 있는 첫 시트를 고른다
  const sh = await wb.read(1);
  const plan = planBulk(sh.rows, d, { lines: sh.lines });
  assert.deepEqual([plan.headerFound, plan.headerLine, plan.newCustomers, plan.newEquips, plan.skipped, plan.rows.map((r) => r.line)], [true, 3, ['새 학원'], 2, 1, [4, 5, 6]]);
  const out = applyBulk(d, plan, uid);
  assert.deepEqual(out.master.equips.map((e) => [e.customer, e.kind, e.name, e.aliases]), [['가상 상사', 'sw', '예약 관리자 웹 2.1', []], ['새 학원', 'hw', '출입 패널 P-3', ['P3']]]);
});

ok('4차 — 연도별 보관 · 덜어 내기: 대장 파일을 내보내고 확인한 해의 끝난 건만 지운다', () => {
  assert.deepEqual([KEEP_YEARS, lastOldYear(BASE), lastOldYear('2027-01-05')], [2, 2024, 2025]);
  const d = emptyData();
  d.master.customers = [{ id: 'c1', name: '한빛정밀', aliases: [] }];
  const fin = { status: 'done' as const, method: '원격', result: '조치함', hours: 1, dept: '기술지원팀', assignee: '이수진', checker: '담당자' };
  d.tickets = [
    T({ id: 'a', no: 'AS-2403-001', date: '2024-03-04', startDate: '2024-03-04', doneDate: '2024-03-06', content: '2024년에 끝난 건', ...fin }),
    T({ id: 'b', no: 'AS-2411-001', date: '2024-11-20', startDate: '2024-11-20', doneDate: '2025-01-08', content: '2024년에 받아 2025년에 끝난 건', ...fin }),
    T({ id: 'c', no: 'AS-2412-001', date: '2024-12-30', status: 'working', startDate: '2024-12-30', content: '2024년에 받았지만 아직 처리 중' }),
    T({ id: 'd', no: 'AS-2305-001', date: '2023-05-02', startDate: '2023-05-02', doneDate: '2023-05-03', content: '2023년에 끝난 건', ...fin }),
    T({ id: 'e', no: 'AS-2502-001', date: '2025-02-03', startDate: '2025-02-03', doneDate: '2025-02-05', content: '지난해에 끝난 건', ...fin }),
    T({ id: 'f', no: 'AS-2612-001', date: '2026-12-01', content: '올해 받은 건' }),
    T({ id: 'g', no: 'AS-2406-001', date: '2024-06-03', status: 'held', holdPrev: 'working', holds: [{ from: '2024-06-04', to: '', note: '' }], content: '2024년부터 보류 중' }),
    T({ id: 'h', no: 'AS-2407-001', date: '2024-07-01', status: 'done', doneDate: '', content: '완료일이 빠진 건' }),
  ];
  const before = JSON.parse(JSON.stringify(d));
  assert.deepEqual(oldYears(d, BASE).map((y) => [y.year, y.closed, y.open, y.archive, y.fresh]), [['2023', 1, 0, null, false], ['2024', 2, 3, null, false]]);
  assert.deepEqual(closedOf(d, '2024').map((t) => t.id), ['a', 'b']);          // 접수한 해로 가른다(끝난 해가 아니다)
  // 보관 파일 — AS대장 26개 항목 + 추가 항목(접수번호가 그 첫 칸)
  const head = archiveHead(d);
  const rows = archiveRows(d, '2024', BASE);
  assert.deepEqual([head.length, head[26], rows.length, rows.map((r) => r.length), rows.map((r) => r[26])], [32, '접수번호', 2, [32, 32], ['AS-2403-001', 'AS-2411-001']]);
  // ① 내보낸 기록이 없으면 지우지 않는다
  const r1 = prune(d, '2024', BASE, true);
  assert.ok(!r1.ok && r1.why.includes('먼저 내보내'));
  const m = markArchived(d, '2024', '2026-12-09');
  assert.deepEqual(d, before);
  assert.deepEqual([m.settings.archives.length, m.settings.archives[0].year, m.settings.archives[0].n, m.settings.archives[0].at], [1, '2024', 2, '2026-12-09']);
  assert.deepEqual(oldYears(m, BASE).map((y) => [y.year, y.fresh]), [['2023', false], ['2024', true]]);
  // ② 파일을 열어 확인했다고 표시하지 않으면 지우지 않는다
  const r2 = prune(m, '2024', BASE, false);
  assert.ok(!r2.ok && r2.why.includes('확인했다고 표시'));
  // ③ 올해 · 지난해는 지우지 않는다(내보낸 기록이 있어도)
  for (const y of ['2025', '2026', '2027', '']) { const r = prune(markArchived(m, y, BASE), y, BASE, true); assert.ok(!r.ok, y); }
  assert.ok((prune(markArchived(m, '2025', BASE), '2025', BASE, true) as { why: string }).why.includes('올해와 지난해'));
  // ④ 내보낸 뒤 데이터가 바뀌면(한 칸이라도 · 건이 늘어도) 다시 내보내야 한다
  const edited = { ...m, tickets: m.tickets.map((t) => (t.id === 'a' ? { ...t, result: '다시 적음' } : t)) };
  const r4 = prune(edited, '2024', BASE, true);
  assert.ok(!r4.ok && r4.why.includes('바뀌었습니다') && oldYears(edited, BASE)[1].fresh === false);
  const grown = { ...m, tickets: [...m.tickets, T({ id: 'z', no: 'AS-2409-001', date: '2024-09-02', startDate: '2024-09-02', doneDate: '2024-09-03', ...fin })] };
  const r4b = prune(grown, '2024', BASE, true);
  assert.ok(!r4b.ok && r4b.why.includes('내보낸 건 2건, 지금 3건'));
  // ⑤ 다른 해의 기록으로는 지우지 않는다 · 끝난 건이 없는 해도 지우지 않는다
  assert.ok(!prune(m, '2023', BASE, true).ok);
  const onlyOpen = { ...m, tickets: m.tickets.filter((t) => !['a', 'b'].includes(t.id)) };
  const r5 = prune(markArchived(onlyOpen, '2024', BASE), '2024', BASE, true);
  assert.ok(!r5.ok && r5.why.includes('끝난 건이 없습니다'));
  // ⑥ 조건이 모두 맞으면 그 해의 끝난 건만 지운다 — 끝나지 않은 건 · 다른 해 · 기준 정보 · 설정은 그대로
  const ok6 = prune(m, '2024', BASE, true, '2026-12-10');
  assert.ok(ok6.ok);
  if (!ok6.ok) return;
  assert.equal(ok6.removed, 2);
  assert.deepEqual(ok6.data.tickets.map((t) => t.id), ['c', 'd', 'e', 'f', 'g', 'h']);
  assert.deepEqual(ok6.data.tickets, m.tickets.filter((t) => !['a', 'b'].includes(t.id)));
  assert.deepEqual([ok6.data.master, ok6.data.settings.pruned, { ...ok6.data.settings, pruned: null }], [m.master, [{ year: '2024', at: '2026-12-10', n: 2 }], { ...m.settings, pruned: null }]);
  assert.equal(m.tickets.length, 8);                                           // 넣은 데이터는 고치지 않는다
  assert.deepEqual(oldYears(ok6.data, BASE).map((y) => [y.year, y.closed, y.open]), [['2023', 1, 0], ['2024', 0, 3]]);
  assert.ok(!prune(ok6.data, '2024', BASE, true).ok);                          // 한 번 더 눌러도 더 지우지 않는다
  // ⑦ 보관 파일을 다시 넣으면 같은 번호 · 같은 줄로 돌아온다
  const p = parseLedger(toTsv([head, ...rows]), ok6.data);
  assert.deepEqual([p.headerFound, p.rows.length, p.skipped.length, p.renumbered.length], [true, 2, 0, 0]);
  const back = applyLedger(ok6.data, p, {}, uid);
  assert.deepEqual(archiveRows(back, '2024', BASE), rows);
  assert.equal(back.tickets.length, 8);
  // ⑧ 해가 바뀌면 그 앞 해가 대상에 든다
  assert.deepEqual(oldYears(d, '2027-01-05').map((y) => y.year), ['2023', '2024', '2025']);
  assert.deepEqual(oldYears(emptyData(), BASE), []);
});

ok('4차 데이터 옮기기 — 3차 데이터의 요청 · 기준 정보는 한 칸도 바뀌지 않고, 없는 칸만 채운다', () => {
  // scripts/fixtures/v3-sample.json = 3차 커밋의 sampleData('2026-12-09') 를 그대로 떠 둔 것
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v3-sample.json', import.meta.url), 'utf-8'));
  const before = JSON.parse(JSON.stringify(raw));
  assert.deepEqual([raw.v, raw.tickets.length, raw.settings.headers, 'archives' in raw.settings], [3, 23, LEDGER_HEADERS_V3, false]);
  const m = migrate(raw, BASE);
  assert.ok(m.changed);
  assert.deepEqual(raw, before);                                     // 넣은 데이터를 고치지 않는다
  assert.equal(m.data.v, DATA_V);
  assert.deepEqual(strip7(m.data.tickets), before.tickets);          // 요청 23건 그대로(S/W 한 개짜리 글도 그대로)
  assert.deepEqual(strip5(m.data.master), before.master);            // 기준 정보 그대로(5판이 더한 코드 · 품목만 다르다)
  assert.deepEqual({ ...strip6(m.data.settings), headers: null, archives: null, pruned: null }, { ...before.settings, headers: null, archives: null, pruned: null });
  assert.deepEqual([m.data.settings.headers, m.data.settings.archives, m.data.settings.pruned], [LEDGER_HEADERS, [], []]);
  assert.ok(m.notes.some((x) => x.includes('필수 항목 6개') && x.includes('표시(*)')));
  assert.ok(m.notes.some((x) => x.includes('보류') && x.includes('AS-2612-004') && x.includes('대장에 나가는 값은 바뀌지 않습니다')));
  assert.ok(m.notes.some((x) => x.includes('4차 버전')) && !m.notes.some((x) => x.includes('쉼표가 든 S/W')));
  // 옛 한 개짜리 S/W 는 한 개 목록으로 읽힌다
  assert.ok(m.data.tickets.every((t) => splitEquip(t.sw).length <= 1 && joinEquip(splitEquip(t.sw)) === t.sw));
  // 대장에 나가는 줄은 3차와 같다(제목 행의 표시만 다르다)
  assert.deepEqual(ledgerRows(m.data, BASE), ledgerRows(before, BASE));
  // 목표 기한 — 보류 건만 달라진다
  const held = m.data.tickets.find((t) => t.no === 'AS-2612-004')!;
  assert.deepEqual([held.status, slaOf(held, m.data.settings, BASE).paused, urgency(held, m.data.settings, BASE)], ['held', true, 'paused']);
  // 다시 옮기면 그대로다
  const again = migrate(m.data, BASE);
  assert.deepEqual([again.changed, again.notes.length], [false, 0]);
  assert.equal(again.data, m.data);
  // 사람이 고쳐 둔 항목명은 건드리지 않는다(3차의 처음 이름 그대로인 칸에만 표시를 붙인다)
  const custom = JSON.parse(JSON.stringify(before));
  custom.settings.headers[0] = '접수일자';
  custom.settings.headers[2] = '요청하신 분';
  custom.settings.headers[4] = '설치 위치';
  const mc = migrate(custom, BASE);
  assert.deepEqual([mc.data.settings.headers[0], mc.data.settings.headers[1], mc.data.settings.headers[2], mc.data.settings.headers[3], mc.data.settings.headers[4], mc.data.settings.headers[14]], ['접수일자', '고객사*', '요청하신 분', '요청내용*', '설치 위치', '이관자*']);
  assert.ok(mc.notes.some((x) => x.includes('필수 항목 5개')));
  // 이미 4차인 데이터의 제목 행은 표시가 없어도 손대지 않는다(사람이 지운 것일 수 있다)
  const v4plain = { ...m.data, settings: { ...m.data.settings, headers: LEDGER_HEADERS.map((h) => h.replace('*', '')) } };
  assert.equal(migrate(v4plain, BASE).data, v4plain);
  // 이름에 쉼표가 든 S/W 는 고치지 않고 알리기만 한다
  const withComma = JSON.parse(JSON.stringify(before));
  withComma.master.equips.push({ id: 'ex', customer: withComma.master.customers[0].name, kind: 'sw', name: '예약 앱, 관리자용', location: '', detail: '', aliases: [] });
  withComma.tickets[0].sw = '예약 앱, 관리자용';
  const mw = migrate(withComma, BASE);
  assert.ok(mw.notes.some((x) => x.includes('쉼표가 든 S/W 1개') && x.includes('‘예약 앱, 관리자용’')));
  assert.deepEqual([strip5(mw.data.master).equips, strip7(mw.data.tickets)], [withComma.master.equips, withComma.tickets]);
  // 4차 판에서 내보낸 데이터 파일(보관 기록이 있는)을 다시 가져와도 기록이 남는다
  const kept = { ...m.data, settings: { ...m.data.settings, archives: [{ year: '2024', at: '2026-12-09', n: 2, sig: 'x' }], pruned: [{ year: '2024', at: '2026-12-10', n: 2 }] } };
  assert.equal(migrate(JSON.parse(JSON.stringify(kept)), BASE).data.settings.pruned.length, 1);
  assert.deepEqual(migrate(JSON.parse(JSON.stringify({ ...kept, v: 3 })), BASE).data.settings.archives, kept.settings.archives);
});

// ── 5차(마무리) ──────────────────────────────────────────────────

ok('5차 — AS대장 26개 항목 제목 행을 글자 그대로 잠근다(필수 일곱 칸에 * 를 띄어 쓰지 않고 붙임, 요청자가 원래 대장과 맞춰 봄)', () => {
  assert.deepEqual(LEDGER_HEADERS, ['접수일*', '고객사*', '요청자*', '요청내용*', '위치', '상세위치', '요청 경로', '구분', 'H/W', 'S/W', '요청유형*', '우선순위', '처리담당부서', '접수자*', '이관자*', '상태', '처리시작일', '처리완료일', '처리방법', 'SLA(일)', '지연여부', '처리결과', '확인자', '고객확인', '재발방지', '적합성']);
  assert.ok(LEDGER_HEADERS.every((h) => !/\s\*|＊/.test(h)));                 // 띄어 쓰거나 전각으로 쓰지 않는다
  // 추가 항목 — 접수번호가 27번째, ‘기한 멈춤(일)’은 고객 대기와 보류를 함께 담는다
  assert.deepEqual(LEDGER_EXTRA, ['접수번호', '담당자', '협업 부서', '처리 공수(시간)', '고객사 귀책', '기한 멈춤(일)']);
  const head = ledgerHead(S(), true);
  assert.deepEqual([head.length, head.indexOf(NO_HEADER) + 1, head[31]], [32, 27, '기한 멈춤(일)']);
  assert.deepEqual(ledgerHead(S(), false), LEDGER_HEADERS);
});

ok('5차 — 일괄 등록: 종류 칸이 비면 H/W 로 읽는다(요청자 확인)', () => {
  const d = emptyData();
  const plan = planBulk([BULK_ORDER, ['가상 상사', '', '출입 패널 P-3', '1층', '현관', ''], ['가상 상사', 'S/W', '예약 관리자 웹 1.0', '', '', ''], ['가상 상사', 'h/w', '키오스크 K-1', '', '', '']], d);
  assert.deepEqual([plan.headerFound, plan.newEquips, plan.kindGuessed, plan.skipped], [true, 3, 1, 0]);
  const out = applyBulk(d, plan, uid);
  assert.deepEqual(out.master.equips.map((e) => [e.name, e.kind]), [['출입 패널 P-3', 'hw'], ['예약 관리자 웹 1.0', 'sw'], ['키오스크 K-1', 'hw']]);
});

ok('5차 — S/W 새 버전: 버전이 오르면 새 값을 더하고, 지난 요청은 그때의 버전을 지킨다 · 접수에서는 그 고객사의 S/W 만 보인다', () => {
  const d = emptyData();
  d.master.customers = [{ id: 'c1', name: '가상 상사', aliases: [] }, { id: 'c2', name: '새 학원', aliases: [] }];
  d.master.equips = [
    { id: 'e1', customer: '가상 상사', kind: 'sw', name: '예약 관리자 웹 1.0', location: '본관', detail: '', aliases: [] },
    { id: 'e2', customer: '새 학원', kind: 'sw', name: '예약 관리자 웹 3.0', location: '', detail: '', aliases: [] },
    { id: 'e3', customer: '가상 상사', kind: 'hw', name: '키오스크 K-1', location: '본관', detail: '로비', aliases: [] },
  ];
  d.tickets = [T({ id: 'old', customer: '가상 상사', sw: '예약 관리자 웹 1.0', hw: '키오스크 K-1' })];
  const before = JSON.parse(JSON.stringify(d));
  const rowBefore = ledgerRow(d.tickets[0], d.settings, BASE);
  // 새 버전을 더한다 — 이전 버전 바로 뒤에, 같은 고객사 · 종류 · 위치로
  const v = addVersion(d, 'e1', 'e9')!;
  assert.deepEqual(d, before);                                                   // 넣은 데이터는 고치지 않는다
  assert.deepEqual(v.master.equips.map((e) => [e.id, e.customer, e.kind, e.name, e.location]), [['e1', '가상 상사', 'sw', '예약 관리자 웹 1.0', '본관'], ['e9', '가상 상사', 'sw', '예약 관리자 웹 1.0 새 버전', '본관'], ['e2', '새 학원', 'sw', '예약 관리자 웹 3.0', ''], ['e3', '가상 상사', 'hw', '키오스크 K-1', '본관']]);
  assert.deepEqual(addVersion(v, 'e1', 'e10')!.master.equips.slice(0, 3).map((e) => e.name), ['예약 관리자 웹 1.0', '예약 관리자 웹 1.0 새 버전 2', '예약 관리자 웹 1.0 새 버전']);   // 이름이 겹치면 번호
  assert.equal(addVersion(d, 'none', 'x'), null);
  // 새 버전의 이름을 새 버전으로 고쳐도(아직 쓰인 곳이 없으므로) 지난 요청은 한 글자도 바뀌지 않는다
  const r = rename(v, 'equip', 'e9', '예약 관리자 웹 2.0');
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.data.tickets, before.tickets);
  assert.deepEqual(ledgerRow(r.data.tickets[0], r.data.settings, BASE), rowBefore);
  assert.deepEqual(strays(r.data), []);                                          // 이전 버전이 기준 정보에 남아 있어 ‘기준과 다른 이름’도 생기지 않는다
  // 접수에서 고르는 목록 — 선택한 고객사의 것만(다른 고객사의 같은 이름 다른 버전은 보이지 않는다)
  assert.deepEqual(equipsFor(r.data.master, '가상 상사', 'sw').map((e) => e.name), ['예약 관리자 웹 1.0', '예약 관리자 웹 2.0']);
  assert.deepEqual(equipsFor(r.data.master, '새 학원', 'sw').map((e) => e.name), ['예약 관리자 웹 3.0']);
  assert.deepEqual([equipsFor(r.data.master, '', 'sw'), equipsFor(r.data.master, '가상 상사', 'hw').map((e) => e.name)], [[], ['키오스크 K-1']]);
  // 대조 — 쓰던 이름을 바꾸면 지난 요청까지 바뀐다(그래서 새 버전을 더한다)
  const bad = rename(d, 'equip', 'e1', '예약 관리자 웹 2.0');
  assert.ok(bad.ok && bad.data.tickets[0].sw === '예약 관리자 웹 2.0');
});

await okA('5차 — 보관 파일 엑셀(.xlsx): 이 앱이 다시 읽으면 CSV 와 같은 줄, 다시 가져오면 같은 건으로 돌아온다', async () => {
  // 쓰는 조각
  assert.deepEqual([colName(0), colName(25), colName(26), colName(31), colName(701)], ['A', 'Z', 'AA', 'AF', 'ZZ']);
  assert.deepEqual(['0', '12', '1.5', '-3', '012', '1e5', '1.', '', '1234567890123456'].map(isPlainNumber), [true, true, true, true, false, false, false, false, false]);
  assert.equal(xmlText('a&b<c>"d"\u0001\u000b\te\nf'), 'a&amp;b&lt;c&gt;&quot;d&quot;\te\nf');
  assert.deepEqual([sheetName('AS대장 2024'), sheetName('가/나:다[라]*?'), sheetName(''), sheetName('가'.repeat(40)).length], ['AS대장 2024', '가 나 다 라', 'Sheet1', 31]);
  // 보관할 해의 끝난 건 — 쉼표 · 줄바꿈 · 따옴표 · & · < 가 든 글, 앞자리 0, 소수 공수
  const d = emptyData();
  d.master.customers = [{ id: 'c1', name: '한빛정밀', aliases: [] }];
  const fin = { status: 'done' as const, method: '원격', result: '조치함', dept: '기술지원팀', assignee: '이수진', checker: '담당자' };
  d.tickets = [
    T({ id: 'a', no: 'AS-2403-001', date: '2024-03-04', startDate: '2024-03-04', doneDate: '2024-03-06', hours: 1.5, content: '화면이 멈춤, "재시작" 뒤에도\n같은 증상 & <오류 12>', detail: '012', ...fin }),
    T({ id: 'b', no: 'AS-2411-001', date: '2024-11-20', startDate: '2024-11-20', doneDate: '2025-01-08', hours: 2, sw: '예약 관리자 웹 1.0, 예약 앱 2.0', ...fin }),
    T({ id: 'c', no: 'AS-2412-001', date: '2024-12-30', status: 'working', startDate: '2024-12-30', content: '아직 처리 중' }),
  ];
  const head = archiveHead(d);
  const rows = archiveRows(d, '2024', BASE);
  const bytes = archiveXlsx(d, '2024', BASE, new Date(2026, 11, 10, 9, 30));
  assert.equal(archiveName('2024', 'xlsx'), 'AS대장_보관_2024.xlsx');
  // zip 안의 여섯 파일
  const files = readZip(bytes);
  assert.deepEqual(files.map((f) => f.name), ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']);
  const sheet = files[5].text;
  assert.ok(sheet.includes('<c r="A1" s="1" t="inlineStr">') && sheet.includes('state="frozen"') && !sheet.includes('<f>'));
  // 이 앱의 엑셀 읽기로 다시 연다
  const wb = await openXlsx(bytes);
  assert.deepEqual([wb.sheets, wb.date1904], [[{ name: 'AS대장 2024', hidden: false }], false]);
  const back = await wb.read(0);
  const trim = (r: string[]) => { const a = [...r]; while (a.length && a[a.length - 1] === '') a.pop(); return a; };
  assert.deepEqual(back.rows, [head, ...rows].map(trim));
  assert.deepEqual(back.lines, [1, 2, 3]);
  assert.ok(back.rows[1].includes('012') && back.rows[1].includes('1.5') && back.rows[1].includes('2024-03-04'));   // 앞자리 0 · 소수 · 날짜가 글 그대로
  // 덜어 낸 뒤 그 엑셀 파일을 ‘기존 대장 가져오기’로 다시 넣으면 같은 번호 · 같은 줄로 돌아온다
  const m = markArchived(d, '2024', '2026-12-10', 'xlsx');
  assert.deepEqual(m.settings.archives.map((a) => [a.year, a.n, a.fmt]), [['2024', 2, 'xlsx']]);
  const pr = prune(m, '2024', BASE, true, '2026-12-10');
  assert.ok(pr.ok);
  if (!pr.ok) return;
  assert.deepEqual(pr.data.tickets.map((t) => t.id), ['c']);
  const p = parseLedgerTable(back.rows, pr.data, { lines: back.lines, date1904: wb.date1904 });
  assert.deepEqual([p.headerFound, p.rows.length, p.skipped.length, p.renumbered.length], [true, 2, 0, 0]);
  const again = applyLedger(pr.data, p, {}, uid);
  assert.deepEqual(archiveRows(again, '2024', BASE), rows);
  // 빈 표도 열린다
  const empty = await openXlsx(makeXlsx('빈 시트', [['머리']]));
  assert.deepEqual((await empty.read(0)).rows, [['머리']]);
});

// 1안 — 리포트 > AS대장 내려받기의 엑셀은 날짜 칸을 엑셀 날짜로 적는다(KPI 수식 시트의 NETWORKDAYS 가 계산되게)
const XW_ROWS = [['접수일', '고객사', '처리 공수(시간)', '처리완료일', '전화'], ['2024-03-05', '한빛정밀', '1.5', '2024-03-07', '010-1234'], ['2024-12-31', '대성로지스', '12', '', '0123']];
const XW_AT = new Date(2026, 11, 16, 12, 0, 0);
ok('1안 — makeXlsx 옵션 없이 쓴 파일은 예전과 바이트 단위로 같다(연도별 보관 파일 호환)', () => {
  const base = new Uint8Array(readFileSync(new URL('./fixtures/xlsx-write-v5.xlsx', import.meta.url)));   // 옵션을 더하기 전 코드로 만든 파일
  assert.deepEqual(makeXlsx('AS대장 2024', XW_ROWS, XW_AT), base);
  assert.deepEqual(makeXlsx('AS대장 2024', XW_ROWS, XW_AT, {}), base);
  assert.deepEqual(makeXlsx('AS대장 2024', XW_ROWS, XW_AT, { dateCols: [] }), base);
});
await okA('1안 — makeXlsx dateCols: 날짜 칸은 숫자 + 날짜 서식, 다시 읽으면 yyyy-mm-dd', async () => {
  assert.deepEqual([ymdToSerial('1900-03-01'), ymdToSerial('2024-03-05'), ymdToSerial('2026-12-09')], [61, 45356, 46365]);
  const bytes = makeXlsx('AS대장', XW_ROWS, XW_AT, { dateCols: [0, 3] });
  const files = readZip(bytes);
  const sheet = files[5].text, styles = files[4].text;
  assert.ok(sheet.includes('<c r="A2" s="2"><v>45356</v></c>') && sheet.includes('<c r="D2" s="2"><v>45358</v></c>'));   // 날짜 칸 = 수 + 서식 2
  assert.ok(sheet.includes('<c r="A1" s="1" t="inlineStr">'));                                                       // 제목 행은 글자 그대로
  assert.ok(!sheet.includes('r="D3"'));                                                                               // 빈 날짜는 빈 칸
  assert.ok(sheet.includes('<c r="E3" t="inlineStr">'));                                                              // 날짜 칸이 아닌 0123 은 글자
  assert.ok(styles.includes('<numFmt numFmtId="164" formatCode="yyyy-mm-dd"/>') && styles.includes('<cellXfs count="3">'));
  const back = await (await openXlsx(bytes)).read(0);
  assert.deepEqual(back.rows, XW_ROWS.map((r) => { const a = [...r]; while (a.length && a[a.length - 1] === '') a.pop(); return a; }));
});

ok('5차 — 덜어 내기 조건은 엑셀로 받았든 CSV 로 받았든 같다(4차 기록에는 형식이 없다)', () => {
  const d = emptyData();
  const fin = { status: 'done' as const, method: '원격', result: '조치함', hours: 1, dept: '기술지원팀', assignee: '이수진', checker: '담당자' };
  d.tickets = [T({ id: 'a', no: 'AS-2403-001', date: '2024-03-04', startDate: '2024-03-04', doneDate: '2024-03-06', ...fin })];
  const forms = { xlsx: markArchived(d, '2024', '2026-12-10', 'xlsx'), csv: markArchived(d, '2024', '2026-12-10', 'csv'), old: markArchived(d, '2024', '2026-12-10') };
  const v4 = { ...forms.csv, settings: { ...forms.csv.settings, archives: forms.csv.settings.archives.map(({ fmt: _f, ...a }) => a) } };
  assert.equal(forms.old.settings.archives[0].fmt, 'csv');
  for (const [k, x] of Object.entries({ ...forms, v4 })) {
    assert.equal(prune(x, '2024', BASE, false).ok, false, k);                 // 확인 표시가 없으면 어느 쪽도 안 된다
    const edited = { ...x, tickets: x.tickets.map((t) => ({ ...t, result: '다시 적음' })) };
    assert.equal(prune(edited, '2024', BASE, true).ok, false, k);           // 받은 뒤 바뀌면 어느 쪽도 안 된다
    const r = prune(x, '2024', BASE, true, '2026-12-10');
    assert.ok(r.ok && r.removed === 1, k);
  }
});

ok('5차 — 4차 판의 데이터(보관 기록 포함)는 요청 · 설정이 그대로 열린다(5판에서 기준 정보에 코드 · 품목만 더해진다)', () => {
  // scripts/fixtures/v4-sample.json = 4차 커밋(04b151a)의 sampleData('2026-12-09') + 4차 모양의 보관 · 덜어 낸 기록(형식 칸 없음)
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v4-sample.json', import.meta.url), 'utf-8'));
  const before = JSON.parse(JSON.stringify(raw));
  assert.deepEqual([DATA_V, raw.v, raw.tickets.length, 'fmt' in raw.settings.archives[0]], [10, 4, 23, false]);
  const m = migrate(raw, BASE);
  assert.deepEqual([m.changed, m.data.v], [true, DATA_V]);
  assert.deepEqual([strip7(m.data.tickets), strip6(m.data.settings), strip5(m.data.master)], [before.tickets, before.settings, before.master]);
  assert.deepEqual(ledgerRows(m.data, BASE), ledgerRows(before, BASE));
  assert.deepEqual(oldYears(m.data, BASE).map((y) => y.year), oldYears(before, BASE).map((y) => y.year));
  // 1 · 2 · 3차 데이터도 5 로 옮겨진다
  for (const f of ['v1-sample.json', 'v2-sample.json', 'v3-sample.json']) {
    const r = migrate(JSON.parse(readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf-8')), BASE);
    assert.equal(r.data.v, DATA_V, f);
    assert.ok(r.data.tickets.length > 0 && Array.isArray(r.data.settings.archives), f);
  }
});

// 1안 5.1 — 누적 붙여넣기의 갱신 필요 건: 기간 앞에 접수했고 기간 안에 대장 값이 바뀌었을 수 있는 건
ok('1안 — 갱신 필요 건: 기간 중 처리완료 · 기간 중 보류 전환 · 해당 없음', () => {
  const FROM = '2026-12-01', TO = '2026-12-14', AS = '2026-12-14';
  const d = { ...emptyData(), tickets: [] as Ticket[] };
  // ① 11월 접수 · 기간 안에 처리완료(move 로 옮겨 이력도 남긴다)
  let a = T({ id: 'a', no: 'AS-2611-001', date: '2026-11-20', status: 'working', startDate: '2026-11-20', dept: 'SO개발팀', assignee: '최민석', method: '원격', result: '설정 변경', hours: 1, checker: '김지훈', prevent: '점검 항목 추가' });
  const ra = move(a, 'done', '2026-12-03'); assert.ok(ra.ok); if (ra.ok) a = ra.t;
  // ② 11월 접수 · 기간 안에 보류로 전환(아직 끝나지 않음)
  let b = T({ id: 'b', no: 'AS-2611-002', date: '2026-11-25', status: 'working', startDate: '2026-11-25', dept: 'SO개발팀', assignee: '최민석' });
  const rb = move(b, 'held', '2026-12-05', '고객 요청'); assert.ok(rb.ok); if (rb.ok) b = rb.t;
  // ③ 11월 접수 · 11월에 끝남(기간 안 변경 없음) → 해당 없음
  let c = T({ id: 'c', no: 'AS-2611-003', date: '2026-11-10', status: 'working', startDate: '2026-11-10', dept: 'SO개발팀', assignee: '최민석', method: '원격', result: '안내', hours: 1, checker: '김지훈', prevent: '점검 항목 추가' });
  const rc = move(c, 'done', '2026-11-12'); assert.ok(rc.ok); if (rc.ok) c = rc.t;
  // ④ 11월 접수 · 기간 안에 메모만 남김(상태 변경 아님) → 해당 없음
  const m = T({ id: 'm', no: 'AS-2611-004', date: '2026-11-15', status: 'received', logs: [{ at: '2026-12-04', text: '고객과 통화' }] });
  // ⑤ 기간 안에 접수 · 기간 안에 처리완료 → 이번 기간 줄로 나가므로 해당 없음
  let e = T({ id: 'e', no: 'AS-2612-001', date: '2026-12-02', status: 'working', startDate: '2026-12-02', dept: 'SO개발팀', assignee: '최민석', method: '원격', result: '안내', hours: 1, checker: '김지훈', prevent: '점검 항목 추가' });
  const re = move(e, 'done', '2026-12-03'); assert.ok(re.ok); if (re.ok) e = re.t;
  // ⑥ 11월 접수 · 기간이 끝난 뒤 처리완료 → 해당 없음
  let f = T({ id: 'f', no: 'AS-2611-005', date: '2026-11-28', status: 'working', startDate: '2026-11-28', dept: 'SO개발팀', assignee: '최민석', method: '원격', result: '안내', hours: 1, checker: '김지훈', prevent: '점검 항목 추가' });
  const rf = move(f, 'done', '2026-12-16'); assert.ok(rf.ok); if (rf.ok) f = rf.t;
  d.tickets = [m, c, b, e, a, f];
  const got = staleRows(d, FROM, TO, AS);
  assert.deepEqual(got.map((x) => [x.ticket.id, x.reason]), [['a', STALE_WHY.done], ['b', STALE_WHY.moved]]);   // 접수일 순
  assert.deepEqual(got[0].row, ledgerRow(a, d.settings, AS));                                         // 지금 기준 대장 행 그대로
  assert.equal(got[1].row[15], '보류');
  assert.equal(got[0].row.length, LEDGER_HEADERS.length);                                            // 대장 26개 항목
  assert.deepEqual(staleRows({ ...d, settings: { ...d.settings, ledgerExtra: true } }, FROM, TO, AS)[0].row.length, 26);   // 추가 항목 설정과 상관없이 26개
  assert.deepEqual(staleRows(d, '', TO, AS), []);                                                     // 시작일이 없으면(전체 기간) 갱신할 건이 없다
  assert.deepEqual(staleRows(d, FROM, '', AS).map((x) => x.ticket.id), ['a', 'b']);                       // 끝 날짜가 없으면 기준일까지
});

// 일괄 등록 양식 파일 — 화면의 ‘양식 받기’로 내려받는 파일이 planBulk 와 맞는지(양식과 코드가 어긋나면 실패)
await okA('일괄 등록 양식 파일 — 시트 · 제목 행 · 빈 등록 시트', async () => {
  const wb = await openXlsx(new Uint8Array(readFileSync(new URL('../public/templates/master-bulk-template.xlsx', import.meta.url))));
  assert.equal(wb.sheets[0].name, '등록');
  const sr = await wb.read(0);
  const plan = planBulk(sr.rows, sampleData('2026-12-16'), { lines: sr.lines });
  assert.equal(plan.headerFound, true);
  assert.equal(plan.headerLine, 2);                                                                // 1행 안내, 2행 제목
  assert.equal(plan.total, 0);                                                                     // 데이터는 3행부터 — 양식은 비어 있다
  const head = sr.rows[sr.lines.indexOf(2)];
  assert.deepEqual(head.map(normHead), BULK_ORDER.map(normHead));                                  // 제목 6개가 BULK_ORDER 와 같은 이름 · 순서
});

// 채점기는 리포 밖(수업 사이트) 파일이다 — 없으면(소스를 zip 으로 받아 돌릴 때) 이 시험만 ‘건너뜀’으로 알리고 나머지는 그대로 본다. 있으면 60점 이상을 엄격하게 본다.
const ENGINE = new URL('../../01-edu-sites/agent-harness/src/lib/scoreEngine.ts', import.meta.url);
const engine = existsSync(ENGINE) ? ((await import(/* @vite-ignore */ ENGINE.href)) as { analyzePrompt: (p: string) => { total: number } }) : null;
if (!engine) console.log('  건너뜀 AI 요청문 점수 60 이상 — 채점기 파일이 없습니다(' + ENGINE.pathname + ')');
else ok('AI 요청문 점수 60 이상', () => {
  const { analyzePrompt } = engine;
  const d = sampleData(BASE);
  const a = analyzePrompt(extractPrompt(RAW, d, BASE)).total;
  const b = analyzePrompt(polishPrompt(weekOf(d, '2026-12-07', BASE), d, BASE)).total;
  const c = analyzePrompt(extractPrompt('', d, BASE)).total;
  const e = analyzePrompt(extractPrompt('', emptyData(), BASE)).total;
  console.log('    항목 뽑기', a, '· 원문 없이', c, '· 빈 대장', e, '· 리포트 다듬기', b);
  assert.ok(a >= 60 && b >= 60 && c >= 60 && e >= 60, `점수 ${a} ${c} ${e} ${b}`);
});

// 자동 입력(규칙) — 메일은 모두 지어낸 글이다. 이름 · 주소 · 번호는 가짜 값.
ok('자동 입력 — 기준 정보 고객사 · 메일 · 요청자 · 장비 · 인용 제외', () => {
  const d = sampleData(BASE);
  const mail = [
    '안녕하세요.',
    '한빛정밀 총무팀 홍길동입니다.',
    '',
    '본관 1층 로비 K200 화면이 켜지지 않습니다.',
    '오늘 안에 점검 부탁드립니다.',
    '',
    '감사합니다.',
    '홍길동 드림',
    '',
    '-----Original Message-----',
    '보낸 사람: 기술지원 <support@example.com>',
    '지난번 점검 결과를 보내 드립니다. 회의실 예약 패널 R-10 교체 완료. 긴급',
  ].join('\n');
  const r = autoFill(mail, d, BASE);
  assert.equal(r.fill.customer, '한빛정밀');
  assert.equal(r.source.customer, 'masterName');
  assert.equal(r.fill.channel, '메일');
  assert.equal(r.fill.requester, '총무팀 홍길동');
  assert.equal(r.fill.hw, '좌석 예약 키오스크 K-200');   // 다른 이름 ‘K200’ — 인용 안의 R-10 은 잡지 않는다
  assert.equal(r.fill.date, BASE);
  assert.equal(r.source.date, 'today');
  assert.equal(r.fill.priority, '일반');   // 인용 안의 ‘긴급’은 보지 않는다
  assert.equal(r.fill.sla, 3);
  assert.equal(r.fill.content, '본관 1층 로비 K200 화면이 켜지지 않습니다.\n오늘 안에 점검 부탁드립니다.');
  assert.ok(!r.fill.content!.includes('교체 완료'));   // 인용 메일은 요청내용에 넣지 않는다
  assert.equal(r.fill.type, undefined);
  assert.equal(r.fill.location, undefined);
  assert.equal(r.fill.detail, undefined);
  assert.equal(r.removedContacts, 0);
});

ok('자동 입력 — 기준 정보에 없는 고객사는 비우고 원문 표기만 남긴다', () => {
  // 인사말 뒤 부르는 말(‘담당자님.’)만 남은 줄도 요청내용에 넣지 않는다
  assert.equal(autoFill('안녕하세요, 담당자님.\n가나다상사 시설팀 김○○입니다.\n출입 게이트가 열리지 않아 확인 요청드립니다.', sampleData(BASE), BASE).fill.content, '출입 게이트가 열리지 않아 확인 요청드립니다.');
  assert.equal(autoFill('안녕하세요. 2층 게이트가 열리지 않습니다. 확인 부탁드립니다.', sampleData(BASE), BASE).fill.content, '2층 게이트가 열리지 않습니다. 확인 부탁드립니다.');
  const r = autoFill('안녕하세요, 가나다상사 시설팀 김○○입니다.\n출입 게이트가 열리지 않아 확인 요청드립니다.\n감사합니다.', sampleData(BASE), BASE);
  assert.equal(r.fill.customer, undefined);
  assert.equal(r.rawCustomer, '가나다상사');
  assert.equal(r.fill.requester, '시설팀 김○○');
  assert.equal(r.fill.hw, undefined);
  assert.equal(r.fill.content, '출입 게이트가 열리지 않아 확인 요청드립니다.');
});

ok('자동 입력 — 고객사는 이름 · 다른 이름으로만 찾는다(메일 주소로 찾지 않음) · 연락처 지움 · 메일 날짜', () => {
  const d = sampleData(BASE);
  const text = '보낸 날짜: 2026. 3. 5. 오전 9:10\n\n물류동 방문자 키오스크 접수 화면이 멈춥니다.\n회신은 a@example.co.kr 로 부탁드립니다.\n\n박○○ 드림';
  const none = autoFill(text, { ...d, master: { ...d.master, customers: d.master.customers.map((c) => (c.name === '대성로지스' ? { ...c, domains: ['example.co.kr'], dealEmail: 'a@example.co.kr' } : c)) } }, BASE);
  assert.deepEqual([none.fill.customer, none.source.customer, none.fill.hw], [undefined, undefined, undefined]);   // 못 찾으면 비워 둔다(화면은 ‘확인 필요’)
  const mail = text.replace('물류동', '대성로지스 물류센터 물류동');
  const r = autoFill(mail, d, BASE);
  assert.equal(r.fill.customer, '대성로지스');
  assert.equal(r.source.customer, 'masterName');
  assert.equal(r.fill.date, '2026-03-05');
  assert.equal(r.source.date, 'mailDate');
  assert.ok(!r.fill.content!.includes('@'));
  assert.equal(r.removedContacts, 1);
  assert.equal(r.fill.hw, '방문자 등록 키오스크 V-7');   // 다른 이름 ‘방문자키오스크’
  assert.equal(r.fill.requester, '박○○');   // ‘박○○ 드림’ — 가린 이름도 서명으로 읽는다
  assert.equal(r.source.requester, 'signature');
});

ok('자동 입력 — 고객사를 정한 뒤 장비만 다시 찾기', () => {
  const d = sampleData(BASE);
  const mail = '청담 지점 2관 201호 앞 회의실 예약 패널 R-8 화면이 꺼졌습니다.\n회신: Test.User@Sample-Edu.co.kr\n\n-----Original Message-----\n팀즈 포탈 앱 문의';
  const e = equipsIn(mail, d, '청담에듀학원');
  assert.equal(e.hw, '회의실 예약 패널 R-8');
  assert.equal(e.sw, '');   // 인용 안의 S/W 는 잡지 않는다
  assert.deepEqual(equipsIn(mail, d, ''), { hw: '', sw: '', kind: '' });
});

ok('AI 답변 — ‘확인 필요(원문: 표기)’는 값 확인 필요 + 원문 표기', () => {
  const d = sampleData(BASE);
  const ans = GOOD.replace('고객사: 미래내과의원', '고객사: 확인 필요(원문: 가나다상사)').replace('우선순위: 확인 필요', '우선순위: 확인 필요 (원문：빨리)');
  const r = parseExtract(ans);
  assert.equal(r['고객사'], UNSURE);
  assert.equal(r['우선순위'], UNSURE);
  assert.deepEqual(extractOrig(ans), { 고객사: '가나다상사', 우선순위: '빨리' });
  assert.deepEqual(extractOrig(GOOD), {});   // 괄호가 없으면 원문 표기도 없다
  assert.equal(fillFromExtract(ans, d).customer, '');
  // 점검은 ‘확인 필요’와 같게 본다(고객사 · 우선순위 통과)
  const res = runChecks(ans, extractChecks(RAW, d, BASE));
  assert.ok(res.find((x) => x.id === 'customer')!.pass);
  assert.ok(res.find((x) => x.id === 'priority')!.pass);
  assert.ok(extractPrompt(RAW, d, BASE).includes(`${UNSURE}(원문:`));
  // 답변 대신 요청문을 붙여 넣은 경우
  assert.ok(looksLikePrompt(extractPrompt(RAW, d, BASE)));
  assert.ok(!looksLikePrompt(GOOD));
});

ok('자동 입력 — 긴급한 낱말이면 우선순위 긴급 · 전화번호 지움', () => {
  const r = autoFill('미래내과의원 원무과 이○○입니다.\n접수 키오스크 장애로 전체 중단 상태입니다. 010-0000-0000 으로 연락 주세요.', sampleData(BASE), BASE);
  assert.equal(r.fill.priority, '긴급');
  assert.equal(r.source.priority, 'urgentWord');
  assert.equal(r.fill.sla, 1);
  assert.equal(r.removedContacts, 1);
  assert.ok(!/\d{4}/.test(r.fill.content!));
  assert.equal(r.fill.channel, undefined);   // 메일 표시가 없으면 요청 경로를 채우지 않는다
});

// ── 5판: 품목 · 품목코드 · 고객사 코드 · 병합 ─────────────────────────

ok('5판 — 바꾼 뒤에도 AS대장 줄 · 분기 KPI · 주간 보고 글이 바꾸기 전 코드의 결과와 한 글자도 다르지 않다(예시 · 1~4차 데이터)', () => {
  // scripts/fixtures/calc-baseline.json = 5판 작업 전 코드(auto-intake 4ff2f44)로 scripts/snap/make-baseline.ts 를 돌려 떠 둔 것
  const base = JSON.parse(readFileSync(new URL('./fixtures/calc-baseline.json', import.meta.url), 'utf-8'));
  assert.deepEqual(JSON.parse(JSON.stringify(snap(sampleData(SNAP_ON)))), base.sample);
  for (const v of [1, 2, 3, 4]) {
    const raw = JSON.parse(readFileSync(new URL(`./fixtures/v${v}-sample.json`, import.meta.url), 'utf-8'));
    assert.deepEqual(JSON.parse(JSON.stringify(snap(migrate(raw, SNAP_ON).data))), base['v' + v], 'v' + v);
  }
});

ok('5판 — 예시 데이터의 설치장비는 모두 품목코드를 갖고, K-200 · K200 · 좌석예약키오스크는 한 품목이다', () => {
  const d = sampleData(BASE);
  const m = d.master;
  assert.equal(d.v, DATA_V);
  assert.ok(m.equips.every((e) => e.item && m.items.some((it) => it.code === e.item && it.kind === e.kind)));
  assert.ok(m.items.every((it) => /^[HS]-[A-Z]{2,4}-\d{3}$/.test(it.code)));
  assert.equal(new Set(m.items.map((it) => it.code)).size, m.items.length);
  const k200 = m.equips.filter((e) => /K-?200|좌석예약키오스크/.test([e.name, ...e.aliases].join(' ')));
  assert.equal(k200.length, 2);                                         // 한빛정밀 ‘좌석 예약 키오스크 K-200’(다른 이름 K200 · 좌석예약키오스크) + 청담에듀학원 ‘좌석예약키오스크 K200’
  assert.equal(new Set(k200.map((e) => e.item)).size, 1);
  const it = m.items.find((x) => x.code === k200[0].item)!;
  assert.deepEqual([it.code, it.name, it.model, it.family, it.solution], ['H-KSK-001', '좌석 예약 키오스크', 'K-200', 'KSK', '좌석예약시스템']);
  assert.equal(m.items.find((x) => x.code === m.equips.find((e) => e.name === '좌석 예약 키오스크 K-4')!.item)!.code === it.code, false);   // 모델이 다르면 다른 품목
  assert.deepEqual(itemStats(d).get(it.code), { customers: 2, equips: 2, tickets: d.tickets.filter((t) => splitEquip(t.hw).includes('좌석 예약 키오스크 K-200')).length });
  assert.deepEqual(m.customers.map((c) => c.code), ['C-0001', 'C-0002', 'C-0003', 'C-0004', 'C-0005']);
  assert.equal(m.mapReview.length, 0);
  // S/W 이름 끝의 버전은 품명 · 설치 버전으로 나뉜다(장비 이름은 그대로)
  const app = m.equips.find((e) => e.name === '좌석예약 알림 앱 2.1')!;
  assert.equal(app.version, '2.1');
  assert.deepEqual(m.items.find((x) => x.code === app.item)!.versions.map((v) => v.version), ['2.1']);
});

ok('5판 — 4차 데이터 옮기기: 요청 · 장비 이름은 그대로, 바꾸기 전 데이터는 그대로 두고, 두 번 옮겨도 같다', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v4-sample.json', import.meta.url), 'utf-8'));
  const before = JSON.parse(JSON.stringify(raw));
  const m = migrate(raw, BASE);
  assert.deepEqual(raw, before);
  assert.deepEqual(m.data.master.equips.map((e) => [e.id, e.customer, e.kind, e.name]), before.master.equips.map((e: Equip) => [e.id, e.customer, e.kind, e.name]));
  assert.ok(m.data.master.equips.every((e) => e.item && e.active === true && e.qty === 1));
  assert.ok(m.notes.some((x) => x.includes('5판') && x.includes('품목')));
  const again = migrate(m.data, BASE);
  assert.ok(!again.changed && again.data === m.data);
  // 백업 → 복원: 새 모양을 JSON 으로 내보냈다가 다시 읽어도 그대로다
  const file = JSON.parse(JSON.stringify(m.data));
  assert.ok(looksLikeData(file));
  const back = migrate(file, BASE);
  assert.deepEqual([back.changed, back.data], [false, m.data]);
  // 4차 파일을 복원해도 5판으로 옮겨진다
  assert.equal(migrate(JSON.parse(JSON.stringify(before)), BASE).data.v, DATA_V);
});

ok('5판 — 확실하지 않은 연결은 ‘매핑 확인 필요’로 남고, 관리자가 고르면 합쳐진다', () => {
  const d = { ...emptyData(), tickets: [] as Ticket[] };
  d.master.customers = [{ id: 'a', name: '가상 상사', aliases: [] }, { id: 'b', name: '나무 병원', aliases: [] }];
  d.master.equips = [
    { id: 'x1', customer: '가상 상사', kind: 'hw', name: '안내 키오스크 Q-9', location: '', detail: '', aliases: [], item: '' },
    { id: 'x2', customer: '나무 병원', kind: 'hw', name: '무인 접수기 Q9', location: '', detail: '', aliases: [], item: '' },       // 모델 표시만 같다
    { id: 'x3', customer: '나무 병원', kind: 'hw', name: '안내 키오스크 Q-9', location: '', detail: '', aliases: [], item: '' },    // 이름이 같다 — 확실
    { id: 'x4', customer: '나무 병원', kind: 'hw', name: '안내 키오스크 Q-7', location: '', detail: '', aliases: [], item: '' },    // 모델이 다르다 — 다른 품목
  ];
  const r = assignCodes(d);
  const eq = (id: string) => r.data.master.equips.find((e) => e.id === id)!;
  assert.equal(eq('x3').item, eq('x1').item);
  assert.notEqual(eq('x2').item, eq('x1').item);
  assert.notEqual(eq('x4').item, eq('x1').item);
  assert.deepEqual(r.review.map((x) => [x.equip, x.options]), [['x2', [eq('x1').item]]]);
  assert.equal(r.data.master.items.length, 3);
  // 같은 품목으로 고르면 x2 가 옮겨지고, 쓰지 않게 된 품목은 지워진다
  const ok1 = resolveReview(r.data, 'x2', eq('x1').item);
  assert.equal(ok1.master.equips.find((e) => e.id === 'x2')!.item, eq('x1').item);
  assert.deepEqual([ok1.master.items.length, ok1.master.mapReview.length], [2, 0]);
  assert.ok(ok1.master.items.find((it) => it.code === eq('x1').item)!.aliases.includes('무인 접수기 Q9'));
  // ‘따로 둡니다’ — 목록에서만 빠진다
  const keep = resolveReview(r.data, 'x2', eq('x2').item);
  assert.deepEqual([keep.master.items.length, keep.master.mapReview.length, keep.master.equips], [3, 0, r.data.master.equips]);
  // 요청은 한 칸도 바뀌지 않는다
  assert.equal(r.data.tickets, d.tickets);
});

ok('5판 — 품목코드: 자동 부여 · 지운 코드는 다시 쓰지 않음 · 같은 품목은 막음 · 코드 · 구분 · 제품군은 고칠 수 없음', () => {
  let d: Data = withCodes(emptyData());
  const draft = { kind: 'hw' as const, family: 'KSK', solution: '', name: '셀프 체크인 키오스크', model: 'C-1', maker: '가상전자', versions: [], warranty: 12, active: true };
  const a = addItem(d, draft); assert.ok(a.ok); if (!a.ok) return;
  assert.equal(a.code, 'H-KSK-001'); d = a.data;
  assert.deepEqual(addItem(d, { ...draft, name: '셀프체크인 키오스크', model: 'c1' }), { ok: false, why: '같은 품목이 이미 있습니다(H-KSK-001 셀프 체크인 키오스크 C-1).' });
  const b = addItem(d, { ...draft, model: 'C-2' }); assert.ok(b.ok); if (!b.ok) return;
  assert.equal(b.code, 'H-KSK-002');
  const gone = removeItem(b.data, 'H-KSK-002')!;
  const c = addItem(gone, { ...draft, model: 'C-3' }); assert.ok(c.ok); if (!c.ok) return;
  assert.equal(c.code, 'H-KSK-003');                                   // 지운 002 를 다시 쓰지 않는다
  const sw = addItem(c.data, { ...draft, kind: 'sw', family: 'WEB', name: '체크인 관리자 웹', model: '' }); assert.ok(sw.ok); if (!sw.ok) return;
  assert.equal(sw.code, 'S-WEB-001');
  const u = updateItem(sw.data, 'H-KSK-001', { name: '셀프 체크인 단말', code: 'X', kind: 'sw', family: 'APP' } as never); assert.ok(u.ok); if (!u.ok) return;
  const it = u.data.master.items.find((x) => x.name === '셀프 체크인 단말')!;
  assert.deepEqual([it.code, it.kind, it.family], ['H-KSK-001', 'hw', 'KSK']);
  // 설치장비가 연결된 품목은 지우지 않는다(사용 안 함으로 숨긴다)
  const used = { ...u.data, master: { ...u.data.master, equips: [{ id: 'q', customer: '가', kind: 'hw' as const, name: '셀프 체크인 단말 C-1', location: '', detail: '', aliases: [], item: 'H-KSK-001' }] } };
  assert.equal(removeItem(used, 'H-KSK-001'), null);
  assert.deepEqual(nextCode({ C: 7 }, 'C', 4, ['C-0003']).code, 'C-0008');
});

ok('5판 — 고객사 코드는 저장할 때 붙고, 이미 붙은 코드는 바뀌지 않으며 지운 번호는 다시 쓰지 않는다', () => {
  const d = withCodes(sampleData(BASE));
  const add = withCodes({ ...d, master: { ...d.master, customers: [...d.master.customers.filter((c) => c.code !== 'C-0005'), { id: 'n', name: '새 고객', aliases: [] }] } });
  assert.deepEqual(add.master.customers.map((c) => c.code), ['C-0001', 'C-0002', 'C-0003', 'C-0004', 'C-0006']);
  assert.equal(withCodes(add), add);                                    // 바꿀 것이 없으면 같은 데이터
});

ok('5판 — 고객사 중복 의심: (주) · 주식회사 · 빈칸 · 대소문자를 빼고 같거나 한쪽이 품으면', () => {
  const cs = [{ id: '1', name: '한빛정밀', aliases: ['한빛'] }, { id: '2', name: 'Blue Sky Hotel', aliases: [] }, { id: '3', name: '대성로지스', aliases: [] }];
  const names = (x: string, ex = '') => similarCustomers(x, cs, ex).map((c) => c.id);
  assert.deepEqual(names('(주)한빛정밀'), ['1']);
  assert.deepEqual(names('주식회사 한빛 정밀'), ['1']);
  assert.deepEqual(names('㈜한빛정밀 본사'), ['1']);                    // 한쪽이 다른 쪽을 품는다
  assert.deepEqual(names('bluesky hotel'), ['2']);
  assert.deepEqual(names('대성'), ['3']);
  assert.deepEqual(names('미래내과'), []);
  assert.deepEqual(names('한빛정밀', '1'), []);                          // 고치는 자기 자신은 빼고
  assert.equal(normCustomer('(주) Blue Sky'), 'bluesky');
});

ok('5판 — 고객사 병합: 요청 · 설치장비가 대표로 옮겨지고, 없어지는 이름은 다른 이름으로 남는다', () => {
  const d = sampleData(BASE);
  const dup = { id: 'dup', name: '(주)한빛정밀', aliases: ['한빛 본사'], code: 'C-0099' };
  const t0 = d.tickets.find((t) => t.customer === '한빛정밀')!;
  const moved = { ...t0, id: 'mv', no: 'AS-2612-099', customer: dup.name, hw: '임시 장비' };
  const data: Data = { ...d, tickets: [...d.tickets, moved], master: { ...d.master, customers: [...d.master.customers, dup], equips: [...d.master.equips, { id: 'de', customer: dup.name, kind: 'hw', name: '임시 장비', location: '', detail: '', aliases: [], item: 'H-ETC-001' }, { id: 'tw', customer: dup.name, kind: 'hw', name: '좌석 예약 키오스크 K-200', location: '', detail: '', aliases: [], item: 'H-KSK-001' }] } };
  assert.deepEqual(mergeImpact(data, 'c1', ['dup']), { tickets: 1, equips: 2, contracts: 0, names: ['(주)한빛정밀', '한빛 본사'] });
  const out = mergeCustomers(data, 'c1', ['dup'], BASE)!;
  const rep = out.master.customers.find((c) => c.id === 'c1')!;
  assert.ok(!out.master.customers.some((c) => c.id === 'dup'));
  assert.deepEqual([rep.code, rep.aliases], ['C-0001', ['한빛', '한빛정밀(주)', '(주)한빛정밀', '한빛 본사']]);
  const mt = out.tickets.find((t) => t.id === 'mv')!;
  assert.equal(mt.customer, '한빛정밀');
  assert.equal(mt.logs.at(-1)!.text, '고객사 병합: ‘(주)한빛정밀’ → ‘한빛정밀’');
  assert.equal(out.master.equips.find((e) => e.id === 'de')!.customer, '한빛정밀');
  assert.ok(!out.master.equips.some((e) => e.id === 'tw'));             // 대표에 같은 이름이 있으면 대표의 것으로 합친다
  // 다른 요청의 AS대장 줄은 그대로다
  const others = (x: Data) => ledgerRows({ ...x, tickets: x.tickets.filter((t) => t.id !== 'mv') }, BASE);
  assert.deepEqual(others(out), others(data));
  assert.equal(mergeCustomers(data, 'c1', [], BASE), null);
});

ok('5판 — 설치 버전 변경: 이름은 그대로, 이력이 남는다 · 사용 안 함 장비는 접수 목록에서 빠진다', () => {
  const d = sampleData(BASE);
  const e = d.master.equips.find((x) => x.name === '좌석예약 알림 앱 2.1')!;
  const n1 = changeVersion(d, e.id, '2.2', '2026-12-10', '정기 배포')!;
  const e1 = n1.master.equips.find((x) => x.id === e.id)!;
  assert.deepEqual([e1.name, e1.version, e1.verLogs], ['좌석예약 알림 앱 2.1', '2.2', [{ at: '2026-12-10', from: '2.1', to: '2.2', note: '정기 배포' }]]);
  assert.equal(n1.tickets, d.tickets);
  assert.equal(changeVersion(n1, e.id, '2.2', '2026-12-11', ''), null);   // 같은 버전으로는 바꾸지 않는다
  const off = { ...d, master: { ...d.master, equips: d.master.equips.map((x) => (x.id === e.id ? { ...x, active: false } : x)) } };
  assert.ok(equipsFor(d.master, e.customer, 'sw').some((x) => x.id === e.id));
  assert.ok(!equipsFor(off.master, e.customer, 'sw').some((x) => x.id === e.id));
});

ok('5판 — 제품군 글 읽기 · 이름으로 제품군 짐작 · 이름 나누기', () => {
  assert.deepEqual(parseFamilies('키오스크(KSK), 예약 패널（pnl）, 웹(WEB)'), { list: [{ name: '키오스크', code: 'KSK' }, { name: '예약 패널', code: 'PNL' }, { name: '웹', code: 'WEB' }], bad: [] });
  assert.deepEqual(parseFamilies('키오스크(K), 앱(APP), 앱2(app)').bad, ['키오스크(K)', '앱2(app)']);   // 코드 길이 · 겹친 코드
  assert.deepEqual([guessFamily('hw', 'ESL 게이트웨이 G-30', DEFAULT_FAMILIES), guessFamily('sw', '팀즈 포탈 앱', DEFAULT_FAMILIES), guessFamily('hw', '출입 통제기', DEFAULT_FAMILIES)], ['GW', 'APP', 'ETC']);
  assert.deepEqual(splitName('hw', '좌석 예약 키오스크 K-200'), { name: '좌석 예약 키오스크', model: 'K-200', version: '' });
  assert.deepEqual(splitName('sw', '예약 관리자 웹 1.0.3'), { name: '예약 관리자 웹', model: '', version: '1.0.3' });
  assert.deepEqual(splitName('sw', '예약 관리자 웹 새 버전 2'), { name: '예약 관리자 웹', model: '', version: '' });
});


// ── 6판: 고객사 관리 · 유지보수 계약 ─────────────────────────────────

ok('6판 — 예시 데이터의 다섯 고객사가 계약 상태 네 가지를 모두 보인다', () => {
  const d = sampleData(BASE);
  const st = (id: string) => custState(d, id, BASE);
  assert.deepEqual(['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => st(id).status), ['active', 'soon', 'expired', 'none', 'active']);
  assert.deepEqual([st('c1').dday, st('c2').dday, st('c3').dday, st('c4').dday], [165, 20, null, null]);
  assert.deepEqual(st('c2').scope, ['hw']);
  assert.ok(d.master.contracts.every((c) => /^MA-\d{4}-\d{3}$/.test(c.no)));
  assert.equal(new Set(d.master.contracts.map((c) => c.no)).size, d.master.contracts.length);
  // 그랜드오션호텔: 등록한 S/W 무상 하자보수 + 키오스크 설치일 + 무상보증 12개월로 계산한 H/W 하자보수(자동)
  const auto = autoWarranties(d, 'c5');
  assert.equal(auto.length, 1);
  assert.deepEqual([auto[0].no, auto[0].auto, auto[0].start, auto[0].end, auto[0].scope], [AUTO_NO, true, addDays(BASE, -100), addDays(addMonths(addDays(BASE, -100), 12), -1), ['hw']]);
  assert.deepEqual(st('c5').scope, ['hw', 'sw']);
  assert.equal(d.master.contracts.filter((c) => c.customer === 'c5').length, 1);   // 자동 하자보수는 저장하지 않는다
  assert.equal(contractsOf(d, 'c5').length, 2);
});

ok('6판 — 계약 상태 경계: 기간 양 끝 포함, 만료 임박은 종료일까지 남은 날 ≤ 기준일(달력일)', () => {
  const base = sampleData(BASE);
  const d = { ...base, master: { ...base.master, contracts: [] }, settings: { ...base.settings, expireSoon: 30 } };
  const add = (start: string, end: string) => { const r = addContract(d, { ...blankContract('c4', start, '유상 유지보수'), end }, 'z'); assert.ok(r.ok); return r.ok ? r.data : d; };
  assert.equal(custState(add(BASE, BASE), 'c4', BASE).status, 'soon');                                  // 시작일 = 종료일 = 기준일 → 유효, D-0
  assert.equal(custState(add(BASE, BASE), 'c4', BASE).dday, 0);
  assert.equal(custState(add(addDays(BASE, 1), addDays(BASE, 90)), 'c4', BASE).status, 'planned');       // 아직 시작 안 함 → 시작 예정
  assert.equal(custState(add(addDays(BASE, -90), addDays(BASE, -1)), 'c4', BASE).status, 'expired');      // 어제 끝남
  assert.equal(custState(add(addDays(BASE, -90), addDays(BASE, 30)), 'c4', BASE).status, 'soon');         // 30일 남음 → 임박
  assert.equal(custState(add(addDays(BASE, -90), addDays(BASE, 31)), 'c4', BASE).status, 'active');       // 31일 남음 → 유지보수 중
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.deepEqual([addMonths('2026-01-31', 1), addMonths('2024-01-31', 1), addMonths('2026-11-15', 3)], ['2026-02-28', '2024-02-29', '2027-02-15']);
});

ok('6판 — 계약번호는 시작 연도별로 이어지고, 지운 번호는 다시 쓰지 않는다 · 기간이 겹치면 알린다', () => {
  const base = sampleData(BASE);
  let d = { ...base, master: { ...base.master, contracts: [], seq: {} as Record<string, number> } };
  const add = (start: string, end: string, id: string) => { const r = addContract(d, { ...blankContract('c4', start, '건별 유상'), end }, id); assert.ok(r.ok); if (r.ok) d = r.data; return r.ok ? r.no : ''; };
  assert.deepEqual([add('2026-01-01', '2026-06-30', 'a'), add('2026-07-01', '2026-12-31', 'b'), add('2027-01-01', '2027-12-31', 'c')], ['MA-2026-001', 'MA-2026-002', 'MA-2027-001']);
  d = { ...d, master: { ...d.master, contracts: d.master.contracts.filter((c) => c.id !== 'b') } };
  assert.equal(add('2026-07-01', '2026-12-31', 'd'), 'MA-2026-003');
  assert.deepEqual(overlapping(d.master, { customer: 'c4', start: '2026-06-30', end: '2026-07-01' }).map((c) => c.no), ['MA-2026-001', 'MA-2026-003']);
  assert.deepEqual(overlapping(d.master, { customer: 'c4', start: '2026-06-30', end: '2026-07-01' }, 'a').map((c) => c.no), ['MA-2026-003']);
  assert.equal(overlapping(d.master, { customer: 'c1', start: '2026-06-30', end: '2026-07-01' }).length, 0);   // 다른 고객사는 보지 않는다
  // 고치면 번호 · 고객사는 그대로
  const u = updateContract(d, 'a', { ...blankContract('c1', '2026-02-01', '유상 유지보수'), end: '2026-05-31' });
  assert.ok(u.ok && u.data.master.contracts.find((c) => c.id === 'a')!.no === 'MA-2026-001' && u.data.master.contracts.find((c) => c.id === 'a')!.customer === 'c4');
  // 읽을 수 없는 계약은 막는다
  assert.deepEqual([addContract(d, { ...blankContract('c4', '2026-01-01', ''), end: '2026-02-01' }, 'x').ok, addContract(d, { ...blankContract('c4', '2026-03-01', '건별 유상'), end: '2026-02-01' }, 'x').ok, addContract(d, { ...blankContract('c4', '2026-01-01', '건별 유상'), scope: [] }, 'x').ok], [false, false, false]);
});

ok('6판 — 설치장비의 계약 포함: 범위(H/W · S/W)와 대상 장비로 판단한다', () => {
  const d = sampleData(BASE);
  const eq = (id: string) => d.master.equips.find((e) => e.id === id)!;
  assert.equal(coverOf(d, 'c2', eq('e4'), BASE)?.no.startsWith('MA-'), true);    // 대성로지스 계약의 대상 = G-30 만
  assert.equal(coverOf(d, 'c2', eq('e5'), BASE), null);                          // 같은 H/W 라도 대상이 아니면 범위 외
  assert.equal(coverOf(d, 'c1', eq('e1'), BASE)?.type, '유상 유지보수');          // 대상이 비었으면 범위 안 장비 전체
  assert.equal(coverOf(d, 'c3', d.master.equips.find((e) => e.customer === '미래내과의원')!, BASE), null);   // 만료
  assert.equal(coverOf(d, 'c5', eq('e12'), BASE)?.no, AUTO_NO);                  // 호텔 키오스크는 하자보수(자동)
});

ok('6판 — AS대장 · KPI · 주간 보고는 계약 · 사업장과 상관없이 5판과 글자 단위로 같다', () => {
  const base = JSON.parse(readFileSync(new URL('./fixtures/calc-baseline.json', import.meta.url), 'utf-8'));
  assert.deepEqual(snap(sampleData(BASE)), base.sample);
  // 계약을 모두 지워도, 더해도 대장 행은 같다
  const d = sampleData(BASE);
  const none = { ...d, master: { ...d.master, contracts: [] } };
  assert.deepEqual(ledgerRows(none, BASE), ledgerRows(d, BASE));
  assert.deepEqual(kpiOf(none, '2026-Q4'), kpiOf(d, '2026-Q4'));
});

/** 9판에서 더한 제품군 6개를 떼고, 10판에서 바꾼 이름(예약 패널 → 월패드)을 되돌린다 — 나머지 기준 정보가 그대로인지 견줄 때 */
const NEW9 = ['DSP', 'SVR', 'SEN', 'MTG', 'LCK', 'VIS'];
const strip9 = <T extends { families: { code: string }[] }>(m: T): T => { assert.deepEqual(m.families.slice(-6).map((x) => x.code), NEW9); return { ...m, families: m.families.slice(0, -6).map((x) => { const f = x as { code: string; name?: string }; if (f.code !== 'PNL') return x; assert.equal(f.name, '월패드'); return { ...x, name: '예약 패널' }; }) }; };

ok('6판 — 5판 데이터 옮기기: 요청 · 고객사 · 설치장비는 한 칸도 바뀌지 않고, 계약은 빈 목록 · 만료 임박 30일', () => {
  // scripts/fixtures/v5-sample.json = 5판 커밋(73d4aab)의 sampleData('2026-12-09')
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v5-sample.json', import.meta.url), 'utf-8'));
  const before = JSON.parse(JSON.stringify(raw));
  assert.deepEqual([raw.v, 'contracts' in raw.master, 'expireSoon' in raw.settings], [5, false, false]);
  const m = migrate(raw, BASE);
  assert.deepEqual(raw, before);
  assert.deepEqual([m.changed, m.data.v], [true, DATA_V]);
  assert.deepEqual(strip7(m.data.tickets), before.tickets);
  const { contracts, contractTypes, custReqs: _cr, ...restM } = m.data.master;
  assert.deepEqual(strip9(restM), before.master);
  assert.deepEqual([contracts, contractTypes], [[], ['무상 하자보수', '유상 유지보수', '건별 유상']]);
  assert.deepEqual(strip6(m.data.settings), before.settings);
  assert.equal(m.data.settings.expireSoon, 30);
  assert.ok(m.notes.some((x) => x.includes('6판') && x.includes('고객사 관리')));
  assert.ok(!m.notes.some((x) => x.includes('5판으로')));                        // 5판 안내는 다시 나오지 않는다
  assert.deepEqual(ledgerRows(m.data, BASE), ledgerRows(before, BASE));
  assert.deepEqual(kpiOf(m.data, '2026-Q4'), kpiOf(before, '2026-Q4'));
  const again = migrate(m.data, BASE);
  assert.ok(!again.changed && again.data === m.data);
  // 모든 계약 상태가 ‘계약 없음’ — 설치일이 없으므로 자동 하자보수도 없다
  assert.ok(m.data.master.customers.every((c) => custState(m.data, c.id, BASE).status === 'none'));
});

ok('6판 — 병합하면 계약 · 사업장도 대표로 옮기고, 겹쳐 빠진 장비를 가리키던 계약은 대표의 장비를 가리킨다', () => {
  const d = sampleData(BASE);
  const dup = { id: 'dup', name: '대성로지스 2센터', aliases: [], code: 'C-0099', sites: [{ id: 'sx', name: '3센터', address: '' }] };
  const e = { ...d.master.equips.find((x) => x.id === 'e4')!, id: 'e4dup', customer: '대성로지스 2센터' };
  const data = { ...d, master: { ...d.master, customers: [...d.master.customers, dup], equips: [...d.master.equips, e], contracts: [...d.master.contracts, { ...d.master.contracts.find((c) => c.customer === 'c2')!, id: 'kd', no: 'MA-2025-900', customer: 'dup', equips: ['e4dup'] }] } };
  assert.equal(mergeImpact(data, 'c2', ['dup']).contracts, 1);
  const r = mergeCustomers(data, 'c2', ['dup'], BASE)!;
  const kd = r.master.contracts.find((c) => c.id === 'kd')!;
  assert.deepEqual([kd.customer, kd.equips], ['c2', ['e4']]);
  assert.deepEqual(r.master.customers.find((c) => c.id === 'c2')!.sites!.map((s) => s.name), ['1센터', '2센터', '3센터']);
  assert.ok(!r.master.equips.some((x) => x.id === 'e4dup'));
  assert.deepEqual(ledgerRows(r, BASE), ledgerRows(data, BASE));                // 옮긴 요청이 없으면 대장은 그대로
});

ok('6판 — 사업장: 이름은 비우거나 겹칠 수 없고, 설치장비가 있는 사업장은 뺄 수 없다', () => {
  const d = sampleData(BASE);
  const c2 = d.master.customers.find((c) => c.id === 'c2')!;
  assert.equal(setSites(d, 'c2', c2.sites!.filter((s) => s.id !== 's2a')).ok, false);   // e4 · e5 가 1센터
  const ok2 = setSites(d, 'c2', c2.sites!.filter((s) => s.id !== 's2b'));
  assert.ok(ok2.ok && ok2.data.master.customers.find((c) => c.id === 'c2')!.sites!.length === 1);
  assert.equal(setSites(d, 'c2', [...c2.sites!, { id: 'n', name: ' 1센터 ', address: '' }]).ok, false);
  assert.equal(setSites(d, 'c2', [...c2.sites!, { id: 'n', name: '', address: '' }]).ok, false);
});

ok('6판 — 요청 이력: 연도별 건수 · 많이 나온 장비 3개 · 진행 중', () => {
  const d = sampleData(BASE);
  const h = historyOf(d, '한빛정밀');
  const ts = d.tickets.filter((t) => t.customer === '한빛정밀');
  assert.equal(h.years.reduce((a, y) => a + y.n, 0), ts.length);
  assert.ok(h.top.length <= 3 && h.top.every((x, i, a) => i === 0 || a[i - 1].n >= x.n));
  assert.equal(h.open, ts.filter((t) => t.status !== 'done').length);
});

ok('6판 — 초성 검색: ‘ㅎㅂ’ 로 한빛정밀, 대소문자 · 빈칸 무시, 섞인 글은 글자 그대로', () => {
  assert.equal(chosung('한빛정밀'), 'ㅎㅂㅈㅁ');
  assert.deepEqual([matchText('ㅎㅂ', ['한빛정밀']), matchText('ㄷㅅ', ['한빛정밀', '대성']), matchText('ㅎㅂ', ['미래내과의원']), matchText('c-0001', ['C-0001']), matchText('한빛 정밀', ['한빛정밀']), matchText('', ['x'])], [true, true, false, true, true, true]);
  assert.equal(matchText('ㅎ빛', ['한빛정밀']), false);                            // 초성과 글자가 섞이면 글자 그대로 견준다
});

ok('6판 — 엑셀 일괄 등록 4종: 없는 코드는 오류, 비슷한 이름은 중복 의심, 있는 것은 건너뛰고, 넣을 때 코드가 붙는다', () => {
  const d = sampleData(BASE);
  // 양식: 1행 제목 · 2행 ※ 안내 — 안내 줄은 읽지 않는다
  assert.deepEqual(dropHint(templateRows('customer')), [BULK_HEADS.customer]);
  // 고객사
  const cp = plan4('customer', [BULK_HEADS.customer, ['가상 신규상사', '', '', '한예린', '', '', '본점, 지점'], ['한빛정밀(주)'], ['한빛정밀 본사'], ['가상 신규상사'], ['나무 상회', '', '', '없는사람'], ['']], d);
  assert.deepEqual(cp.rows.map((r) => [r.line, r.state]), [[2, 'ok'], [3, 'skip'], [4, 'dup'], [5, 'skip'], [6, 'error']]);
  const ca = apply4(d, cp, uid);
  assert.equal(ca.n, 1);
  const nc = ca.data.master.customers.find((c) => c.name === '가상 신규상사')!;
  assert.deepEqual([nc.code, nc.sales, nc.sites!.map((s) => s.name)], ['C-0006', '한예린', ['본점', '지점']]);
  assert.equal(apply4(d, cp, uid, true).n, 2);                                    // 중복 의심도 넣기
  assert.deepEqual(ca.data.master.customers.filter((c) => c.id !== nc.id), d.master.customers);   // 있던 고객사는 바뀌지 않는다
  // 계약
  const kp = plan4('contract', [BULK_HEADS.contract, ['C-0004', '유상 유지보수', '2026-01-01', '2026-12-31', 'H/W, S/W', '방문, 원격', '', 'Y', 'N'], ['C-0004', '유상 유지보수', '2026-06-01', '2027-05-31', 'H/W'], ['C-9999', '유상 유지보수', '2026-01-01', '2026-12-31', 'H/W'], ['C-0004', '평생 무상', '2026-01-01', '2026-12-31', 'H/W'], ['C-0004', '건별 유상', '2026-12-31', '2026-01-01', 'H/W'], ['C-0004', '건별 유상', '2026-01-01', '2026-12-31', 'PC'], ['C-0001', '유상 유지보수', '2026-01-01', '2026-12-31', 'H/W']], d);
  assert.deepEqual(kp.rows.map((r) => r.state), ['ok', 'ok', 'error', 'error', 'error', 'error', 'dup']);   // 한빛정밀은 지금 계약과 겹친다
  const ka = apply4(d, kp, uid);
  assert.equal(ka.n, 1);                                                          // 둘째 줄은 넣는 순간 첫째 줄과 겹쳐 중복 의심이 되어 빠진다
  const k = ka.data.master.contracts.find((c) => c.customer === 'c4')!;
  assert.deepEqual([k.no, k.scope, k.methods, k.consumables, k.autoRenew], ['MA-2026-' + String(d.master.contracts.filter((c) => c.start.startsWith('2026')).length + 1).padStart(3, '0'), ['hw', 'sw'], ['방문', '원격'], true, false]);
  // 품목
  const ip = plan4('item', [BULK_HEADS.item, ['H/W', 'KSK', '무인 발권기', 'T-10', '가상전자', '', '24'], ['H/W', 'KSK', '좌석 예약 키오스크', 'K-200'], ['H/W', 'ZZZ', '무언가'], ['S/W', 'WEB', '예약 관리자 웹'], ['X', 'KSK', '무언가']], d);
  assert.deepEqual(ip.rows.map((r) => r.state), ['ok', 'skip', 'error', 'dup', 'error']);
  const ia = apply4(d, ip, uid);
  const ni = ia.data.master.items.find((x) => x.name === '무인 발권기')!;
  assert.deepEqual([ni.code, ni.warranty], ['H-KSK-005', 24]);
  // 설치장비
  const sp = plan4('install', [BULK_HEADS.install, ['C-0002', 'H-KSK-001', '', '2센터', '2', '물류동', '', 'SN-1', '2026-03-02'], ['C-0002', 'H-NOPE-001'], ['C-0002', 'H-KSK-001', '', '9센터'], ['C-0001', 'H-KSK-001', '좌석 예약 키오스크 K-200'], ['C-0002', 'H-KSK-001', '가, 나']], d);
  assert.deepEqual(sp.rows.map((r) => r.state), ['ok', 'error', 'error', 'skip', 'error']);
  const sa = apply4(d, sp, uid);
  const ne = sa.data.master.equips[sa.data.master.equips.length - 1];
  assert.deepEqual([ne.customer, ne.item, ne.name, ne.site, ne.qty, ne.installed], ['대성로지스', 'H-KSK-001', '좌석 예약 키오스크 K-200', 's2b', 2, '2026-03-02']);
  assert.deepEqual(sa.data.tickets, d.tickets);
  // 머리 줄이 없으면 읽지 않는다
  assert.equal(plan4('item', [['a', 'b'], ['c', 'd']], d).headerFound, false);
});


// ── 7판: 유지보수 판정 ─────────────────────────────────────────────

/** 판정 시험용 — 고객사 c4(청담에듀학원) 하나에 계약을 마음대로 넣는다. 장비: e10 H/W 패널, e11 S/W 웹 */
const J = (contracts: Partial<import('../src/domain/as').Contract>[], soon = 30) => {
  const base = sampleData(BASE);
  const m = base.master;
  const equips = m.equips.filter((e) => e.customer !== '청담에듀학원').concat([
    { id: 'jh1', customer: '청담에듀학원', kind: 'hw', name: '가상 패널 A', location: '1층', detail: '', aliases: [], item: 'H-PNL-001' },
    { id: 'jh2', customer: '청담에듀학원', kind: 'hw', name: '가상 패널 B', location: '2층', detail: '', aliases: [], item: 'H-PNL-001' },
    { id: 'js1', customer: '청담에듀학원', kind: 'sw', name: '가상 웹 1.0', location: '', detail: '', aliases: [], item: 'S-WEB-001' },
  ]);
  const ks = contracts.map((k, i) => ({ id: 'jk' + i, no: 'MA-2026-9' + String(i).padStart(2, '0'), customer: 'c4', type: '유상 유지보수', start: '2026-01-01', end: '2026-12-31', scope: ['hw', 'sw'] as ('hw' | 'sw')[], equips: [], methods: [], visits: '', consumables: false, autoRenew: false, file: '', ...k }));
  return { ...base, master: { ...m, equips, contracts: [...m.contracts.filter((k) => k.customer !== 'c4'), ...ks] }, settings: { ...base.settings, expireSoon: soon } };
};
const jin = (date: string, equips: string[], type = '오류', unknown = 0) => ({ customer: 'c4', date, equips, type, unknown });

ok('7판 판정 — 계약 시작일 · 종료일 당일은 무상, 하루 앞 · 하루 뒤는 유상(기간 외)', () => {
  const d = J([{ start: '2026-03-01', end: '2026-08-31' }]);
  assert.deepEqual(['2026-02-28', '2026-03-01', '2026-08-31', '2026-09-01'].map((x) => judge(d, jin(x, ['jh1'])).verdict), ['paidPeriod', 'free', 'free', 'paidPeriod']);
  const last = judge(d, jin('2026-08-31', ['jh1']));
  assert.deepEqual([last.contract?.no, last.dday, last.soon], ['MA-2026-900', 0, true]);
});

ok('7판 판정 — 계약 없음은 유상(기간 외), 고객사 미선택은 확인 필요', () => {
  const d = J([]);
  const r = judge(d, jin('2026-06-01', ['jh1']));
  assert.deepEqual([r.verdict, r.contract, r.out], ['paidPeriod', null, []]);
  assert.equal(judge(d, { ...jin('2026-06-01', ['jh1']), customer: '' }).verdict, 'check');
  assert.equal(judge(d, jin('2026-06-01', [])).verdict, 'paidPeriod');               // 기간 외가 먼저다(장비를 안 골라도)
});

ok('7판 판정 — 장비 미선택 · 미등록 장비 · 문의 유형은 확인 필요(유효 계약이 있을 때)', () => {
  const d = J([{}]);
  assert.deepEqual([judge(d, jin('2026-06-01', [])).verdict, judge(d, jin('2026-06-01', ['jh1'], '오류', 1)).verdict, judge(d, jin('2026-06-01', ['jh1'], '문의')).verdict, judge(d, jin('2026-06-01', ['없는장비'])).verdict, judge(d, jin('2026-06-01', ['e1'])).verdict], ['check', 'check', 'check', 'check', 'check']);   // e1 은 다른 고객사 장비
  assert.equal(judge(d, jin('2026-06-01', ['jh1'], '요청')).verdict, 'free');
});

ok('7판 판정 — H/W 계약에 S/W 장비는 유상(범위 외), 범위 밖 장비 목록을 돌려준다', () => {
  const d = J([{ scope: ['hw'] }]);
  const r = judge(d, jin('2026-06-01', ['js1']));
  assert.deepEqual([r.verdict, r.out.map((e) => e.name), r.contract?.no], ['paidScope', ['가상 웹 1.0'], 'MA-2026-900']);
  assert.equal(judge(d, jin('2026-06-01', ['jh1', 'jh2'])).verdict, 'free');
});

ok('7판 판정 — 장비 2대 가운데 1대가 대상 장비가 아니면 유상(범위 외), 그 1대만 돌려준다', () => {
  const d = J([{ scope: ['hw'], equips: ['jh1'] }]);
  const r = judge(d, jin('2026-06-01', ['jh1', 'jh2']));
  assert.deepEqual([r.verdict, r.out.map((e) => e.id)], ['paidScope', ['jh2']]);
  assert.equal(judge(d, jin('2026-06-01', ['jh1'])).verdict, 'free');
});

ok('7판 판정 — 계약 2건이 겹치면 종료일이 늦은 계약이 근거, 둘이 나눠 덮어도 무상', () => {
  const d = J([{ no: 'X', start: '2026-01-01', end: '2026-09-30' }, { start: '2026-05-01', end: '2027-04-30' }]);
  const r = judge(d, jin('2026-06-01', ['jh1']));
  assert.deepEqual([r.verdict, r.contract?.id, r.dday], ['free', 'jk1', 333]);
  // H/W 만인 계약 + S/W 만인 계약 — 장비마다 덮는 계약이 있으면 무상, 근거는 둘 다 덮는 계약이 없으니 덮는 것 가운데 늦은 것
  const d2 = J([{ scope: ['hw'], end: '2026-12-31' }, { scope: ['sw'], end: '2026-10-31' }]);
  const r2 = judge(d2, jin('2026-06-01', ['jh1', 'js1']));
  assert.deepEqual([r2.verdict, r2.contract?.id], ['free', 'jk0']);
});

ok('7판 판정 — 만료 D-30 이면 무상이어도 D-n · 만료 임박을 함께 돌려준다(D-31 은 임박 아님)', () => {
  const d = J([{ start: '2026-01-01', end: '2026-07-01' }]);
  const a = judge(d, jin('2026-06-01', ['jh1']));
  const b = judge(d, jin('2026-05-31', ['jh1']));
  assert.deepEqual([a.verdict, a.dday, a.soon, b.dday, b.soon], ['free', 30, true, 31, false]);
  assert.equal(judge(J([{ start: '2026-01-01', end: '2026-07-01' }], 10), jin('2026-06-01', ['jh1'])).soon, false);   // 기준일은 설정값
});

ok('7판 판정 — 요청의 장비 이름을 설치장비로 읽고, 자동 하자보수도 근거가 된다', () => {
  const d = sampleData(BASE);
  const t = { customer: '그랜드오션호텔', date: BASE, type: '오류', hw: '좌석 예약 키오스크 K-4, 해당 없음', sw: '' };
  assert.deepEqual(equipsOfTicket(d, t), { ids: ['e12'], unknown: [] });
  assert.deepEqual(equipsOfTicket(d, { ...t, hw: '없는 장비' }).unknown, ['없는 장비']);
  const r = judgeTicket(d, t);
  assert.deepEqual([r.verdict, r.contract?.auto], ['free', true]);
  assert.equal(judgeTicket(d, { ...t, equipReq: '새 키오스크 · 3층' }).verdict, 'check');   // 장비 등록 요청이 있으면 확인 필요
  assert.equal(judgeTicket(d, { ...t, customer: '한빛', hw: '좌석 예약 키오스크 K-200' }).verdict, 'free');   // 고객사의 다른 이름도 읽는다
});

ok('7판 판정 — 스냅샷은 접수 시점 고객사명 · 코드 · 품목코드를 남기고, 계약이 바뀌어도 그대로다', () => {
  const d = sampleData(BASE);
  const t = { customer: '한빛정밀', date: BASE, type: '오류', hw: '좌석 예약 키오스크 K-200', sw: '' };
  const sn = snapshotOf(d, t, BASE);
  assert.deepEqual([sn.v, sn.customer, sn.code, sn.items, sn.no.startsWith('MA-')], ['free', '한빛정밀', 'C-0001', ['H-KSK-001'], true]);
  // 이미 판정이 있는 요청은 계약을 지워도 다시 채우지 않는다
  const withJ = { ...d, tickets: d.tickets.map((x) => ({ ...x, judge: sn })) };
  const noK = { ...withJ, master: { ...withJ.master, contracts: [] } };
  assert.equal(fillJudges(noK, BASE), noK);
});

ok('7판 판정 — 사람이 바꿀 때는 사유가 필요하고, 이력에 ‘판정: A → B (사유)’', () => {
  const d = sampleData(BASE);
  const t = d.tickets.find((x) => x.judge?.v === 'check')!;
  assert.equal(changeVerdict(t, 'free', '  ', BASE), null);
  assert.equal(changeVerdict(t, 'check', '같은 값', BASE), null);
  const n = changeVerdict(t, 'paidScope', '고객 과실 파손', BASE)!;
  assert.deepEqual([n.judge!.v, n.judge!.manual, n.logs[n.logs.length - 1].text], ['paidScope', '고객 과실 파손', '판정: 확인 필요 → 유상(범위 외) (고객 과실 파손)']);
  assert.deepEqual(ledgerRow(n, d.settings, BASE), ledgerRow(t, d.settings, BASE));   // 판정은 AS대장에 나가지 않는다
});

ok('7판 — 6판 데이터 옮기기: 요청의 기존 값은 그대로, 판정만 채우고, 대장 · KPI 는 같다', () => {
  // scripts/fixtures/v6-sample.json = 6판 커밋(c36371e)의 sampleData('2026-12-09')
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v6-sample.json', import.meta.url), 'utf-8'));
  const before = JSON.parse(JSON.stringify(raw));
  assert.deepEqual([raw.v, raw.tickets.some((t: Ticket) => t.judge)], [6, false]);
  const m = migrate(raw, BASE);
  assert.deepEqual(raw, before);
  assert.deepEqual([m.changed, m.data.v], [true, DATA_V]);
  assert.deepEqual(strip7(m.data.tickets), before.tickets);
  assert.ok(m.data.tickets.every((t) => t.judge));
  const { custReqs, ...restM } = m.data.master;
  assert.deepEqual([strip9(restM), custReqs], [before.master, []]);
  assert.deepEqual(m.data.settings, before.settings);
  assert.deepEqual(ledgerRows(m.data, BASE, '', '', true), ledgerRows(before, BASE, '', '', true));
  assert.deepEqual(kpiOf(m.data, '2026-Q4'), kpiOf(before, '2026-Q4'));
  const v = (no: string) => m.data.tickets.find((t) => t.no === no)!.judge!.v;
  assert.deepEqual([v('AS-2610-001'), v('AS-2611-002'), v('AS-2611-006'), v('AS-2611-003')], ['free', 'paidPeriod', 'paidScope', 'check']);   // 청담에듀학원은 계약 정보가 없어 확인 필요
  assert.ok(m.notes.some((x) => x.includes('7판') && x.includes('판정')));
  const again = migrate(m.data, BASE);
  assert.ok(!again.changed && again.data === m.data);
  // 계약 정보가 없는 5판 데이터는 모두 ‘확인 필요’
  const v5 = migrate(JSON.parse(readFileSync(new URL('./fixtures/v5-sample.json', import.meta.url), 'utf-8')), BASE);
  assert.ok(v5.data.tickets.every((t) => t.judge?.v === 'check'));
});

ok('7판 — AI 답변의 고객사 · 장비도 등록 목록과 맞추고, 맞추지 못한 값은 빈칸 + 목록으로 알린다', () => {
  const d = sampleData(BASE);
  const ans = (c: string, hw: string, sw = '없음') => ['고객사: ' + c, 'H/W: ' + hw, 'S/W: ' + sw, '요청유형: 오류'].join('\n');
  const ok1 = ans('한빛정밀', '좌석 예약 키오스크 K-200');
  assert.deepEqual([fillFromExtract(ok1, d).customer, fillFromExtract(ok1, d).hw, unmatchedOf(ok1, d)], ['한빛정밀', '좌석 예약 키오스크 K-200', []]);
  const bad = ans('없는상사', '좌석 예약 키오스크 K-200');
  assert.deepEqual([fillFromExtract(bad, d).customer ?? '', unmatchedOf(bad, d)], ['', [{ key: '고객사', value: '없는상사' }, { key: 'H/W', value: '좌석 예약 키오스크 K-200' }]]);
  const badEq = ans('한빛정밀', '가상 프린터 Z-1, 좌석 예약 키오스크 K-200');
  assert.deepEqual([fillFromExtract(badEq, d).hw, unmatchedOf(badEq, d)], ['좌석 예약 키오스크 K-200', [{ key: 'H/W', value: '가상 프린터 Z-1' }]]);
  assert.deepEqual(unmatchedOf(ans('한빛정밀', '해당 없음', '확인 필요'), d), []);
});

// ── 4단계: 현황 · 보고 반영 ─────────────────────────────────────────

ok('4단계 — 만료 임박 목록 · 팀즈 메시지 글(고객사명 · 계약번호 · 종료일 · D-n · 영업담당)', () => {
  const d = sampleData(BASE);
  const list = expiringCustomers(d, BASE);
  assert.deepEqual(list.map((x) => [x.customer, x.dday]), [['대성로지스', 20]]);
  const msg = expiryMessage(list, BASE, d.settings.expireSoon);
  assert.ok(msg.includes('대성로지스 (C-0002)') && msg.includes(list[0].no) && msg.includes('종료 ' + list[0].end) && msg.includes('D-20') && msg.includes('영업담당'));
  assert.ok(expiryMessage([], BASE).includes('없습니다'));
  // 기준을 늘리면 더 들어오고, 사용 안 함 고객사는 빠진다
  const wide = { ...d, settings: { ...d.settings, expireSoon: 400 } };
  assert.ok(expiringCustomers(wide, BASE).length > 1);
  const off = { ...wide, master: { ...wide.master, customers: wide.master.customers.map((c) => ({ ...c, active: c.name !== '대성로지스' })) } };
  assert.ok(!expiringCustomers(off, BASE).some((x) => x.customer === '대성로지스'));
});

ok('4단계 — 계약 확인 필요 숫자 · 연간 유상 전환 · 판정별 접수', () => {
  const d = sampleData(BASE);
  const w = contractWatch(d, BASE);
  assert.equal(w.soon.length, 1);
  assert.ok(w.periodOut.every((t) => t.date.startsWith('2026-12') && t.judge?.v === 'paidPeriod') && w.periodOut.length > 0);
  assert.deepEqual([w.check.length, w.equipReq.length], [d.tickets.filter((t) => t.judge?.v === 'check').length, 0]);
  const paid = paidThisYear(d, BASE);
  assert.equal([...paid.values()].reduce((a, b) => a + b, 0), d.tickets.filter((t) => t.date.startsWith('2026') && (t.judge?.v === 'paidScope' || t.judge?.v === 'paidPeriod')).length);
  assert.deepEqual(byVerdict(d.tickets).map(([k]) => k), ['무상(범위 내)', '유상(범위 외)', '유상(기간 외)', '확인 필요']);
  assert.deepEqual(byVerdict([{ ...d.tickets[0], judge: undefined }]), [['확인 필요', 1]]);
});

ok('4단계 — 주간 보고: 1~8번은 그대로, 9 · 10번만 뒤에 붙는다', () => {
  const d = sampleData(BASE);
  const w = weekOf(d, '2026-11-30', BASE);
  const extra = weeklyJudgeText(w);
  assert.ok(extra.startsWith('9. 판정별 접수') && extra.includes('\n10. 계약 외(유상) 처리 공수 합계'));
  assert.ok(!weeklyText(w, d, BASE).includes('9. 판정별'));            // 원래 글에는 없다(화면이 뒤에 잇는다)
  // 유상 판정으로 끝낸 건의 공수만 센다
  const done = { ...d, tickets: d.tickets.map((t) => (t.no === 'AS-2612-003' ? { ...t, status: 'done' as const, doneDate: '2026-12-02', hours: 2.5 } : t)) };
  const w2 = weekOf(done, '2026-11-30', BASE);
  assert.ok(weeklyJudgeText(w2).includes('공수 합계 2.5시간') && weeklyJudgeText(w2).includes('AS-2612-003 | 대성로지스 | 유상(범위 외) | 공수 2.5시간'), weeklyJudgeText(w2));
});

ok('4단계 — AS대장 판정 열: 끄면 기존과 같은 줄 · 같은 엑셀 파일, 켜면 맨 오른쪽에 3열', () => {
  const d = sampleData(BASE);
  for (const extra of [false, true]) {
    assert.deepEqual(ledgerRowsJ(d, BASE, '', '', extra, false), ledgerRows(d, BASE, '', '', extra));
    assert.deepEqual(ledgerHeadJ({ ...d.settings, ledgerExtra: extra }), ledgerHead({ ...d.settings, ledgerExtra: extra }));
  }
  const at = new Date(Date.UTC(2026, 11, 9));
  assert.deepEqual(makeXlsx('AS대장', [ledgerHeadJ(d.settings), ...ledgerRowsJ(d, BASE)], at, { dateCols: [0, 16, 17] }), makeXlsx('AS대장', [ledgerHead(d.settings), ...ledgerRows(d, BASE)], at, { dateCols: [0, 16, 17] }));
  assert.equal(d.settings.ledgerJudge, undefined);                       // 처음 값은 끔
  const on = { ...d.settings, ledgerJudge: true };
  assert.deepEqual(ledgerHeadJ(on).slice(-3), JUDGE_COLS);
  assert.deepEqual(ledgerHeadJ(on).slice(0, 26), ledgerHead(on));
  const rows = ledgerRowsJ(d, BASE, '', '', false, true);
  const base = ledgerRows(d, BASE);
  assert.ok(rows.every((r, i) => r.length === 29 && JSON.stringify(r.slice(0, 26)) === JSON.stringify(base[i])));
  const k200 = rows.find((r) => r[8] === '좌석 예약 키오스크 K-200' && r[0] === '2026-10-30')!;
  assert.deepEqual(k200.slice(-3), ['무상(범위 내)', 'MA-2026-001', 'H-KSK-001']);
  // 판정 열이 붙은 파일을 다시 올려도 26개 항목은 그대로 읽힌다(판정 열은 읽지 않는다)
  const p = parseLedgerTable([ledgerHeadJ(on), ...rows], emptyData());
  assert.deepEqual([p.headerFound, p.rows.length], [true, rows.length]);
});

// ── 8판: 계약 · 고객사의 선택 칸 ─────────────────────────────────────

/** 8판의 선택 칸을 모두 채운 값(가상) */
const EXTRA8: Required<Pick<import('../src/domain/as').Contract, (typeof CONTRACT_EXTRA)[number]>> = {
  title: '가상 통합 유지보수', deal: '갱신', prev: 'k-old', party: '가상 통합용역사', site: 's2a', swCycle: '매월', hwCycle: '분기', swWay: '원격', hwWay: '방문',
  parts: '별도', freeLimit: '배터리 연 20개', response: '영업일 4시간 안', billing: '분기 후불', tasks: '정기 점검 · 장애 처리', paidItems: '이전 설치', note: '비고 글',
};
const extraOf = (c: object) => Object.fromEntries(CONTRACT_EXTRA.filter((k) => k in c).map((k) => [k, (c as Record<string, unknown>)[k]]));

ok('8판 — 7판 데이터 옮기기: 판 번호가 오르고(9판의 새 제품군만 더해진다) 요청 · 판정 · 기준 정보 · 설정은 한 칸도 바뀌지 않는다', () => {
  // scripts/fixtures/v7-sample.json = 7판 커밋(ae8065d)의 sampleData('2026-12-09')
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v7-sample.json', import.meta.url), 'utf-8'));
  const before = JSON.parse(JSON.stringify(raw));
  assert.deepEqual([raw.v, raw.tickets.length, raw.master.contracts.length > 0, raw.tickets.every((t: Ticket) => t.judge)], [7, 23, true, true]);
  // 지금 규칙과 다른 판정이 적혀 있어도 다시 계산하지 않는다
  raw.tickets[0].judge.v = before.tickets[0].judge.v = 'paidScope';
  const m = migrate(raw, BASE);
  assert.deepEqual(raw, before);                                       // 넣은 데이터를 고치지 않는다
  assert.deepEqual([m.changed, m.data.v], [true, DATA_V]);
  assert.deepEqual({ ...m.data, v: 7, master: strip9(m.data.master) }, before);
  assert.deepEqual([m.notes.length, m.notes[0].includes('8판'), m.notes[1].includes('9판'), m.notes[2].includes('10판')], [3, true, true, true]);
  assert.deepEqual(ledgerRows(m.data, BASE, '', '', true), ledgerRows(before, BASE, '', '', true));
  assert.deepEqual(kpiOf(m.data, '2026-Q4'), kpiOf(before, '2026-Q4'));
  const again = migrate(m.data, BASE);
  assert.ok(!again.changed && again.data === m.data);
});

ok('8판 — 계약 추가 · 편집을 거쳐도 선택 칸이 남는다(빈 값은 저장하지 않고, 비우면 지워진다)', () => {
  const d = sampleData(BASE);
  const a = addContract(d, { ...blankContract('c2', '2028-01-01', '유상 유지보수'), ...EXTRA8 }, 'k8');
  assert.ok(a.ok); if (!a.ok) return;
  const get = (x: typeof d) => x.master.contracts.find((c) => c.id === 'k8')!;
  assert.deepEqual(extraOf(get(a.data)), EXTRA8);
  // 편집 팝업과 같은 길: draftOf 로 초안을 만들고 비고만 고쳐 저장
  const draft = draftOf(get(a.data));
  assert.deepEqual(['id' in draft, 'no' in draft, 'auto' in draft], [false, false, false]);
  const u = updateContract(a.data, 'k8', { ...draft, note: '고친 비고' });
  assert.ok(u.ok); if (!u.ok) return;
  assert.deepEqual(get(u.data), { ...get(a.data), note: '고친 비고' });
  // 새 칸을 모르는 초안으로 저장해도 있던 값이 남는다
  const old = updateContract(u.data, 'k8', { ...blankContract('c2', '2028-01-01', '건별 유상') });
  assert.ok(old.ok && get(old.data).type === '건별 유상');
  if (old.ok) assert.deepEqual(extraOf(get(old.data)), { ...EXTRA8, note: '고친 비고' });
  // 비운 칸만 지워진다
  const cl = updateContract(u.data, 'k8', { ...draft, note: ' ', prev: '', parts: undefined });
  assert.ok(cl.ok); if (!cl.ok) return;
  const { note: _n, prev: _p, parts: _q, ...left } = EXTRA8;
  assert.deepEqual(extraOf(get(cl.data)), left);
  // 빈 초안으로 추가하면 새 칸이 하나도 생기지 않는다
  const b = addContract(d, { ...blankContract('c2', '2028-01-01', '유상 유지보수'), title: '', note: '  ' }, 'k8');
  assert.ok(b.ok && Object.keys(extraOf(get(b.data))).length === 0);
});

ok('8판 — 엑셀 일괄 등록 4종을 거쳐도 이미 있던 계약 · 고객사의 선택 칸이 남는다', () => {
  const d0 = sampleData(BASE);
  const d = { ...d0, master: { ...d0.master, customers: d0.master.customers.map((c) => (c.id === 'c2' ? { ...c, dealDept: '구매팀', dealTitle: '과장' } : c)), contracts: d0.master.contracts.map((c) => (c.customer === 'c2' ? { ...c, ...EXTRA8 } : c)) } };
  const sheets = {
    customer: [['가상 신규상사']], contract: [['C-0002', '유상 유지보수', '2029-01-01', '2029-12-31', 'H/W']],
    item: [['H/W', 'KSK', '무인 발권기', 'T-10']], install: [['C-0002', 'H-KSK-001', '가상 추가 장비']],
  };
  for (const kind of ['customer', 'contract', 'item', 'install'] as const) {
    const r = apply4(d, plan4(kind, [BULK_HEADS[kind], ...sheets[kind]], d), uid);
    assert.equal(r.n, 1, kind);
    assert.deepEqual(r.data.master.contracts.slice(0, d.master.contracts.length), d.master.contracts, kind);
    assert.deepEqual(r.data.master.customers.slice(0, d.master.customers.length), d.master.customers, kind);
  }
});

ok('8판 — 고객사 병합: 옮긴 계약의 이전 계약 · 사업장 연결이 그대로 이어진다', () => {
  const d = sampleData(BASE);
  const k = d.master.contracts.find((c) => c.customer === 'c2')!;
  const dup = { id: 'dup', name: '대성로지스 3센터', aliases: [], code: 'C-0099', sites: [{ id: 'sx', name: '1센터', address: '' }] };   // 대표에도 ‘1센터’가 있다
  const data = { ...d, master: { ...d.master, customers: [...d.master.customers, dup], contracts: [...d.master.contracts,
    { ...k, id: 'kx1', no: 'MA-2025-900', customer: 'dup', equips: [], site: 'sx' },
    { ...k, id: 'kx2', no: 'MA-2026-900', customer: 'dup', equips: [], ...EXTRA8, prev: 'kx1', site: 'sx' }] } };
  const r = mergeCustomers(data, 'c2', ['dup'], BASE)!;
  const k2 = r.master.contracts.find((c) => c.id === 'kx2')!;
  assert.deepEqual(extraOf(k2), { ...EXTRA8, prev: 'kx1', site: 'sx' });
  const prev = r.master.contracts.find((c) => c.id === k2.prev)!;
  assert.deepEqual([k2.customer, prev.no, prev.customer, prev.site], ['c2', 'MA-2025-900', 'c2', 'sx']);
  const rep = r.master.customers.find((c) => c.id === 'c2')!;
  assert.equal(rep.sites!.filter((s) => s.id === 'sx').length, 1);        // 이름이 같은 사업장이 있어도 id 로 남는다
  assert.deepEqual(r.master.contracts.filter((c) => d.master.contracts.some((x) => x.id === c.id)), d.master.contracts);
});

// ── 8판 2단계: 상태 · 판정 규칙 ─────────────────────────────────────

const D28 = '2026-12-28';
/** 접수일 12-28 의 상태와 H/W 장비(jh1) 판정 */
const at28 = (d: ReturnType<typeof J>, equips = ['jh1']) => ({ s: custState(d, 'c4', D28), j: judge(d, jin(D28, equips)) });

ok('8판 상태 — 건별 유상만 유효하면 계약 없음, 접수는 유상(범위 외) · 견적 확인', () => {
  const { s, j } = at28(J([{ type: '건별 유상' }]));
  assert.deepEqual([s.status, s.current, s.active, s.scope], ['none', null, [], []]);
  assert.deepEqual([j.verdict, j.why, j.contract?.no], ['paidScope', '건별 유상 계약입니다. 처리 전에 견적을 확인합니다.', 'MA-2026-900']);
  // 유지보수 계약과 함께 있으면 건별 유상은 덮는 계약으로 보지 않는다
  const mix = J([{ type: '건별 유상', scope: ['hw'] }, { scope: ['sw'] }]);
  assert.deepEqual([at28(mix).j.verdict, at28(mix, ['js1']).j.verdict], ['paidScope', 'free']);
});

ok('8판 상태 — 종료일이 지난 자동갱신 계약은 만료 · 확인 필요(자동갱신이 아니면 유상(기간 외))', () => {
  const { s, j } = at28(J([{ end: '2026-12-20', autoRenew: true }]));
  assert.deepEqual([s.status, s.dday], ['expired', null]);
  assert.deepEqual([j.verdict, j.why, j.soon], ['check', '자동갱신 계약(MA-2026-900)의 종료일이 지났습니다. 갱신 여부를 확인해 주세요.', false]);
  assert.equal(at28(J([{ end: '2026-12-20' }])).j.verdict, 'paidPeriod');
  assert.equal(judge(J([{ end: '2026-12-20', autoRenew: true }]), jin('2026-12-20', ['jh1'])).verdict, 'free');   // 종료일 당일까지는 유효
});

ok('8판 상태 — 이어지는 갱신 계약이 등록돼 있으면 만료 임박이 아니다(하루라도 비면 이어진 것이 아니다)', () => {
  const { s } = at28(J([{ end: '2027-01-05' }, { start: '2027-01-06', end: '2028-01-05' }]));
  assert.deepEqual([s.status, s.renewed, s.end, s.current?.id, s.dday], ['active', true, '2028-01-05', 'jk0', 373]);
  const gap = at28(J([{ end: '2027-01-05' }, { start: '2027-01-07', end: '2028-01-05' }])).s;
  assert.deepEqual([gap.status, gap.renewed, gap.dday], ['soon', false, 8]);
});

ok('8판 상태 — H/W · S/W 가운데 먼저 끝나는 쪽이 기준이고, 알림의 종료일도 같다', () => {
  const d = J([{ scope: ['hw'], end: '2027-01-05' }, { scope: ['sw'], end: '2027-12-31' }]);
  const { s } = at28(d);
  assert.deepEqual([s.status, s.dday, s.current?.id, s.scope], ['soon', 8, 'jk0', ['hw', 'sw']]);
  const e = expiringCustomers(d, D28).find((x) => x.id === 'c4')!;
  assert.deepEqual([e.end, e.dday, e.no], ['2027-01-05', 8, 'MA-2026-900']);
  // 갱신했어도 갱신 계약이 곧 끝나면 그 종료일로 알린다
  const r = expiringCustomers(J([{ end: '2027-01-05' }, { start: '2027-01-06', end: '2027-01-20' }]), D28).find((x) => x.id === 'c4')!;
  assert.deepEqual([r.end, r.dday], ['2027-01-20', 23]);
});

ok('8판 상태 — 앞으로 시작할 계약만 있으면 시작 예정', () => {
  const { s, j } = at28(J([{ start: '2027-02-01', end: '2028-01-31' }]));
  assert.deepEqual([s.status, s.current?.start, s.dday, s.active], ['planned', '2027-02-01', null, []]);
  assert.equal(j.verdict, 'paidPeriod');
});

ok('8판 상태 — 본계약이 끝나고 장비 보증만 남으면 하자보수만, 그 장비가 사용 안 함이면 만료', () => {
  const base = J([{ end: '2026-11-30' }]);
  const make = (active: boolean) => ({ ...base, master: { ...base.master, items: base.master.items.map((i) => (i.code === 'H-PNL-001' ? { ...i, warranty: 12 } : i)), equips: base.master.equips.map((e) => (e.id === 'jh1' ? { ...e, installed: '2026-06-01', active } : e)) } });
  const on = at28(make(true));
  assert.deepEqual([on.s.status, on.s.current?.no, on.s.scope, on.j.verdict], ['warranty', AUTO_NO, ['hw'], 'free']);
  const off = at28(make(false));
  assert.deepEqual([off.s.status, off.s.current?.id, off.s.active], ['expired', 'jk0', []]);
});

ok('8판 판정 — 부품비 별도 계약: H/W 를 고르면 안내(extra)가 붙고 판정은 무상 그대로, 스냅샷에도 남는다', () => {
  const d = J([{ parts: '별도', freeLimit: '배터리 연 20개' }]);
  const hw = at28(d).j;
  assert.deepEqual([hw.verdict, hw.extra], ['free', 'H/W 부품비 별도 · 배터리 연 20개']);
  assert.deepEqual([at28(d, ['js1']).j.verdict, 'extra' in at28(d, ['js1']).j], ['free', false]);       // S/W 만이면 없다
  assert.equal(at28(J([{ parts: '별도' }])).j.extra, 'H/W 부품비 별도');                                 // 한도가 없으면 앞 글만
  assert.equal('extra' in at28(J([{ parts: '포함', freeLimit: '배터리 연 20개' }])).j, false);
  assert.equal('extra' in at28(J([{ parts: '별도', equips: ['jh2'] }])).j, false);                       // 범위 외(유상)에는 붙이지 않는다
  const t = { customer: '청담에듀학원', date: D28, type: '오류', hw: '가상 패널 A', sw: '' };
  assert.equal(snapshotOf(d, t, D28).extra, 'H/W 부품비 별도 · 배터리 연 20개');
  assert.equal('extra' in snapshotOf(d, { ...t, hw: '', sw: '가상 웹 1.0' }, D28), false);
});

// ── 8판 3단계 — 일괄 등록 새 열 · 통합 등록(가상 데이터) ──
const bulkRow = (kind: BulkKind, v: Record<string, string>): string[] => {
  const heads = BULK_HEADS[kind].map((h) => h.replace(/\*$/, ''));
  for (const k of Object.keys(v)) assert.ok(heads.includes(k), '없는 열: ' + k);
  return heads.map((h) => v[h] ?? '');
};
const bulkSheet = (kind: BulkKind, rows: Record<string, string>[], name = BULK_LABEL[kind]): BulkSheet => {
  const all = [BULK_HEADS[kind], ...rows.map((r) => bulkRow(kind, r))];
  return { kind, name, rows: all, lines: all.map((_, i) => (i ? i + 2 : 1)) };
};
const OLD_CONTRACT = ['고객사코드*', '유형*', '시작일*', '종료일*', '범위*', '지원방식', '포함 횟수 메모', '소모품 포함', '자동갱신', '첨부 파일명'];

ok('8판 일괄 등록 — 기존 열은 그대로이고 새 열은 뒤에 붙는다(고객사 13열 — 10판에서 메일 도메인을 뺌, 계약 28열)', () => {
  assert.deepEqual(BULK_HEADS.customer, ['고객사명*', '다른 이름', '사업자번호', '영업담당', '고객 창구 부서', '고객 창구 직함', '사업장', '메모', '계약 창구 부서', '계약 창구 직함', '계약 담당자', '계약 담당자 전화', '계약 담당자 이메일']);
  assert.deepEqual(BULK_HEADS.contract, [...OLD_CONTRACT, '계약명', '계약구분', '이전 계약명', '계약 상대', '사업장', '대상 설치장비', 'S/W 점검 주기', 'S/W 점검 방식', 'H/W 점검 주기', 'H/W 점검 방식', '부품비', '무상 지원 한도', '장애 대응', '청구 방식', '과업 범위', '별도 청구 항목', '비고', '확인 상태']);
  assert.equal(BULK_HEADS.contract.length, 28);
  assert.deepEqual(BULK_ORDER4, ['customer', 'item', 'install', 'contract']);
  const d = sampleData(BASE);
  const r = apply4(d, plan4('customer', [BULK_HEADS.customer, bulkRow('customer', { 고객사명: '가상 물산', '계약 창구 부서': '구매팀', '계약 창구 직함': '과장' })], d), uid);
  const cu = r.data.master.customers.at(-1)!;
  assert.deepEqual([r.n, cu.dealDept, cu.dealTitle, cu.contactDept], [1, '구매팀', '과장', undefined]);
});

ok('8판 일괄 등록 — 27열 계약 양식: 새 열이 모두 저장되고, 이전 계약은 같은 파일의 앞줄과 이어진다', () => {
  const d = sampleData(BASE);
  const full = { 고객사코드: 'C-0002', 유형: d.master.contractTypes[0], 범위: 'H/W, S/W' };
  const table = [BULK_HEADS.contract,
    bulkRow('contract', { ...full, 시작일: '2031-01-01', 종료일: '2031-12-31', 계약명: '가상 유지보수 31' }),
    bulkRow('contract', { ...full, 시작일: '2032-01-01', 종료일: '2032-12-31', 계약명: '가상 유지보수 32', 계약구분: '갱신', '이전 계약명': '가상 유지보수 31', '계약 상대': '가상 총판', 사업장: '2센터', '대상 설치장비': 'ESL 게이트웨이 G-30', 'S/W 점검 주기': '매월', 'S/W 점검 방식': '원격', 'H/W 점검 주기': '분기', 'H/W 점검 방식': '방문', 부품비: '별도', '무상 지원 한도': '연 2회', '장애 대응': '다음 영업일', '청구 방식': '분기 후불', '과업 범위': '점검 · 장애 처리', '별도 청구 항목': '이전 설치', 비고: '메모' }),
    bulkRow('contract', { ...full, 시작일: '2033-01-01', 종료일: '2033-12-31', '이전 계약명': '없는 계약' }),
  ];
  const p = plan4('contract', table, d);
  assert.deepEqual(p.rows.map((r) => r.state), ['ok', 'ok', 'ok']);
  assert.equal(p.rows[1].msg, '');
  assert.match(p.rows[2].msg, /이전 계약을 찾지 못해.*없는 계약/);
  const r = apply4(d, p, uid);
  assert.deepEqual([r.n, r.missed.length, r.notes.map((x) => x.line)], [3, 0, [4]]);
  const [a, b, c] = r.data.master.contracts.slice(-3);
  assert.equal(b.prev, a.id);
  const { id, no, customer, ...rest } = b;
  assert.ok(id && no && customer);
  assert.deepEqual(rest, { type: full.유형, start: '2032-01-01', end: '2032-12-31', scope: ['hw', 'sw'], equips: ['e4'], methods: [], visits: '', consumables: false, autoRenew: false, file: '',
    title: '가상 유지보수 32', deal: '갱신', prev: a.id, party: '가상 총판', site: 's2b', swCycle: '매월', swWay: '원격', hwCycle: '분기', hwWay: '방문', parts: '별도', freeLimit: '연 2회', response: '다음 영업일', billing: '분기 후불', tasks: '점검 · 장애 처리', paidItems: '이전 설치', note: '메모' });
  assert.ok(!('prev' in c) && !('title' in c));
});

ok('8판 일괄 등록 — 계약: 없는 사업장 · 장비 이름 · 정해진 값이 아닌 구분 · 주기 · 부품비는 오류', () => {
  const d = sampleData(BASE);
  const base = { 고객사코드: 'C-0002', 유형: d.master.contractTypes[0], 시작일: '2031-01-01', 종료일: '2031-12-31', 범위: 'H/W' };
  const st = (v: Record<string, string>) => { const r = plan4('contract', [BULK_HEADS.contract, bulkRow('contract', { ...base, ...v })], d).rows[0]; return [r.state, r.msg]; };
  assert.equal(st({})[0], 'ok');
  for (const [h, v] of [['사업장', '9센터'], ['대상 설치장비', 'ESL 게이트웨이 G-30, 없는 장비'], ['계약구분', '연장'], ['S/W 점검 주기', '격월'], ['H/W 점검 주기', '2회'], ['부품비', '무료']]) {
    const [s, m] = st({ [h]: v });
    assert.equal(s, 'error', h);
    assert.match(m, new RegExp(v.split(', ').at(-1)!), h);
  }
});

ok('8판 일괄 등록 — 예전 10열 계약 양식도 읽히고, 필수 열이 하나라도 없으면 제목 행이 아니다', () => {
  const d = sampleData(BASE);
  const row = ['C-0002', d.master.contractTypes[0], '2031-01-01', '2031-12-31', 'S/W', '원격', '', 'N', 'Y', ''];
  const p = plan4('contract', [['안내'], OLD_CONTRACT, row], d);
  assert.deepEqual([p.headerFound, p.headerLine, p.rows.map((r) => r.state)], [true, 2, ['ok']]);
  const r = apply4(d, p, uid);
  const k = r.data.master.contracts.at(-1)!;
  assert.deepEqual([r.n, k.autoRenew, k.scope, k.methods, 'title' in k, 'site' in k], [1, true, ['sw'], ['원격'], false, false]);
  assert.equal(plan4('contract', [OLD_CONTRACT.filter((h) => h !== '범위*'), row], d).headerFound, false);
  assert.equal(plan4('contract', [['고객사코드', '유형', '시작일', '종료일', '범위'], row.slice(0, 5)], d).rows[0].state, 'ok');
});

ok('8판 일괄 등록 — 설치장비의 품목코드 칸에 품목 이름: 하나면 연결, 둘 이상이면 품목코드로 적으라는 오류', () => {
  const d = sampleData(BASE);
  const inst = (x: typeof d, v: string) => plan4('install', [BULK_HEADS.install, bulkRow('install', { 고객사코드: '대성로지스', 품목코드: v, '장비 이름': '가상 키오스크 1호' })], x);
  const p = inst(d, '좌석 예약 키오스크 K-200');
  assert.equal(p.rows[0].state, 'ok');
  const r = apply4(d, p, uid);
  assert.deepEqual([r.n, r.data.master.equips.at(-1)!.item, r.data.master.equips.at(-1)!.customer], [1, 'H-KSK-001', '대성로지스']);
  assert.equal(inst(d, 'h-ksk-001').rows[0].state, 'ok');
  assert.equal(inst(d, '좌석 예약 키오스크').rows[0].state, 'error');       // 일부만 같으면 잇지 않는다
  const src = d.master.items.find((x) => x.code === 'H-KSK-001')!;
  const two = { ...d, master: { ...d.master, items: [...d.master.items, { ...src, code: 'H-KSK-099' }] } };
  assert.equal(inst(two, '좌석 예약 키오스크 K-200').rows[0].state, 'error');
  assert.match(inst(two, '좌석 예약 키오스크 K-200').rows[0].msg, /품목코드로 적어 주세요/);
  assert.equal(inst(two, 'H-KSK-099').rows[0].state, 'ok');
});

const allSheets = (): BulkSheet[] => {
  const d = sampleData(BASE);
  // 일부러 등록 순서와 다르게 둔다
  return [
    bulkSheet('contract', [{ 고객사코드: '가상 물산', 유형: d.master.contractTypes[0], 시작일: '2031-01-01', 종료일: '2031-12-31', 범위: 'H/W', 계약명: '가상 계약', 사업장: '본관', '대상 설치장비': '가상 단말 Z-9' }]),
    bulkSheet('install', [{ 고객사코드: '가상 물산', 품목코드: '가상 단말 Z-9', 사업장: '본관' }]),
    bulkSheet('item', [{ 구분: 'H/W', 제품군코드: d.master.families[0].code, 품명: '가상 단말', 모델명: 'Z-9' }]),
    bulkSheet('customer', [{ 고객사명: '가상 물산', 사업장: '본관' }]),
  ];
};

ok('8판 통합 등록 — 고객사 → 품목 → 설치장비 → 계약 순서로, 뒤 시트는 앞 시트가 등록된 상태로 검사한다', () => {
  const d = sampleData(BASE);
  const before = JSON.stringify(d);
  const sheets = allSheets();
  assert.equal(plan4('contract', sheets[0].rows, d).rows[0].state, 'error');   // 계약만 올리면 고객사가 없다
  const plans = planAll(sheets, d);
  assert.deepEqual(plans.map((p) => [p.kind, p.rows.map((r) => r.state)]), [['customer', ['ok']], ['item', ['ok']], ['install', ['ok']], ['contract', ['ok']]]);
  assert.equal(JSON.stringify(d), before);                                    // 미리보기는 데이터를 바꾸지 않는다
  const out = applyAll(d, plans, uid);
  assert.deepEqual(out.results.map((r) => [r.kind, r.n, r.missed.length]), [['customer', 1, 0], ['item', 1, 0], ['install', 1, 0], ['contract', 1, 0]]);
  const m = out.data.master;
  const cu = m.customers.at(-1)!, eq = m.equips.at(-1)!, k = m.contracts.at(-1)!;
  assert.deepEqual([eq.customer, eq.site, eq.item, k.customer, k.site, k.equips], ['가상 물산', cu.sites![0].id, m.items.at(-1)!.code, cu.id, cu.sites![0].id, [eq.id]]);
  assert.ok(!JSON.stringify(out.data).includes('plan-'));                     // 가정할 때 쓴 id 가 남지 않는다
  assert.deepEqual(ledgerRows(out.data, BASE), ledgerRows(d, BASE));
  assert.deepEqual(planAll(sheets, out.data).flatMap((p) => p.rows.map((r) => r.state)), ['skip', 'skip', 'skip', 'skip']);   // 다시 올리면 모두 건너뛴다
});

ok('8판 통합 등록 — 고객사가 중복 의심이면 뒤 시트는 오류, 함께 등록하기로 하면 풀린다', () => {
  const d = sampleData(BASE);
  const sheets = [
    bulkSheet('customer', [{ 고객사명: '대성로지스 남부' }]),
    bulkSheet('contract', [{ 고객사코드: '대성로지스 남부', 유형: d.master.contractTypes[0], 시작일: '2031-01-01', 종료일: '2031-12-31', 범위: 'S/W' }]),
  ];
  assert.deepEqual(planAll(sheets, d).map((p) => p.rows[0].state), ['dup', 'error']);
  const dup = { customer: true };
  const plans = planAll(sheets, d, dup);
  assert.deepEqual(plans.map((p) => p.rows[0].state), ['dup', 'ok']);
  assert.deepEqual(applyAll(d, plans, uid, dup).results.map((r) => r.n), [1, 1]);
});

ok('8판 일괄 등록 — 미리보기에서 등록이던 줄이 빠지면 줄 번호와 사유를 돌려준다', () => {
  const d = sampleData(BASE);
  const base = { 고객사코드: 'C-0002', 유형: d.master.contractTypes[0], 범위: 'S/W' };
  const s = bulkSheet('contract', [{ ...base, 시작일: '2031-01-01', 종료일: '2031-12-31' }, { ...base, 시작일: '2031-06-01', 종료일: '2032-05-31', '이전 계약명': '없는 계약' }]);
  const p = plan4('contract', s.rows, d, { lines: s.lines });
  assert.deepEqual(p.rows.map((r) => [r.line, r.state]), [[3, 'ok'], [4, 'ok']]);
  const r = apply4(d, p, uid);
  assert.deepEqual([r.n, r.missed.length, r.missed[0].line], [1, 1, 4]);
  assert.match(r.missed[0].why, /기간이 겹치는 계약/);
  assert.doesNotMatch(r.missed[0].why, /등록합니다/);                          // 넣지 않은 줄에 ‘연결 없이 등록’ 안내를 붙이지 않는다
  assert.equal(r.notes.length, 0);
});

await okA('8판 통합 등록 — 양식 파일: 시트 4개를 이 앱이 다시 읽고, 시트마다 어느 양식인지 안다', async () => {
  const wb = await openXlsx(makeXlsxBook(BULK_ORDER4.map((k) => ({ name: BULK_LABEL[k], rows: templateRows(k) }))));
  assert.deepEqual(wb.sheets.map((s) => s.name), ['고객사', '품목', '설치장비', '계약']);
  for (const [i, k] of BULK_ORDER4.entries()) {
    const rows = dropHint((await wb.read(i)).rows);
    assert.deepEqual(rows, [BULK_HEADS[k]]);
    assert.equal(kindOfSheet('Sheet' + i, rows), k);
  }
  assert.equal(kindOfSheet('고객사', [['안내'], ['아무 글']]), null);
  assert.equal(kindOfSheet('옛 계약', [OLD_CONTRACT]), 'contract');
});

ok('8판 계약 입력 — 이전 계약 후보는 같은 고객사의 먼저 시작한 계약, 연결된 계약은 찾아 준다', () => {
  let d = sampleData(BASE);
  const mk = (customer: string, start: string, end: string, p = {}) => { const id = 'kx' + start + customer; const r = addContract(d, { ...blankContract(customer, start, '유상 유지보수'), end, ...p }, id); assert.ok(r.ok); d = r.data; return id; };
  const a = mk('c3', '2030-01-01', '2030-12-31', { title: '가상 30' });
  const b = mk('c3', '2031-01-01', '2031-12-31', { prev: a, deal: '갱신', swCycle: '매월', swWay: '원격', site: '없는id' });
  mk('c4', '2029-01-01', '2029-12-31');
  assert.deepEqual(prevChoices(d.master, { customer: 'c3', start: '2031-01-01' }, b).filter((x) => x.start >= '2029').map((x) => x.id), [a]);
  assert.deepEqual([linkedFrom(d.master, a).map((x) => x.id), linkedFrom(d.master, b)], [[b], []]);
  const x = d.master.contracts.find((k) => k.id === b)!;
  assert.deepEqual(contractDetails(d.master, x), [['계약구분', '갱신'], ['이전 계약', d.master.contracts.find((k) => k.id === a)!.no + ' · 가상 30'], ['사업장', '(없는 사업장)'], ['S/W 점검', '매월 · 원격']]);
  assert.deepEqual(contractDetails(d.master, { ...x, deal: undefined, prev: undefined, site: undefined, swCycle: undefined, swWay: undefined }), []);
});

ok('8판 계약 입력 — 계약에 지정된 사업장은 뺄 수 없다', () => {
  let d = sampleData(BASE);
  const add = setSites(d, 'c3', [{ id: 'sx1', name: '가상 별관', address: '' }]);
  assert.ok(add.ok);
  d = add.data;
  const r = addContract(d, { ...blankContract('c3', '2030-01-01', '유상 유지보수'), site: 'sx1' }, 'kx1');
  assert.ok(r.ok);
  const out = setSites(r.data, 'c3', []);
  assert.ok(!out.ok && /계약에 지정된 사업장.*가상 별관/.test(out.why));
  assert.ok(setSites(d, 'c3', []).ok);                                        // 계약이 없으면 뺄 수 있다
});

ok('8판 갱신 계약 — 이전 종료일 다음 날부터 같은 개월 수, 조건 복사, 갱신 · 이전 계약 연결', () => {
  const k = { ...blankContract('c3', '2026-01-01', '유상 유지보수'), id: 'kr1', no: 'MA-2026-900', title: '가상 계약', swCycle: '매월' as const, parts: '별도' as const, methods: ['원격'], autoRenew: true, file: '가상.pdf', deal: '신규' as const, prev: 'kr0' };
  const d = renewalDraft(k);
  assert.deepEqual([d.start, d.end, d.deal, d.prev, d.file], ['2027-01-01', '2027-12-31', '갱신', 'kr1', '']);
  assert.deepEqual([d.title, d.swCycle, d.parts, d.methods, d.autoRenew, d.type, d.scope], ['가상 계약', '매월', '별도', ['원격'], true, '유상 유지보수', k.scope]);
  assert.ok(!('id' in d) && !('no' in d));
  const span = (start: string, end: string) => { const r = renewalDraft({ ...k, start, end }); return [r.start, r.end]; };
  assert.deepEqual(span('2026-03-15', '2026-09-14'), ['2026-09-15', '2027-03-14']);   // 6개월
  assert.deepEqual(span('2024-03-01', '2026-02-28'), ['2026-03-01', '2028-02-29']);   // 24개월(윤년)
  assert.deepEqual(span('2026-01-01', '2026-01-10'), ['2026-01-11', '2026-01-20']);   // 달로 떨어지지 않으면 같은 날 수
});

ok('8판 계약 삭제 — 판정 근거이거나 이전 계약으로 연결된 계약은 지우지 않는다', () => {
  let d = sampleData(BASE);
  const add = (id: string, start: string, p = {}) => { const r = addContract(d, { ...blankContract('c3', start, '유상 유지보수'), ...p }, id); assert.ok(r.ok); d = r.data; };
  add('kd1', '2030-01-01'); add('kd2', '2031-01-01', { prev: 'kd1' });
  const no = (x: ReturnType<typeof removeContract>) => (x.ok ? '' : x.why);
  assert.match(no(removeContract(d, 'kd1')), /이전 계약이라 삭제할 수 없습니다/);
  const judge = { v: 'free' as const, contract: 'kd2', no: '', end: '', dday: null, out: [], customer: '', code: '', items: [], at: BASE, why: '' };
  const j = { ...d, tickets: d.tickets.map((t, i) => (i < 2 ? { ...t, judge } : t)) };
  assert.equal(judgedBy(j, 'kd2'), 2);
  assert.equal(no(removeContract(j, 'kd2')), '요청 2건의 판정 근거라 삭제할 수 없습니다');
  const r = removeContract(d, 'kd2');
  assert.ok(r.ok && !r.data.master.contracts.some((x) => x.id === 'kd2') && r.data.master.contracts.length === d.master.contracts.length - 1);
});

ok('8판 고객사 목록 — 상태 카드, 정렬(기본은 만료 임박이 위, 종료일 없는 곳은 늘 맨 뒤)', () => {
  assert.deepEqual((['active', 'soon', 'planned', 'warranty', 'expired', 'none'] as const).map(cardOf), ['active', 'soon', 'planned', 'none', 'expired', 'none']);
  const r = (name: string, status: 'active' | 'soon' | 'none', end: string, dday: number | null, open: number) => ({ c: { name }, s: { status, end, dday }, open });
  const rows = [r('다', 'active', '2027-12-31', 300, 1), r('가', 'none', '', null, 5), r('나', 'soon', '2026-12-29', 20, 0), r('라', 'soon', '2026-12-14', 5, 1)];
  const by = (x: Parameters<typeof sortCustomers>[1]) => sortCustomers(rows, x).map((y) => y.c.name).join('');
  assert.equal(by(null), '라나다가');
  assert.deepEqual([by({ key: 'name', desc: false }), by({ key: 'name', desc: true })], ['가나다라', '라다나가']);
  assert.deepEqual([by({ key: 'end', desc: false }), by({ key: 'end', desc: true })], ['라나다가', '다나라가']);
  assert.equal(by({ key: 'open', desc: true }), '가다라나');
});

ok('8판 고객사 상세 — 진행 중 · 예정이 위, 지난 계약은 따로, 최근 요청 10건', () => {
  const k = (id: string, start: string, end: string) => ({ ...blankContract('c3', start, '유상 유지보수'), id, no: id, end });
  const r = splitContracts([k('p1', '2024-01-01', '2024-12-31'), k('n2', '2028-01-01', '2028-12-31'), k('on', '2026-01-01', '2026-12-31'), k('p2', '2025-01-01', '2025-12-31'), k('n1', '2027-01-01', '2027-12-31')], BASE);
  assert.deepEqual([r.now.map((x) => x.id), r.past.map((x) => x.id)], [['on', 'n1', 'n2'], ['p2', 'p1']]);
  const d = sampleData(BASE);
  const many = { ...d, tickets: Array.from({ length: 14 }, (_, i) => ({ ...d.tickets[0], id: 't' + i, no: 'AS-9-' + String(i).padStart(3, '0'), customer: '가상', date: i < 12 ? '2026-11-' + String(i + 1).padStart(2, '0') : '2026-11-12' })) };
  assert.deepEqual(recentTickets(many, '가상').map((t) => t.id), ['t13', 't12', 't11', 't10', 't9', 't8', 't7', 't6', 't5', 't4']);
});

// ── 9판 — 설치 위치별 수량 · 인치(가상 데이터) ──
ok('9판 — 8판 데이터 옮기기: 없는 제품군만 더하고, 품목코드 · 장비 수량 · 요청은 한 칸도 바뀌지 않는다', () => {
  // scripts/fixtures/v8-sample.json = 8판 커밋(a1fdb6a)의 sampleData('2026-12-09')
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v8-sample.json', import.meta.url), 'utf-8'));
  const before = JSON.parse(JSON.stringify(raw));
  const m = migrate(raw, BASE);
  assert.deepEqual(raw, before);
  assert.deepEqual([before.v, m.changed, m.data.v, m.notes.length], [8, true, DATA_V, 2]);
  assert.deepEqual({ ...m.data, v: 8, master: strip9(m.data.master) }, before);
  assert.deepEqual(ledgerRows(m.data, BASE, '', '', true), ledgerRows(before, BASE, '', '', true));
  assert.deepEqual(kpiOf(m.data, '2026-Q4'), kpiOf(before, '2026-Q4'));
  assert.ok(!migrate(m.data, BASE).changed);
  // 이름을 바꿔 둔 제품군과 같은 코드 · 같은 이름은 그대로 두고 더하지 않는다
  const own = { ...before, master: { ...before.master, families: [{ code: 'KSK', name: '무인 단말' }, { code: 'SVR', name: '우리 서버' }, { code: 'SNS', name: '센서' }] } };
  const o = migrate(own, BASE).data.master.families;
  assert.deepEqual(o.slice(0, 3), own.master.families);
  assert.deepEqual(o.map((x) => x.code).filter((c) => ['SVR', 'SEN'].includes(c)), ['SVR']);
  // 없는 처음 제품군(지운 것 포함)은 9판의 새 것만 더한다
  assert.deepEqual(o.slice(3).map((x) => x.code), ['DSP', 'MTG', 'LCK', 'VIS']);
});

const stockBase = () => {
  const d = sampleData(BASE);
  const put = (x: typeof d, it: Record<string, string>) => { const r = apply4(x, plan4('item', [BULK_HEADS.item, bulkRow('item', { 구분: 'H/W', ...it })], x), uid); assert.equal(r.n, 1); return r.data; };
  let x = { ...d, master: { ...d.master, equips: [] } };
  x = put(x, { 제품군코드: 'ESL', 품명: '가상 좌석 명패', 모델명: 'E-29', 인치: '2.9' });
  x = put(x, { 제품군코드: 'ESL', 품명: '가상 좌석 명패', 모델명: 'E-42', 인치: '4.2인치' });
  x = put(x, { 제품군코드: 'DSP', 품명: '가상 안내 화면', 인치: '21~32' });
  return put(x, { 제품군코드: 'KSK', 품명: '가상 발권기' });
};
const installs = (d: Data, rows: Record<string, string>[]) => { const p = plan4('install', [BULK_HEADS.install, ...rows.map((r) => bulkRow('install', { 고객사코드: '대성로지스', ...r }))], d); return { p, r: apply4(d, p, uid) }; };

ok('9판 수량 — 같은 장비 3층 120대 + 4층 80대는 장비 하나, 합계 200(첫 줄의 값도 설치 위치로)', () => {
  const { p, r } = installs(stockBase(), [{ 품목코드: '가상 좌석 명패 E-42', 사업장: '1센터', 위치: '3층', 수량: '120', 용도: '좌석' }, { 품목코드: '가상 좌석 명패 E-42', 사업장: '1센터', 위치: '4층', 수량: '80', 용도: '좌석' }, { 품목코드: '가상 좌석 명패 E-42', 사업장: '1센터', 위치: '4층', 수량: '80', 용도: '좌석' }]);
  assert.deepEqual([p.rows.map((x) => x.state), r.n, r.joined, r.missed], [['ok', 'ok', 'skip'], 2, 1, []]);
  assert.equal(r.data.master.equips.length, 1);
  const e = r.data.master.equips[0];
  assert.deepEqual(e.places, [{ site: 's2a', usage: '좌석', location: '3층', detail: '', qty: 120 }, { site: 's2a', usage: '좌석', location: '4층', detail: '', qty: 80 }]);
  assert.deepEqual(['qty' in e, e.site, e.location], [false, 's2a', '']);     // 위치가 서로 달라 장비의 위치는 비운다
  assert.deepEqual(equipQty(e), { n: 200, unknown: 0 });
  // 용도 · 인치 없이 첫 줄이 qty 로 들어간 경우도 옮긴다
  const plain = installs(stockBase(), [{ 품목코드: '가상 발권기', 위치: '로비', 수량: '2', 시리얼: 'A' }, { 품목코드: '가상 발권기', 위치: '후문', 수량: '3', 시리얼: 'B' }]).r;
  assert.deepEqual([plain.data.master.equips[0].places!.map((x) => [x.location, x.qty]), plain.data.master.equips[0].serial, plain.notes.length], [[['로비', 2], ['후문', 3]], 'A', 1]);
  // 설치 위치에 쓰인 사업장은 뺄 수 없고, 사업장으로 거를 때도 보인다
  assert.equal(setSites(r.data, 'c2', [{ id: 's2b', name: '2센터', address: '' }]).ok, false);
  assert.deepEqual([atSite(e, 's2a'), atSite(e, 's2b'), atSite({ site: '' }, 's2b')], [true, false, true]);
});

ok('9판 수량 — 인치별로 따로 센다, 수량 빈칸은 미확인, 사용 안 함은 빼고, 범위 품목은 설치 위치의 인치로', () => {
  const { r } = installs(stockBase(), [{ 품목코드: '가상 좌석 명패 E-42', 수량: '200' }, { 품목코드: '가상 좌석 명패 E-29', 수량: '60' }, { 품목코드: '가상 발권기' },
    { 품목코드: '가상 안내 화면', 위치: '1층', 수량: '2', 인치: '32' }, { 품목코드: '가상 안내 화면', 위치: '2층', 수량: '5', 인치: '21.5"' }]);
  const rows = (d: Data, c = '') => hwStock(d, c).map((x) => [x.item.family, x.inch, x.n, x.unknown]);
  assert.deepEqual(rows(r.data, '대성로지스'), [['KSK', '', 0, 1], ['ESL', '2.9', 60, 0], ['ESL', '4.2', 200, 0], ['DSP', '21.5', 5, 0], ['DSP', '32', 2, 0]]);
  assert.equal(r.data.master.equips.find((e) => e.name === '가상 발권기')!.qty, null);
  assert.deepEqual(familyTotals(r.data, '대성로지스'), [{ family: 'KSK', n: 0, unknown: 1 }, { family: 'ESL', n: 260, unknown: 0 }, { family: 'DSP', n: 7, unknown: 0 }]);
  assert.deepEqual(rows(r.data, '한빛정밀'), []);
  const off = { ...r.data, master: { ...r.data.master, equips: r.data.master.equips.map((e) => (e.name.includes('E-42') ? { ...e, active: false } : e)) } };
  assert.deepEqual(familyTotals(off).find((x) => x.family === 'ESL')!.n, 60);
  assert.equal(inchNum('7.5+2.9'), 7.5);
});

ok('9판 일괄 등록 — 새 열은 맨 뒤, 같은 장비 이름에 다른 품목은 오류, 용도 · 인치 검사', () => {
  assert.deepEqual(BULK_HEADS.item, ['구분*', '제품군코드*', '품명*', '모델명', '제조사', '솔루션구분', '무상보증개월', '인치']);
  assert.deepEqual(BULK_HEADS.install, ['고객사코드*', '품목코드*', '장비 이름', '사업장', '수량', '위치', '상세위치', '시리얼', '설치일', '설치 버전', '인치', '용도', '확인 상태']);
  const { p, r } = installs(stockBase(), [{ 품목코드: '가상 좌석 명패 E-42', '장비 이름': '가상 명패' }, { 품목코드: '가상 좌석 명패 E-29', '장비 이름': '가상 명패' }, { 품목코드: '가상 발권기', 용도: '옥상' }, { 품목코드: '가상 발권기', 인치: '큰 것' }]);
  assert.deepEqual(p.rows.map((x) => x.state), ['ok', 'error', 'error', 'error']);
  assert.equal(p.rows[1].msg, '같은 장비 이름에 다른 품목이 적혀 있습니다. 장비 이름을 나눠 적어 주세요.');
  // 이미 등록된 장비에는 더하지 않는다(있던 정보는 바꾸지 않는다)
  assert.deepEqual(installs(r.data, [{ 품목코드: '가상 좌석 명패 E-42', '장비 이름': '가상 명패', 위치: '9층' }]).p.rows[0].state, 'skip');
});

ok('9판 품목 등록 — 미리보기에서 등록인 줄은 이름이 비슷해도 모두 등록하고, 완전히 같은 것만 막는다', () => {
  const d = sampleData(BASE);
  const it = (품명: string, 모델명 = '') => bulkRow('item', { 구분: 'H/W', 제품군코드: 'GW', 품명, 모델명 });
  const p = plan4('item', [BULK_HEADS.item, it('무선 게이트웨이'), it('무선 게이트웨이(USB)'), it('무선  게이트웨이'), it('무선 게이트웨이', 'G-1'), it('무선 게이트웨이', 'G1')], d);
  assert.deepEqual(p.rows.map((x) => x.state), ['ok', 'ok', 'skip', 'ok', 'skip']);
  const r = apply4(d, p, uid);
  assert.deepEqual([r.n, r.missed, r.data.master.items.length - d.master.items.length], [3, [], 3]);
  // 이미 등록된 품목과 비슷한 줄은 전처럼 중복 의심이라, 고르지 않으면 넣지 않는다
  const q = plan4('item', [BULK_HEADS.item, it('무선 게이트웨이(LAN)')], r.data);
  assert.deepEqual([q.rows[0].state, apply4(r.data, q, uid).n, apply4(r.data, q, uid, true).n], ['dup', 0, 1]);
});

/** 요청의 보기 그대로 — ESL 4.2인치 200대, 스탠드형 키오스크 43인치 2대, 월패드 수량 미확인. 옆 고객사에는 2.9 · 11.6인치 */
const stockView = (): Data => {
  const d = sampleData(BASE);
  const it = (code: string, family: string, name: string, inch = '') => ({ code, kind: 'hw' as const, family, solution: '', name, model: '', maker: '', versions: [], warranty: 0, active: true, aliases: [], ...(inch ? { inch } : {}) });
  const eq = (id: string, customer: string, item: string, p: object) => ({ id, customer, kind: 'hw' as const, name: id, location: '', detail: '', aliases: [], item, ...p });
  const at = (usage: string, qty: number | null, inch?: string) => ({ site: '', usage, location: usage, detail: '', qty, ...(inch ? { inch } : {}) });
  return { ...d, master: { ...d.master, families: [...d.master.families, { code: 'WP', name: '월패드' }],
    items: [it('H-ESL-116', 'ESL', 'ESL', '11.6'), it('H-ESL-042', 'ESL', 'ESL', '4.2'), it('H-ESL-029', 'ESL', 'ESL', '2.9'), it('H-KSK-043', 'KSK', '키오스크 스탠드형', '43'), it('H-WP-001', 'WP', '월패드'), it('H-DSP-001', 'DSP', '안내 화면', '21~32')],
    equips: [eq('a', '대성로지스', 'H-ESL-042', { places: [at('좌석', 120), at('회의실', 80)] }), eq('b', '대성로지스', 'H-KSK-043', { qty: 2 }), eq('c', '대성로지스', 'H-WP-001', { qty: null }),
      eq('d', '한빛정밀', 'H-ESL-042', { places: [at('좌석', 60), at('사물함', null), at('회의실', null)] }), eq('e', '한빛정밀', 'H-ESL-116', { qty: 5 }), eq('f', '한빛정밀', 'H-ESL-029', { qty: 1200 }), eq('g', '한빛정밀', 'H-DSP-001', { places: [at('엘리베이터', 3, '21.5')] })] } };
};

ok('설치 수량 표시 — 고객사 요약 · 목록 글, 품목별 수량과 고객사별 표', () => {
  const d = stockView();
  assert.equal(custSummary(d, '대성로지스').join(' · '), 'ESL 200대 (4.2인치 200) · 키오스크 2대 (스탠드형 43인치 2) · 월패드 수량 미확인');
  // 이름에 인치가 적힌 품목(‘ESL 4.2인치’)은 요약과 고르는 목록에서 인치를 두 번 쓰지 않는다
  const named = { ...d, master: { ...d.master, items: d.master.items.map((x) => (x.code === 'H-ESL-042' ? { ...x, name: 'ESL 4.2인치' } : x.code === 'H-KSK-043' ? { ...x, name: '키오스크 43인치 스탠드형' } : x)) } };
  assert.deepEqual(custSummary(named, '대성로지스'), custSummary(d, '대성로지스'));
  assert.deepEqual([d, named].map((x) => itemInchLabel(x.master.items.find((i) => i.code === 'H-ESL-042')!)), ['ESL (4.2인치)', 'ESL 4.2인치']);
  assert.equal(itemInchLabel({ ...d.master.items[1], name: 'ESL 14.2' }), 'ESL 14.2 (4.2인치)');
  assert.deepEqual(custStock(d, '대성로지스'), { text: 'ESL 200 · 키오스크 2 외 1종', unknown: 1 });
  assert.deepEqual([custStock(d, '한빛정밀').text, custStock(d, '청담에듀학원').text], ['ESL 1,265 · 디스플레이 3', '—']);
  assert.equal(qtyText(itemStock(d).get('H-ESL-042')!), '260대 · 미확인 2');
  assert.deepEqual([qtyText({ n: 0, unknown: 2 }), qtyText({ n: 0, unknown: 0 })], ['미확인 2', '—']);
  assert.deepEqual(itemByCustomer(d, 'H-ESL-042').map((r) => [r.customer, r.inch, r.usage, r.n, r.unknown]), [['대성로지스', '4.2', '좌석', 120, 0], ['대성로지스', '4.2', '회의실', 80, 0], ['한빛정밀', '4.2', '사물함', 0, 1], ['한빛정밀', '4.2', '좌석', 60, 0], ['한빛정밀', '4.2', '회의실', 0, 1]]);
  // 2.9 → 4.2 → 11.6 (글자 순이면 11.6 이 앞에 온다)
  assert.deepEqual(sortItems(d.master.items, d.master.families).map((x) => x.inch ?? ''), ['43', '2.9', '4.2', '11.6', '21~32', '']);
  assert.deepEqual([fixedInch({ inch: '4.2' }), fixedInch({ inch: '21~32' }), fixedInch({}), inchIn('4.2인치'), inchIn('큰 것')], [true, false, false, '4.2', null]);
});

ok('설치 현황 — 고객사 × 제품군별 인치, 수량이 있는 열만, 미확인 고객사만, 엑셀 줄', () => {
  const d = stockView();
  const t = stockTable(d);
  assert.deepEqual(t.cols.map((c) => c.label + ' ' + c.inch), ['키오스크 43', 'ESL 2.9', 'ESL 4.2', 'ESL 11.6', '디스플레이 21.5']);
  assert.deepEqual(t.rows.map((r) => [r.customer, r.total, r.unknown]), [['대성로지스', 202, 1], ['한빛정밀', 1268, 2]]);
  assert.deepEqual([t.sum.total, t.sum.unknown, t.sum.total], [1470, 3, hwStock(d).reduce((n, r) => n + r.n, 0)]);
  const esl = stockTable(d, { family: 'ESL', hit: (n) => n === '대성로지스' });
  assert.deepEqual([esl.cols.map((c) => c.inch), esl.rows.length, esl.sum.total], [['4.2'], 1, 200]);
  assert.deepEqual(stockTable(d, { family: 'ESL', unknownOnly: true }).rows.map((r) => r.customer), ['한빛정밀']);
  assert.deepEqual(stockTable(d, { family: 'WP' }).rows, [{ customer: '대성로지스', cells: {}, total: 0, unknown: 1 }]);
  assert.deepEqual(stockSheet(esl), [['고객사', 'ESL 4.2인치', '합계', '수량 미확인'], ['대성로지스', '200', '200', ''], ['합계', '200', '200', '']]);
});

ok('장비 편집 저장 — places 가 사라지지 않고, 한 줄짜리는 전처럼 저장, 수량이 바뀌면 이력', () => {
  const d = stockView();
  const e = d.master.equips.find((x) => x.id === 'a')!, b = d.master.equips.find((x) => x.id === 'b')!;
  // 아무것도 바꾸지 않고 저장
  const same = logQty(e, savePlaces(e, placesOf(e)), BASE);
  assert.deepEqual([same.places, same.qtyLogs], [e.places, undefined]);
  assert.deepEqual(JSON.parse(JSON.stringify(logQty(b, savePlaces(b, placesOf(b)), BASE))), b);
  // 한 줄로 줄여도 원래 places 가 있던 장비는 places 로 남는다
  assert.equal(savePlaces(e, [{ ...e.places![0], usage: '' }]).places!.length, 1);
  // 더하면 합계와 이력
  const more = logQty(e, savePlaces(e, [...placesOf(e), { site: '', usage: '기타', location: '창고', detail: '', qty: null }]), '2026-12-28', '추가 설치');
  assert.deepEqual(more.qtyLogs, [{ at: '2026-12-28', from: { n: 200, unknown: 0 }, to: { n: 200, unknown: 1 }, reason: '추가 설치' }]);
  const known = logQty(more, savePlaces(more, more.places!.map((p) => ({ ...p, qty: p.qty ?? 10 }))), '2026-12-29');
  assert.deepEqual([known.qtyLogs!.length, known.qtyLogs![1].to, known.qtyLogs![1].reason], [2, { n: 210, unknown: 0 }, '']);
  // 위치끼리 옮겨 합계가 같으면 이력 없음
  assert.equal(logQty(e, savePlaces(e, e.places!.map((p, i) => ({ ...p, qty: i ? 100 : 100 }))), BASE).qtyLogs, undefined);
  const two = savePlaces(b, [...placesOf(b), { site: 's2a', usage: '', location: '로비', detail: '', qty: 1 }]);
  assert.deepEqual([two.places!.map((p) => p.qty), 'qty' in two], [[2, 1], false]);
  assert.deepEqual([samePlace(e.places!), samePlace([e.places![0], { ...e.places![0], qty: 9 }])], [false, true]);
});

ok('인치만 다른 품목 — 같은 품명으로 등록, 한쪽 인치가 비면 막음, S/W 는 인치를 보지 않음', () => {
  const draft = (inch?: string, kind: 'hw' | 'sw' = 'hw') => ({ kind, family: kind === 'hw' ? 'ESL' : 'WEB', solution: '', name: '가상 태그', model: '', maker: '', versions: [], warranty: 0, active: true, ...(inch ? { inch } : {}) });
  let d = sampleData(BASE);
  const add = (x: ReturnType<typeof draft>) => { const r = addItem(d, x); if (r.ok) d = r.data; return r; };
  const a = add(draft('2.9')), b = add(draft('4.2'));
  assert.ok(a.ok && b.ok && a.code !== b.code);
  const again = add(draft('4.2')), blank = add(draft());
  assert.ok(!again.ok && !again.why.includes('두 품목 모두'));
  assert.ok(!blank.ok && /두 품목 모두 인치를 입력/.test(blank.why));
  // 고칠 때도 같은 규칙 — 다른 품목과 같은 인치로 바꾸거나 비울 수 없다
  assert.deepEqual([updateItem(d, a.code, { inch: '4.2' }).ok, updateItem(d, a.code, { inch: undefined }).ok, updateItem(d, a.code, { inch: '5.8' }).ok], [false, false, true]);
  assert.ok(sameItem([{ ...d.master.items[0], ...draft('1', 'sw') }], draft('2', 'sw')));
  // 장비 이름 — 이름이 겹치는 품목에만 인치를 붙인다
  const it = (c: string) => d.master.items.find((x) => x.code === c)!;
  assert.deepEqual([equipNameOf(d.master.items, it(a.code)), equipNameOf([it(a.code)], it(a.code))], ['가상 태그 2.9인치', '가상 태그']);

  // 이름으로 자동 연결: 인치까지 적힌 이름은 그 품목, 이름만 있으면 임의로 고르지 않고 매핑 확인 필요
  const eq = (id: string, name: string) => ({ id, customer: '대성로지스', kind: 'hw' as const, name, location: '', detail: '', aliases: [], item: '' });
  const r = assignCodes({ ...d, master: { ...d.master, equips: [...d.master.equips, eq('t1', '가상 태그 4.2인치'), eq('t2', '가상 태그')] } });
  const made = r.data.master.equips.find((x) => x.id === 't2')!.item;
  assert.equal(r.data.master.equips.find((x) => x.id === 't1')!.item, b.code);
  assert.ok(![a.code, b.code].includes(made));
  assert.deepEqual(r.review.map((x) => [x.equip, x.options]), [['t2', [a.code, b.code]]]);
  assert.equal(r.data.master.items.find((x) => x.code === made)!.family, 'ESL');
});

ok('인치만 다른 품목 — 일괄 등록: 품목 줄, 이름 + 인치로 찾기, 장비 이름과 수량', () => {
  const base = sampleData(BASE);
  const T = { 구분: 'H/W', 제품군코드: 'ESL', 품명: '가상 태그' };
  const items = plan4('item', bulkSheet('item', [{ ...T, 인치: '2.9' }, { ...T, 인치: '4.2인치' }, { ...T, 인치: '4.2' }, T]).rows, base);
  assert.deepEqual(items.rows.map((x) => x.state), ['ok', 'ok', 'skip', 'skip']);
  const d = apply4(base, items, uid).data;
  assert.deepEqual(d.master.items.filter((x) => x.name === '가상 태그').map((x) => x.inch), ['2.9', '4.2']);
  // 이미 등록된 뒤 다른 인치는 ‘중복 의심’이 아니라 등록
  assert.deepEqual(plan4('item', bulkSheet('item', [{ ...T, 인치: '5.8' }, { ...T, 인치: '2.9' }, T]).rows, d).rows.map((x) => x.state), ['ok', 'skip', 'skip']);
  const C = { 고객사코드: '대성로지스' };
  const p = plan4('install', bulkSheet('install', [{ ...C, 품목코드: '가상 태그', 인치: '4.2', 수량: '120', 위치: '3층' }, { ...C, 품목코드: '가상 태그 2.9인치', 수량: '60' }, { ...C, 품목코드: '가상 태그', 인치: '4.2', 수량: '80', 위치: '4층' }, { ...C, 품목코드: '가상 태그' }, { ...C, 품목코드: '가상 태그', 인치: '11.6' }]).rows, d);
  assert.deepEqual(p.rows.map((x) => x.state), ['ok', 'ok', 'ok', 'error', 'error']);
  assert.match(p.rows[3].msg, /2\.9인치.*4\.2인치.*인치를 맞게 적거나/);
  const r = apply4(d, p, uid);
  const own = r.data.master.equips.filter((e) => e.name.startsWith('가상 태그'));
  assert.deepEqual(own.map((e) => [e.name, equipQty(e).n, (e.places ?? []).some((x) => x.inch)]), [['가상 태그 4.2인치', 200, false], ['가상 태그 2.9인치', 60, false]]);
  assert.deepEqual(hwStock(r.data, '대성로지스').filter((x) => x.item.name === '가상 태그').map((x) => [x.inch, x.n]), [['2.9', 60], ['4.2', 200]]);
  // 등록된 인치가 하나뿐일 때 다른 인치를 적으면 그 품목에 넣지 않는다
  const one = apply4(base, plan4('item', bulkSheet('item', [{ ...T, 인치: '2.9' }]).rows, base), uid).data;
  assert.match(plan4('install', bulkSheet('install', [{ ...C, 품목코드: '가상 태그', 인치: '4.2' }]).rows, one).rows[0].msg, /2\.9인치입니다/);
});

ok('고객사 병합 — 같은 이름 · 같은 품목의 장비는 설치 위치를 이어 붙이고 수량이 줄지 않는다', () => {
  const d = stockView();
  const cust = (id: string, name: string) => ({ id, name, aliases: [], code: id });
  const eq = (id: string, customer: string, item: string, name: string, p: object) => ({ id, customer, kind: 'hw' as const, name, location: '', detail: '', aliases: [], item, ...p });
  const at = (location: string, qty: number | null, site = '') => ({ site, usage: '좌석', location, detail: '', qty });
  const x: Data = { ...d, master: { ...d.master, customers: [...d.master.customers, cust('g1', '가상 물산'), cust('g2', '가상 물산(주)'), cust('g3', '가상 물산 본사')], equips: [...d.master.equips,
    eq('r1', '가상 물산', 'H-ESL-042', 'ESL', { places: [at('3층', 120)], serial: 'A1', qtyLogs: [{ at: '2026-10-01', from: { n: 100, unknown: 0 }, to: { n: 120, unknown: 0 }, reason: '' }] }),
    eq('m1', '가상 물산(주)', 'H-ESL-042', 'ESL', { places: [at('3층', 5), at('4층', 80, 'sz'), at('5층', null)], serial: 'B2', installed: '2026-01-02', aliases: ['명패'] }),
    eq('r2', '가상 물산', 'H-KSK-043', '키오스크', { qty: 2, location: '로비' }), eq('m2', '가상 물산(주)', 'H-KSK-043', '키오스크', { qty: 3, location: '후문' }),
    eq('m3', '가상 물산(주)', 'H-WP-001', '월패드', { qty: null }), eq('n3', '가상 물산 본사', 'H-WP-001', '월패드', { qty: 4 }),
    eq('r4', '가상 물산', 'H-ESL-029', '명패 단말', { qty: 1 }), eq('m4', '가상 물산(주)', 'H-ESL-116', '명패 단말', { qty: 7 })] } };
  const sum = (y: Data) => familyTotals(y).map((t) => [t.family, t.n, t.unknown]);
  const r = mergeCustomers(x, 'g1', ['g2', 'g3'], '2026-12-28')!;
  assert.deepEqual(sum(r), sum(x));                                          // 전체 수량 · 미확인 수가 병합 전후로 같다
  const own = r.master.equips.filter((e) => e.customer === '가상 물산');
  assert.deepEqual(own.map((e) => [e.id, equipQty(e).n, equipQty(e).unknown]), [['r1', 205, 1], ['r2', 5, 0], ['r4', 1, 0], ['m3', 4, 1], ['m4', 7, 0]]);
  assert.deepEqual(own[0].places!.map((p) => [p.location, p.qty, p.site]), [['3층', 125, ''], ['4층', 80, 'sz'], ['5층', null, '']]);
  assert.deepEqual([own[0].serial, own[0].installed, own[0].aliases, own[0].qtyLogs!.length, own[0].qtyLogs![1].reason], ['A1, B2', '2026-01-02', ['명패'], 2, '고객사 병합']);
  assert.deepEqual(own[1].places!.map((p) => p.location), ['로비', '후문']);
  // 이름은 같아도 품목이 다르면 둘 다 남고, 화면이 미리 알린다
  assert.deepEqual(mergeClash(x, 'g1', ['g2', 'g3']), ['명패 단말']);
  // S/W 는 같은 자리면 한 번 설치한 것으로 본다
  const sw = { ...eq('s1', '가상 물산', 'S-WEB-001', '가상 웹', { qty: 1 }), kind: 'sw' as const };
  const y = mergeCustomers({ ...x, master: { ...x.master, equips: [sw, { ...sw, id: 's2', customer: '가상 물산(주)' }] } }, 'g1', ['g2'], BASE)!;
  assert.deepEqual(y.master.equips.map((e) => [e.id, e.qty, e.places]), [['s1', 1, undefined]]);
});

ok('판정은 설치 수량 · 설치 위치 · 인치와 상관없다', () => {
  const d = sampleData(BASE);
  const views = (y: Data) => y.tickets.map((t) => judgeTicket(y, t)).map((r) => [r.verdict, r.contract?.id, r.out.map((e) => e.id), r.why, r.extra]);
  const base = views(d);
  for (const p of [{ qty: null }, { qty: 500 }, { qty: undefined, places: [{ site: '', usage: '좌석', location: '3층', detail: '', qty: 120, inch: '4.2' }, { site: '', usage: '', location: '4층', detail: '', qty: null }] }])
    assert.deepEqual(views({ ...d, master: { ...d.master, equips: d.master.equips.map((e) => ({ ...e, ...p })) } }), base);
});

/** S/W 버전마다 품목이 따로 있는 가상 데이터 — 대성로지스에 SO 2.2v, 그 장비로 접수한 요청 1건, 대상 장비를 정한 계약 */
const swBase = (check?: 'temp') => {
  let d = sampleData(BASE);
  const code: Record<string, string> = {};
  for (const [name, model] of [['SO', '3.0v'], ['SO', '1.6v'], ['SO', '2.2v'], ['회의실예약시스템', '1.6v'], ['회의실예약시스템', '2.2v'], ['ESL Manager', '']]) {
    const r = addItem(d, { kind: 'sw', family: 'WEB', solution: '', name, model, maker: '', versions: [], warranty: 0, active: true });
    assert.ok(r.ok); d = r.data; code[(name + ' ' + model).trim()] = r.code;
  }
  const so = { id: 'so', customer: '대성로지스', kind: 'sw' as const, name: 'SO 2.2v', location: '', detail: '', aliases: ['스마트오피스'], item: code['SO 2.2v'], qty: 1, active: true, version: '2.2', ...(check ? { check } : {}) };
  const t = { ...d.tickets[0], id: 'st', no: 'AS-2612-950', customer: '대성로지스', hw: '', sw: 'SO 2.2v', date: BASE, type: '오류' };
  const old = { ...t, id: 'st2', no: 'AS-2612-951', sw: '스마트오피스' };
  const k = { ...d.master.contracts.find((c) => c.customer === 'c2')!, id: 'ksw', no: 'MA-2026-950', scope: ['sw' as const], equips: ['so'], start: '2026-01-01', end: '2027-12-31' };
  return { code, d: { ...d, tickets: [...d.tickets, t, old], master: { ...d.master, equips: [...d.master.equips, so], contracts: [k] } } as Data };
};

ok('S/W 버전 올리기 — 이전 장비는 사용 안 함, 새 장비 생성, 지난 요청은 그대로, 계약 대상에 포함되어 무상', () => {
  const { d, code } = swBase();
  const r = upgradeSw(d, 'so', code['SO 3.0v'], '2026-12-28', ' 정기 배포 ', 'so3');
  assert.ok(r.ok);
  const [a, b] = ['so', 'so3'].map((id) => r.data.master.equips.find((e) => e.id === id)!);
  assert.deepEqual([a.active, a.name, a.aliases], [false, 'SO 2.2v', []]);
  assert.deepEqual([b.active, b.name, b.item, b.aliases, b.installed, 'version' in b], [true, 'SO 3.0v', code['SO 3.0v'], ['스마트오피스'], '2026-12-28', false]);
  assert.deepEqual(b.verLogs, [{ at: '2026-12-28', from: 'SO 2.2v', to: 'SO 3.0v', note: '정기 배포' }]);
  assert.deepEqual(r.data.tickets, d.tickets);
  assert.deepEqual(r.data.master.contracts[0].equips, ['so', 'so3']);
  const v = (x: Data, sw: string) => judgeTicket(x, { customer: '대성로지스', hw: '', sw, type: '오류', date: '2026-12-28' }).verdict;
  assert.deepEqual([v(r.data, 'SO 3.0v'), v(r.data, 'SO 2.2v')], ['free', 'free']);
  assert.deepEqual([ledgerRows(r.data, BASE), quartersIn(r.data, BASE).map((q) => kpiOf(r.data, q))], [ledgerRows(d, BASE), quartersIn(d, BASE).map((q) => kpiOf(d, q))]);
  // 막는 것: 다른 품명 · 같은 버전 · 이미 있는 버전
  const why = (x: Data, id: string, to: string) => { const y = upgradeSw(x, id, to, BASE, '', 'n'); return y.ok ? '' : y.why; };
  assert.match(why(d, 'so', code['회의실예약시스템 2.2v']), /다른 버전만/);
  assert.match(why(d, 'so', code['SO 2.2v']), /같은 버전/);
  const two = { ...d, master: { ...d.master, equips: [...d.master.equips, { ...b, id: 'x' }] } };
  assert.match(why(two, 'so', code['SO 3.0v']), /이미 등록/);
});

ok('S/W 버전 확인 — 임시 장비의 품목 · 이름만 바꾸고 지난 요청의 이름도 바뀐다. 장비 수는 그대로', () => {
  const { d, code } = swBase('temp');
  const r = confirmSw(d, 'so', code['SO 3.0v'], '2026-12-28', '');
  assert.ok(r.ok);
  const e = r.data.master.equips.find((x) => x.id === 'so')!;
  assert.equal(r.data.master.equips.length, d.master.equips.length);
  assert.deepEqual([e.name, e.item, 'check' in e, e.active, e.aliases], ['SO 3.0v', code['SO 3.0v'], false, true, ['스마트오피스']]);
  assert.deepEqual(['st', 'st2'].map((id) => r.data.tickets.find((t) => t.id === id)!.sw), ['SO 3.0v', '스마트오피스']);
  assert.deepEqual(r.data.master.contracts, d.master.contracts);
  // 임시로 적은 버전이 맞으면 표시만 뗀다
  const same = confirmSw(d, 'so', code['SO 2.2v'], BASE, '');
  assert.ok(same.ok && same.data.master.equips.find((x) => x.id === 'so')!.check === undefined);
  assert.deepEqual([same.data.tickets, same.data.master.equips.find((x) => x.id === 'so')!.verLogs], [d.tickets, undefined]);
  assert.ok(!confirmSw(r.data, 'so', code['SO 2.2v'], BASE, '').ok);
  assert.ok(!confirmSw(d, 'so', code['회의실예약시스템 2.2v'], BASE, '').ok);
});

ok('S/W 묶음 — 버전 순서와 고객사 수(임시), 이름만 적힌 장비는 버전을 임의로 고르지 않는다', () => {
  const { d, code } = swBase('temp');
  const y: Data = { ...d, master: { ...d.master, equips: [...d.master.equips, { ...d.master.equips.at(-1)!, id: 'h', customer: '한빛정밀', check: undefined }, { ...d.master.equips.at(-1)!, id: 'off', customer: '청담에듀학원', active: false }] } };
  const g = swGroups(y, y.master.items);
  assert.deepEqual(g.map((x) => x.name), ['SO', '회의실예약시스템']);
  assert.deepEqual(g[0].versions.map((v) => [v.item.model, v.customers.length, v.temps.length]), [['1.6v', 0, 0], ['2.2v', 2, 1], ['3.0v', 0, 0]]);
  const bare = { id: 'b', customer: '한빛정밀', kind: 'sw' as const, name: '회의실예약시스템', location: '', detail: '', aliases: [], item: '' };
  const r = assignCodes({ ...d, master: { ...d.master, equips: [...d.master.equips, bare, { ...bare, id: 'b2', name: '회의실예약시스템 2.2v' }] } });
  assert.deepEqual(r.review.map((x) => [x.equip, x.options]), [['b', [code['회의실예약시스템 1.6v'], code['회의실예약시스템 2.2v']]]]);
  assert.equal(r.data.master.equips.find((e) => e.id === 'b2')!.item, code['회의실예약시스템 2.2v']);
});

ok('S/W 다른 이름 — 버전이 하나면 자동으로, 둘 이상이면 고른 버전에만. 요청의 글자는 그대로', () => {
  const { d, code } = swBase();
  const it = (k: string) => d.master.items.find((x) => x.code === code[k])!;
  assert.deepEqual(autoNames(d, '한빛정밀', it('SO 2.2v')), ['스마트오피스']);
  assert.deepEqual(autoNames(d, '한빛정밀', it('회의실예약시스템 2.2v')), ['회의실예약시스템', '회의실 예약시스템']);
  assert.deepEqual([autoNames(d, '대성로지스', it('SO 3.0v')), autoNames(d, '한빛정밀', it('ESL Manager'))], [[], []]);
  const two = { ...d, master: { ...d.master, equips: [...d.master.equips, { ...d.master.equips.at(-1)!, id: 'so3', name: 'SO 3.0v', item: code['SO 3.0v'], aliases: ['새 화면'] }] } };
  const r = linkOldNames(two, 'so3');
  assert.deepEqual(['so', 'so3'].map((id) => r.master.equips.find((e) => e.id === id)!.aliases), [[], ['새 화면', '스마트오피스']]);
  assert.deepEqual(r.tickets, two.tickets);
  // 일괄 등록도 같은 규칙
  const C = { 고객사코드: '한빛정밀' };
  const imp = (rows: Record<string, string>[]) => apply4(d, plan4('install', bulkSheet('install', rows).rows, d), uid);
  const one = imp([{ ...C, 품목코드: 'SO 2.2v' }]);
  assert.deepEqual([one.data.master.equips.at(-1)!.name, one.data.master.equips.at(-1)!.aliases, one.notes.length], ['SO 2.2v', ['스마트오피스'], 0]);
  const both = imp([{ ...C, 품목코드: 'SO 2.2v' }, { ...C, 품목코드: 'SO 3.0v' }]);
  assert.deepEqual([both.data.master.equips.slice(-2).map((e) => e.aliases), both.notes.length], [[[], []], 2]);
});

// ── 확정본 교체 ───────────────────────────────────────────────────

const L = { 고객사코드: '대성로지스' };
const swapUp = (d: Data, kind: BulkKind, rows: Record<string, string>[], picks: Record<number, string> = {}, dup = {}) => {
  const plans = planAll([bulkSheet(kind, rows)], d, dup, false, picks);
  return { p: plans[0], ...applyAll(d, plans, uid, dup) };
};
const nums = (d: Data) => ({ rows: ledgerRows(d, BASE), kpi: quartersIn(d, BASE).map((q) => kpiOf(d, q)) });

ok('확정본 교체 — 임시 SO 2.2v 1개 → 확정 SO 3.0v: 장비 수 · id · 계약 연결 유지, 요청 이름 변경, 판정은 그대로', () => {
  const { d: x, code } = swBase('temp');
  const d = fillJudges({ ...x, tickets: x.tickets.map((t) => (t.id.startsWith('st') ? { ...t, judge: undefined } : t)) }, BASE);
  const { p, data: r, results: [res] } = swapUp(d, 'install', [{ ...L, 품목코드: 'SO 3.0v', 수량: '1', '확인 상태': '확정' }]);
  assert.deepEqual([p.rows[0].state, p.rows[0].diff], ['swap', ['장비 이름 SO 2.2v → SO 3.0v', '품목 SO 2.2v → SO 3.0v', '설치 버전 2.2 → 빈칸']]);
  assert.match(p.rows[0].msg, /‘SO 2.2v’을\(를\) 교체.*요청 2건/);
  assert.deepEqual([addsOf(p), res.n, res.swapped, res.touched, res.missed, res.notes], [1, 1, 1, ['c2'], [], []]);
  const e = r.master.equips.find((q) => q.id === 'so')!;
  assert.deepEqual([r.master.equips.length, e.name, e.item, e.check, e.qty, e.aliases, 'version' in e], [d.master.equips.length, 'SO 3.0v', code['SO 3.0v'], 'done', 1, ['스마트오피스'], false]);
  assert.deepEqual(e.verLogs!.map((l) => [l.from, l.to, l.note]), [['SO 2.2v', 'SO 3.0v', '확정본 교체']]);
  assert.deepEqual(r.master.contracts, d.master.contracts);
  assert.deepEqual(['st', 'st2'].map((id) => r.tickets.find((t) => t.id === id)!.sw), ['SO 3.0v', '스마트오피스']);
  assert.deepEqual(r.tickets.map((t) => t.judge), d.tickets.map((t) => t.judge));
  // AS대장은 이름이 바뀐 S/W 칸만, KPI 는 그대로
  const a = nums(d), b = nums(r);
  assert.deepEqual(b.kpi, a.kpi);
  assert.deepEqual(b.rows.map((row) => row.map((v) => (v === 'SO 3.0v' ? 'SO 2.2v' : v))), a.rows);
  assert.equal(b.rows.flat().filter((v) => v === 'SO 3.0v').length, 1);
  // 같은 파일을 두 번 올려도 같다
  const again = swapUp(r, 'install', [{ ...L, 품목코드: 'SO 3.0v', 수량: '1', '확인 상태': '확정' }]);
  assert.deepEqual([again.p.rows[0].state, again.p.left, again.data.master.equips], ['skip', [], r.master.equips]);
});

/** 대성로지스에 임시 4.2인치 1대, 그 장비가 대상인 계약 */
const inchBase = () => {
  let d = sampleData(BASE);
  for (const inch of ['4.2', '2.9']) { const r = addItem(d, { kind: 'hw', family: 'ESL', solution: '', name: '가상 태그', model: '', maker: '', versions: [], warranty: 0, active: true, inch }); assert.ok(r.ok); d = r.data; }
  const item = d.master.items.find((i) => i.name === '가상 태그' && i.inch === '4.2')!;
  const e = { id: 'tag', customer: '대성로지스', kind: 'hw' as const, name: '가상 태그 4.2인치', location: '3층', detail: '', aliases: [], item: item.code, qty: 1, active: true, check: 'temp' as const };
  const k = { ...d.master.contracts.find((c) => c.customer === 'c2')!, id: 'khw', no: 'MA-2026-951', scope: ['hw' as const], equips: ['tag'], start: '2026-01-01', end: '2027-12-31' };
  return { ...d, tickets: [...d.tickets, { ...d.tickets[0], id: 'tt', no: 'AS-2612-960', customer: '대성로지스', hw: '가상 태그 4.2인치', sw: '' }], master: { ...d.master, equips: [...d.master.equips, e], contracts: [k] } } as Data;
};
const tagStock = (d: Data) => hwStock(d, '대성로지스').filter((r) => r.item.name === '가상 태그').map((r) => [r.inch, r.n, r.temp ?? 0]);

ok('확정본 교체 — 임시 4.2인치 1대 → 확정 4.2인치 120대 + 2.9인치 60대: 장비 2개, 확정 180, 임시 0, 계약에 둘 다', () => {
  const d = inchBase();
  assert.deepEqual(tagStock(d), [['4.2', 0, 1]]);
  const row = (inch: string, 수량: string, 위치: string) => ({ ...L, 품목코드: '가상 태그', 인치: inch, 수량, 위치 });
  // 2.9인치 줄이 먼저 있어도 이름이 같은 4.2인치 줄이 임시 장비를 교체한다
  for (const rows of [[row('4.2', '120', '3층'), row('2.9', '60', '4층')], [row('2.9', '60', '4층'), row('4.2', '120', '3층')]]) {
    const { p, data: r } = swapUp(d, 'install', rows);
    const at = rows.findIndex((x) => x.인치 === '4.2');
    assert.deepEqual([p.rows[at].state, p.rows[1 - at].state, p.rows[at].diff], ['swap', 'ok', ['수량 1대 → 120대']]);
    assert.match(p.rows[1 - at].msg, /나뉜 장비/);
    assert.equal(r.master.equips.length, d.master.equips.length + 1);
    assert.deepEqual(tagStock(r), [['2.9', 60, 0], ['4.2', 120, 0]]);
    const neu = r.master.equips.at(-1)!;
    assert.deepEqual(r.master.contracts[0].equips, ['tag', neu.id]);
    assert.deepEqual(r.master.equips.find((e) => e.id === 'tag')!.qtyLogs!.map((l) => [l.from.n, l.to.n, l.reason]), [[1, 120, '확정본 교체']]);
    assert.deepEqual(nums(r), nums(d));
    const again = swapUp(r, 'install', rows);
    assert.deepEqual([again.p.rows.map((x) => x.state), again.data.master.equips, again.data.master.contracts], [['skip', 'skip'], r.master.equips, r.master.contracts]);
  }
  // 한 장비가 두 층이면 설치 위치로 모으고, 품명만 같아도(이름이 달라도) 찾는다
  const named = { ...d, master: { ...d.master, equips: d.master.equips.map((e) => (e.id === 'tag' ? { ...e, name: '임시 태그' } : e)) } };
  const two = swapUp(named, 'install', [row('2.9', '60', '3층'), row('2.9', '40', '4층')]);
  const e = two.data.master.equips.find((x) => x.id === 'tag')!;
  assert.deepEqual([two.p.rows.map((x) => x.state), e.name, equipQty(e).n, e.places?.length, two.data.master.equips.length], [['swap', 'swap'], '가상 태그 2.9인치', 100, 2, d.master.equips.length]);
  assert.ok(two.p.rows[0].diff!.includes('수량 1대 → 100대'));
  assert.equal(two.results[0].missed.length, 0);
});

ok('확정본 교체 — 확정 값은 바꾸지 않고, 임시 줄은 있던 값을 바꾸지 않는다. 틀린 확인 상태는 오류', () => {
  const d = inchBase();
  const row = (v: Record<string, string>) => ({ ...L, 품목코드: '가상 태그', 인치: '4.2', 수량: '200', ...v });
  const done = { ...d, master: { ...d.master, equips: d.master.equips.map((e) => (e.id === 'tag' ? { ...e, check: undefined } : e)) } };
  for (const [x, v] of [[done, {}], [done, { '확인 상태': '임시' }], [d, { '확인 상태': '임시' }]] as const) {
    const r = swapUp(x, 'install', [row(v)]);
    assert.deepEqual([r.p.rows[0].state, r.data.master.equips, r.p.left], ['skip', x.master.equips, []]);
  }
  assert.equal(swapUp(d, 'install', [row({ '확인 상태': '모름' })]).p.rows[0].state, 'error');
  assert.equal(swapUp(d, 'install', [row({ 위치: '3층' }), row({ 위치: '4층', '확인 상태': '임시' })]).p.rows[1].state, 'error');
  const neu = swapUp(d, 'install', [{ ...L, 품목코드: '가상 태그', 인치: '2.9', '확인 상태': '임시' }]).data.master.equips.at(-1)!;
  assert.deepEqual([neu.name, neu.check], ['가상 태그 2.9인치', 'temp']);
});

ok('확정본 교체 — 확정본에 없는 임시 장비는 남겨 알리고, 쓰인 장비는 지우지 않고 숨긴다', () => {
  const d = inchBase();
  const free = { ...d.master.equips.at(-1)!, id: 'free', name: '빈 단말', item: 'H-GW-001' };
  const x: Data = { ...d, master: { ...d.master, equips: [...d.master.equips, free], contracts: [{ ...d.master.contracts[0], equips: ['tag', 'free'] }] } };
  const { p, data: r } = swapUp(x, 'install', [{ ...L, 품목코드: 'SO 9.9v' }]);
  assert.deepEqual([p.rows[0].state, p.left, r.master.equips], ['error', [], x.master.equips]);   // 읽지 못한 줄이 있으면 ‘없다’고 하지 않는다
  const kiosk = x.master.items.find((i) => i.family === 'KSK')!;
  assert.deepEqual(swapUp(x, 'install', [{ ...L, 품목코드: kiosk.code, '장비 이름': '새 단말', 수량: '1' }]).p.left, ['tag', 'free']);
  assert.deepEqual([equipTickets(x, x.master.equips.find((e) => e.id === 'tag')!), keepWhy(x, free)], [1, '']);
  const a = dropTemp(x, 'tag'), b = dropTemp(x, 'free');
  assert.deepEqual([a.master.equips.find((e) => e.id === 'tag')!.active, a.master.equips.length], [false, x.master.equips.length]);
  assert.deepEqual([b.master.equips.some((e) => e.id === 'free'), b.master.contracts[0].equips], [false, ['tag']]);
  // 유일한 대상 장비를 빼면 계약이 ‘전체’가 되므로 숨기기만 한다
  const only = { ...x, tickets: [], master: { ...x.master, contracts: [{ ...x.master.contracts[0], equips: ['free'] }] } };
  assert.deepEqual([dropTemp(only, 'free').master.equips.at(-1)!.active, dropTemp(only, 'free').master.contracts[0].equips], [false, ['free']]);
  assert.equal(dropTemp(x, d.master.equips[0].id), x);   // 확정 장비는 건드리지 않는다
});

ok('확정본 교체 — 계약: 기간이 같으면 번호 · id 유지하고 내용만, 기간이 바뀌면 사람이 고른다', () => {
  const s = sampleData(BASE);
  const [T1, T2] = s.master.contractTypes;
  const mk = (id: string, no: string, start: string, end: string, p = {}) => ({ id, no, customer: 'c2', type: T1, start, end, scope: ['hw' as const], equips: [], methods: [], visits: '', consumables: false, autoRenew: false, file: '', check: 'temp' as const, ...p });
  const d: Data = { ...s, master: { ...s.master, contracts: [mk('a', 'MA-2031-001', '2031-01-01', '2031-12-31', { parts: '별도', note: '가안' }), mk('b', 'MA-2032-001', '2032-01-01', '2032-12-31')] } };
  const row = (시작일: string, 종료일: string, v = {}) => ({ ...L, 유형: T2, 시작일, 종료일, 범위: 'H/W, S/W', ...v });
  const { p, data: r } = swapUp(d, 'contract', [row('2031-01-01', '2031-12-31', { 부품비: '포함' })]);
  assert.deepEqual([p.rows[0].state, p.rows[0].diff], ['swap', [`유형 ${T1} → ${T2}`, '범위 H/W → H/W · S/W', '부품비 별도 → 포함', '비고 가안 → 빈칸']]);
  const k = r.master.contracts.find((x) => x.id === 'a')!;
  assert.deepEqual([r.master.contracts.length, k.no, k.type, k.scope, k.parts, k.check], [2, 'MA-2031-001', T2, ['hw', 'sw'], '포함', 'done']);
  assert.deepEqual(swapUp(r, 'contract', [row('2031-01-01', '2031-12-31', { 부품비: '포함' })]).p.rows[0].state, 'skip');
  // 파일에 없는 열은 그대로 둔다(예전 10열 양식)
  const old = plan4('contract', [OLD_CONTRACT, ['대성로지스', T2, '2031-01-01', '2031-12-31', 'H/W']], d);
  assert.deepEqual([apply4(d, old, uid).data.master.contracts[0].note, apply4(d, old, uid).data.master.contracts[0].parts], ['가안', '별도']);
  // 기간이 바뀐 줄 — 고르기 전에는 넣지 않는다
  const moved = [row('2031-03-01', '2032-02-28')];
  const wait = swapUp(d, 'contract', moved);
  assert.deepEqual([wait.p.rows[0].state, wait.p.rows[0].options, addsOf(wait.p), wait.data.master.contracts], ['pick', ['a', 'b'], 0, d.master.contracts]);
  const line = wait.p.rows[0].line;
  const hit = swapUp(d, 'contract', moved, { [line]: 'a' });
  assert.deepEqual(hit.data.master.contracts.map((x) => [x.id, x.no, x.start]), [['a', 'MA-2031-001', '2031-03-01'], ['b', 'MA-2032-001', '2032-01-01']]);
  assert.deepEqual(hit.p.rows[0].diff!.slice(1, 3), ['시작일 2031-01-01 → 2031-03-01', '종료일 2031-12-31 → 2032-02-28']);
  const neu = swapUp(d, 'contract', moved, { [line]: NEW_PICK });
  assert.deepEqual([neu.p.rows[0].state, neu.data.master.contracts.length, neu.data.master.contracts[2].check], ['ok', 3, undefined]);
  // 두 줄이 같은 계약을 고를 수 없다
  const both = swapUp(d, 'contract', [...moved, row('2031-04-01', '2032-03-31')], { [line]: 'a', [line + 1]: 'a' });
  assert.deepEqual(both.p.rows.map((x) => [x.state, x.options]), [['swap', ['a', 'b']], ['pick', ['b']]]);
  // 임시 줄은 있던 계약을 바꾸지 않는다
  const t = swapUp(d, 'contract', [{ ...row('2031-01-01', '2031-12-31'), 유형: T1, 범위: 'H/W', 부품비: '포함', '확인 상태': '임시' }]);
  assert.deepEqual([t.p.rows[0].state, t.data.master.contracts], ['skip', d.master.contracts]);
});

ok('임시 정보로 한 판정 — 스냅샷에 남고, 확정돼도 그대로이며, 사람이 바꾸면 목록에서 빠진다', () => {
  const { d } = swBase('temp');
  const t = d.tickets.find((x) => x.id === 'st')!;
  const j = snapshotOf(d, t, BASE);
  assert.deepEqual([j.v, j.temp], ['free', true]);
  assert.ok(!('temp' in snapshotOf(swBase().d, t, BASE)));
  const kt = { ...swBase().d, master: { ...swBase().d.master, contracts: [{ ...swBase().d.master.contracts[0], check: 'temp' as const }] } };
  assert.equal(snapshotOf(kt, t, BASE).temp, true);   // 근거 계약만 임시여도
  const x = { ...t, judge: j };
  assert.equal(judgedOnTemp(x), true);
  assert.equal(judgedOnTemp(changeVerdict(x, 'check', '확정 정보 확인', BASE)!), false);
  const kept = confirmVerdict(x, BASE);   // 판정이 맞으면 확인했다고만 남긴다
  assert.deepEqual([kept.judge!.v, judgedOnTemp(kept), kept.logs.length], ['free', false, x.logs.length + 1]);
});

ok('임시값 — 고객사별 건수와 확정 · 임시 합계, 모두 확정되면 메모의 임시 문장만 지운다', () => {
  const d0 = inchBase();
  const memo = '[임시] 사업부 확정 전 값입니다. 방문 전 연락';
  const d: Data = { ...d0, master: { ...d0.master, customers: d0.master.customers.map((c) => (c.id === 'c2' ? { ...c, memo } : c)) } };
  assert.deepEqual([tempsOf(d, 'c2').n, tempsOf(d, 'c1').n, staleMemo(d, 'c2')], [1, 0, false]);
  assert.ok(custSummary(d, '대성로지스').some((x) => /임시 1/.test(x)));
  const t = stockTable(d);
  assert.deepEqual([t.sum.temp, stockSheet(t)[0].at(-1), stockSheet(t).at(-1)!.at(-1)], [1, '임시 수량', '1']);
  assert.equal(t.sum.total, stockTable(sampleData(BASE)).sum.total);
  assert.equal(qtyText({ n: 200, unknown: 0, temp: 1 }), '확정 200대 · 임시 1대');
  const done: Data = { ...d, master: { ...d.master, equips: d.master.equips.map((e) => (e.id === 'tag' ? { ...e, check: 'done' as const } : e)) } };
  assert.equal(staleMemo(done, 'c2'), true);
  assert.equal(clearTempMemo(done, 'c2').master.customers.find((c) => c.id === 'c2')!.memo, '방문 전 연락');
  assert.equal(staleMemo(clearTempMemo(done, 'c2'), 'c2'), false);
  // 병합할 때 임시 장비와 확정 장비는 합치지 않는다
  const c1 = { ...d.master.equips.at(-1)!, id: 'z', customer: '한빛정밀', check: undefined };
  const y = mergeCustomers({ ...d, master: { ...d.master, equips: [...d.master.equips, c1] } }, 'c2', ['c1'], BASE)!;
  assert.equal(y.master.equips.filter((e) => e.name === '가상 태그 4.2인치').length, 2);
});

// ── 10판 — 유지보수 계약 담당자 · 고객사 보완(이름 · 연락처는 모두 지어낸 값) ──
const KIM = { '계약 담당자': '김담당', '계약 창구 부서': '구매팀', '계약 창구 직함': '과장', '계약 담당자 전화': '010-0000-0000', '계약 담당자 이메일': 'kim@example.com' };
const custPlan = (d: Data, rows: Record<string, string>[], people: number[] = []) => plan4('customer', [BULK_HEADS.customer, ...rows.map((r) => bulkRow('customer', r))], d, { people });
const custOf = (d: Data, id: string) => d.master.customers.find((c) => c.id === id)!;

ok('10판 — 9판 데이터 옮기기: 메일 도메인만 지우고, 처음 이름 그대로인 PNL 만 월패드로 바꾼다', () => {
  // scripts/fixtures/v9-sample.json = 9판 커밋(c2dcb77)의 sampleData('2026-12-09')
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v9-sample.json', import.meta.url), 'utf-8'));
  const plain = JSON.parse(JSON.stringify(raw));
  raw.master.customers[1].domains = ['example.com'];
  const before = JSON.parse(JSON.stringify(raw));
  const m = migrate(raw, BASE);
  assert.deepEqual(raw, before);
  assert.deepEqual([before.v, m.changed, m.data.v, m.notes.length], [9, true, 10, 1]);
  assert.match(m.notes[0], /1곳의 값을 지웠습니다.*월패드/);
  const back = m.data.master.families.map((f) => (f.code === 'PNL' ? { ...f, name: '예약 패널' } : f));
  assert.equal(m.data.master.families.find((f) => f.code === 'PNL')!.name, '월패드');
  assert.deepEqual({ ...m.data, v: 9, master: { ...m.data.master, families: back } }, plain);
  assert.deepEqual(ledgerRows(m.data, BASE, '', '', true), ledgerRows(before, BASE, '', '', true));
  assert.ok(!migrate(m.data, BASE).changed);
  // 사람이 이름을 바꿨거나, 이미 ‘월패드’ 제품군이 있으면 건드리지 않는다
  const fam = (families: { code: string; name: string }[]) => migrate({ ...before, master: { ...before.master, families } }, BASE).data.master.families;
  for (const list of [[{ code: 'PNL', name: '회의실 패널' }], [{ code: 'PNL', name: '예약 패널' }, { code: 'WP', name: '월패드' }], [{ code: 'RSV', name: '예약 패널' }]]) assert.deepEqual(fam(list), list);
});

ok('10판 — 전화 · 이메일: 모양을 맞추고, 엑셀에서 빠진 앞자리 0 을 붙이고, 읽을 수 없으면 거절한다', () => {
  assert.deepEqual(['01000000000', '010 0000 0000', '1000000000', '10-0000-0000', '020000000', '02-0000-0000', '0310000000', '070-0000-0000', ''].map(phoneOf),
    ['010-0000-0000', '010-0000-0000', '010-0000-0000', '010-0000-0000', '02-000-0000', '02-0000-0000', '031-000-0000', '070-0000-0000', '']);
  assert.deepEqual(['12345678', '000000000000', '010-0000-000', '0100000000', '200000000', '전화 없음', '010-0000-0000(내선)'].map(phoneOf), [null, null, null, null, null, null, null]);
  assert.deepEqual(['a.b@example.com', ' a@example.co.kr ', '', 'a@example', 'example.com', 'a b@example.com'].map(emailOf), ['a.b@example.com', 'a@example.co.kr', '', null, null, null]);
  const p = custPlan(sampleData(BASE), [{ 고객사명: '가상 하나', '계약 담당자 전화': '123' }, { 고객사명: '가상 둘', '계약 담당자 이메일': '메일' }, { 고객사명: '한빛정밀', '계약 담당자 전화': '123' }]);
  assert.deepEqual(p.rows.map((r) => r.state), ['error', 'error', 'error']);
  assert.match(p.rows[0].msg, /전화는 숫자 9~11자리.*123/);
  assert.match(p.rows[1].msg, /이메일 형식이 아닙니다.*메일/);
});

ok('10판 일괄 등록 — 새 고객사에 계약 담당자를 저장하고, 예전 파일의 메일 도메인 열은 무시한다', () => {
  const d = sampleData(BASE);
  const old = ['고객사명*', '다른 이름', '사업자번호', '영업담당', '고객 창구 부서', '고객 창구 직함', '메일 도메인', '사업장', '메모', '계약 창구 부서', '계약 창구 직함'];
  const a = plan4('customer', [old, ['가상 물산', '', '', '', '', '', 'example.com', '본관', '메모', '구매팀', '과장']], d);
  assert.deepEqual([a.headerFound, a.rows[0].state], [true, 'ok']);
  const ac = apply4(d, a, uid).data.master.customers.at(-1)!;
  assert.deepEqual([ac.sites!.map((s) => s.name), ac.memo, ac.dealDept, ac.dealTitle, 'domains' in ac, 'dealName' in ac], [['본관'], '메모', '구매팀', '과장', false, false]);
  const b = apply4(d, custPlan(d, [{ 고객사명: '가상 물산', ...KIM, '계약 담당자 전화': '1000000000' }]), uid).data.master.customers.at(-1)!;
  assert.deepEqual(dealOf(b), { dealName: '김담당', dealDept: '구매팀', dealTitle: '과장', dealPhone: '010-0000-0000', dealEmail: 'kim@example.com' });
});

ok('10판 일괄 등록 — 등록된 고객사는 빈 칸만 채우고(보완), 같은 파일을 두 번 올려도 결과가 같다', () => {
  const d = sampleData(BASE);
  const rows = [{ 고객사명: '대성로지스', '다른 이름': '대성, 대성로지스 물류센터', 사업자번호: '000-00-00002', 영업담당: '김지훈', '고객 창구 부서': '총무팀', 사업장: '2센터, 3센터', 메모: '새 메모', ...KIM }, { 고객사명: '미래내과의원', 메모: '메모만' }, { 고객사명: '청담에듀', 사업장: '1관' }];
  const p = custPlan(d, rows);
  assert.deepEqual(p.rows.map((r) => r.state), ['fill', 'skip', 'fill']);
  assert.deepEqual(p.rows[0].diff, ['다른 이름: 대성 추가', '사업자번호: 빈칸 → 000-00-00002', '사업장: 3센터 추가', '계약 담당자: 빈칸 → 김담당', '계약 창구 부서: 빈칸 → 구매팀', '계약 창구 직함: 빈칸 → 과장', '계약 담당자 전화: 빈칸 → 010-0000-0000', '계약 담당자 이메일: 빈칸 → kim@example.com']);
  const r = apply4(d, p, uid);
  assert.deepEqual([r.n, r.filled, r.missed], [2, 2, []]);
  const base = withCodes(d);
  const was = custOf(base, 'c2'), c = custOf(r.data, 'c2');
  assert.deepEqual([c.sales, c.contactDept, c.contactTitle, c.code, 'memo' in c], [was.sales, was.contactDept, was.contactTitle, was.code, false]);   // 있던 값 · 메모는 그대로
  assert.deepEqual([c.sites!.slice(0, 2), c.sites!.map((s) => s.name)], [was.sites, ['1센터', '2센터', '3센터']]);
  const rest = (x: Data) => x.master.customers.filter((y) => !['c2', 'c4'].includes(y.id));
  assert.deepEqual([r.data.master.customers.length, rest(r.data)], [5, rest(base)]);
  assert.deepEqual(r.data.tickets, d.tickets);
  const q = custPlan(r.data, rows);
  assert.deepEqual([q.rows.map((x) => x.state), apply4(r.data, q, uid).data.master.customers], [['skip', 'skip', 'skip'], r.data.master.customers]);
  // 이름과 다른 이름으로 두 번 적힌 고객사, 다른 고객사가 쓰는 다른 이름
  const t = custPlan(d, [{ 고객사명: '청담에듀학원', 사업장: '1관' }, { 고객사명: '청담에듀', 사업장: '2관' }, { 고객사명: '미래내과의원', '다른 이름': '한빛' }]);
  assert.deepEqual(t.rows.map((x) => x.state), ['fill', 'skip', 'skip']);
  assert.match(t.rows[2].msg, /‘한빛’은\(는\) 다른 고객사가 쓰고/);
});

ok('10판 일괄 등록 — 담당자 변경은 체크한 줄만, 이름이 바뀌면 다섯 칸을 통째로 바꾼다', () => {
  const d0 = withCodes(sampleData(BASE));
  const kim = { dealName: '김담당', dealDept: '구매팀', dealTitle: '과장', dealPhone: '010-0000-0000', dealEmail: 'kim@example.com' };
  const d: Data = { ...d0, master: { ...d0.master, customers: d0.master.customers.map((c) => (['c1', 'c2'].includes(c.id) ? withDeal(c, kim) : c)) } };
  const rows = [{ 고객사명: '한빛정밀', '계약 담당자': '이담당', '계약 창구 부서': '총무팀' }, { 고객사명: '대성로지스', '계약 담당자': '이담당', 사업자번호: '000-00-00002' }];
  const off = custPlan(d, rows);
  assert.deepEqual([off.rows.map((r) => r.state), off.rows.map((r) => r.on), addsOf(off)], [['person', 'person'], [false, false], 0]);
  assert.deepEqual(apply4(d, off, uid).data.master.customers, d.master.customers);
  const on = custPlan(d, rows, [off.rows[0].line]);
  assert.deepEqual(on.rows[0].diff, ['계약 담당자: 김담당 → 이담당', '계약 창구 부서: 구매팀 → 총무팀', '계약 창구 직함: 과장 → 빈칸', '계약 담당자 전화: 010-0000-0000 → 빈칸', '계약 담당자 이메일: kim@example.com → 빈칸']);
  const r = apply4(d, on, uid);
  assert.deepEqual([r.n, r.missed], [1, []]);
  assert.deepEqual(DEAL_KEYS.map((k) => custOf(r.data, 'c1')[k]), ['이담당', '총무팀', undefined, undefined, undefined]);
  assert.deepEqual(custOf(r.data, 'c2'), custOf(d, 'c2'));
  assert.equal(custPlan(r.data, rows).rows[0].state, 'skip');                   // 다시 올리면 바뀔 것이 없다
  // 같은 사람의 전화만 다르면 전화만 바꾸고, 파일의 빈칸은 있던 값을 둔다
  const same = custPlan(d, [{ 고객사명: '한빛정밀', '계약 담당자': '김담당', '계약 담당자 전화': '02-000-0000' }], [2]);
  assert.deepEqual([same.rows[0].state, same.rows[0].diff], ['person', ['계약 담당자 전화: 010-0000-0000 → 02-000-0000']]);
  // 이름 없이 부서 · 직함만 있던 고객사 — 부딪히지 않으면 보완, 부서가 다르면 다른 사람일 수 있어 통째로
  const noName: Data = { ...d, master: { ...d.master, customers: d.master.customers.map((c) => (c.id === 'c1' ? withDeal(c, { ...dealOf({}), dealDept: '구매팀', dealTitle: '과장' }) : c)) } };
  assert.equal(custPlan(noName, [{ 고객사명: '한빛정밀', ...KIM }]).rows[0].state, 'fill');
  const other = custPlan(noName, [{ 고객사명: '한빛정밀', '계약 담당자': '이담당', '계약 창구 부서': '총무팀' }], [2]);
  assert.deepEqual([other.rows[0].state, DEAL_KEYS.map((k) => custOf(apply4(noName, other, uid).data, 'c1')[k])], ['person', ['이담당', '총무팀', undefined, undefined, undefined]]);
});

ok('10판 — 고객사 병합: 대표의 계약 담당자를 두고, 다섯 칸이 모두 비었을 때만 한 사람을 통째로 가져온다', () => {
  const d0 = sampleData(BASE);
  const put = (deals: Record<string, Parameters<typeof withDeal>[1]>): Data => ({ ...d0, master: { ...d0.master, customers: d0.master.customers.map((c) => withDeal(c, deals[c.id] ?? dealOf({}))) } });
  const lee = { ...dealOf({}), dealName: '이담당', dealPhone: '02-000-0000' }, park = { ...dealOf({}), dealName: '박담당', dealDept: '총무팀', dealEmail: 'park@example.com' };
  const run = (d: Data) => dealOf(custOf(mergeCustomers(d, 'c1', ['c2', 'c3'], BASE)!, 'c1'));
  assert.deepEqual(run(put({ c2: lee, c3: park })), lee);
  assert.deepEqual(run(put({ c1: { ...dealOf({}), dealDept: '구매팀' }, c2: lee })), { ...dealOf({}), dealDept: '구매팀' });
  assert.deepEqual(run(put({ c3: park })), park);
});

ok('설치 수량 요약 — 빈 괄호를 지우고, 모델명의 매립형 · 스탠드형을 보여 주며 따로 센다', () => {
  const d = sampleData(BASE);
  const it = (code: string, family: string, name: string, model: string, inch: string) => ({ code, kind: 'hw' as const, family, solution: '', name, model, maker: '', versions: [], warranty: 0, active: true, aliases: [], inch });
  const eq = (id: string, item: string, qty: number) => ({ id, customer: '대성로지스', kind: 'hw' as const, name: id, location: '', detail: '', aliases: [], item, qty });
  const sum = (equips: ReturnType<typeof eq>[]) => custSummary({ ...d, master: { ...d.master, equips,
    items: [it('H-ESL-901', 'ESL', '전자 명찰(ESL)', '', '4.2'), it('H-ESL-902', 'ESL', '전자 명찰(ESL)', '', '2.9'), it('H-KSK-901', 'KSK', '키오스크', '매립형', '55'), it('H-KSK-902', 'KSK', '키오스크', '스탠드형', '55')] } }, '대성로지스');
  assert.deepEqual(sum([eq('a', 'H-ESL-901', 200), eq('b', 'H-ESL-902', 60), eq('c', 'H-KSK-901', 2)]), ['ESL 260대 (전자 명찰 2.9인치 60, 전자 명찰 4.2인치 200)', '키오스크 2대 (매립형 55인치 2)']);
  assert.deepEqual(sum([eq('c', 'H-KSK-901', 1), eq('d', 'H-KSK-902', 1)]).map((x) => x.split(/[(),]/).map((y) => y.trim()).filter(Boolean).sort()), [['매립형 55인치 1', '스탠드형 55인치 1', '키오스크 2대']]);
});

ok('시작 예정 계약 — 범위와 대상 장비를 예정으로 보여 주고, 지금 유효한 계약이 있으면 예정으로 바꾸지 않는다', () => {
  const d0 = sampleData(BASE);
  const run = (rows: ({ id: string; start: string; end: string } & Partial<ReturnType<typeof blankContract>>)[]) => {
    const d: Data = { ...d0, master: { ...d0.master, contracts: rows.map((r) => ({ ...blankContract('c2', r.start, '유상 유지보수'), no: r.id, ...r })) } };
    const s = custState(d, 'c2', BASE), list = plannedOf(d, 'c2', BASE, s);
    return [s.status, list.map((x) => x.no), plannedScope(list, s), s.scope];
  };
  assert.deepEqual(run([{ id: 'sw', start: '2027-02-01', end: '2028-01-31', scope: ['sw'] }, { id: 'hw', start: '2027-01-01', end: '2027-12-31', scope: ['hw'], equips: ['e4'] }, { id: 'call', start: '2027-01-01', end: '2027-12-31', type: '건별 유상' }]), ['planned', ['hw', 'sw'], ['hw', 'sw'], []]);
  assert.deepEqual(run([{ id: 'now', start: '2026-01-01', end: '2027-06-30', scope: ['hw'] }, { id: 'sw', start: '2027-02-01', end: '2028-01-31', scope: ['sw'] }]), ['active', [], [], ['hw']]);
});

ok('10판 — 계약 담당자의 이름 · 전화 · 이메일은 AS대장 · 주간 보고 · 설치 현황 · AI 요청문 · 만료 임박 메시지에 나가지 않는다', () => {
  const d0 = sampleData(BASE);
  const deal = { dealName: '유출시험이름', dealDept: '유출시험부서', dealTitle: '유출시험직함', dealPhone: '010-0000-0000', dealEmail: 'leak-test@example.com' };
  const put = (x: Data, y: Parameters<typeof withDeal>[1]): Data => ({ ...x, settings: { ...x.settings, ledgerExtra: true, ledgerJudge: true }, master: { ...x.master, customers: x.master.customers.map((c) => withDeal(c, y)) } });
  const on = put(d0, deal), off = put(d0, dealOf({}));
  const outs = (d: Data): Record<string, string> => {
    const w = weekOf(d, '2026-12-07', BASE);
    const rows = [ledgerHeadJ(d.settings), ...ledgerRowsJ(d, BASE, '', '', true, true)];
    return {
      대장: JSON.stringify(rows), 대장엑셀: Buffer.from(makeXlsx('AS대장', rows, new Date(2026, 11, 9), { dateCols: [0] })).toString('latin1'),
      주간: weeklyText(w, d, BASE) + weeklyJudgeText(w), 설치현황: JSON.stringify(stockSheet(stockTable(d))), 요약: d.master.customers.flatMap((c) => custSummary(d, c.name)).join(),
      다듬기: polishPrompt(w, d, BASE), 뽑기: extractPrompt('한빛정밀 키오스크가 멈춥니다', d, BASE), 만료: expiryMessage(expiringCustomers(d, BASE), BASE),
    };
  };
  const a = outs(on), b = outs(off);
  assert.ok(expiringCustomers(on, BASE).length > 0 && a.설치현황.length > 50);
  for (const k of Object.keys(a)) { for (const v of Object.values(deal)) assert.ok(!a[k].includes(v), k + ': ' + v); assert.equal(a[k], b[k], k); }
  assert.ok(Object.values(deal).every((v) => JSON.stringify(on).includes(v)));   // 백업 파일(JSON)에는 들어간다
});

console.log(`시험 ${n}개 통과`);
