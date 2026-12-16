// 브라우저에서 실제로 확인한다: 모든 탭 × 360 · 1280 폭에서 콘솔 오류 0 · 가로 넘침 0, 그리고 주요 흐름.
// 먼저 `npx vite preview --port 4305 --strictPort` 를 띄워 둔다. 사용: node scripts/verify-dom.mjs [그림 폴더]
// 엑셀 올리기 흐름은 시험용 파일(가상 1,500줄)을 그 자리에서 만들어 올린다.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildXlsx, ledgerWorkbook } from './xlsx-fixture.mjs';
const require = createRequire(process.env.PW_NODE_MODULES ?? process.cwd() + '/node_modules/');
const { chromium } = require('playwright');
const EXE = '/Users/aebonlee/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-x64/chrome-headless-shell';
const URL = process.env.URL || 'http://localhost:4305';
const SHOTS = process.argv[2];
// 1안(2026-12-16): ‘AS대장’ 메뉴는 리포트 안의 탭(#/weekly/ledger)이 됐고, #/ledger 는 그리로 바뀐다. 아래 흐름들의 선택자 · 문구는 아직 5차 화면 기준이라
// 이 스크립트는 1안 화면에서 그대로 통과하지 않는다(docs/인수인계.md 9 · 10장). 넘침 확인용 주소 목록만 지금 메뉴로 맞췄다.
const TABS = ['home', 'list', 'new', 'master', 'weekly', 'weekly/ledger', 'settings', 'guide'];
let bad = 0;
const fail = (m) => { bad++; console.log('  실패', m); };
const pass = (m) => console.log('  확인', m);
const overflow = () => {
  const cw = document.documentElement.clientWidth;
  const inScroll = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  return [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > cw + 1 && !inScroll(el); }).map((el) => el.tagName + '.' + el.className).slice(0, 5);
};

const browser = await chromium.launch({ executablePath: EXE });
for (const w of [360, 1280]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  const errs = [];
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  page.on('pageerror', (e) => errs.push(String(e)));
  for (const t of TABS) {
    await page.goto(`${URL}/#/${t}`);
    await page.waitForSelector('.phead h2');
    const over = await page.evaluate(overflow);
    if (over.length) fail(`${w}px ${t} 넘침: ${over.join(' | ')}`);
    if (t === 'home' && (await page.locator('[data-card="kpi"] tbody tr').count()) !== 6) fail(`${w}px 현황의 KPI 가 여섯 줄이 아님`);
    if (SHOTS && w === 1280) await page.screenshot({ path: `${SHOTS}/${t}.png`, fullPage: true });
    if (SHOTS && w === 360 && (t === 'home' || t === 'new')) await page.screenshot({ path: `${SHOTS}/${t}-360.png`, fullPage: true });
  }
  // 요청 상세와 「요청 글에서 뽑기」 화면도 같은 폭에서 본다
  await page.goto(`${URL}/#/list`);
  await page.locator('.tbl .linkbtn').first().click();
  await page.waitForSelector('.flow');
  let over = await page.evaluate(overflow);
  if (over.length) fail(`${w}px 요청 상세 넘침: ${over.join(' | ')}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/detail${w === 360 ? '-360' : ''}.png`, fullPage: true });
  await page.getByRole('button', { name: '목록으로' }).first().click();
  await page.goto(`${URL}/#/new`);
  await page.getByRole('button', { name: '요청 글에서 뽑기' }).click();
  await page.waitForSelector('.prompt__text');
  over = await page.evaluate(overflow);
  if (over.length) fail(`${w}px 요청 글에서 뽑기 넘침: ${over.join(' | ')}`);
  if (SHOTS && w === 1280) await page.screenshot({ path: `${SHOTS}/new-ai.png`, fullPage: true });
  await page.getByRole('button', { name: '직접 적기' }).click();
  if (errs.length) fail(`${w}px 콘솔 오류: ${errs.slice(0, 3).join(' | ')}`);
  console.log(`  ${w}px 탭 ${TABS.length}개 + 상세 · 뽑기 화면 확인`);
  await page.close();
}

const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const stat = async (label) => (await page.locator('.stat', { has: page.locator('.stat__label', { hasText: new RegExp('^' + label + '$') }) }).locator('.stat__value').innerText()).trim();
const go = async (t) => { await page.goto(`${URL}/#/${t}`); await page.waitForSelector('.phead h2'); };
const pick = (label, value) => page.locator(`select[aria-label="${label}"]`).selectOption(value);

// 흐름 1: 빈 칸이 있으면 접수되지 않고, 채우면 접수번호가 붙는다
await go('home');
const open0 = Number(await stat('진행 중'));
const held0 = Number(await stat('보류'));
await go('new');
await page.getByRole('button', { name: '접수하기' }).click();
let m = await page.locator('.notice').first().innerText();
if (!m.includes('접수하지 않았습니다') || !m.includes('고객사') || !m.includes('이관자')) fail('빈 접수 안내: ' + m); else pass('빈 칸이면 접수 안 됨 — ' + m.slice(0, 60));
const opts = async (label) => (await page.locator(`select[aria-label="${label}"] option`).allInnerTexts()).filter((x, i) => i > 0).join(',');
const lists = [await opts('우선순위'), await opts('요청유형'), await opts('요청 경로'), await opts('구분')];
if (lists.join(' | ') !== '긴급,일반 | 문의,요청,오류,개선 | 전화,문자,메일,현장접수,기타 | 스마트오피스,좌석예약시스템,회의실예약시스템,방문자예약시스템,팀즈포탈,ESL시스템,기타') fail('고르는 값: ' + lists.join(' | ')); else pass('고르는 값이 대장과 같음 — 우선순위 2 · 유형 4 · 경로 5 · 구분 7');
await pick('고객사', '미래내과의원');
await page.locator('input[placeholder="부서 · 직함"]').fill('원무과 담당자');
await pick('요청 경로', '현장접수');
await pick('요청유형', '오류');
await pick('우선순위', '긴급');
await pick('구분', '방문자예약시스템');
await page.getByRole('checkbox', { name: '방문자 등록 키오스크 V-5' }).check();
await pick('접수자', '이수진');
await page.locator('textarea[aria-label="요청내용"]').fill('화면 확인용 요청입니다. 키오스크 소리가 나지 않습니다.');
if ((await page.locator('input[aria-label="목표 기한(일)"]').inputValue()) !== '1') fail('긴급을 고르면 목표 기한 1일이어야 함');
if ((await page.locator('select[aria-label="이관자"]').inputValue()) !== '이수진') fail('이관자가 접수자로 채워지지 않음');
await page.getByRole('button', { name: '접수하기' }).click();
m = await page.locator('.notice').first().innerText();
const no = (m.match(/AS-\d{4}-\d{3}/) ?? [''])[0];
if (!no) fail('접수 안내: ' + m); else pass(`접수 → ${no}`);
await go('home');
if (Number(await stat('진행 중')) !== open0 + 1) fail('접수 뒤 진행 중이 1 늘지 않음'); else pass(`현황 진행 중 ${open0} → ${open0 + 1}`);

// 흐름 2: 상태는 순서대로, 필요한 칸이 비면 옮기지 않는다. 고객 대기와 보류는 기한을 멈춘다(보류도 멈추는 것은 4차부터).
const card = async (name) => (await page.locator(`[data-card="${name}"]`).innerText()).replace(/\s+/g, ' ');
const now = async () => (await page.locator('.flow li.is-now').innerText()).trim();
await go('list');
await page.getByRole('button', { name: no }).click();
await page.waitForSelector('.flow');
await page.getByRole('button', { name: '「담당 배정」(으)로' }).click();
m = await page.locator('.notice--bad').innerText();
if (!m.includes('처리담당부서') || !m.includes('담당자')) fail('배정 막힘 안내: ' + m); else pass('부서 없이 배정 안 됨');
await pick('처리담당부서', '기술지원팀');
await pick('담당자', '박준호');
await page.getByRole('checkbox', { name: 'SO개발팀' }).check();
await page.getByRole('button', { name: '「담당 배정」(으)로' }).click();
m = await card('ledger');
if (!m.includes('상태 접수 — 앱의 「담당 배정」') || !m.includes('지연여부 미처리') || !m.includes('고객확인 미확인') || !m.includes('적합성 부적합')) fail('담당 배정의 대장 값: ' + m); else pass('담당 배정 → 대장에는 「접수」 · 미처리 · 미확인 · 부적합');
await page.getByRole('button', { name: '「처리 중」(으)로' }).click();
if (!(await card('ledger')).includes('상태 진행중 — 앱의 「처리 중」')) fail('처리 중의 대장 상태: ' + await card('ledger'));
await page.getByRole('button', { name: '「처리완료」(으)로' }).click();
m = await page.locator('.notice--bad').innerText();
if (!m.includes('처리결과') || !m.includes('처리 공수')) fail('완료 막힘 안내: ' + m); else pass('처리결과 · 공수 없이 완료 안 됨');
// 고객 대기 → 기한 멈춤 → 풀기
await page.locator('input[aria-label="상태 메모"]').fill('고객 회신 대기');
await page.getByRole('button', { name: '「고객 대기」로 (기한 멈춤)' }).click();
if (!(await card('target')).includes('멈춰 있습니다')) fail('고객 대기인데 기한일이 멈추지 않음'); else pass('고객 대기 → 목표 기한 멈춤');
if ((await now()) !== '처리 중 · 고객 대기') fail('흐름 표시: ' + await now());
if (!(await card('ledger')).includes('상태 진행중 — 앱의 「고객 대기」')) fail('고객 대기의 대장 상태: ' + await card('ledger')); else pass('고객 대기 → 대장에는 「진행중」');
await page.getByRole('button', { name: /대기 풀기/ }).click();
// 보류 → 기한 멈춤 → 풀기
await page.locator('input[aria-label="상태 메모"]').fill('부품 견적 승인 대기');
await page.getByRole('button', { name: '「보류」로 (기한 멈춤)' }).click();
m = await card('ledger');
if ((await now()) !== '처리 중 · 보류' || !m.includes('상태 보류') || !m.includes('적합성 부적합')) fail(`보류 표시: ${await now()} / ${m}`); else pass('보류 → 흐름에 「처리 중 · 보류」, 대장에는 「보류」 · 부적합');
if (!(await card('target')).includes('보류 중이라 멈춰 있습니다')) fail('보류인데 목표 기한이 멈추지 않음: ' + await card('target')); else pass('보류 → 목표 기한 멈춤(「보류 중이라 멈춰 있습니다」)');
const btns = (await page.locator('.card', { has: page.locator('.flow') }).locator('.row .btn').allInnerTexts()).join(' | ');
if (btns !== '보류 풀기 → 「처리 중」') fail('보류 중 단추: ' + btns); else pass('보류 중에는 푸는 단추만 — ' + btns);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/detail-held.png`, fullPage: true });
await go('home');
if (Number(await stat('보류')) !== held0 + 1) fail('현황 보류가 1 늘지 않음'); else pass(`현황 보류 ${held0} → ${held0 + 1}`);
await go('list');           // 보던 요청이 그대로 열린다
await page.waitForSelector('.flow');
if (!(await page.locator('.phead h2').innerText()).includes(no)) fail('다른 탭에 다녀오면 보던 요청이 열려 있지 않음');
await page.getByRole('button', { name: '보류 풀기 → 「처리 중」' }).click();
if ((await now()) !== '처리 중') fail('보류를 풀어도 처리 중으로 돌아가지 않음: ' + await now()); else pass('보류 풀기 → 걸기 전 단계(처리 중)');
m = await card('spans');
if (!m.includes('고객 대기') || !m.includes('보류') || !m.includes('부품 견적 승인 대기') || (await page.locator('[data-card="spans"] tbody tr').count()) !== 2) fail('구간 기록: ' + m); else pass('고객 대기 · 보류 구간 2줄 기록');
await pick('처리방법', '원격');
await page.locator('input[aria-label="처리 공수"]').fill('1.5');
await page.locator('textarea[aria-label="처리결과"]').fill('소리 설정을 되돌림');
await page.getByRole('button', { name: '「처리완료」(으)로' }).click();
if ((await now()) !== '처리완료') fail('완료로 옮겨지지 않음'); else pass('칸을 채우면 처리완료');
m = await card('ledger');
if (!m.includes('상태 처리완료') || !m.includes('SLA(일) 1일') || !m.includes('지연여부 지연없음') || !m.includes('고객확인 미확인') || !m.includes('적합성 부적합')) fail('당일 완료의 대장 값: ' + m); else pass('당일 완료 → SLA(일) 1일 · 지연없음, 확인자가 없어 미확인 · 부적합');
await pick('확인자', '이수진');
m = await card('ledger');
if (!m.includes('고객확인 확인 ') || !m.includes('적합성 적합 ')) fail('확인자를 적은 뒤: ' + m); else pass('확인자를 적으면 고객확인 「확인」 · 적합성 「적합」');
const logs = await page.locator('.logs li').count();
if (logs !== 8) fail(`이력 ${logs}줄(기대 8)`); else pass('이력 8줄(대기 · 보류를 걸고 푼 것까지)');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/detail-done.png`, fullPage: true });
await page.reload();
await page.waitForSelector('.flow');
if ((await now()) !== '처리완료') fail('새로고침 뒤 상태가 유지되지 않음');
await page.getByRole('button', { name: '목록으로' }).first().click();
await page.locator('select[aria-label="상태 거르기"]').selectOption('');
await page.locator('input[aria-label="찾기"]').fill(no);
const rowText = await page.locator('.tbl tbody tr').first().innerText();
if (!rowText.includes('처리완료') || !rowText.includes('+1')) fail('새로고침 뒤 목록 줄: ' + rowText); else pass('새로고침 뒤에도 처리완료 · 협업 부서 +1');
await page.locator('input[aria-label="찾기"]').fill('');
await page.locator('select[aria-label="상태 거르기"]').selectOption('open');

