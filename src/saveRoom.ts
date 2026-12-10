// 저장 공간을 실제로 세어 보고, 실제로 써 본다(브라우저에서만 쓴다).
import { SITE } from './site';

/** 이 사이트가 지금 쓰는 글자 수(열쇠 + 값). 한도는 사이트 단위라 이 앱의 것만이 아니라 모두 센다. */
export function usedChars(): number {
  let n = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k != null) n += k.length + (localStorage.getItem(k)?.length ?? 0); }
  } catch { /* 저장 공간을 읽을 수 없는 환경 */ }
  return n;
}

/** 지금 저장돼 있는 값의 글자 수(열쇠 포함, 없으면 0) */
export function storedChars(key: string): number {
  try { const v = localStorage.getItem(SITE.prefix + key); return v == null ? 0 : SITE.prefix.length + key.length + v.length; } catch { return 0; }
}

/** 실제로 저장해 본다. 공간이 모자라면 거짓을 돌려주고, 그때 옛 값은 그대로 남는다. */
export function trySave(key: string, json: string): boolean {
  try { localStorage.setItem(SITE.prefix + key, json); return true; } catch { return false; }
}
