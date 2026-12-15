// 이 브라우저의 저장 공간(localStorage)에 데이터가 들어가는지 어림한다. 실제로 저장되는지는 저장해 보아야 알 수 있으므로,
// 여기서는 크기만 계산하고, 저장은 화면 쪽(saveRoom.ts)에서 실제로 써 보고 실패하면 막는다.

/**
 * 최대 용량(글자 수). 크롬 · 엣지는 사이트마다 열쇠와 값의 글자를 합쳐 약 524만 자(10MB)까지 둔다.
 * 브라우저마다 다르므로 ‘어림’이다 — 사파리는 이보다 적다.
 */
export const QUOTA_CHARS = 5_242_880;
/** 이 비율을 넘으면 미리 알린다 */
export const WARN_RATIO = 0.8;

/** 데이터를 저장할 때 차지하는 글자 수(열쇠 + JSON) */
export const sizeOf = (key: string, value: unknown): number => key.length + JSON.stringify(value).length;

export type Room = {
  now: number;      // 지금 쓰는 글자 수(이 사이트의 모든 저장 값)
  after: number;    // 바꿔 저장한 뒤의 글자 수
  quota: number;
  pct: number;      // after ÷ quota (%)
  fits: boolean;    // 최대 용량 안에 드는가
  near: boolean;    // 한도에 가까운가
};

/** 지금 now 글자를 쓰고 있고, 그 가운데 oldLen 글자짜리 값을 newLen 글자로 바꿔 저장하면 */
export function roomFor(now: number, oldLen: number, newLen: number, quota = QUOTA_CHARS): Room {
  const after = Math.max(0, now - oldLen) + newLen;
  return { now, after, quota, pct: Math.round((after / quota) * 1000) / 10, fits: after <= quota, near: after > quota * WARN_RATIO };
}

/** 바이트를 ‘1.3MB’ · ‘240KB’로 */
export const fmtBytes = (bytes: number): string => (bytes >= 104858 ? `${Math.round((bytes / 1048576) * 10) / 10}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);
/** 저장된 글자 수를 용량으로(한 글자를 2바이트로 센다 — 브라우저가 저장하는 방식) */
export const fmtSize = (chars: number): string => fmtBytes(chars * 2);