// 흐름 3: 요청 글에서 뽑기 — 엉터리 결과는 떨어지고, 좋은 결과만 칸에 채워진다
await go('new');
await page.getByRole('button', { name: '요청 글에서 뽑기' }).click();
await page.locator('textarea[aria-label="받은 요청 글"]').fill('청담에듀학원 행정실입니다. 2관 201호 앞 회의실 예약 패널 화면이 깜빡입니다. 내일 수업 전에 봐 주세요.');
const prompt = await page.locator('.prompt__text').inputValue();
if (!prompt.includes('패널 화면이 깜빡입니다') || !prompt.includes('청담에듀학원 | H/W: 회의실 예약 패널 R-8')) fail('지시문에 원문이나 기준 정보가 없음');
if (!prompt.includes('구분(시스템 종류): 스마트오피스, 좌석예약시스템') || !prompt.includes('우선순위: 긴급, 일반') || prompt.includes('높음')) fail('지시문의 고르는 값이 대장과 다름'); else pass('지시문의 고르는 값이 대장과 같음');
await page.locator('textarea[placeholder="여기에 AI 결과를 붙여 넣습니다"]').fill('청담에듀 학교에서 패널이 고장 난 것 같습니다. 번호 123456.');
await page.getByRole('button', { name: '검증하기' }).click();
const fails = await page.locator('.checks li.is-fail').count();
const retry = await page.locator('.retry .pre').innerText().catch(() => '');
if (fails < 9 || !retry.includes('다시 써줘')) fail(`뽑기 검증: 떨어진 기준 ${fails}, 다시 시키는 지시문 ${retry.length}자`); else pass(`엉터리 결과 → 떨어진 기준 ${fails}개 · 다시 시키는 지시문 ${retry.length}자`);
const d = new Date(); const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const good = [`접수일: ${ymd}`, '고객사: 청담에듀학원', '요청자: 행정실', '요청내용: 2관 201호 앞 회의실 예약 패널 화면이 깜빡인다.', '위치: 2관', '상세위치: 201호 앞', '요청 경로: 확인 필요', '구분: 회의실예약시스템', 'H/W: 회의실 예약 패널 R-8', 'S/W: 없음', '요청유형: 오류', '우선순위: 확인 필요', '', '확인 필요 목록', '- 요청 경로: 원문에 받은 경로가 없음', '- 우선순위: 급한 정도를 정할 근거가 부족함'].join('\n');
await page.locator('textarea[placeholder="여기에 AI 결과를 붙여 넣습니다"]').fill(good.replace('구분: 회의실예약시스템', '구분: 유지보수'));
await page.getByRole('button', { name: '검증하기' }).click();
if ((await page.locator('.checks li.is-fail').count()) !== 1) fail('목록에 없는 「구분」을 잡지 못함'); else pass('목록에 없는 「구분」 값 → 떨어짐');
await page.locator('textarea[placeholder="여기에 AI 결과를 붙여 넣습니다"]').fill(good);
await page.getByRole('button', { name: '검증하기' }).click();
await page.waitForSelector('select[aria-label="고객사"]');
const filled = [];
for (const l of ['고객사', 'H/W', '요청유형', '우선순위', '구분']) filled.push(l === 'H/W' ? (await page.locator('[data-field="hw"] label:has(input:checked)').allInnerTexts()).join(', ') : await page.locator(`select[aria-label="${l}"]`).inputValue());
if (filled.join('|') !== '청담에듀학원|회의실 예약 패널 R-8|오류||회의실예약시스템') fail('채운 값: ' + filled.join('|')); else pass('좋은 결과 → 접수 칸에 채움(구분 포함, 확인 필요는 빈 칸)');
await page.getByRole('button', { name: '칸 비우기' }).click();

// 흐름 4: 현황의 분기 KPI, 주간 리포트
const KPI = ['AS 평균처리 소요일', 'AS 처리완료율', 'SLA 지연없음 비율', '고객확인 완료율', 'AS 처리 적합률', '재발방지 조치 기록률'];
await go('home');
const kpiRows = await page.locator('[data-card="kpi"] tbody tr').allInnerTexts();
const quarters = await page.locator('select[aria-label="KPI 분기"] option').allInnerTexts();
if (kpiRows.length !== 6 || !KPI.every((k, i) => kpiRows[i].includes(k)) || !quarters.length) fail('현황 KPI: ' + kpiRows.join(' / ')); else pass(`현황 KPI 6가지 — ${quarters[0]}, ${kpiRows[1].replace(/\s+/g, ' ').slice(0, 60)}`);
if (!kpiRows.every((r) => /달성|미달/.test(r)) || !kpiRows.slice(1).every((r) => /\d+건 \/ \d+건/.test(r) && r.includes('÷ 접수 건')) || !/\d+일 \/ \d+건/.test(kpiRows[0]) || !kpiRows[0].includes('÷ 끝난 건수')) fail('KPI 줄에 달성 여부나 분모가 없음: ' + kpiRows.join(' / ')); else pass('KPI 줄마다 달성 여부 · 분모가 적혀 있음');
await go('settings');
const doneTarget = page.locator('input[aria-label="AS 처리완료율 목표"]');
if ((await doneTarget.inputValue()) !== '95') fail('처리완료율 목표 처음 값: ' + await doneTarget.inputValue());
await doneTarget.fill('10');
await go('home');
let doneRow = (await page.locator('[data-card="kpi"] tbody tr').nth(1).innerText()).replace(/\s+/g, ' ');
if (!doneRow.includes('10% 이상') || !doneRow.includes('달성') || doneRow.includes('미달')) fail('목표를 10으로 낮춘 뒤: ' + doneRow); else pass('설정에서 KPI 목표를 고치면 달성 여부가 바뀜');
await go('settings');
await page.getByRole('button', { name: '처음 목표로' }).click();
await go('home');
doneRow = (await page.locator('[data-card="kpi"] tbody tr').nth(1).innerText()).replace(/\s+/g, ' ');
if (!doneRow.includes('95% 이상') || !doneRow.includes('미달')) fail('처음 목표로 되돌린 뒤: ' + doneRow); else pass('「처음 목표로」 → 95% · 미달');
await go('weekly');
const report = await page.locator('.pre').first().innerText();
if (!report.includes('AS 주간 리포트') || !report.includes('7. 필수 항목이 빈 건') || !report.includes('8. 분기 KPI') || !KPI.every((k) => report.includes('- ' + k + ':'))) fail('리포트 글에 KPI 여섯 줄이 없음'); else pass(`주간 리포트 글 ${report.length}자 — KPI 6줄 포함`);
await page.locator('textarea[placeholder="여기에 AI 결과를 붙여 넣습니다"]').fill('이번 주 접수는 9876건으로 추정됩니다.');
await page.getByRole('button', { name: '검증하기' }).click();
if ((await page.locator('.checks li.is-fail').count()) < 5) fail('다듬기 검증이 엉터리 글을 잡지 못함'); else pass('다듬기 검증 — 엉터리 글 떨어짐');
await page.getByRole('button', { name: '앞 주' }).click();
if ((await page.locator('.pre').first().innerText()) === report) fail('앞 주로 가도 글이 같음'); else pass('앞 주로 이동');

// 흐름 5: 대장 — 26칸 · 대장의 값, 앱 전용 칸 붙이기, 옛 대장 가져오기와 이름 맞추기
await go('ledger');
const table = page.locator('.tbl').first();
const head = await table.locator('thead th').allInnerTexts();
if (head.length !== 26 || head[2] !== '요청자*' || head[19] !== 'SLA(일)' || head[25] !== '적합성' || head.filter((h) => h.endsWith('*')).join() !== '접수일*,고객사*,요청자*,요청내용*,요청유형*,접수자*,이관자*') fail(`대장 머리 줄: ${head.length}칸 ${head.join()}`); else pass('대장 26칸 — 필수 일곱 칸에 * 표시(접수일 · 고객사 · 요청자 · 요청내용 · 요청유형 · 접수자 · 이관자) · Z 「적합성」');
const col = async (i) => [...new Set(await table.locator(`tbody tr td:nth-child(${i + 1})`).allInnerTexts())];
const [stVals, daysVals, delayVals, okVals, fitVals] = [await col(15), await col(19), await col(20), await col(23), await col(25)];
const within = (vals, list) => vals.every((v) => list.includes(v.trim()));
if (!within(stVals, ['접수', '진행중', '처리완료', '보류']) || !daysVals.every((v) => /^\d*$/.test(v.trim())) || !within(delayVals, ['지연없음', '일부지연', '완전지연', '미처리']) || !within(okVals, ['확인', '미확인']) || !within(fitVals, ['적합', '부적합'])) fail(`대장 값: ${stVals} / ${daysVals} / ${delayVals} / ${okVals} / ${fitVals}`); else pass(`대장 값 — 상태 ${stVals.join('·')} / 지연여부 ${delayVals.join('·')} / SLA(일)은 숫자만`);
await page.getByRole('checkbox', { name: /앱 전용 칸을 뒤에 붙이기/ }).check();
let wide = await table.locator('thead th').allInnerTexts();
if (wide.length !== 32 || wide.slice(26).join(',') !== '접수번호,담당자,협업 부서,처리 공수(시간),고객사 귀책,기한 멈춤(일)' || wide.slice(0, 26).join() !== head.join()) fail('앱 전용 칸: ' + wide.slice(26).join(',')); else pass('앱 전용 칸을 붙이면 32칸 — 접수번호가 그 첫 칸(앞의 26칸은 그대로)');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/ledger-extra.png`, fullPage: true });
await page.reload();
await page.waitForSelector('.phead h2');
if ((await table.locator('thead th').count()) !== 32) fail('새로고침 뒤 앱 전용 칸 선택이 풀림');
await page.getByRole('checkbox', { name: /앱 전용 칸을 뒤에 붙이기/ }).uncheck();
if ((await table.locator('thead th').count()) !== 26) fail('끄면 26칸이어야 함'); else pass('끄면 다시 26칸');
const line = (o) => head.map((h) => o[h] ?? o[h.replace('*', '')] ?? '').join('\t');
await page.locator('textarea[aria-label="대장에서 복사한 줄"]').fill([head.join('\t'), line({ 접수일: '2026.11.10', 고객사: '바다숲호텔 본점', '요청자*': '담당자', 요청내용: '화면 확인용 옛 대장 줄', 우선순위: '높음', 처리담당부서: '기술지원부', 상태: '처리완료', 처리완료일: '2026-11-11', 'SLA(일)': '9', 지연여부: '일부지연', 확인자: '담당자', 고객확인: '확인', 적합성: '적합' }), line({ 접수일: '2026.11.12', 고객사: '미래내과의원', '요청자*': '담당자', 요청내용: '화면 확인용 보류 줄', 상태: '보류' }), line({ 접수일: '엉터리', 고객사: '미래내과의원', 요청내용: '날짜 없음' })].join('\n'));
await page.getByRole('button', { name: '읽어 보기' }).click();
m = await page.locator('[data-preview] .notice').first().innerText();
if (!m.includes('가져올 수 있는 줄 2건') || !m.includes('건너뛴 줄 1건') || !m.includes('기준에 없는 이름 2개')) fail('읽어 보기: ' + m); else pass('읽어 보기 — ' + m.slice(0, 50));
const sug = [await page.locator('select[aria-label="바다숲호텔 본점 넣는 방법"]').inputValue(), await page.locator('select[aria-label="기술지원부 넣는 방법"]').inputValue()];
if (sug.join() !== '그랜드오션호텔,기술지원팀') fail('권한 이름: ' + sug); else pass('닮은 이름 권함 — ' + sug.join(' · '));
await page.getByRole('button', { name: /^가져오기 \(2건\)$/ }).click();
m = await page.locator('.notice--ok').innerText();
if (!m.includes('2건을 가져왔습니다')) fail('가져온 뒤 안내: ' + m); else pass('붙여 넣은 줄 가져오기 — ' + m.slice(0, 40));
await go('list');
await page.locator('select[aria-label="상태 거르기"]').selectOption('');
await page.locator('input[aria-label="찾기"]').fill('화면 확인용 옛 대장 줄');
m = (await page.locator('.tbl tbody tr').first().innerText()).replace(/\s+/g, ' ');
if (!m.includes('긴급') || m.includes('높음') || !m.includes('기술지원팀')) fail('가져온 줄: ' + m); else pass('가져온 줄 — 우선순위 「높음」은 「긴급」으로, 부서는 맞춘 이름으로');
await page.locator('.tbl .linkbtn').first().click();
await page.waitForSelector('.flow');
m = await card('ledger');
if (!m.includes('SLA(일) 9일') || !m.includes('지연여부 일부지연') || !m.includes('고객확인 확인 ') || !m.includes('대장 값 유지')) fail('가져온 건의 대장 값: ' + m); else pass('가져온 끝난 건 — 대장에 적혀 있던 9일 · 일부지연 · 확인을 그대로, 「대장 값 유지」 표시');
// 대장의 처리시작일이 빈 줄이었다 — 접수일(11-10)이 들어가 있다
if ((await page.locator('input[aria-label="처리시작일"]').inputValue()) !== '2026-11-10') fail('가져온 줄의 처리시작일: ' + await page.locator('input[aria-label="처리시작일"]').inputValue()); else pass('처리시작일이 빈 대장 줄 → 접수일 2026-11-10 로 들어감');
// 날짜를 고쳐도 대장 값은 그대로다
await page.locator('input[aria-label="처리완료일"]').fill('2026-11-30');
m = await card('ledger');
if (!m.includes('SLA(일) 9일') || !m.includes('지연여부 일부지연')) fail('날짜를 고친 뒤 대장 값이 바뀜: ' + m); else pass('가져온 끝난 건의 처리완료일을 고쳐도 9일 · 일부지연 그대로');
await page.locator('input[aria-label="처리완료일"]').fill('2026-11-11');
await page.getByRole('button', { name: '대장의 값을 놓고 다시 계산' }).click();
if (!(await card('ledger')).includes('SLA(일) 9일')) fail('한 번 눌렀는데 벌써 다시 계산함'); else pass('「다시 계산」은 한 번 더 눌러야 바뀜(보고한 숫자가 달라진다고 알림)');
await page.getByRole('button', { name: /한 번 더 누르면 다시 계산/ }).click();
m = await card('ledger');
if (!m.includes('SLA(일) 2일') || !m.includes('지연여부 지연없음') || !m.includes('고객확인 확인 ') || m.includes('대장 값 유지')) fail('다시 계산한 뒤: ' + m); else pass('「다시 계산」 → 접수일 11-10 부터 11-11 까지 2일 · 지연없음, 확인자가 있어 고객확인은 「확인」');
await page.getByRole('button', { name: '목록으로' }).first().click();
await page.locator('input[aria-label="찾기"]').fill('화면 확인용 보류 줄');
m = (await page.locator('.tbl tbody tr').first().innerText()).replace(/\s+/g, ' ');
if (!m.includes('보류')) fail('보류로 가져온 줄: ' + m); else pass('대장의 「보류」 줄 → 앱에서도 보류');
await page.locator('input[aria-label="찾기"]').fill('');
await page.locator('select[aria-label="상태 거르기"]').selectOption('open');
await go('master');
if ((await page.locator('input[aria-label="그랜드오션호텔 다른 이름"]').inputValue()) !== '바다숲호텔 본점') fail('다른 이름으로 기억하지 않음'); else pass('맞춘 이름을 「다른 이름」으로 기억');
if (await page.getByText('기준과 다른 이름').count()) fail('가져온 뒤 기준과 다른 이름이 남음');

// 흐름 6: 기준 이름을 바꾸면 요청도 바뀌고, 이미 있는 이름으로는 못 바꾼다
const cell = page.locator('input[aria-label="고객사 이름"]').nth(2);
await cell.fill('한빛');
await cell.blur();
m = await page.locator('.notice--bad').innerText();
if (!m.includes('이미 있는')) fail('겹치는 이름 안내: ' + m); else pass('이미 있는 이름으로는 못 바꿈');
await cell.fill('달빛 내과');
await cell.blur();
await go('list');
await page.locator('select[aria-label="상태 거르기"]').selectOption('');
const names = await page.locator('.tbl tbody tr td:nth-child(3)').allInnerTexts();
if (names.includes('미래내과의원') || !names.includes('달빛 내과')) fail('이름을 바꿨는데 요청이 따라 바뀌지 않음'); else pass('고객사 이름 변경 → 요청도 변경');
await page.locator('select[aria-label="상태 거르기"]').selectOption('open');

// 흐름 7: 설정 — 목표 기한의 날 세는 방법을 바꾸면 쓴 날이 달라지고, 대장 값은 그대로다
const dueCol = async () => { await go('list'); return (await page.locator('.tbl tbody tr td:nth-child(11)').allInnerTexts()).join(' / '); };
const ledgerDays = async () => { await go('ledger'); return (await page.locator('.tbl').first().locator('tbody tr td:nth-child(20)').allInnerTexts()).join(','); };
const due0 = await dueCol();
const days0 = await ledgerDays();
await go('settings');
await page.getByRole('button', { name: '달력일' }).click();
const due1 = await dueCol();
if (due1 === due0) fail('달력일로 바꿔도 쓴 날이 그대로임: ' + due0); else pass(`달력일로 바꾸면 목표 기한의 쓴 날이 달라짐 — ${due0.split(' / ')[0]} → ${due1.split(' / ')[0]}`);
if ((await ledgerDays()) !== days0) fail('목표 기한 설정을 바꿨는데 대장의 SLA(일)이 달라짐'); else pass('대장의 SLA(일)은 목표 기한 설정과 상관없이 그대로');
await go('settings');
await page.getByRole('button', { name: '영업일' }).click();
if ((await dueCol()) !== due0) fail('영업일로 되돌려도 값이 처음과 다름'); else pass('영업일로 되돌리면 처음 값');
await go('settings');
const rule = await card('ledger-rule');
if (!rule.includes('7일') || !rule.includes('14일') || !rule.includes('주말')) fail('대장 값 규칙 안내: ' + rule.slice(0, 120)); else pass('설정에 대장 값 규칙(주말 제외 · 7일 · 14일)이 적혀 있음');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/settings-after.png`, fullPage: true });
await page.getByRole('button', { name: '모두 지우고 빈 대장으로 시작' }).click();
await page.getByRole('button', { name: '지금 자료를 모두 지웁니다' }).click();
await go('home');
if (!(await page.locator('.notice').first().innerText()).includes('요청이 없습니다')) fail('빈 자료 안내가 없음'); else pass('모두 지우기 → 빈 대장 안내');
if (!(await page.locator('[data-card="kpi"]').innerText()).includes('해당 없음')) fail('빈 자료의 KPI 가 「해당 없음」이 아님'); else pass('빈 자료 → KPI 「해당 없음」');
for (const t of TABS) { await go(t); const over = await page.evaluate(overflow); if (over.length) fail(`빈 자료 ${t} 넘침`); }
pass('빈 자료로 탭 8개 열림');
await go('new');
if ((await opts('구분')).split(',').length !== 7) fail('빈 대장에 구분 값이 없음'); else pass('빈 대장에도 구분 · 부서 · 경로 값은 들어 있음');
await go('settings');
await page.getByRole('button', { name: '예시 자료 다시 넣기' }).click();
await page.getByRole('button', { name: '지금 자료를 지우고 예시를 넣습니다' }).click();
await go('home');
if (Number(await stat('진행 중')) !== open0) fail('예시 다시 넣기 뒤 진행 중이 처음과 다름'); else pass(`예시 다시 넣기 → 진행 중 ${open0}`);
if (errs.length) fail('흐름 중 오류: ' + errs.slice(0, 3).join(' | '));
if (SHOTS) { await page.screenshot({ path: `${SHOTS}/home-after.png`, fullPage: true }); }
await page.close();

