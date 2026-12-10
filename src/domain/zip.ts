// 보관 대장 파일(.xlsx)을 담는 zip 을 쓴다 — 바깥 라이브러리 없이, 눌러 담지 않는(저장) 방식(5차).
// 6호(ah-project06) 3차의 src/domain/zip.ts 를 이 앱 전용으로 옮겨 왔다(공용 파일이 아니다 — 고쳐도 6호에 옮기지 않는다).
// 그 판은 「만든 곳」을 유닉스(3)로 적어, macOS 의 unzip 이 한글 이름을 옛 인코딩으로 바꾸다 풀지 못하던 결함을 고친 판이다.
export type ZipFile = { name: string; text: string };

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 폴더 구분은 / 만 쓰고, 위로 올라가는 길(..)과 쓸 수 없는 글자는 없앤다. */
export const safePath = (name: string) => name.replace(/\\/g, '/').split('/').map((p) => p.trim().replace(/[<>:"|?*\u0000-\u001f]/g, '_')).filter((p) => p && p !== '.' && p !== '..').join('/') || 'file.txt';

/** 같은 이름이 두 번 나오면 뒤의 것에 (2) · (3) 을 붙인다. */
export function uniquePaths(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((raw) => {
    const n = safePath(raw);
    const k = n.toLowerCase();
    const c = (seen.get(k) ?? 0) + 1;
    seen.set(k, c);
    if (c === 1) return n;
    const dot = n.lastIndexOf('.'), slash = n.lastIndexOf('/');
    return dot > slash ? `${n.slice(0, dot)}(${c})${n.slice(dot)}` : `${n}(${c})`;
  });
}

const dosTime = (d: Date) => ({ time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() });

export function makeZip(files: ZipFile[], at: Date = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const names = uniquePaths(files.map((f) => f.name));
  const { time, date } = dosTime(at);
  const items = files.map((f, i) => { const name = enc.encode(names[i]); const body = enc.encode(f.text); return { name, body, crc: crc32(body), offset: 0 }; });
  const size = items.reduce((n, x) => n + 30 + x.name.length + x.body.length + 46 + x.name.length, 0) + 22;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  let p = 0;
  const head = (x: (typeof items)[number], central: boolean) => {
    v.setUint32(p, central ? 0x02014b50 : 0x04034b50, true); p += 4;
    // 만든 곳을 「유닉스(3)」로 적는다. 0(도스)으로 두면 macOS 의 unzip 이 이름을 옛 한글 인코딩으로 여겨 다시 바꾸다가 한글 이름의 파일을 풀지 못한다(3차에 실제로 풀어 보고 찾았다).
    if (central) { v.setUint16(p, (3 << 8) | 20, true); p += 2; }
    v.setUint16(p, 20, true); p += 2;            // 풀 때 필요한 판
    v.setUint16(p, 0x0800, true); p += 2;        // 이름이 UTF-8
    v.setUint16(p, 0, true); p += 2;             // 저장(누르지 않음)
    v.setUint16(p, time, true); p += 2;
    v.setUint16(p, date, true); p += 2;
    v.setUint32(p, x.crc, true); p += 4;
    v.setUint32(p, x.body.length, true); p += 4;
    v.setUint32(p, x.body.length, true); p += 4;
    v.setUint16(p, x.name.length, true); p += 2;
    v.setUint16(p, 0, true); p += 2;             // 덧붙임 없음
    if (central) { v.setUint16(p, 0, true); p += 2; v.setUint16(p, 0, true); p += 2; v.setUint16(p, 0, true); p += 2; v.setUint32(p, 0x81a40000, true); p += 4; v.setUint32(p, x.offset, true); p += 4; }   // 0x81a4 = 보통 파일 · 읽고 쓰기(644)
    out.set(x.name, p); p += x.name.length;
  };
  for (const x of items) { x.offset = p; head(x, false); out.set(x.body, p); p += x.body.length; }
  const start = p;
  for (const x of items) head(x, true);
  const len = p - start;
  v.setUint32(p, 0x06054b50, true); p += 4;
  v.setUint16(p, 0, true); p += 2; v.setUint16(p, 0, true); p += 2;
  v.setUint16(p, items.length, true); p += 2; v.setUint16(p, items.length, true); p += 2;
  v.setUint32(p, len, true); p += 4; v.setUint32(p, start, true); p += 4;
  v.setUint16(p, 0, true);
  return out;
}

/** 시험용 — 이 파일이 만든 묶음을 다시 풀어 이름 · 글 · CRC 를 확인한다. */
export function readZip(bytes: Uint8Array): ZipFile[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder('utf-8', { ignoreBOM: true });     // CSV 맨 앞의 BOM(엑셀용)을 지우지 않는다
  const end = bytes.length - 22;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error('묶음의 끝 표시를 찾지 못했습니다');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out: ZipFile[] = [];
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('목록이 깨졌습니다');
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nlen = v.getUint16(p + 28, true), elen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
    const bodyAt = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    const body = bytes.subarray(bodyAt, bodyAt + size);
    if (crc32(body) !== crc) throw new Error(`「${name}」의 내용이 깨졌습니다`);
    out.push({ name, text: dec.decode(body) });
    p += 46 + nlen + elen + clen;
  }
  return out;
}
