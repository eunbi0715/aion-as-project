// 엑셀 파일(.xlsx)을 이 브라우저 안에서만 읽는다 — 파일을 어디로도 보내지 않는다.
// xlsx 는 zip 안에 XML 이 든 파일이다. zip 의 목차를 읽어 필요한 XML 만 풀고(DecompressionStream),
// 통합 문서(workbook) · 공유 글자(sharedStrings) · 서식(styles) · 시트(sheet) 네 가지에서 칸의 값을 꺼낸다.
// 읽는 것은 값뿐이다. 수식은 엑셀이 마지막으로 계산해 둔 값을 쓰고, 그림 · 차트 · 매크로는 보지 않는다.

export class XlsxError extends Error {}

type Entry = { method: number; csize: number; offset: number };

/** zip 의 목차(central directory)를 읽는다 */
function entries(buf: Uint8Array): Map<string, Entry> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.length >= 8 && dv.getUint32(0, false) === 0xd0cf11e0) throw new XlsxError('옛 형식(.xls)이거나 암호가 걸린 파일입니다. 엑셀에서 암호를 풀고 ‘Excel 통합 문서(.xlsx)’로 다시 저장해 주세요.');
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new XlsxError('엑셀 파일(.xlsx)이 아닙니다.');
  const count = dv.getUint16(e + 10, true);
  const start = dv.getUint32(e + 16, true);
  if (count === 0xffff || start === 0xffffffff) throw new XlsxError('파일이 너무 커서 읽지 못했습니다(zip64). 시트를 나눠 저장해 주세요.');
  const dec = new TextDecoder('utf-8');
  const out = new Map<string, Entry>();
  let p = start;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) throw new XlsxError('파일의 목차가 깨져 있습니다.');
    const nlen = dv.getUint16(p + 28, true);
    out.set(dec.decode(buf.subarray(p + 46, p + 46 + nlen)), { method: dv.getUint16(p + 10, true), csize: dv.getUint32(p + 20, true), offset: dv.getUint32(p + 42, true) });
    p += 46 + nlen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return out;
}

/** zip 안의 파일 하나를 풀어 글로 돌려준다 */
async function text(buf: Uint8Array, e: Entry): Promise<string> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (e.offset + 30 > buf.length || dv.getUint32(e.offset, true) !== 0x04034b50) throw new XlsxError('파일 안의 데이터 위치가 맞지 않습니다.');
  const at = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
  const raw = buf.slice(at, at + e.csize);
  if (e.method === 0) return new TextDecoder('utf-8').decode(raw);
  if (e.method !== 8) throw new XlsxError('이 파일의 압축 방식은 읽지 못합니다.');
  if (typeof DecompressionStream === 'undefined') throw new XlsxError('이 브라우저는 엑셀 파일 읽기를 지원하지 않습니다. 크롬 · 엣지 최신 판에서 열거나, 대장에서 줄을 복사해 붙여 넣어 주세요.');
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new TextDecoder('utf-8').decode(await new Response(stream).arrayBuffer());
}

// ── XML 에서 필요한 것만 꺼낸다 ──────────────────────────────────

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** XML 의 &amp; · &#10; 과 엑셀의 _x000D_ 표기를 글자로 */
export const unesc = (s: string): string => s
  .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, k: string) => (k[0] === '#' ? String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1))) : NAMED[k]))
  .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
  .replace(/\r\n?/g, '\n');

/** 태그의 속성 값(없으면 null). 이름공간 접두사가 붙은 속성은 any 로 찾는다 — attr(tag, 'id', true) */
const ATTR = new Map<string, RegExp>();   // 칸마다 같은 식을 다시 만들지 않는다
function attr(tag: string, name: string, anyPrefix = false): string | null {
  const key = (anyPrefix ? '*' : '') + name;
  let re = ATTR.get(key);
  if (!re) { re = new RegExp(`(?:^|\\s)${anyPrefix ? '(?:[\\w.-]+:)?' : ''}${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`); ATTR.set(key, re); }
  const m = tag.match(re);
  return m ? unesc(m[1] ?? m[2] ?? '') : null;
}