// 흐름 8: 1차 판으로 쓰던 브라우저 — 저장된 자료가 지워지지 않고 지금 판으로 옮겨진다
{
  const V1 = readFileSync(new globalThis.URL('./fixtures/v1-sample.json', import.meta.url), 'utf-8');
  const old = JSON.parse(V1);
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const e2 = [];
  p.on('pageerror', (e) => e2.push(String(e)));
  p.on('console', (x) => x.type() === 'error' && e2.push(x.text()));
  const open = async (t) => { await p.goto(`${URL}/#/${t}`); await p.waitForSelector('.phead h2'); };
  await open('guide');
  await p.evaluate(([data, draft]) => { localStorage.clear(); localStorage.setItem('ahp05_data', data); localStorage.setItem('ahp05_draft', draft); }, [JSON.stringify(old), JSON.stringify({ customer: '미래내과의원', priority: '높음', sla: 2, content: '적다 만 요청' })]);
  await p.reload();
  await open('home');
  const note = await p.locator('.notice--info').first().innerText().catch(() => '');
  if (!note.includes('새 판으로 바뀌면서') || !note.includes('「높음」') || !note.includes('6건') || !note.includes('「긴급」')) fail('옮김 안내: ' + note.slice(0, 200)); else pass('1차 자료 → 옮김 안내에 「높음」 6건을 「긴급」으로 옮겼다고 알림');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/home-migrated.png`, fullPage: true });
  const st = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('ahp05_data')); const o = JSON.parse(localStorage.getItem('ahp05_data_v1')); return { v: d.v, n: d.tickets.length, pri: [...new Set(d.tickets.map((t) => t.priority))].sort().join(), contents: d.tickets.map((t) => t.no + t.content + t.status).join('|'), oldV: o.v ?? null, oldN: o.tickets.length, oldPri: o.tickets.filter((t) => t.priority === '높음').length, draft: JSON.parse(localStorage.getItem('ahp05_draft')).priority }; });
  const want = old.tickets.map((t) => t.no + t.content + t.status).join('|');
  if (st.v !== 4 || st.n !== 23 || st.pri !== '긴급,일반' || st.contents !== want) fail('옮긴 자료: ' + JSON.stringify({ ...st, contents: st.contents === want })); else pass('저장된 자료 — 판 4 · 23건 그대로 · 접수번호 · 내용 · 상태 같음 · 우선순위는 긴급 · 일반만');
  if (st.oldV !== null || st.oldN !== 23 || st.oldPri !== 6) fail('옮기기 전 자료가 남지 않음: ' + JSON.stringify(st)); else pass('옮기기 전 자료는 따로 남김(「높음」 6건 그대로)');
  if (st.draft !== '긴급') fail('적다 만 접수 초안의 우선순위: ' + st.draft); else pass('적다 만 접수 초안도 「긴급」으로');
  const s8 = async (label) => (await p.locator('.stat', { has: p.locator('.stat__label', { hasText: new RegExp('^' + label + '$') }) }).locator('.stat__value').innerText()).trim();
  if ((await s8('진행 중')) !== '7' || (await s8('보류')) !== '0' || (await p.locator('[data-card="kpi"] tbody tr').count()) !== 6) fail('옮긴 자료의 현황'); else pass('옮긴 자료로 현황 · KPI 가 계산됨 — 진행 중 7');
  await p.getByRole('button', { name: '확인했습니다' }).click();
  await p.reload();
  await p.waitForSelector('.phead h2');
  if (await p.getByText('새 판으로 바뀌면서').count()) fail('확인한 안내가 다시 뜸'); else pass('「확인했습니다」 뒤에는 다시 뜨지 않고, 두 번 옮기지도 않음');
  if ((await p.evaluate(() => JSON.parse(localStorage.getItem('ahp05_data')).tickets.reduce((a, t) => a + t.logs.filter((l) => l.text.includes('「높음」 → 「긴급」')).length, 0))) !== 6) fail('옮김 이력이 6줄이 아님(두 번 옮겼을 수 있음)');
  for (const t of TABS) { await open(t); const over = await p.evaluate(overflow); if (over.length) fail(`옮긴 자료 ${t} 넘침`); }
  await open('list');
  await p.locator('select[aria-label="상태 거르기"]').selectOption('');
  const pri = [...new Set(await p.locator('.tbl tbody tr td:nth-child(7)').allInnerTexts())].sort().join();
  if (pri !== '긴급,일반') fail('목록의 우선순위: ' + pri);
  await p.locator('.tbl .linkbtn').first().click();
  await p.waitForSelector('.flow');
  await open('ledger');
  const sts = [...new Set(await p.locator('.tbl').first().locator('tbody tr td:nth-child(16)').allInnerTexts())];
  if (!sts.every((x) => ['접수', '진행중', '처리완료', '보류'].includes(x))) fail('옮긴 자료의 대장 상태: ' + sts); else pass('옮긴 자료로 탭 8개 · 요청 상세 · 대장이 열림');
  await open('settings');
  if (!(await p.getByRole('button', { name: '옮기기 전 자료 받기 — 1차 판 (JSON)' }).count())) fail('옮기기 전 자료 받기 단추가 없음'); else pass('설정에 「옮기기 전 자료 받기 — 1차 판 (JSON)」');
  if (e2.length) fail('옮긴 자료 화면 오류: ' + e2.slice(0, 3).join(' | '));
  await p.close();
}

// ── 3차 ──────────────────────────────────────────────────────────
const fresh = async () => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const e = [];
  p.on('pageerror', (x) => e.push(String(x)));
  p.on('console', (x) => x.type() === 'error' && e.push(x.text()));
  const open = async (t) => { await p.goto(`${URL}/#/${t}`); await p.waitForSelector('.phead h2'); };
  const store = () => p.evaluate(() => JSON.parse(localStorage.getItem('ahp05_data')));
  const cardOf = async (name) => (await p.locator(`[data-card="${name}"]`).innerText()).replace(/\s+/g, ' ');
  const sel = (label, value) => p.locator(`select[aria-label="${label}"]`).selectOption(value);
  await open('guide');
  // 처음 연 브라우저는 예시 자료를 화면에만 들고 있다 — 설정을 한 번 켰다 꺼서 저장해 둔다(자료 내용은 그대로)
  const touch = async () => { await open('settings'); const c = p.getByRole('checkbox', { name: /「SLA\(일\)」을 셀 때 아래 「쉬는 날」도 뺀다/ }); await c.check(); await c.uncheck(); await p.waitForFunction(() => localStorage.getItem('ahp05_data') && JSON.parse(localStorage.getItem('ahp05_data')).settings.ledgerHolidays === false); };
  return { p, e, open, store, cardOf, sel, touch };
};
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

// 흐름 9: 2차 판으로 쓰던 브라우저 — 요청 · 설정은 그대로, 처리방법에 「메일회신」만 더해진다
{
  const V2 = readFileSync(new globalThis.URL('./fixtures/v2-sample.json', import.meta.url), 'utf-8');
  const old = JSON.parse(V2);
  const { p, e, open } = await fresh();
  await p.evaluate((data) => { localStorage.clear(); localStorage.setItem('ahp05_data', data); }, JSON.stringify(old));
  await p.reload();
  await open('home');
  const note = await p.locator('.notice--info').first().innerText().catch(() => '');
  if (!note.includes('새 판으로 바뀌면서') || !note.includes('「메일회신」') || !note.includes('3차 버전으로 바뀌었습니다') || !note.includes('4차 버전으로 바뀌었습니다')) fail('2차 자료 옮김 안내: ' + note.slice(0, 200)); else pass('2차 자료 → 옮김 안내에 「메일회신」을 더했다고 알림');
  const st = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('ahp05_data')); const { archives, pruned, ...rest } = d.settings; return { v: d.v, tickets: JSON.stringify(d.tickets), settings: JSON.stringify({ ...rest, headers: null }), heads: rest.headers.join(), added: JSON.stringify([archives, pruned]), methods: d.master.methods.join(), kept: localStorage.getItem('ahp05_data_v2') }; });
  const oldSet = JSON.stringify({ ...old.settings, headers: null });
  if (st.v !== 4 || st.tickets !== JSON.stringify(old.tickets) || st.settings !== oldSet || st.added !== '[[],[]]' || st.heads.replace(/\*/g, '') !== old.settings.headers.join().replace(/\*/g, '')) fail('2차 자료가 그대로가 아님: 판 ' + st.v + ' 요청 ' + (st.tickets === JSON.stringify(old.tickets)) + ' 설정 ' + (st.settings === oldSet)); else pass('저장된 2차 자료 — 판 4 · 요청 23건과 설정이 글자 하나까지 그대로(머리 줄의 필수 표시와 새 보관 기록 칸만 다름)');
  if (st.methods !== '방문,원격,유선,메일회신') fail('옮긴 처리방법: ' + st.methods); else pass('처리방법 — 방문 · 원격 · 유선 · 메일회신');
  if (st.kept !== JSON.stringify(old)) fail('옮기기 전 2차 자료가 남지 않음'); else pass('옮기기 전 2차 자료는 따로 남김');
  await p.getByRole('button', { name: '확인했습니다' }).click();
  await p.reload();
  await p.waitForSelector('.phead h2');
  if (await p.getByText('새 판으로 바뀌면서').count()) fail('확인한 안내가 다시 뜸');
  await open('settings');
  if (!(await p.getByRole('button', { name: '옮기기 전 자료 받기 — 2차 판 (JSON)' }).count())) fail('2차 판 받기 단추가 없음'); else pass('설정에 「옮기기 전 자료 받기 — 2차 판 (JSON)」');
  for (const t of TABS) { await open(t); const over = await p.evaluate(overflow); if (over.length) fail(`2차 자료 ${t} 넘침`); }
  if (e.length) fail('2차 자료 화면 오류: ' + e.slice(0, 3).join(' | ')); else pass('2차 자료로 탭 8개가 오류 없이 열림');
  await p.close();
}

