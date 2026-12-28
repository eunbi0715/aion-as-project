// 엑셀 파일(.xlsx)을 쓴다(5차 — 요청자: 연도별 보관 파일을 기존 대장과 같은 엑셀로 받고 싶다).
// 바깥 라이브러리 없이 최소 구성만 만든다 — zip(저장 방식) 안에 XML 여섯 개.
//   [Content_Types].xml · _rels/.rels · xl/workbook.xml · xl/_rels/workbook.xml.rels · xl/styles.xml · xl/worksheets/sheet1.xml
// 칸의 값은 모두 글자(inlineStr)로 적는다. 날짜(2026-12-09)도 글자다 — 대장에 적힌 모양 그대로 나가고, 다시 읽어도 같은 글이 된다.
// 단, ‘SLA(일)’ · ‘처리 공수(시간)’처럼 수만 든 칸은 수로 적는다(엑셀에서 더하기가 되게). 앞자리가 0 인 값(010… 같은 번호)은 글자로 둔다.
// 옵션 dateCols(1안, 리포트 > AS대장 내려받기): 그 칸의 2024-03-05 모양 값은 엑셀 날짜(일련번호 + yyyy-mm-dd 서식)로 적는다 — 받은 파일을 KPI 수식 시트에 붙여도
// NETWORKDAYS 같은 날짜 계산이 되게. 옵션이 없으면 예전과 한 바이트도 다르지 않다(연도별 보관 파일 · 시험).
// 첫 줄(제목 행)은 굵게, 틀 고정으로 내려도 보이게 한다. 서식 · 열 너비 말고 다른 것(수식 · 색 · 병합)은 넣지 않는다.
import { makeZip } from './zip';

/** 시트 이름 — 엑셀이 받지 않는 글자( [ ] : * ? / \ )를 빼고 31자까지 */
export const sheetName = (s: string): string => s.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet1';

/** XML 에 넣을 수 없는 제어 문자를 빼고 & < > " 를 바꾼다(탭 · 줄바꿈은 둔다) */
export const xmlText = (s: string): string =>
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 수로 적을 값인가 — 0 · 12 · 1.5 · -3 (앞자리 0 으로 시작하는 012 · 길이 15자 넘는 수는 글자로 둔다) */
export const isPlainNumber = (s: string): boolean => /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/.test(s);

/** 0 → A, 25 → Z, 26 → AA */
export const colName = (i: number): string => { let s = ''; let n = i + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

/** 칸 너비 — 글자 수로 어림한다(한글은 두 칸). 8 ~ 50 */
function widths(rows: string[][]): number[] {
  const w: number[] = [];
  for (const r of rows) r.forEach((v, i) => {
    const line = String(v ?? '').split('\n').reduce((m, x) => Math.max(m, [...x].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)), 0);
    w[i] = Math.max(w[i] ?? 0, line);
  });
  return w.map((x) => Math.min(50, Math.max(8, x + 2)));
}

export type XlsxOpts = { dateCols?: number[] };

/** 2024-03-05 → 엑셀 날짜 일련번호(1900 체계, 1900-03-01 이후) */
export const ymdToSerial = (ymd: string): number => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
};
const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function sheetXml(rows: string[][], dateCols: Set<number>): string {
  const cols = widths(rows);
  const body = rows.map((r, ri) => {
    const cells = r.map((raw, ci) => {
      const v = raw == null ? '' : String(raw);
      if (v === '') return '';
      const ref = `${colName(ci)}${ri + 1}`;
      const s = ri === 0 ? ' s="1"' : '';
      if (ri > 0 && dateCols.has(ci) && YMD.test(v)) return `<c r="${ref}" s="2"><v>${ymdToSerial(v)}</v></c>`;
      if (ri > 0 && isPlainNumber(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`;
      return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlText(v)}</t></is></c>`;
    }).join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join('');
  const colsXml = cols.length ? `<cols>${cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const pane = rows.length > 1 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>`
    + colsXml
    + `<sheetData>${body}</sheetData>`
    + '</worksheet>';
}

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
  + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
  + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
  + '</Types>';

const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
  + '</Relationships>';

const WB_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
  + '</Relationships>';

/** 서식 두 가지 — 0 기본, 1 굵게(제목 행). 날짜 서식은 쓰지 않는다(날짜도 글자로 적으므로). */
const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/><family val="2"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/><family val="2"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '</styleSheet>';

/** dateCols 를 쓸 때만 — 서식 2 = 날짜(yyyy-mm-dd) */
const STYLES_DATE = STYLES
  .replace('<fonts', '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts')
  .replace('<cellXfs count="2">', '<cellXfs count="3">')
  .replace('</cellXfs>', '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>');

/** 줄(첫 줄 = 제목 행)을 시트 하나짜리 엑셀 파일로 */
export function makeXlsx(sheet: string, rows: string[][], at: Date = new Date(), opts: XlsxOpts = {}): Uint8Array {
  const dates = new Set(opts.dateCols ?? []);
  const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<sheets><sheet name="${xmlText(sheetName(sheet))}" sheetId="1" r:id="rId1"/></sheets>`
    + '</workbook>';
  return makeZip([
    { name: '[Content_Types].xml', text: CONTENT_TYPES },
    { name: '_rels/.rels', text: ROOT_RELS },
    { name: 'xl/workbook.xml', text: wb },
    { name: 'xl/_rels/workbook.xml.rels', text: WB_RELS },
    { name: 'xl/styles.xml', text: dates.size ? STYLES_DATE : STYLES },
    { name: 'xl/worksheets/sheet1.xml', text: sheetXml(rows, dates) },
  ], at);
}

/** 시트 여러 개짜리 엑셀 파일(통합 등록 양식). 한 장짜리 makeXlsx 의 바이트는 그대로 둔다 */
export function makeXlsxBook(sheets: { name: string; rows: string[][] }[], at: Date = new Date()): Uint8Array {
  const n = sheets.map((_, i) => i + 1);
  const one = '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
  const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<sheets>${sheets.map((s, i) => `<sheet name="${xmlText(sheetName(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>`
    + '</workbook>';
  const relType = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + n.map((i) => `<Relationship Id="rId${i}" Type="${relType}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')
    + `<Relationship Id="rId${n.length + 1}" Type="${relType}/styles" Target="styles.xml"/>`
    + '</Relationships>';
  return makeZip([
    { name: '[Content_Types].xml', text: CONTENT_TYPES.replace(one, n.map((i) => one.replace('sheet1', `sheet${i}`)).join('')) },
    { name: '_rels/.rels', text: ROOT_RELS },
    { name: 'xl/workbook.xml', text: wb },
    { name: 'xl/_rels/workbook.xml.rels', text: wbRels },
    { name: 'xl/styles.xml', text: STYLES },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(s.rows, new Set()) })),
  ], at);
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
