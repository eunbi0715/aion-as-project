// 오래된 끝난 건을 연도별 대장 파일로 내보내 보관한 뒤 덜어 낸다(4차 — 요청자: 시스템에는 올해와 지난해 데이터만 둔다).
// 덜어 내기는 되돌릴 수 없다. 그래서 ① 그 해의 대장 파일을 내보낸 기록이 있고 ② 내보낸 뒤 그 건들이 바뀌지 않았고
// ③ 사람이 파일을 열어 건수를 확인했다고 표시했을 때만 지운다. 끝나지 않은 건은 어느 경우에도 지우지 않는다.
import { isYmd, type Archive, type Data, type Ticket } from './as';
import { LEDGER_EXTRA, headersOf, ledgerRow } from './ledger';
import { makeXlsx } from './xlsxWrite';

/** 시스템에 남겨 두는 해 — 기준일의 해와 그 앞 해 */
export const KEEP_YEARS = 2;
export const yearOf = (t: Pick<Ticket, 'date'>): string => (isYmd(t.date) ? t.date.slice(0, 4) : '');
/** 덜어 낼 수 있는 가장 늦은 해(이 해까지) — 기준일이 2026년이면 2024 */
export const lastOldYear = (asOf: string): number => Number(asOf.slice(0, 4)) - KEEP_YEARS;
/** 끝난 건인가 — 상태가 처리완료이고 처리완료일이 적혀 있다 */
export const isClosed = (t: Pick<Ticket, 'status' | 'doneDate'>): boolean => t.status === 'done' && isYmd(t.doneDate);

export type OldYear = {
  year: string;
  closed: number;              // 덜어 낼 수 있는 끝난 건
  open: number;                // 끝나지 않아 남는 건
  archive: Archive | null;     // 대장 파일을 내보낸 기록
  fresh: boolean;              // 그 기록이 지금 데이터와 같다(내보낸 뒤 바뀌지 않았다)
};

/** 그 해에 접수한 끝난 건(접수일 · 접수번호 순) */
export const closedOf = (data: Data, year: string): Ticket[] =>
  data.tickets.filter((t) => yearOf(t) === year && isClosed(t)).sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));

/** 보관 파일에 들어가는 줄 — AS대장 26개 항목 + 추가 항목(접수번호 포함) */
export const archiveHead = (data: Data): string[] => [...headersOf(data.settings), ...LEDGER_EXTRA];
export const archiveRows = (data: Data, year: string, asOf: string): string[][] => closedOf(data, year).map((t) => ledgerRow(t, data.settings, asOf, true));

/** 보관 파일 이름 — 형식만 다르고 이름은 같다 */
export const archiveName = (year: string, fmt: 'csv' | 'xlsx') => `AS대장_보관_${year}.${fmt}`;
/** 보관 대장 파일(.xlsx, 5차) — CSV 와 같은 줄(제목 행 + 끝난 건)을 시트 하나에. 시트 이름은 ‘AS대장 2024’ */
export const archiveXlsx = (data: Data, year: string, asOf: string, at?: Date): Uint8Array =>
  makeXlsx(`AS대장 ${year}`, [archiveHead(data), ...archiveRows(data, year, asOf)], at);

/** 글의 지문(같은 글이면 늘 같은 값) */
function hash(s: string): string {
  let a = 5381, b = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 33) ^ c; }
  return ((a >>> 0) * 4096 + (b >>> 0)).toString(36);
}
/** 그 해 끝난 건들의 지문 — 건이 늘거나 줄거나 한 칸이라도 바뀌면 달라진다(기준일과 상관없게 줄 전체가 아니라 건 자체로 낸다) */
export const sigOf = (data: Data, year: string): string => hash(JSON.stringify(closedOf(data, year)));

/** 덜어 낼 수 있는 옛 해의 목록(오래된 해부터) */
export function oldYears(data: Data, asOf: string): OldYear[] {
  const last = lastOldYear(asOf);
  const years = [...new Set(data.tickets.map(yearOf).filter((y) => y && Number(y) <= last))].sort();
  return years.map((year) => {
    const closed = closedOf(data, year).length;
    const archive = data.settings.archives.find((a) => a.year === year) ?? null;
    return { year, closed, open: data.tickets.filter((t) => yearOf(t) === year && !isClosed(t)).length, archive, fresh: !!archive && archive.n === closed && archive.sig === sigOf(data, year) };
  });
}

/** 그 해의 대장 파일을 내보냈다고 적는다(파일 만들기는 화면이 한다). 같은 해의 옛 기록은 바꿔 적는다. */
export function markArchived(data: Data, year: string, on: string, fmt: 'csv' | 'xlsx' = 'csv'): Data {
  const rec: Archive = { year, at: on, n: closedOf(data, year).length, sig: sigOf(data, year), fmt };
  return { ...data, settings: { ...data.settings, archives: [...data.settings.archives.filter((a) => a.year !== year), rec] } };
}

export type PruneResult = { ok: true; data: Data; removed: number } | { ok: false; why: string };

/**
 * 그 해의 끝난 건을 덜어 낸다. checked = 사람이 보관 파일을 열어 건수를 확인했다고 표시했는가. on = 덜어 낸 날(기록에 적는 날짜).
 * 지우는 것은 그 해에 접수한 끝난 건뿐이고, 끝나지 않은 건 · 다른 해의 건 · 기준 정보 · 설정은 그대로 둔다.
 */
export function prune(data: Data, year: string, asOf: string, checked: boolean, on = asOf): PruneResult {
  if (!/^\d{4}$/.test(year) || Number(year) > lastOldYear(asOf)) return { ok: false, why: `${year}년은 덜어 낼 수 없습니다. 올해와 지난해 데이터는 시스템에 둡니다.` };
  const closed = closedOf(data, year);
  if (!closed.length) return { ok: false, why: `${year}년에 접수한 끝난 건이 없습니다.` };
  const rec = data.settings.archives.find((a) => a.year === year);
  if (!rec) return { ok: false, why: `${year}년 대장 파일을 먼저 내보내 주세요. 내보낸 기록이 없으면 덜어 내지 않습니다.` };
  if (rec.n !== closed.length || rec.sig !== sigOf(data, year)) return { ok: false, why: `${year}년 대장 파일을 내보낸 뒤 데이터가 바뀌었습니다(내보낸 건 ${rec.n}건, 지금 ${closed.length}건). 대장 파일을 다시 내보내 주세요.` };
  if (!checked) return { ok: false, why: '내보낸 대장 파일을 열어 건수를 확인했다고 표시해 주세요.' };
  const gone = new Set(closed.map((t) => t.id));
  return {
    ok: true, removed: closed.length,
    data: { ...data, tickets: data.tickets.filter((t) => !gone.has(t.id)), settings: { ...data.settings, pruned: [...data.settings.pruned, { year, at: on, n: closed.length }] } },
  };
}