// 흐름 10: 3차에서 바뀐 화면 — H/W 여러 대, 처리시작일 처음 값, 구분이 빈 건, 처리방법, 확정 문구
{
  const { p, e, open, store, cardOf, sel } = await fresh();
  await open('new');
  await sel('고객사', '한빛정밀');
  await p.locator('input[placeholder="부서 · 직함"]').fill('전산 담당자');
  await sel('요청유형', '오류');
  await sel('우선순위', '일반');
  await sel('접수자', '이수진');
  await p.getByRole('checkbox', { name: '좌석 예약 키오스크 K-200' }).check();
  await p.getByRole('checkbox', { name: '회의실 예약 패널 R-10' }).check();
  await p.locator('input[aria-label="H/W 직접 쓰기"]').fill('임시 표시기 T-1');
  await p.getByRole('button', { name: 'H/W 더하기' }).click();
  await p.locator('textarea[aria-label="요청내용"]').fill('화면 확인용 — 장비 세 대가 함께 꺼집니다.');
  let hwText = (await p.locator('[data-field="hw"]').innerText()).replace(/\s+/g, ' ');
  if (!hwText.includes('고른 장비 3대: 좌석 예약 키오스크 K-200, 회의실 예약 패널 R-10, 임시 표시기 T-1') || !hwText.includes('임시 표시기 T-1 (기준에 없음)')) fail('H/W 여러 대 고르기: ' + hwText); else pass('H/W 세 대 — 목록에서 둘 고르고 하나는 직접 씀');
  if (!(await p.locator('.field', { hasText: '이관자' }).innerText()).includes('접수한 요청을 처리 담당 부서로 넘긴(배정한) 사람')) fail('이관자 설명이 없음'); else pass('「이관자」 설명 — 접수한 요청을 처리 담당 부서로 넘긴(배정한) 사람');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/new-hw-multi.png`, fullPage: true });
  await p.getByRole('button', { name: '접수하기' }).click();
  const no1 = ((await p.locator('.notice--ok').innerText()).match(/AS-\d{4}-\d{3}/) ?? [''])[0];
  let d = await store();
  let t1 = d.tickets.find((t) => t.no === no1);
  if (!t1 || t1.hw !== '좌석 예약 키오스크 K-200, 회의실 예약 패널 R-10, 임시 표시기 T-1') fail('저장된 H/W: ' + t1?.hw); else pass('저장된 H/W — 쉼표로 이은 한 칸');
  if (t1?.startDate !== t1?.date || t1?.date !== today) fail(`새 접수의 처리시작일: ${t1?.startDate} (접수일 ${t1?.date})`); else pass(`새 접수의 처리시작일 처음 값 = 접수일 ${today}`);
  if (t1?.kind !== '') fail('구분을 고르지 않았는데 값이 있음');
  // 대장에는 한 칸에 쉼표로
  await open('ledger');
  const ledgerRow = (await p.locator('.tbl').first().locator('tbody tr', { hasText: '화면 확인용 — 장비 세 대' }).locator('td').allInnerTexts()).map((x) => x.trim());
  if (ledgerRow[8] !== '좌석 예약 키오스크 K-200, 회의실 예약 패널 R-10, 임시 표시기 T-1' || ledgerRow[16] !== today || ledgerRow.length !== 26) fail('대장 줄: ' + ledgerRow[8] + ' / ' + ledgerRow[16]); else pass('대장 내보내기 — 「H/W」 한 칸에 「…K-200, …R-10, …T-1」, 「처리시작일」은 접수일');
  // 기준에 없는 장비만 「기준과 다른 이름」에 뜬다
  await open('master');
  const stray = await p.locator('.card', { hasText: '기준과 다른 이름' }).locator('tbody tr').allInnerTexts();
  if (stray.length !== 1 || !stray[0].includes('임시 표시기 T-1') || stray[0].includes('K-200,')) fail('기준과 다른 이름: ' + stray.join(' / ')); else pass('세 대 가운데 기준에 없는 「임시 표시기 T-1」만 잡음');
  // 구분이 빈 건 — 거르고 목록에서 바로 고르기
  await open('list');
  await p.getByRole('checkbox', { name: '구분이 빈 건만' }).check();
  let rowsN = await p.locator('.tbl tbody tr').count();
  let hint = await p.locator('.card .row .hint').last().innerText();
  if (rowsN !== 1 || !hint.includes('구분이 빈 건 1건')) fail(`구분이 빈 건: ${rowsN}줄 · ${hint}`); else pass('「구분이 빈 건만」 → 1건');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/list-nokind.png`, fullPage: true });
  await sel(`${no1} 구분 고르기`, '좌석예약시스템');
  rowsN = await p.locator('.tbl tbody tr').count();
  d = await store();
  if (rowsN !== 0 || d.tickets.find((t) => t.no === no1).kind !== '좌석예약시스템') fail('목록에서 구분 고르기: ' + rowsN + '줄'); else pass('목록에서 바로 「구분 고르기」 → 저장되고 그 건은 빈 건 목록에서 빠짐');
  await p.getByRole('checkbox', { name: '구분이 빈 건만' }).uncheck();
  // 상세 — 처리방법 네 가지, 처리시작일 안내
  await p.locator('input[aria-label="찾기"]').fill(no1);
  await p.getByRole('button', { name: no1 }).click();
  await p.waitForSelector('.flow');
  const methods = (await p.locator('select[aria-label="처리방법"] option').allInnerTexts()).slice(1).join(',');
  if (methods !== '방문,원격,유선,메일회신') fail('처리방법 값: ' + methods); else pass('처리방법 — 방문 · 원격 · 유선 · 메일회신');
  if ((await p.locator('input[aria-label="처리시작일"]').inputValue()) !== today) fail('상세의 처리시작일'); else pass('상세의 처리시작일에 접수일이 들어 있음');
  // 처리시작일을 지우면 접수일부터 센다고 알린다
  await p.locator('input[aria-label="처리시작일"]').fill('');
  if (!(await p.locator('.field', { hasText: '처리시작일' }).first().innerText()).includes('비어 있으면 접수일부터 셉니다')) fail('처리시작일 빈 칸 안내'); else pass('처리시작일을 비우면 「접수일부터 셉니다」 안내');
  if (!(await cardOf('ledger')).includes('접수일(처리시작일이 비어 있음)부터')) fail('대장 값 카드의 안내: ' + (await cardOf('ledger')).slice(0, 160));
  await p.locator('input[aria-label="처리시작일"]').fill(today);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/detail-hw-multi.png`, fullPage: true });
  await p.getByRole('button', { name: '목록으로' }).first().click();
  await p.locator('input[aria-label="찾기"]').fill('');
  // 현황 — KPI 설명(확정), 「확인 필요」 표시 없음
  await open('home');
  const kpiNote = await p.locator('[data-kpi-note]').innerText();
  if (!kpiNote.includes('접수한 건 전체') || !kpiNote.includes('끝난 건만') || !kpiNote.includes('미완료 건을 1일로') || /확인 필요|분모가 다르면/.test(await cardOf('kpi'))) fail('KPI 설명: ' + kpiNote); else pass('KPI 설명 — 비율은 접수 건 전체 · 평균은 끝난 건만 · 대장 평균이 낮게 나오는 까닭');
  if (!(await p.locator('.stat', { hasText: '보류' }).last().innerText()).includes('목표 기한 계산을 멈춘 건')) fail('보류 안내'); else pass('현황 「보류」 — 목표 기한 계산을 멈춘 건(4차)');
  // 설정 — 공휴일 설정은 꺼 둔 것이 처음 값, 켜면 대장과 달라진다고 알림
  await open('settings');
  const hol = p.getByRole('checkbox', { name: /「SLA\(일\)」을 셀 때 아래 「쉬는 날」도 뺀다/ });
  if (await hol.isChecked()) fail('공휴일 설정이 처음부터 켜져 있음'); else pass('공휴일 설정 — 처음 값은 꺼짐');
  if (await p.locator('[data-card="ledger-rule"] .notice--warn').count()) fail('꺼져 있는데 경고가 보임');
  await hol.check();
  if (!(await p.locator('[data-card="ledger-rule"] .notice--warn').innerText()).includes('대장과 달라집니다')) fail('켰을 때 경고가 없음'); else pass('공휴일 설정을 켜면 「대장과 달라집니다」 경고');
  await open('ledger');
  if (!(await p.locator('.notice--warn').first().innerText()).includes('대장과 달라집니다')) fail('대장 내보내기의 경고가 없음'); else pass('켜 둔 동안 「대장 내보내기」에도 경고');
  await open('settings');
  await hol.uncheck();
  const rule = await cardOf('ledger-rule');
  if (!rule.includes('주말만 빼고') || !rule.includes('공휴일은 빼지 않습니다') || !rule.includes('대장 값 유지')) fail('설정의 대장 값 안내: ' + rule.slice(0, 200)); else pass('설정 안내 — 주말만 뺌(확정) · 옛 대장의 끝난 건은 「대장 값 유지」');
  if (!(await cardOf('target-rule')).includes('「고객 대기」와 「보류」로 둔 기간은 뺍니다')) fail('보류 안내(설정)'); else pass('설정 안내 — 고객 대기와 보류로 둔 기간은 목표 기한에서 뺌(4차)');
  const room = await p.locator('[data-room]').innerText();
  if (!/저장 용량 \d+(\.\d+)?(KB|MB) \/ 어림 한도 10MB \(\d+(\.\d+)?%\)/.test(room)) fail('저장 용량 표시: ' + room); else pass('설정 — ' + room.split(' · ')[0]);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/settings-3rd.png`, fullPage: true });
  if (e.length) fail('3차 화면 오류: ' + e.slice(0, 3).join(' | '));
  await p.close();
}

