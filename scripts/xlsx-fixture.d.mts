export type Cell = string | number | null | { date: string } | { inline: string };
export const HEADERS: string[];
export function toSerial(ymd: string, date1904?: boolean): number;
export function zip(files: { name: string; data: Buffer; store?: boolean }[]): Buffer;
export function buildXlsx(sheets: { name: string; rows: (Cell[] | null)[] }[], opts?: { date1904?: boolean }): Buffer;
export function ledgerRows(n: number): Cell[][];
export function ledgerWorkbook(n?: number): Buffer;