// 태그 이름 앞에 x: 같은 접두사가 붙는 파일도 있다
const open = (name: string) => `<(?:[\\w.-]+:)?${name}\\b`;
const close = (name: string) => `<\\/(?:[\\w.-]+:)?${name}>`;
/** <name …/> 또는 <name …>안쪽</name> — [1] 속성, [2] 안쪽 */
const element = (name: string) => new RegExp(`${open(name)}([^>]*?)(?:\\/>|>([\\s\\S]*?)${close(name)})`, 'g');
const RPH = new RegExp(`${open('rPh')}[\\s\\S]*?${close('rPh')}`, 'g');

/** <si> · <is> 안의 글 — 글꼴이 나뉜 조각(<r><t>)은 이어 붙이고, 읽는 법 표기(rPh)는 뺀다 */
function textOf(inner: string): string {
  let s = '';
  for (const m of inner.replace(RPH, '').matchAll(element('t'))) s += unesc(m[2] ?? '');
  return s;
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
/** 표시 형식이 날짜 · 시각인가 — 따옴표 글 · [색] · \글자를 걷어 낸 뒤 y m d h s 가 남으면 날짜다 */
export const isDateFormat = (code: string): boolean => /[ymdhs]/i.test(code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '').replace(/general/gi, ''));

/** 서식 번호(칸의 s 속성)마다 날짜 서식인지 */
function dateStyles(xml: string): boolean[] {
  const custom = new Map<number, string>();
  for (const m of xml.matchAll(element('numFmt'))) custom.set(Number(attr(m[1], 'numFmtId')), attr(m[1], 'formatCode') ?? '');
  const block = xml.match(new RegExp(`${open('cellXfs')}[\\s\\S]*?${close('cellXfs')}`));
  const out: boolean[] = [];
  if (block) for (const m of block[0].matchAll(element('xf'))) {
    const id = Number(attr(m[1], 'numFmtId') ?? 0);
    out.push(custom.has(id) ? isDateFormat(custom.get(id) ?? '') : BUILTIN_DATE.has(id));
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 엑셀의 날짜 일련번호를 YYYY-MM-DD 로. 1900 날짜 체계가 기본이고(1 = 1900-01-01), date1904 가 참이면 1904 체계다.
 * 엑셀은 실제로 없는 1900-02-29 를 60 으로 센다 — 그 날은 빈 글로 돌려준다.
 */
export function serialToYmd(serial: number, date1904 = false): string {
  if (!Number.isFinite(serial)) return '';
  let days = Math.floor(serial) + (date1904 ? 1462 : 0);
  if (days < 1 || days === 60) return '';
  if (days < 60) days += 1;
  const d = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 수를 글로 — 0.1+0.2 같은 끝자리 찌꺼기는 걷어 낸다 */
const numText = (n: number) => String(Math.round(n * 1e10) / 1e10);

const colIndex = (ref: string): number => {
  let n = 0;
  for (const ch of ref) { const c = ch.charCodeAt(0); if (c >= 65 && c <= 90) n = n * 26 + (c - 64); else if (c >= 97 && c <= 122) n = n * 26 + (c - 96); else break; }
  return n - 1;
};

/** 시트의 줄 — 빈 줄은 뺀다. lines[i] 는 rows[i] 가 엑셀에서 몇 번째 줄이었는지 */
export type SheetRows = { rows: string[][]; lines: number[] };

function sheetRows(xml: string, shared: string[], isDate: boolean[], date1904: boolean): SheetRows {
  const rows: string[][] = [];
  const lines: number[] = [];
  const V = new RegExp(`${open('v')}[^>]*>([\\s\\S]*?)${close('v')}`);
  const CELL = element('c');
  let line = 0;
  for (const r of xml.matchAll(element('row'))) {
    line = Number(attr(r[1], 'r')) || line + 1;
    const cells: string[] = [];
    let col = -1;
    for (const c of (r[2] ?? '').matchAll(CELL)) {
      const ref = attr(c[1], 'r');
      col = ref ? colIndex(ref) : col + 1;
      if (col < 0) continue;
      const kind = attr(c[1], 't') ?? 'n';
      const inner = c[2] ?? '';
      let val = '';
      if (kind === 'inlineStr') val = textOf(inner);
      else {
        const m = inner.match(V);
        const v = m ? unesc(m[1]) : '';
        if (kind === 's') val = shared[Number(v)] ?? '';
        else if (kind === 'b') val = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v;
        else if (kind === 'd') val = v.slice(0, 10);
        else if (kind === 'str' || kind === 'e') val = v;
        else if (v.trim() !== '') {
          const n = Number(v);
          if (!Number.isFinite(n)) val = v;
          else if (isDate[Number(attr(c[1], 's') ?? -1)]) val = n >= 1 ? serialToYmd(n, date1904) : `${pad(Math.floor(n * 24 + 1e-9))}:${pad(Math.round(n * 1440) % 60)}`;
          else val = numText(n);
        }
      }
      val = val.trim();
      if (val === '') continue;
      while (cells.length < col) cells.push('');
      cells[col] = val;
    }
    if (cells.length) { rows.push(Array.from(cells, (x) => x ?? '')); lines.push(line); }
  }
  return { rows, lines };
}

// ── 통합 문서 열기 ───────────────────────────────────────────────

export type XlsxSheet = { name: string; hidden: boolean };
export type Workbook = {
  sheets: XlsxSheet[];
  date1904: boolean;
  /** i 번째 시트의 줄을 읽는다 */
  read: (i: number) => Promise<SheetRows>;
};

const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
/** 관계 파일의 Target 을 zip 안의 경로로 */
function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dirOf(base) + target).split('/');
  const out: string[] = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); }
  return out.join('/');
}
type Rel = { id: string; type: string; path: string };
function rels(xml: string, base: string): Rel[] {
  return [...xml.matchAll(element('Relationship'))].map((m) => ({ id: attr(m[1], 'Id') ?? '', type: attr(m[1], 'Type') ?? '', path: resolvePath(base, attr(m[1], 'Target') ?? '') }));
}