// 흐름 11: 엑셀 파일 올리기 — 가상 대장 1,500줄을 한 번에, 미리보기 → 가져오기 → 되돌리기, 속도
const xlsxPath = join(mkdtempSync(join(tmpdir(), 'ahp05-')), '가상대장_1500.xlsx');
writeFileSync(xlsxPath, ledgerWorkbook(1500));
const renderMs = (p, hash) => p.evaluate(async (h) => { const t0 = performance.now(); location.hash = h; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - t0); }, hash);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
{
  const { p, e, open, store, touch } = await fresh();
  await touch();
  const base = { home: [], list: [] };
  for (let i = 0; i < 3; i++) { await renderMs(p, '/guide'); base.home.push(await renderMs(p, '/home')); await renderMs(p, '/guide'); base.list.push(await renderMs(p, '/list')); }
  await open('ledger');
  await p.locator('input[aria-label="엑셀 파일"]').setInputFiles(xlsxPath);
  await p.waitForSelector('[data-preview]');
  const read = await p.locator('[data-read]').innerText();
  const readMs = Number((read.match(/읽는 데 (\d+)ms/) ?? [])[1]);
  const prev = (await p.locator('[data-preview] .notice').first().innerText()).replace(/\s+/g, ' ');
  if (!prev.includes('읽은 줄 1500줄') || !prev.includes('가져올 수 있는 줄 1500건') || !prev.includes('건너뛴 줄 0건') || !prev.includes('기준에 없는 이름') || !prev.includes('접수번호가 겹치는 건 0건') || !prev.includes('머리 줄은 3번째 줄') || !prev.includes('처리시작일이 빈 167건')) fail('엑셀 미리보기: ' + prev); else pass(`엑셀 미리보기 — 1,500줄 · 머리 줄 3번째 줄 · 처리시작일 빈 167건 (${read})`);
  const sheetSel = p.locator('select[aria-label="읽을 시트"]');
  if ((await sheetSel.locator('option').allInnerTexts()).join() !== '안내,AS대장' || (await sheetSel.inputValue()) !== '1') fail('시트 고르기: ' + (await sheetSel.locator('option').allInnerTexts())); else pass('시트 2개 가운데 대장이 든 「AS대장」을 골라 둠');
  await sheetSel.selectOption('0');
  await p.waitForFunction(() => document.querySelector('[data-preview] .notice')?.textContent.includes('가져올 수 있는 줄 0건'));
  if (await p.getByRole('button', { name: /^가져오기 \(0건\)$/ }).isEnabled()) fail('가져올 줄이 없는데 단추가 눌림'); else pass('대장이 아닌 시트 「안내」 → 가져올 줄 0건, 단추 잠김');
  await sheetSel.selectOption('1');
  await p.waitForFunction(() => document.querySelector('[data-preview] .notice')?.textContent.includes('가져올 수 있는 줄 1500건'));
  const roomText = await p.locator('[data-preview] [data-room]').innerText();
  const before = await store();
  if (before.tickets.length !== 23) fail('미리보기만으로 자료가 바뀜: ' + before.tickets.length); else pass('미리보기만으로는 자료가 그대로(23건) — ' + roomText);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/xlsx-preview.png`, fullPage: true });
  const t0 = Date.now();
  await p.getByRole('button', { name: /^가져오기 \(1500건\)$/ }).click();
  await p.waitForSelector('.notice--ok');
  const importMs = Date.now() - t0;
  const okText = await p.locator('.notice--ok').innerText();
  let d = await store();
  const stored = await p.evaluate(() => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + localStorage.getItem(k).length; } return { all: n, data: localStorage.getItem('ahp05_data').length }; });
  if (d.tickets.length !== 1523 || !okText.includes('1500건을 가져왔습니다')) fail(`가져온 뒤: ${d.tickets.length}건 · ${okText}`); else pass(`가져오기 — 1,500건이 들어가 모두 1,523건 (누른 뒤 ${importMs}ms, 저장 ${stored.data}자 = 약 ${(stored.data * 2 / 1048576).toFixed(1)}MB)`);
  const had = new Set(before.tickets.map((t) => t.id));
  const imported = d.tickets.filter((t) => !had.has(t.id));
  const two = imported.filter((t) => t.hw.includes(', ')).length;
  const kept = imported.filter((t) => t.ledgerFixed).length;
  const blankKind = imported.filter((t) => !t.kind).length;
  const nos = new Set(d.tickets.map((t) => t.no)).size;
  if (imported.length !== 1500 || two !== 150 || kept !== 1440 || blankKind !== 214 || nos !== 1523 || d.master.customers.length !== 45) fail(`가져온 자료: ${imported.length}건 · 두 대 ${two} · 대장 값 유지 ${kept} · 구분 빈 ${blankKind} · 번호 ${nos} · 고객사 ${d.master.customers.length}`); else pass('가져온 자료 — 쉼표 장비 150건 · 대장 값 유지 1,440건 · 구분 빈 214건 · 접수번호 1,523개가 모두 다름 · 고객사 45곳');
  const firstDates = imported.slice(0, 7).map((t) => t.date).join();
  if (firstDates !== '2024-01-02,2024-01-02,2024-01-03,2024-01-03,2024-01-04,2024-01-04,2024-01-05') fail('가져온 날짜: ' + firstDates); else pass('날짜 — 일련번호 칸과 「2024.1.5」로 적은 칸이 모두 YYYY-MM-DD 로');
  // 속도 — 1,523건일 때 화면을 그리는 데 걸리는 시간(세 번 가운데 가운데 값)
  const big = { home: [], list: [], weekly: [], ledger: [], master: [] };
  for (let i = 0; i < 3; i++) for (const k of Object.keys(big)) { await renderMs(p, '/guide'); big[k].push(await renderMs(p, '/' + k)); }
  await open('list');
  await p.locator('select[aria-label="상태 거르기"]').selectOption('');
  const tAll = await p.evaluate(async () => { const s = document.querySelector('select[aria-label="상태 거르기"]'); const t0 = performance.now(); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'open'); s.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); set.call(s, ''); s.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - t0); });
  const shown = await p.locator('.tbl tbody tr').count();
  const pagerText = (await p.locator('.pager').first().innerText()).replace(/\s+/g, ' ');
  const pagesN = await p.locator('select[aria-label="쪽 고르기"]').first().locator('option').count();
  const totalHint = await p.locator('.card .row .hint').last().innerText();
  if (shown !== 50 || pagesN !== 31 || !totalHint.includes('1523건 / 전체 1523건') || !pagerText.includes('1~50번째 줄')) fail(`쪽 나눔: ${shown}줄 · ${pagesN}쪽 · ${totalHint} · ${pagerText}`); else pass(`요청 목록 — 1,523건을 50줄씩 31쪽으로 나눠 그림 (${pagerText.slice(-22)})`);
  const firstNo = await p.locator('.tbl tbody tr').first().locator('.linkbtn').innerText();
  await p.getByRole('button', { name: '다음' }).first().click();
  const nextNo = await p.locator('.tbl tbody tr').first().locator('.linkbtn').innerText();
  await p.locator('select[aria-label="쪽 고르기"]').first().selectOption('30');
  const lastRows = await p.locator('.tbl tbody tr').count();
  if (firstNo === nextNo || lastRows !== 23) fail(`쪽 넘기기: ${firstNo} → ${nextNo}, 마지막 쪽 ${lastRows}줄`); else pass('쪽 넘기기 — 다음 쪽은 다른 건, 마지막 31쪽은 23줄');
  const keptBadges = await p.locator('.tbl tbody .badge', { hasText: '대장 값 유지' }).count();
  if (keptBadges < 1) fail('목록에 「대장 값 유지」 표시가 없음'); else pass(`목록의 가져온 끝난 건에 「대장 값 유지」 표시(이 쪽에 ${keptBadges}건)`);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/list-1523.png`, fullPage: true });
  await p.getByRole('checkbox', { name: '구분이 빈 건만' }).check();
  const nk = await p.locator('.card .row .hint').last().innerText();
  if (!nk.includes('214건 / 전체 1523건') || (await p.locator('select[aria-label="쪽 고르기"]').first().inputValue()) !== '0') fail('구분이 빈 건(1,523건일 때): ' + nk); else pass('1,523건에서 「구분이 빈 건만」 → 214건, 첫 쪽으로 돌아감');
  await p.getByRole('checkbox', { name: '구분이 빈 건만' }).uncheck();
  await p.locator('input[aria-label="찾기"]').fill('가상 요청 1234 ');
  if ((await p.locator('.tbl tbody tr').count()) !== 1) fail('찾기(1,523건)'); else pass('찾기 — 1,523건에서 「가상 요청 1234」 한 건');
  await p.locator('.tbl .linkbtn').first().click();
  await p.waitForSelector('.flow');
  const keptCard = (await p.locator('[data-card="ledger"]').innerText()).replace(/\s+/g, ' ');
  if (!keptCard.includes('대장 값 유지') || !keptCard.includes('이미 보고한 실적과 숫자가 달라지지 않게')) fail('가져온 건의 상세: ' + keptCard.slice(0, 200)); else pass('가져온 끝난 건의 상세 — 「대장 값 유지」와 까닭');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/detail-kept.png`, fullPage: true });
  // 한 칸 고칠 때마다 자료 전체를 다시 저장한다 — 그 시간
  const saveMs = await p.evaluate(() => { const raw = localStorage.getItem('ahp05_data'); const d = JSON.parse(raw); const t0 = performance.now(); for (let i = 0; i < 5; i++) localStorage.setItem('ahp05_data', JSON.stringify(d)); return Math.round((performance.now() - t0) / 5); });
  const typed = await p.evaluate(async () => { const el = document.querySelector('textarea[aria-label="처리결과"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; const t0 = performance.now(); for (let i = 0; i < 5; i++) { set.call(el, el.value + '가'); el.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } return Math.round((performance.now() - t0) / 5); });
  // 요청이 많을 때는 바꿀 때마다가 아니라 잠깐 모아서 저장한다 — 그래도 잃지 않는다
  const hasLog = (text) => p.evaluate((x) => JSON.parse(localStorage.getItem('ahp05_data')).tickets.some((t) => t.logs.some((l) => l.text === x)), text);
  await p.locator('input[aria-label="이력 메모"]').fill('모아서 저장하는지 확인 1');
  await p.getByRole('button', { name: '이력에 적기' }).click();
  const rightAway = await hasLog('모아서 저장하는지 확인 1');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('ahp05_data')).tickets.some((t) => t.logs.some((l) => l.text === '모아서 저장하는지 확인 1')), null, { timeout: 3000 }).catch(() => {});
  if (rightAway || !(await hasLog('모아서 저장하는지 확인 1'))) fail(`모아서 저장: 바로 ${rightAway} · 잠시 뒤 ${await hasLog('모아서 저장하는지 확인 1')}`); else pass('1,523건일 때는 바꾼 뒤 잠깐(0.4초) 모았다가 저장함');
  // 저장을 기다리는 사이에 다른 탭으로 가도 바뀐 내용이 보이고, 창을 새로 열어도 남아 있다
  await p.locator('input[aria-label="이력 메모"]').fill('모아서 저장하는지 확인 2');
  await p.getByRole('button', { name: '이력에 적기' }).click();
  await p.evaluate(() => { location.hash = '/ledger'; });
  await p.waitForSelector('[data-card="import"]');
  await p.evaluate(() => { location.hash = '/list'; });
  await p.waitForSelector('.flow');
  if (!(await p.locator('body').innerText()).includes('모아서 저장하는지 확인 2')) fail('탭을 옮겼다 오니 방금 적은 이력이 없음'); else pass('저장을 기다리는 사이 다른 탭에 다녀와도 방금 적은 이력이 보임');
  await p.getByRole('button', { name: '목록으로' }).first().click();
  await p.locator('input[aria-label="찾기"]').fill('');
  await p.locator('select[aria-label="상태 거르기"]').selectOption('open');
  const m = (k) => median(big[k]);
  console.log(`  측정 화면 그리기(가운데 값, ms) — 23건: 현황 ${median(base.home)} · 요청 목록 ${median(base.list)} / 1,523건: 현황 ${m('home')} · 요청 목록 ${m('list')} · 주간 리포트 ${m('weekly')} · 대장 내보내기 ${m('ledger')} · 기준 정보 ${m('master')} · 목록 조건 바꾸기 두 번 ${tAll} · 한 글자 적기 ${typed} · 자료 저장 한 번 ${saveMs} · 엑셀 읽기 ${readMs} · 가져오기 ${importMs}`);
  if (m('home') > 1500 || m('list') > 1500 || typed > 400) fail(`1,523건일 때 너무 느림: 현황 ${m('home')}ms · 목록 ${m('list')}ms · 글자 ${typed}ms`); else pass('1,523건에서도 현황 · 요청 목록이 1.5초 안에 그려짐');
  // 360 폭에서도 넘치지 않는다
  await p.setViewportSize({ width: 360, height: 900 });
  for (const t of ['home', 'list', 'ledger', 'settings']) { await open(t); const over = await p.evaluate(overflow); if (over.length) fail(`1,523건 360px ${t} 넘침: ${over.join(' | ')}`); }
  if (SHOTS) { await open('list'); await p.screenshot({ path: `${SHOTS}/list-1523-360.png`, fullPage: true }); }
  await p.setViewportSize({ width: 1280, height: 900 });
  pass('1,523건 · 360px 에서 현황 · 요청 목록 · 대장 내보내기 · 설정이 넘치지 않음');
  await open('home');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/home-1523.png`, fullPage: true });
  await open('settings');
  const room2 = await p.locator('[data-room]').innerText();
  if (!room2.includes('요청 1523건') || !/저장 용량 2(\.\d)?MB/.test(room2)) fail('가져온 뒤 저장 용량 표시: ' + room2); else pass('설정 — ' + room2.split('. ')[0]);
  // 같은 파일을 또 올리면 모두 「이미 있음」
  await open('ledger');
  const undoText = await p.locator('.notice--info', { hasText: '되돌릴 수 있습니다' }).innerText();
  if (!undoText.includes('1500건')) fail('되돌리기 안내: ' + undoText); else pass('다른 화면에 다녀와도 「가져오기 되돌리기」가 남아 있음');
  await p.locator('input[aria-label="엑셀 파일"]').setInputFiles(xlsxPath);
  await p.waitForSelector('[data-preview]');
  const dup = (await p.locator('[data-preview]').innerText()).replace(/\s+/g, ' ');
  if (!dup.includes('가져올 수 있는 줄 0건') || !dup.includes('건너뛴 줄 1500건') || !dup.includes('이미 같은 요청이 있음 1500줄') || !dup.includes('외 1470줄')) fail('같은 파일을 또 올림: ' + dup.slice(0, 260)); else pass('같은 파일을 또 올리면 1,500줄 모두 「이미 같은 요청이 있음」으로 건너뜀(까닭별 줄 수 · 처음 30줄만 보임)');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/xlsx-duplicate.png`, fullPage: true });
  await p.getByRole('button', { name: '그만두기' }).click();
  // 가져오기 전 자료 받기 · 되돌리기
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: '가져오기 전 자료 받기 (JSON)' }).click()]);
  const saved = JSON.parse(readFileSync(await dl.path(), 'utf-8'));
  if (saved.tickets.length !== 23 || saved.v !== 4) fail('가져오기 전 자료 파일: ' + saved.tickets.length); else pass(`「가져오기 전 자료 받기 (JSON)」 — ${dl.suggestedFilename()} 에 23건`);
  await p.getByRole('button', { name: '가져오기 되돌리기' }).click();
  d = await store();
  if (d.tickets.length !== 23 || d.master.customers.length !== 5 || JSON.stringify(d) !== JSON.stringify(before)) fail('되돌린 뒤: ' + d.tickets.length + '건'); else pass('「가져오기 되돌리기」 → 가져오기 전 자료(23건 · 고객사 5곳)와 글자 하나까지 같음');
  // 엑셀이 아닌 파일
  const bad1 = join(tmpdir(), 'ahp05-not-excel.xlsx');
  writeFileSync(bad1, '접수일\t고객사\n2026-12-01\t가상 상사\n');
  await p.locator('input[aria-label="엑셀 파일"]').setInputFiles(bad1);
  await p.waitForSelector('.notice--bad');
  const badText = await p.locator('.notice--bad').innerText();
  if (!badText.includes('엑셀 파일(.xlsx)이 아닙니다') || !badText.includes('가져오지 않았습니다') || (await p.locator('[data-preview]').count())) fail('엑셀이 아닌 파일: ' + badText); else pass('엑셀이 아닌 파일 → 까닭을 알리고 가져오지 않음');
  // 다시 가져온 뒤 — 적자마자 새로고침해도 방금 적은 것이 남는다(창을 닫을 때는 기다리지 않고 저장)
  await p.locator('input[aria-label="엑셀 파일"]').setInputFiles(xlsxPath);
  await p.waitForSelector('[data-preview]');
  await p.getByRole('button', { name: /^가져오기 \(1500건\)$/ }).click();
  await p.waitForSelector('.notice--ok');
  await open('list');
  await p.locator('.tbl .linkbtn').first().click();
  await p.waitForSelector('.flow');
  await p.locator('input[aria-label="이력 메모"]').fill('모아서 저장하는지 확인 3');
  await p.getByRole('button', { name: '이력에 적기' }).click();
  await p.reload();
  await p.waitForSelector('.phead h2');
  if (!(await hasLog('모아서 저장하는지 확인 3')) || (await store()).tickets.length !== 1523) fail('적자마자 새로고침하면 방금 적은 이력이 사라짐'); else pass('1,523건에서 적자마자 새로고침해도 방금 적은 이력이 남아 있음(창을 닫을 때는 바로 저장)');
  if (e.length) fail('엑셀 올리기 화면 오류: ' + e.slice(0, 3).join(' | '));
  await p.close();
}

// 흐름 12: 저장 공간 — 넘칠 것 같으면 가져오기 전에 막고, 저장하지 못하면 화면에서 알린다
{
  const { p, e, open, store, touch } = await fresh();
  await touch();
  // 이 브라우저의 실제 한도(글자 수)를 채워 보며 찾아 어림 한도와 견준다
  const real = await p.evaluate(() => {
    const used = () => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + localStorage.getItem(k).length; } return n; };
    const fits = (len) => { try { localStorage.setItem('zz', 'x'.repeat(len)); return true; } catch { return false; } finally { localStorage.removeItem('zz'); } };
    let lo = 0, hi = 12_000_000;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fits(mid)) lo = mid; else hi = mid; }
    return { quota: used() + 2 + lo, used: used() };
  });
  if (real.quota !== 5242880) fail(`이 브라우저의 실제 한도 ${real.quota}자 — 어림 한도 5,242,880자와 다름`); else pass(`크롬의 실제 한도 ${real.quota.toLocaleString()}자(10MB) = 화면의 어림 한도`);
  // 남은 자리를 40만 자로 줄인다(1,500건에는 약 104만 자가 든다)
  const fill = (left) => p.evaluate(([q, l]) => { localStorage.removeItem('zz_fill'); let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + localStorage.getItem(k).length; } localStorage.setItem('zz_fill', 'x'.repeat(q - n - 7 - l)); }, [real.quota, left]);
  await fill(400000);
  await open('ledger');
  await p.locator('input[aria-label="엑셀 파일"]').setInputFiles(xlsxPath);
  await p.waitForSelector('[data-preview]');
  const warn = (await p.locator('[data-preview] .notice--bad').innerText()).replace(/\s+/g, ' ');
  const btn = p.getByRole('button', { name: /^가져오기 \(1500건\)$/ });
  if (!warn.includes('한도를 넘어 가져올 수 없습니다') || (await btn.isEnabled())) fail('한도를 넘는 가져오기: ' + warn); else pass('남은 자리가 모자라면 미리보기에서 막음 — ' + warn.slice(0, 64));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/xlsx-over-quota.png`, fullPage: true });
  if ((await store()).tickets.length !== 23) fail('막았는데 자료가 바뀜'); else pass('막힌 뒤에도 자료는 그대로(23건)');
  await p.getByRole('button', { name: '그만두기' }).click();
  // 자리가 거의 없을 때 한 칸을 고치면 — 저장하지 못했다고 바로 알린다
  await fill(20);
  await open('list');
  await p.locator('.tbl .linkbtn').first().click();
  await p.waitForSelector('.flow');
  const beforeRaw = await p.evaluate(() => localStorage.getItem('ahp05_data'));
  await p.locator('input[aria-label="이력 메모"]').fill('저장 공간이 찼을 때를 확인하는 긴 메모입니다. 이 글은 저장되지 않아야 합니다.');
  await p.getByRole('button', { name: '이력에 적기' }).click();
  await p.waitForSelector('.notice--bad');
  const alert = await p.locator('.notice--bad').first().innerText();
  const afterRaw = await p.evaluate(() => localStorage.getItem('ahp05_data'));
  if (!alert.includes('저장하지 못했습니다') || afterRaw !== beforeRaw) fail('저장 실패 알림: ' + alert.slice(0, 80)); else pass('저장 공간이 차면 「저장하지 못했습니다」를 화면 위에 알림(저장된 옛 자료는 그대로)');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/save-failed.png` });
  // 자리가 생기면 다음 저장부터 다시 된다
  await p.evaluate(() => localStorage.removeItem('zz_fill'));
  await p.locator('input[aria-label="이력 메모"]').fill('자리가 생긴 뒤의 메모');
  await p.getByRole('button', { name: '이력에 적기' }).click();
  await p.waitForFunction(() => !document.querySelector('.notice--bad'));
  const logs = (await store()).tickets.flatMap((t) => t.logs.map((l) => l.text));
  if (!logs.includes('자리가 생긴 뒤의 메모') || !logs.some((x) => x.startsWith('저장 공간이 찼을 때'))) fail('자리가 생긴 뒤 저장'); else pass('자리가 생기면 알림이 사라지고, 화면에 남아 있던 두 메모가 함께 저장됨');
  if (e.length) fail('저장 공간 화면 오류: ' + e.slice(0, 3).join(' | '));
  await p.close();
}
// ── 4차 ──────────────────────────────────────────────────────────
// 흐름 13: 3차 판으로 쓰던 브라우저 — 요청 · 기준 정보는 그대로, 머리 줄의 필수 표시와 보관 기록 칸만 더해진다
{
  const old = JSON.parse(readFileSync(new globalThis.URL('./fixtures/v3-sample.json', import.meta.url), 'utf-8'));
  const { p, e, open, cardOf } = await fresh();
  await p.evaluate((data) => { localStorage.clear(); localStorage.setItem('ahp05_data', data); }, JSON.stringify(old));
  await p.reload();
  await open('home');
  const note = await p.locator('.notice--info').first().innerText().catch(() => '');
  if (!note.includes('새 판으로 바뀌면서') || !note.includes('4차 버전으로 바뀌었습니다') || !note.includes('필수 항목 6개') || !note.includes('AS-2612-004')) fail('3차 자료 옮김 안내: ' + note.slice(0, 300)); else pass('3차 자료 → 옮김 안내에 머리 줄 표시 6칸 · 보류 건(AS-2612-004)의 기한 계산이 달라진다고 알림');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/home-migrated-v3.png`, fullPage: true });
  const st = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('ahp05_data')); return { v: d.v, tickets: JSON.stringify(d.tickets), master: JSON.stringify(d.master), settings: d.settings, kept: localStorage.getItem('ahp05_data_v3') }; });
  const { archives, pruned, ...rest } = st.settings;
  if (st.v !== 4 || st.tickets !== JSON.stringify(old.tickets) || st.master !== JSON.stringify(old.master)) fail('3차 자료가 그대로가 아님: 판 ' + st.v + ' 요청 ' + (st.tickets === JSON.stringify(old.tickets)) + ' 기준 정보 ' + (st.master === JSON.stringify(old.master))); else pass('저장된 3차 자료 — 판 4 · 요청 23건과 기준 정보가 글자 하나까지 그대로');
  if (JSON.stringify({ ...rest, headers: old.settings.headers }) !== JSON.stringify(old.settings) || JSON.stringify([archives, pruned]) !== '[[],[]]') fail('3차 설정이 그대로가 아님'); else pass('설정 — 머리 줄과 새로 생긴 보관 기록 칸(빈 목록) 말고는 그대로');
  if (rest.headers.filter((h) => h.endsWith('*')).join() !== '접수일*,고객사*,요청자*,요청내용*,요청유형*,접수자*,이관자*') fail('옮긴 머리 줄: ' + rest.headers.join()); else pass('머리 줄 — 필수 일곱 칸에 * 표시');
  if (st.kept !== JSON.stringify(old)) fail('옮기기 전 3차 자료가 남지 않음'); else pass('옮기기 전 3차 자료는 따로 남김');
  await p.getByRole('button', { name: '확인했습니다' }).click();
  await open('settings');
  if (!(await p.getByRole('button', { name: '옮기기 전 자료 받기 — 3차 판 (JSON)' }).count())) fail('3차 판 받기 단추가 없음'); else pass('설정에 「옮기기 전 자료 받기 — 3차 판 (JSON)」');
  if (!(await cardOf('target-rule')).includes('「고객 대기」와 「보류」로 둔 기간은 뺍니다')) fail('보류 안내(설정)'); else pass('설정 안내 — 고객 대기와 보류로 둔 기간은 목표 기한에서 뺌');
  if (!(await p.locator('[data-shared-note]').count()) || !(await p.locator('[data-shared-note]').innerText()).includes('공용 저장은 이 판에 없습니다') || !(await p.locator('[data-shared-note]').innerText()).includes('한 자리에서만 접수')) fail('공용 저장 안내가 없음'); else pass('설정 — 공용 저장은 이 판에 없고, IT 확인 전까지 한 자리에서만 접수한다는 안내');
  // 보류 중이던 건 — 이제 기한이 멈춰 있다
  await open('home');
  if (!(await p.locator('.stat', { hasText: '보류' }).last().innerText()).includes('목표 기한 계산을 멈춘 건')) fail('현황 보류 안내'); else pass('현황 「보류」 — 목표 기한 계산을 멈춘 건');
  await open('list');
  await p.locator('select[aria-label="상태 거르기"]').selectOption('');
  await p.locator('input[aria-label="찾기"]').fill('AS-2612-004');
  await p.locator('.tbl .linkbtn').first().click();
  await p.waitForSelector('.flow');
  const target = await cardOf('target');
  if (!target.includes('보류 중이라 멈춰 있습니다') || !target.includes('고객 대기 · 보류로 뺀 날')) fail('보류 건의 목표 기한: ' + target); else pass('3차에서 보류해 둔 건 — 기한일 「보류 중이라 멈춰 있습니다」');
  if (!(await cardOf('ledger')).includes('상태 보류')) fail('보류 건의 대장 상태'); else pass('대장에는 그대로 「보류」');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/detail-held-v3.png`, fullPage: true });
  for (const t of TABS) { await open(t); const over = await p.evaluate(overflow); if (over.length) fail(`3차 자료 ${t} 넘침`); }
  if (e.length) fail('3차 자료 화면 오류: ' + e.slice(0, 3).join(' | ')); else pass('3차 자료로 탭 8개가 오류 없이 열림');
  await p.close();
}

// 흐름 14: S/W 여러 개 고르기 — 접수 → 저장된 값 → 대장의 한 칸
{
  const { p, e, open, store, sel, touch } = await fresh();
  await touch();
  await open('new');
  if (await p.locator('select[aria-label="S/W"]').count()) fail('S/W 가 아직 하나만 고르는 칸임');
  await sel('고객사', '한빛정밀');
  await p.locator('input[placeholder="부서 · 직함"]').fill('전산 담당자');
  await sel('요청 경로', '메일');
  await sel('요청유형', '오류');
  await sel('우선순위', '일반');
  await sel('구분', '좌석예약시스템');
  await sel('접수자', '이수진');
  const swNames = (await p.locator('[data-field="sw"] label.checkline').allInnerTexts()).map((x) => x.trim());
  if (swNames.join('|') !== '좌석예약 관리자 웹|좌석예약 알림 앱 2.1') fail('S/W 목록: ' + swNames.join('|')); else pass('S/W 목록 — 그 고객사에 올려 둔 값(이름 + 버전) 2개');
  await p.locator('[data-field="sw"]').getByRole('checkbox', { name: '좌석예약 관리자 웹' }).check();
  await p.locator('[data-field="sw"]').getByRole('checkbox', { name: '좌석예약 알림 앱 2.1' }).check();
  await p.locator('input[aria-label="S/W 직접 쓰기"]').fill('임시 점검 도구 0.9');
  await p.getByRole('button', { name: 'S/W 더하기' }).click();
  const swText = (await p.locator('[data-field="sw"]').innerText()).replace(/\s+/g, ' ');
  if (!swText.includes('고른 S/W 3개: 좌석예약 관리자 웹, 좌석예약 알림 앱 2.1, 임시 점검 도구 0.9') || !swText.includes('임시 점검 도구 0.9 (기준에 없음)')) fail('S/W 여러 개 고르기: ' + swText); else pass('S/W 세 개 — 목록에서 둘 고르고 하나는 직접 씀');
  await p.locator('textarea[aria-label="요청내용"]').fill('화면 확인용 — 관리자 웹과 알림 앱에서 예약 알림이 가지 않습니다.');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/new-sw.png`, fullPage: true });
  await p.setViewportSize({ width: 360, height: 900 });
  let over = await p.evaluate(overflow);
  if (over.length) fail('360px 접수(S/W 고른 뒤) 넘침: ' + over.join(' | ')); else pass('360px 접수 화면 — S/W 를 고른 뒤에도 넘치지 않음');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/new-sw-360.png`, fullPage: true });
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.getByRole('button', { name: '접수하기' }).click();
  const msg = await p.locator('.notice').first().innerText();
  const swNo = (msg.match(/AS-\d{4}-\d{3}/) ?? [''])[0];
  const saved = (await store()).tickets.find((t) => t.no === swNo);
  if (!swNo || saved?.sw !== '좌석예약 관리자 웹, 좌석예약 알림 앱 2.1, 임시 점검 도구 0.9') fail('저장된 S/W: ' + saved?.sw); else pass(`접수 ${swNo} — S/W 가 쉼표로 이어 한 칸에 저장됨`);
  await open('ledger');
  const cells = await p.locator('.tbl').first().locator('tbody tr td:nth-child(10)').allInnerTexts();
  if (!cells.includes('좌석예약 관리자 웹, 좌석예약 알림 앱 2.1, 임시 점검 도구 0.9') || !cells.includes('좌석예약 관리자 웹, 좌석예약 알림 앱 2.1')) fail('대장의 S/W 칸: ' + cells.filter(Boolean).join(' / ')); else pass('대장 「S/W」 칸 — 여러 개가 쉼표로 이어 한 칸에 나감');
  await open('master');
  if (!(await p.getByText('기준과 다른 이름').count())) fail('직접 쓴 S/W 가 「기준과 다른 이름」에 잡히지 않음'); else pass('직접 쓴 S/W 는 「기준과 다른 이름」으로 잡힘(여러 개 가운데 그것만)');
  if (e.length) fail('S/W 화면 오류: ' + e.slice(0, 3).join(' | '));
  await p.close();
}

// 흐름 15: 기준 정보 한꺼번에 올리기 — 붙여 넣기 · 엑셀 파일, 미리보기 → 올리기
{
  const { p, e, open, store, touch } = await fresh();
  await touch();
  const d0 = await store();
  await open('master');
  const bulk = p.locator('[data-card="bulk"]');
  const rows = [
    ['고객사', '종류', '장비 이름', '위치', '상세위치', '다른 이름'],
    ['한빛정밀', 'H/W', '좌석 예약 키오스크 K-200', '', '', ''],
    ['한빛정밀', 'S/W', '좌석예약 통계 웹 1.4', '', '', '통계웹'],
    ['가람 물류', 'H/W', '출입 패널 P-3', '1층', '현관', ''],
    ['가람 물류', '', '안내 표시기, 대형', '', '', ''],
    ['가람 물류', 'S/W', '출입 관리자 웹 3.0', '', '', ''],
  ];
  await bulk.locator('textarea[aria-label="기준 정보 붙여 넣기"]').fill(rows.map((r) => r.join('\t')).join('\n'));
  await bulk.getByRole('button', { name: '읽어 보기' }).click();
  let prev = (await bulk.locator('[data-bulk-preview] .notice').first().innerText()).replace(/\s+/g, ' ');
  if (!prev.includes('읽은 줄 5줄') || !prev.includes('새로 등록: 고객사 1곳 · 설치장비 3개') || !prev.includes('이미 있음 1줄') || !prev.includes('건너뜀 1줄') || !prev.includes('머리 줄은 1번째 줄')) fail('한꺼번에 올리기 미리보기: ' + prev); else pass('붙여 넣기 미리보기 — 새로 고객사 1곳 · 장비 3개 · 이미 있음 1줄 · 건너뜀 1줄');
  const table = (await bulk.locator('[data-bulk-preview] tbody').innerText()).replace(/\s+/g, ' ');
  if (!table.includes('장비 이름에 쉼표가 있습니다') || !table.includes('그 고객사에 이미 있는 H/W') || !table.includes('고객사도 새로')) fail('미리보기 표의 까닭: ' + table.slice(0, 300)); else pass('미리보기 표 — 이미 있는 장비 · 쉼표가 든 이름의 까닭이 줄마다 보임');
  let d = await store();
  if (JSON.stringify(d.master) !== JSON.stringify(d0.master)) fail('읽어 보기만 했는데 기준 정보가 바뀜'); else pass('읽어 보기만으로는 기준 정보가 바뀌지 않음');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/master-bulk.png`, fullPage: true });
  await p.setViewportSize({ width: 360, height: 900 });
  let over = await p.evaluate(overflow);
  if (over.length) fail('360px 한꺼번에 올리기 미리보기 넘침: ' + over.join(' | ')); else pass('360px 기준 정보 — 미리보기가 열린 채로 넘치지 않음');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/master-bulk-360.png`, fullPage: true });
  await p.setViewportSize({ width: 1280, height: 900 });
  await bulk.getByRole('button', { name: '올리기 (고객사 1곳 · 장비 3개)' }).click();
  const okMsg = await bulk.locator('.notice--ok').innerText();
  await p.waitForFunction((n) => JSON.parse(localStorage.getItem('ahp05_data')).master.equips.length === n + 3, d0.master.equips.length);
  d = await store();
  const added = d.master.equips.slice(d0.master.equips.length).map((x) => [x.customer, x.kind, x.name, x.location, x.aliases.join()].join('/'));
  if (!okMsg.includes('고객사 1곳 · 설치장비 3개를 올렸습니다') || d.master.customers.length !== d0.master.customers.length + 1 || added.join(' | ') !== '한빛정밀/sw/좌석예약 통계 웹 1.4//통계웹 | 가람 물류/hw/출입 패널 P-3/1층/ | 가람 물류/sw/출입 관리자 웹 3.0//') fail('올린 뒤: ' + okMsg + ' / ' + added.join(' | ')); else pass('올리기 → 고객사 1곳 · 장비 3개가 더해짐(S/W 는 이름 + 버전 그대로)');
  if (JSON.stringify(d.master.equips.slice(0, d0.master.equips.length)) !== JSON.stringify(d0.master.equips) || JSON.stringify(d.tickets) !== JSON.stringify(d0.tickets)) fail('있던 장비나 요청이 바뀜'); else pass('있던 고객사 · 장비 · 요청은 한 칸도 바뀌지 않음');
  // 올린 S/W 를 접수에서 바로 고를 수 있다
  await open('new');
  await p.locator('select[aria-label="고객사"]').selectOption('가람 물류');
  if (!(await p.locator('[data-field="sw"]').getByRole('checkbox', { name: '출입 관리자 웹 3.0' }).count()) || !(await p.locator('[data-field="hw"]').getByRole('checkbox', { name: '출입 패널 P-3' }).count())) fail('올린 장비가 접수 화면에 없음'); else pass('올린 고객사 · 장비를 접수에서 바로 고름');
  // 엑셀 파일 — 같은 표를 또 올리면 새로 올릴 것이 없다. 다른 시트도 골라 볼 수 있다
  const bulkPath = join(mkdtempSync(join(tmpdir(), 'ahp05-')), '기준정보.xlsx');
  writeFileSync(bulkPath, buildXlsx([{ name: '안내', rows: [['지어낸 목록입니다']] }, { name: '설치장비', rows: [['설치장비 목록'], null, ...rows, ['청담에듀학원', 'S/W', '수강 안내 앱 1.0', null, null, null]] }]));
  await open('master');
  await bulk.locator('input[aria-label="기준 정보 엑셀 파일"]').setInputFiles(bulkPath);
  await bulk.locator('[data-bulk-preview]').waitFor();
  prev = (await bulk.locator('[data-bulk-preview] .notice').first().innerText()).replace(/\s+/g, ' ');
  const read = await bulk.locator('[data-bulk-read]').innerText();
  if (!read.includes('시트 2개') || (await bulk.locator('select[aria-label="기준 정보 읽을 시트"]').inputValue()) !== '1') fail('엑셀 시트 고르기: ' + read); else pass('엑셀 파일 — 시트 2개 가운데 「고객사」 칸이 있는 「설치장비」를 골라 둠');
  if (!prev.includes('읽은 줄 6줄') || !prev.includes('새로 등록: 고객사 0곳 · 설치장비 1개') || !prev.includes('이미 있음 4줄') || !prev.includes('건너뜀 1줄') || !prev.includes('머리 줄은 3번째 줄')) fail('엑셀 미리보기(기준 정보): ' + prev); else pass('엑셀 미리보기 — 앞서 올린 4줄은 「이미 있음」, 새 장비 1개만');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/master-bulk-xlsx.png`, fullPage: true });
  await bulk.getByRole('button', { name: '그만두기' }).click();
  if ((await store()).master.equips.length !== d.master.equips.length || (await bulk.locator('[data-bulk-preview]').count())) fail('그만두기 뒤 기준 정보가 바뀜'); else pass('「그만두기」 → 아무것도 올리지 않음');
  const notXlsx = join(tmpdir(), 'ahp05-bulk-not-excel.xlsx');
  writeFileSync(notXlsx, '고객사\t종류\n가상 상사\tH/W\n');
  await bulk.locator('input[aria-label="기준 정보 엑셀 파일"]').setInputFiles(notXlsx);
  const badText = await bulk.locator('.notice--bad').innerText();
  if (!badText.includes('올리지 않았습니다') || (await bulk.locator('[data-bulk-preview]').count())) fail('엑셀이 아닌 파일(기준 정보): ' + badText); else pass('엑셀이 아닌 파일 → 까닭을 알리고 올리지 않음');
  if (e.length) fail('한꺼번에 올리기 화면 오류: ' + e.slice(0, 3).join(' | '));
  await p.close();
}

