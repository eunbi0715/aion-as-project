import { useCallback, useEffect, useRef, useState } from 'react';
import { load, save } from './lib/store';
import { download, today } from './lib/io';
import type { Data, Ticket } from './domain/as';
import { fixDraft, looksLikeData, migrate } from './domain/migrate';
import { sampleData } from './data/sample';
import { trySave } from './saveRoom';
import { SITE } from './site';

/**
 * 앱이 뜰 때 한 번: 이 브라우저에 이전 버전 데이터가 있으면 지금 판으로 옮겨 다시 저장한다.
 * 옮기기 전 데이터는 `data_v1` · `data_v2` · `data_v3` 처럼 그 판 번호로 따로 남기고, 무엇을 옮겼는지는 `notes` 에 적어 ‘현황’에서 보여 준다.
 */
function upgradeStored(): void {
  try {
    const raw = load<unknown>('data', null);
    if (!raw || !looksLikeData(raw)) return;
    const m = migrate(raw, today());
    if (!m.changed) return;
    const from = (raw as { v?: number }).v ?? 1;
    const backup = `data_v${from}`;
    if (load<unknown>(backup, null) == null) save(backup, raw);
    // 5판: 바꾸기 전 데이터를 파일로도 받아 둔다(브라우저 저장만 믿지 않는다). 막히면 대시보드 안내 · 설정 > 데이터 관리에서 다시 받는다.
    try { download(`AS관리_데이터_변환전_v${from}_${today()}.json`, JSON.stringify(raw, null, 2), 'application/json'); } catch { /* 받지 못해도 변환 전 데이터는 data_vN 에 남아 있다 */ }
    m.notes.unshift(`바뀌기 전 데이터(${from >= 5 ? `${from}판` : `${from}차 버전`})를 ‘AS관리_데이터_변환전_v${from}_${today()}.json’ 파일로 내려받았습니다. 받지 못했다면 ‘설정 > 데이터 관리’에서 다시 받을 수 있습니다.`);
    save('data', m.data);
    save('notes', [...load<string[]>('notes', []), ...m.notes]);
    const draft = load<unknown>('draft', null);
    if (draft) save('draft', fixDraft(draft, m.data.settings, today()));
  } catch {
    /* 옮기지 못하면 손대지 않는다 — 옛 데이터는 그대로 남는다 */
  }
}
upgradeStored();

// ── 저장 ─────────────────────────────────────────────────────────
// 데이터 전체를 한 덩어리로 저장한다. 요청이 천 건을 넘으면 한 번 저장하는 데 수십 ms 가 들어, 글자를 칠 때마다 저장하면 입력이 굼떠진다.
// 그래서 요청이 많을 때만 마지막으로 바꾼 뒤 잠깐 기다렸다가 저장한다. 창을 닫거나 가릴 때는 기다리지 않고 바로 저장한다.
/** 이 건수까지는 바꿀 때마다 바로 저장한다 */
export const SAVE_NOW_MAX = 300;
/** 그보다 많을 때 마지막으로 바꾼 뒤 저장까지 기다리는 시간(ms) */
export const SAVE_WAIT = 400;

let memory: Data | null = null;        // 이 창에서 가장 마지막 데이터(탭을 옮길 때 저장된 글을 다시 읽지 않는다)
let dirty = false;                     // 아직 저장하지 않은 바뀐 내용이 있다
let failed = false;                    // 마지막 저장이 실패했다
let timer: ReturnType<typeof setTimeout> | null = null;
const watchers = new Set<(failed: boolean) => void>();
const fixWatchers = new Set<(asOf: string) => void>();   // 기준일 고정 배지(셸)가 듣는다 — 읽기만 한다

function flush(): void {
  if (timer != null) { clearTimeout(timer); timer = null; }
  if (!dirty || !memory) return;
  dirty = false;
  failed = !trySave('data', JSON.stringify(memory));
  watchers.forEach((f) => f(failed));
}
function queue(d: Data): void {
  memory = d;
  fixWatchers.forEach((f) => f(d.settings.asOf));
  dirty = true;
  if (d.tickets.length <= SAVE_NOW_MAX) { flush(); return; }
  if (timer != null) clearTimeout(timer);
  timer = setTimeout(flush, SAVE_WAIT);
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  // 다른 창에서 데이터를 바꿨으면 다음에 탭을 열 때 저장된 것을 다시 읽는다(이 창에 저장할 것이 남아 있지 않을 때만)
  window.addEventListener('storage', (e) => { if (!dirty && (e.key == null || e.key === SITE.prefix + 'data')) memory = null; });
}

/**
 * 데이터는 바뀔 때마다 이 브라우저에 저장한다(요청이 많으면 잠깐 모아서). 저장 공간이 차서 저장하지 못하면 saveFailed 가 참이 된다
 * — 조용히 넘어가지 않고 화면에서 알린다(parts.tsx 의 SaveAlert).
 */
export function useData() {
  const [data, setV] = useState<Data>(() => (memory ??= load<Data | null>('data', null) ?? sampleData(today())));
  const [saveFailed, setFailed] = useState(failed);
  const first = useRef(true);
  useEffect(() => { watchers.add(setFailed); return () => { watchers.delete(setFailed); }; }, []);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    queue(data);
  }, [data]);
  const setData = useCallback((n: Data | ((p: Data) => Data)) => setV(n), []);
  const asOf = data.settings.asOf || today();
  const upTicket = (t: Ticket) => setData((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === t.id ? t : x)) }));
  return { data, setData, asOf, upTicket, saveFailed };
}

/** 설정의 ‘기준일 고정’ 값(비어 있으면 고정 안 함). 셸의 전역 배지용 — 데이터를 바꾸지 않는다. */
export function useFixedDate(): string {
  const [v, setV] = useState<string>(() => (memory ??= load<Data | null>('data', null) ?? sampleData(today())).settings.asOf);
  useEffect(() => { fixWatchers.add(setV); return () => { fixWatchers.delete(setV); }; }, []);
  return v;
}
