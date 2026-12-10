// 시험용 엑셀 파일(.xlsx)을 만든다 — 지어낸 대장 줄로. 앱의 판독기(src/domain/xlsx.ts)와는 따로 짠 코드라,
// 판독기가 「자기가 쓴 것만 읽는」 일이 없는지 볼 수 있다(openpyxl · LibreOffice 로 만든 파일은 fixtures/ 에 따로 둔다).
// 사용: node scripts/xlsx-fixture.mjs <나올 파일.xlsx> [건수=1500]
import { crc32, deflateRawSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r?\n/g, '&#10;');
const colName = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** YYYY-MM-DD → 엑셀 날짜 일련번호(1900 체계, 1900-03-01 이후) */
export const toSerial = (ymd, date1904 = false) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000) - (date1904 ? 1462 : 0);
};

/** zip 으로 묶는다. files = [{ name, data(Buffer), store? }] */
export function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf-8');
    const body = f.store ? f.data : deflateRawSync(f.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(f.store ? 0 : 8, 8);
    head.writeUInt32LE(crc32(f.data) >>> 0, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(f.data.length, 22); head.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(f.store ? 0 : 8, 10);
    c.writeUInt32LE(crc32(f.data) >>> 0, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    parts.push(head, name, body);
    central.push(c, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

/**
 * sheets = [{ name, rows }] — 칸은 글 · 수 · null(빈 칸) · { date: 'YYYY-MM-DD' }(날짜 서식의 일련번호) · { inline: '글' }(공유 글자를 쓰지 않는 글).
 * 줄 자체가 null 이면 빈 줄로 건너뛴다.
 */
export function buildXlsx(sheets, { date1904 = false } = {}) {
  const shared = [];
  const index = new Map();
  const sst = (s) => { if (!index.has(s)) { index.set(s, shared.length); shared.push(s); } return index.get(s); };
  const sheetXml = sheets.map((sh) => {
    const rows = sh.rows.map((r, i) => {
      if (!r) return '';
      const cells = r.map((v, c) => {
        const ref = colName(c) + (i + 1);
        if (v == null || v === '') return '';
        if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
        if (typeof v === 'object' && 'date' in v) return `<c r="${ref}" s="1"><v>${toSerial(v.date, date1904)}</v></c>`;
        if (typeof v === 'object' && 'inline' in v) return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v.inline)}</t></is></c>`;
        return `<c r="${ref}" t="s"><v>${sst(String(v))}</v></c>`;
      }).join('');
      return cells ? `<row r="${i + 1}">${cells}</row>` : '';
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  });
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const files = [
    { name: '[Content_Types].xml', data: X + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>` },
    { name: '_rels/.rels', data: X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>', store: true },
    { name: 'xl/workbook.xml', data: X + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr${date1904 ? ' date1904="1"' : ''}/><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: X + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>` },
    // 서식 0 = 일반, 1 = 날짜(yyyy-mm-dd, 번호 14)
    { name: 'xl/styles.xml', data: X + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>' },
    ...sheetXml.map((xml, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: xml })),
  ];
  files.push({ name: 'xl/sharedStrings.xml', data: X + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>` });
  return zip(files.map((f) => ({ ...f, data: Buffer.from(f.data, 'utf-8') })));
}

// ── 지어낸 대장 줄 ───────────────────────────────────────────────

export const HEADERS = ['접수일', '고객사', '요청자*', '요청내용', '위치', '상세위치', '요청 경로', '구분', 'H/W', 'S/W', '요청유형', '우선순위', '처리담당부서', '접수자', '이관자', '상태', '처리시작일', '처리완료일', '처리방법', 'SLA(일)', '지연여부', '처리결과', '확인자', '고객확인', '재발방지', '적합성'];
const CUSTOMERS = Array.from({ length: 40 }, (_, i) => `가상 고객사 ${String(i + 1).padStart(2, '0')}`);
const HW = ['키오스크', '월패드', '회의실 패널', '전자 명패', '게이트웨이'];
const KINDS = ['스마트오피스', '좌석예약시스템', '회의실예약시스템', '방문자예약시스템', '팀즈포탈', 'ESL시스템', '기타'];
const CHANNELS = ['전화', '문자', '메일', '현장접수', '기타'];
const METHODS = ['방문', '원격', '유선', '메일회신'];
const DEPTS = ['사업수행팀', 'SI개발팀', 'SO개발팀', 'SO사업팀', 'UI/UX디자인팀', '경영지원팀', '기술지원팀'];
const PEOPLE = ['강가을', '남보라', '서이든', '류새벽', '민다온'];
const TYPES = ['문의', '요청', '오류', '개선'];
const ymd = (d) => d.toISOString().slice(0, 10);
const isWeekend = (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6;
const plus = (d, n) => new Date(d.getTime() + n * 86400000);

/**
 * 지어낸 옛 대장 n 줄(머리 줄 제외). 줄마다 모양이 정해져 있어(난수 없음) 시험에서 건수를 손으로 셀 수 있다.
 * - i % 10 === 3: H/W 가 두 대(쉼표)            - i % 7 === 5: 「구분」 빈 칸
 * - i % 9 === 4: 처리시작일 빈 칸                - i % 25 === 24: 아직 끝나지 않은 건(진행중, 완료일 · SLA 빈 칸)
 * - i % 50 === 49: 보류                          - i % 13 === 6: 접수일을 글(2025.3.4 모양)로 적은 줄
 * - i % 11 === 2: 요청내용에 줄바꿈 · & · < 가 들어감
 * 돌려주는 줄의 칸: 글 · 수 · { date } · { inline } · null
 */
export function ledgerRows(n) {
  const out = [];
  const from = new Date(Date.UTC(2024, 0, 2));
  for (let i = 0; i < n; i++) {
    let recv = plus(from, Math.floor(i / 2));
    while (isWeekend(recv)) recv = plus(recv, 1);
    const open = i % 25 === 24;
    const held = i % 50 === 49;
    let start = plus(recv, i % 3 === 0 ? 0 : 1);
    while (isWeekend(start)) start = plus(start, 1);
    let done = plus(start, i % 6);
    while (isWeekend(done)) done = plus(done, 1);
    const noStart = i % 9 === 4;
    const days = (i % 6) + 1;   // 대장에 적혀 있던 값(다시 세지 않고 그대로 두어야 한다)
    const hw = i % 10 === 3 ? `${HW[i % 5]}, ${HW[(i + 1) % 5]}` : i % 4 === 0 ? null : HW[i % 5];
    const text = `가상 요청 ${i + 1} — ${HW[i % 5]} 화면이 멈춥니다.` + (i % 11 === 2 ? '\n다시 켜면 잠깐 됩니다 & <확인 요청>' : '');
    const dateCell = i % 13 === 6 ? `${recv.getUTCFullYear()}.${recv.getUTCMonth() + 1}.${recv.getUTCDate()}` : { date: ymd(recv) };
    out.push([
      dateCell, CUSTOMERS[i % CUSTOMERS.length], `담당자 ${(i % 17) + 1}`, i % 5 === 0 ? { inline: text } : text, i % 3 === 0 ? '본관' : null, i % 3 === 0 ? `${(i % 9) + 1}층` : null,
      CHANNELS[i % 5], i % 7 === 5 ? null : KINDS[i % 7], hw, null, TYPES[i % 4], i % 8 === 0 ? '긴급' : '일반', DEPTS[i % 7], PEOPLE[i % 5], PEOPLE[(i + 1) % 5],
      held ? '보류' : open ? '진행중' : '처리완료', noStart ? null : { date: ymd(start) }, open || held ? null : { date: ymd(done) }, open || held ? null : METHODS[i % 4],
      open || held ? null : days, open || held ? '미처리' : days <= 7 ? '지연없음' : '일부지연', open || held ? null : '조치 완료', open || held || i % 6 === 1 ? null : PEOPLE[(i + 2) % 5],
      open || held || i % 6 === 1 ? '미확인' : '확인', i % 4 === 1 ? '점검 주기 조정' : null, open || held || i % 6 === 1 ? '부적합' : '적합',
    ]);
  }
  return out;
}

/** 옛 대장 모양의 통합 문서 — 「안내」 시트(대장 아님) + 「AS대장」 시트(제목 줄 · 빈 줄 · 머리 줄 · n 줄) */
export function ledgerWorkbook(n = 1500) {
  return buildXlsx([
    { name: '안내', rows: [['이 파일은 시험용으로 지어낸 대장입니다.'], ['시트 「AS대장」에 줄이 있습니다.']] },
    { name: 'AS대장', rows: [['AS 접수 · 처리 대장 (시험용)'], null, HEADERS, ...ledgerRows(n)] },
  ]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = process.argv[2];
  const n = Number(process.argv[3] ?? 1500);
  if (!out) { console.error('사용: node scripts/xlsx-fixture.mjs <나올 파일.xlsx> [건수]'); process.exit(1); }
  const buf = ledgerWorkbook(n);
  writeFileSync(out, buf);
  console.log(`${out} — ${n}줄, ${buf.length} 바이트`);
}