// 흐름 16: 대장 — 머리 줄 표시 일곱 칸, 접수번호 칸, 내보낸 줄을 다시 올려도 겹쳐 들어가지 않는다
{
  const { p, e, open, store, touch } = await fresh();
  await touch();
  const d0 = await store();
  await open('ledger');
  const table = p.locator('.tbl').first();
  await p.getByRole('checkbox', { name: /앱 전용 칸을 뒤에 붙이기/ }).check();
  const grid = await table.evaluate((el) => ({ head: [...el.tHead.rows[0].cells].map((c) => c.textContent), rows: [...el.tBodies[0].rows].map((r) => [...r.cells].map((c) => c.textContent)) }));
  if (grid.head.length !== 32 || grid.head[26] !== '접수번호' || !grid.rows.every((r) => /^AS-\d{4}-\d{3}$/.test(r[26]))) fail('접수번호 칸: ' + grid.head.slice(26).join()); else pass(`대장 32칸 — 27번째(26칸 바로 뒤) 「접수번호」, ${grid.rows.length}줄 모두 번호가 들어 있음`);
  const paste = p.locator('textarea[aria-label="대장에서 복사한 줄"]');
  const text = (rows) => [grid.head, ...rows].map((r) => r.join('\t')).join('\n');
  await paste.fill(text(grid.rows));
  await p.getByRole('button', { name: '읽어 보기' }).click();
  let prev = (await p.locator('[data-preview]').innerText()).replace(/\s+/g, ' ');
  if (!prev.includes('가져올 수 있는 줄 0건') || !prev.includes(`이미 같은 접수번호의 요청이 있음 ${grid.rows.length}줄`)) fail('내보낸 줄을 다시 올림: ' + prev.slice(0, 260)); else pass(`내보낸 ${grid.rows.length}줄을 그대로 다시 올리면 모두 「이미 같은 접수번호의 요청이 있음」`);
  // 파일에서 요청내용을 고쳐 올려도 같은 건으로 알아본다
  await paste.fill(text(grid.rows.map((r) => r.map((c, i) => (i === 3 ? c + ' (엑셀에서 고침)' : c)))));
  await p.getByRole('button', { name: '읽어 보기' }).click();
  prev = (await p.locator('[data-preview]').innerText()).replace(/\s+/g, ' ');
  if (!prev.includes('가져올 수 있는 줄 0건') || !prev.includes(`이미 같은 접수번호의 요청이 있음 ${grid.rows.length}줄`) || !prev.includes('요청내용이 지금 자료와 다릅니다')) fail('고친 줄을 다시 올림: ' + prev.slice(0, 260)); else pass('요청내용을 고쳐 올려도 겹쳐 들어가지 않음(덮어쓰지 않고, 내용이 다르다고 알림)');
  if (await p.getByRole('button', { name: /^가져오기 \(0건\)$/ }).isEnabled()) fail('가져올 줄이 없는데 단추가 눌림');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/ledger-reupload.png`, fullPage: true });
  await p.getByRole('button', { name: '그만두기' }).click();
  if (JSON.stringify((await store()).tickets) !== JSON.stringify(d0.tickets)) fail('다시 올린 뒤 요청이 바뀜'); else pass('요청 자료는 그대로');
  // 3차 모양의 머리 줄(「요청자」에만 표시)과 표시가 없는 머리 줄도 읽는다
  for (const [name, head] of [['3차 머리 줄', grid.head.map((h, i) => (i < 26 && h !== '요청자*' ? h.replace('*', '') : h))], ['표시 없는 머리 줄', grid.head.map((h) => h.replace('*', ''))]]) {
    await paste.fill([head, ...grid.rows].map((r) => r.join('\t')).join('\n'));
    await p.getByRole('button', { name: '읽어 보기' }).click();
    prev = (await p.locator('[data-preview] .notice').first().innerText()).replace(/\s+/g, ' ');
    if (!/머리 줄은 1번째 줄/.test(prev) || !prev.includes('가져올 수 있는 줄 0건')) fail(`${name}: ${prev.slice(0, 200)}`); else pass(`${name}로 올려도 같은 칸으로 읽음`);
    await p.getByRole('button', { name: '그만두기' }).click();
  }
  if (e.length) fail('대장 다시 올리기 화면 오류: ' + e.slice(0, 3).join(' | '));
  await p.close();
}

// 흐름 17: 연도별 보관 · 덜어 내기 — 대장 파일을 받고 확인한 해의 끝난 건만 지운다
{
  const { p, e, open, store, touch } = await fresh();
  await touch();
  await open('ledger');
  if (!(await p.locator('[data-archive-none]').count())) fail('오래된 해가 없는데 덜어 낼 해가 보임'); else pass('예시 자료(올해 접수) — 덜어 낼 해가 없다고 알림');
  // 지지난해에 접수한 건을 만들어 둔다: 끝난 건 3건 · 처리 중 1건
  const year = String(new Date().getFullYear() - 2);
  const yy = year.slice(2);
  await p.evaluate(([y, y2]) => {
    const d = JSON.parse(localStorage.getItem('ahp05_data'));
    const done = d.tickets.filter((t) => t.status === 'done').slice(0, 3);
    done.forEach((t, i) => { t.date = `${y}-03-0${i + 3}`; t.startDate = t.date; t.doneDate = `${y}-03-1${i}`; t.no = `AS-${y2}03-00${i + 1}`; t.ledgerFixed = false; });
    const open = d.tickets.find((t) => t.status === 'working');
    open.date = `${y}-11-03`; open.startDate = open.date; open.no = `AS-${y2}11-001`;
    localStorage.setItem('ahp05_data', JSON.stringify(d));
  }, [year, yy]);
  await p.reload();
  await open('ledger');
  const d0 = await store();
  const row = p.locator(`[data-card="archive"] tr[data-year="${year}"]`);
  let rt = (await row.innerText()).replace(/\s+/g, ' ');
  if (!rt.includes(`${year}년 3건 1건`) || !rt.includes('아직 받지 않음') || !rt.includes('대장 파일을 먼저 받아 주세요')) fail('보관 표: ' + rt); else pass(`${year}년 — 끝난 건 3건 · 남는 건 1건, 대장 파일을 받기 전에는 덜어 내기가 없음`);
  if (await row.getByRole('button', { name: /덜어 내기/ }).count()) fail('대장 파일을 받기 전인데 덜어 내기 단추가 있음');
  const [dl] = await Promise.all([p.waitForEvent('download'), row.getByRole('button', { name: 'CSV 로 받기' }).click()]);
  // CSV 를 칸으로 나눈다(쉼표 · 따옴표가 든 칸은 따옴표로 싸여 있다)
  const parseCsv = (text) => { const out = []; let row = [], cell = '', q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; } else cell += c; } if (cell || row.length) { row.push(cell); out.push(row); } return out; };
  const csv = parseCsv(readFileSync(await dl.path(), 'utf-8').replace(new RegExp('^' + String.fromCharCode(0xfeff)), ''));
  if (dl.suggestedFilename() !== `AS대장_보관_${year}.csv` || csv.length !== 4 || !csv.every((r) => r.length === 32) || csv[0].slice(0, 3).join() !== '접수일*,고객사*,요청자*' || csv[0][26] !== '접수번호' || !csv.slice(1).every((r) => r[0].startsWith(`${year}-03-0`) && r[15] === '처리완료' && new RegExp(`^AS-${yy}03-00\\d$`).test(r[26]))) fail('보관 파일: ' + dl.suggestedFilename() + ' ' + csv.length + '줄 ' + csv[0].slice(0, 4).join()); else pass(`「${dl.suggestedFilename()}」 — 머리 줄 + 그 해의 끝난 건 3줄 · 32칸(27번째 칸이 접수번호)`);
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('ahp05_data')).settings.archives.length === 1);
  if ((await store()).settings.archives[0].fmt !== 'csv' || !(await row.innerText()).includes('CSV')) fail('CSV 로 받은 기록이 없음'); else pass('CSV 로 받은 기록 — 「받음 … · CSV」');
  // 5차: 같은 해를 엑셀(.xlsx)로 받는다 — 기록은 한 줄(형식만 엑셀로)
  const [dx] = await Promise.all([p.waitForEvent('download'), row.getByRole('button', { name: `${year}년 대장 파일 받기 (엑셀)` }).click()]);
  const xb = readFileSync(await dx.path());
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('ahp05_data')).settings.archives[0].fmt === 'xlsx');
  const arc = (await store()).settings.archives;
  if (dx.suggestedFilename() !== `AS대장_보관_${year}.xlsx` || xb[0] !== 0x50 || xb[1] !== 0x4b || !xb.includes(Buffer.from('xl/worksheets/sheet1.xml')) || arc.length !== 1 || arc[0].n !== 3 || !(await row.innerText()).includes('엑셀')) fail('엑셀 보관 파일: ' + dx.suggestedFilename() + ' ' + xb.length + '바이트 · 기록 ' + JSON.stringify(arc)); else pass(`「${dx.suggestedFilename()}」 — zip(시트 1장) ${xb.length}바이트, 보관 기록은 한 줄(형식 엑셀 · 3건)`);
  rt = (await row.innerText()).replace(/\s+/g, ' ');
  if (!rt.includes('받음') || !rt.includes('3건이 들어 있는 것을 확인했습니다')) fail('받은 뒤 표: ' + rt); else pass('받은 뒤 — 「받음」 표시와 확인 칸이 나타남');
  const dropBtn = row.getByRole('button', { name: `${year}년 끝난 건 3건 덜어 내기` });
  if (await dropBtn.isEnabled()) fail('확인 표시 전인데 덜어 내기 단추가 눌림'); else pass('파일을 확인했다고 표시하기 전에는 단추가 잠겨 있음');
  // 받은 뒤 자료가 바뀌면 다시 받아야 한다
  await p.evaluate((y2) => { const d = JSON.parse(localStorage.getItem('ahp05_data')); d.tickets.find((t) => t.no === `AS-${y2}03-001`).result += ' (받은 뒤 고침)'; localStorage.setItem('ahp05_data', JSON.stringify(d)); }, yy);
  await p.reload();
  await open('ledger');
  rt = (await row.innerText()).replace(/\s+/g, ' ');
  if (!rt.includes('받은 뒤 자료가 바뀜 — 다시 받기') || !rt.includes('대장 파일을 먼저 받아 주세요') || (await row.getByRole('checkbox').count())) fail('받은 뒤 고친 자료: ' + rt); else pass('받은 뒤 한 칸이라도 고치면 「다시 받기」 — 덜어 내기가 다시 잠김');
  const [dx2] = await Promise.all([p.waitForEvent('download'), row.getByRole('button', { name: `${year}년 대장 파일 받기 (엑셀)` }).click()]);
  const xlsxBack = join(mkdtempSync(join(tmpdir(), 'ahp05-arc-')), `AS대장_보관_${year}.xlsx`);
  writeFileSync(xlsxBack, readFileSync(await dx2.path()));
  await row.getByRole('checkbox').check();
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/ledger-archive.png`, fullPage: true });
  await p.setViewportSize({ width: 360, height: 900 });
  const over = await p.evaluate(overflow);
  if (over.length) fail('360px 연도별 보관 넘침: ' + over.join(' | ')); else pass('360px 대장 내보내기 — 보관 표가 넘치지 않음');
  if (SHOTS) await p.locator('[data-card="archive"]').screenshot({ path: `${SHOTS}/ledger-archive-360.png` });
  await p.setViewportSize({ width: 1280, height: 900 });
  await dropBtn.click();
  if ((await store()).tickets.length !== d0.tickets.length || !(await row.getByRole('button', { name: /되돌릴 수 없습니다/ }).count())) fail('한 번 눌렀는데 벌써 지웠거나 다시 묻지 않음'); else pass('한 번 누르면 「되돌릴 수 없습니다 — 한 번 더 누르면 3건을 지웁니다」로 다시 물음');
  await row.getByRole('button', { name: /되돌릴 수 없습니다/ }).click();
  await p.waitForFunction((n) => JSON.parse(localStorage.getItem('ahp05_data')).tickets.length === n - 3, d0.tickets.length);
  const d1 = await store();
  const okText = await p.locator('[data-card="archive"] .notice--ok').innerText();
  const gone = d0.tickets.filter((t) => !d1.tickets.some((x) => x.id === t.id));
  if (!okText.includes('3건을 덜어 냈습니다') || gone.length !== 3 || !gone.every((t) => t.status === 'done' && t.date.startsWith(year)) || !d1.tickets.some((t) => t.no === `AS-${yy}11-001`)) fail('덜어 낸 뒤: ' + okText); else pass(`덜어 내기 → ${year}년의 끝난 건 3건만 지워지고, 처리 중인 ${year}년 건은 남음`);
  if (JSON.stringify(d1.tickets) !== JSON.stringify(d0.tickets.filter((t) => !gone.includes(t))) || JSON.stringify(d1.master) !== JSON.stringify(d0.master) || d1.settings.pruned.length !== 1 || d1.settings.pruned[0].n !== 3) fail('남은 자료가 그대로가 아님'); else pass('남은 요청 · 기준 정보는 글자 하나까지 그대로, 덜어 낸 기록 1줄');
  rt = (await row.innerText()).replace(/\s+/g, ' ');
  if (!rt.includes(`${year}년 0건 1건`) || !rt.includes('덜어 낼 끝난 건이 없습니다') || !(await p.locator('[data-pruned]').innerText()).includes('3건을 덜어 냈습니다')) fail('덜어 낸 뒤 표: ' + rt); else pass('표 — 끝난 건 0건 · 남는 건 1건, 아래에 덜어 낸 기록이 남음');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/ledger-archive-done.png`, fullPage: true });
  // 보관 파일의 줄을 다시 붙여 넣으면 같은 번호로 돌아온다
  await p.locator('textarea[aria-label="대장에서 복사한 줄"]').fill(csv.map((r) => r.join('\t')).join('\n'));
  await p.getByRole('button', { name: '읽어 보기' }).click();
  const back = (await p.locator('[data-preview] .notice').first().innerText()).replace(/\s+/g, ' ');
  if (!back.includes('가져올 수 있는 줄 3건') || !back.includes('건너뛴 줄 0건') || !back.includes('접수번호가 겹치는 건 0건')) fail('보관 파일 다시 넣기: ' + back.slice(0, 200)); else pass('보관 파일(CSV)의 줄을 다시 읽으면 3건 모두 같은 접수번호로 되살릴 수 있음(겹치는 번호 0건)');
  await p.getByRole('button', { name: '그만두기' }).click();
  // 받은 엑셀 파일을 그대로 「옛 대장 가져오기」에 올린다 — 이 앱의 엑셀 읽기가 그 파일을 연다
  await p.locator('input[aria-label="엑셀 파일"]').setInputFiles(xlsxBack);
  await p.waitForSelector('[data-preview]');
  const backX = (await p.locator('[data-preview] .notice').first().innerText()).replace(/\s+/g, ' ');
  if (!backX.includes('읽은 줄 3줄') || !backX.includes('가져올 수 있는 줄 3건') || !backX.includes('건너뛴 줄 0건') || !backX.includes('접수번호가 겹치는 건 0건')) fail('보관 엑셀 다시 올리기: ' + backX.slice(0, 240)); else pass('받은 엑셀 파일을 그대로 올리면 3줄 · 3건 모두 같은 접수번호로 되살릴 수 있음');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/ledger-archive-xlsx-back.png`, fullPage: true });
  await p.getByRole('button', { name: '그만두기' }).click();
  await p.reload();
  await open('ledger');
  if ((await store()).tickets.length !== d0.tickets.length - 3) fail('새로고침 뒤 건수가 다름'); else pass('새로고침 뒤에도 덜어 낸 상태 그대로');
  if (e.length) fail('연도별 보관 화면 오류: ' + e.slice(0, 3).join(' | '));
  await p.close();
}
// 흐름 18(5차): S/W 새 판 — 버전이 오르면 새 값을 더하고, 지난 요청은 그때의 버전 그대로. 접수에서는 고른 고객사의 S/W 만
{
  const { p, e, open, store, sel, touch } = await fresh();
  await touch();
  const d0 = await store();
  const OLD = '좌석예약 알림 앱 2.1', NEWV = '좌석예약 알림 앱 3.0';
  const usedOld = d0.tickets.filter((t) => t.sw.split(',').map((x) => x.trim()).includes(OLD)).map((t) => t.id);
  await open('master');
  await p.locator('select[aria-label="고객사로 보기"]').selectOption('한빛정밀');
  const names = () => p.locator('input[aria-label="장비 이름"]').evaluateAll((els) => els.map((x) => x.value));
  const mine = d0.master.equips.filter((x) => x.customer === '한빛정밀').map((x) => x.name);
  if ((await names()).join('|') !== mine.join('|')) fail('고객사로 보기: ' + (await names()).join('|')); else pass(`설치장비 — 「한빛정밀」만 보기(${mine.length}개)`);
  await p.locator(`button[data-add-version="${OLD}"]`).click();
  let list = await names();
  if (list[list.indexOf(OLD) + 1] !== `${OLD} 새 판`) fail('새 판 더하기: ' + list.join('|')); else pass(`「새 판 더하기」 — 「${OLD} 새 판」이 옛 판 바로 아래에 생김`);
  const nameInput = p.locator('input[aria-label="장비 이름"]').nth(list.indexOf(`${OLD} 새 판`));
  await nameInput.fill(NEWV);
  await nameInput.press('Enter');
  await p.waitForFunction((n) => JSON.parse(localStorage.getItem('ahp05_data')).master.equips.some((x) => x.name === n), NEWV);
  const d1 = await store();
  if (JSON.stringify(d1.tickets) !== JSON.stringify(d0.tickets) || !d1.master.equips.some((x) => x.name === OLD) || usedOld.length === 0) fail('새 판 뒤 지난 요청이 바뀜 또는 옛 판이 사라짐'); else pass(`새 판 「${NEWV}」 — 옛 판을 쓰던 지난 요청 ${usedOld.length}건은 한 글자도 바뀌지 않고, 옛 판도 남음`);
  if (await p.locator('.notice--warn').count()) fail('쓰이지 않은 새 판 이름을 고쳤는데 경고가 뜸');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/master-sw-version.png`, fullPage: true });
  await p.setViewportSize({ width: 360, height: 900 });
  const over = await p.evaluate(overflow);
  if (over.length) fail('360px 기준 정보(새 판) 넘침: ' + over.join(' | ')); else pass('360px 기준 정보 — 고객사로 보기 · 새 판 단추가 넘치지 않음');
  await p.setViewportSize({ width: 1280, height: 900 });
  // 대조: 쓰던 S/W 의 이름을 바꾸면 지난 요청까지 바뀐다고 알린다
  list = await names();
  const usedInput = p.locator('input[aria-label="장비 이름"]').nth(list.indexOf(OLD));
  await usedInput.fill('좌석예약 알림 앱 2.2');
  await usedInput.press('Enter');
  await p.waitForSelector('.notice--warn');
  const warn = await p.locator('.notice--warn').innerText();
  if (!warn.includes(`지난 요청 ${usedOld.length}건의 기록도`) || !warn.includes('새 판 더하기')) fail('쓰던 S/W 이름 바꾸기 경고: ' + warn); else pass(`쓰던 S/W 이름을 바꾸면 「지난 요청 ${usedOld.length}건의 기록도 바뀌었습니다 … 새 판 더하기」로 알림`);
  list = await names();
  const back = p.locator('input[aria-label="장비 이름"]').nth(list.indexOf('좌석예약 알림 앱 2.2'));
  await back.fill(OLD);
  await back.press('Enter');
  await p.waitForFunction((o) => JSON.parse(localStorage.getItem('ahp05_data')).master.equips.some((x) => x.name === o), OLD);
  if (JSON.stringify((await store()).tickets) !== JSON.stringify(d0.tickets)) fail('이름을 되돌렸는데 지난 요청이 원래대로가 아님'); else pass('이름을 되돌리면 지난 요청도 원래대로');
  // 접수 — 고른 고객사의 S/W 만 보인다
  await open('new');
  await sel('고객사', '한빛정밀');
  const swA = (await p.locator('[data-field="sw"] label.checkline').allInnerTexts()).map((x) => x.trim());
  await sel('고객사', '대성로지스');
  const swB = (await p.locator('[data-field="sw"] label.checkline').allInnerTexts()).map((x) => x.trim());
  if (swA.join('|') !== `좌석예약 관리자 웹|${OLD}|${NEWV}` || swB.join('|') !== '방문자예약 관리자 웹') fail('접수의 S/W 목록: ' + swA.join('|') + ' / ' + swB.join('|')); else pass(`접수 — 「한빛정밀」는 S/W 3개(새 판 포함), 「대성로지스」로 바꾸면 그 고객사의 1개만`);
  await sel('고객사', '한빛정밀');
  if (SHOTS) await p.locator('[data-field="sw"]').screenshot({ path: `${SHOTS}/new-sw-version.png` });
  if (e.length) fail('S/W 새 판 화면 오류: ' + e.slice(0, 3).join(' | '));
  await p.close();
}
await browser.close();
console.log(bad ? `실패 ${bad}건` : '화면 확인 통과');
process.exit(bad ? 1 : 0);