/** 엑셀 파일을 연다. 시트 이름만 먼저 읽고, 줄은 read(i) 를 부를 때 푼다. */
export async function openXlsx(data: ArrayBuffer | Uint8Array): Promise<Workbook> {
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  const zip = entries(buf);
  const get = async (path: string) => { const e = zip.get(path); return e ? text(buf, e) : null; };
  const root = await get('_rels/.rels');
  const wbPath = (root ? rels(root, '').find((r) => r.type.endsWith('/officeDocument'))?.path : null) ?? 'xl/workbook.xml';
  const wb = await get(wbPath);
  if (wb == null) throw new XlsxError('엑셀 통합 문서가 아닙니다(시트 목록을 찾지 못했습니다).');
  const relXml = await get(dirOf(wbPath) + '_rels/' + wbPath.slice(dirOf(wbPath).length) + '.rels');
  const rel = relXml ? rels(relXml, wbPath) : [];
  const byType = (t: string, fallback: string) => rel.find((r) => r.type.endsWith('/' + t))?.path ?? dirOf(wbPath) + fallback;
  const sstXml = await get(byType('sharedStrings', 'sharedStrings.xml'));
  const shared = sstXml ? [...sstXml.matchAll(element('si'))].map((m) => textOf(m[2] ?? '')) : [];
  const stylesXml = await get(byType('styles', 'styles.xml'));
  const isDate = stylesXml ? dateStyles(stylesXml) : [];
  const pr = wb.match(new RegExp(`${open('workbookPr')}[^>]*>`));
  const date1904 = !!pr && /^(1|true)$/i.test(attr(pr[0], 'date1904') ?? '');
  const list: { name: string; hidden: boolean; path: string }[] = [];
  let k = 0;
  for (const m of wb.matchAll(element('sheet'))) {
    k++;
    const r = rel.find((x) => x.id === attr(m[1], 'id', true));
    if (r && !r.type.endsWith('/worksheet')) continue;   // 차트 시트 등은 건너뛴다
    list.push({ name: attr(m[1], 'name') ?? `시트 ${k}`, hidden: (attr(m[1], 'state') ?? 'visible') !== 'visible', path: r?.path ?? `${dirOf(wbPath)}worksheets/sheet${k}.xml` });
  }
  if (!list.length) throw new XlsxError('읽을 시트가 없습니다.');
  return {
    sheets: list.map(({ name, hidden }) => ({ name, hidden })),
    date1904,
    read: async (i) => {
      const s = list[i];
      const xml = s ? await get(s.path) : null;
      if (xml == null) throw new XlsxError('시트를 읽지 못했습니다.');
      return sheetRows(xml, shared, isDate, date1904);
    },
  };
}
