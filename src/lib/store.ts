import { useCallback, useEffect, useRef, useState } from 'react';
import { SITE } from '../site';

// 이 앱의 자료는 이 브라우저(localStorage)에만 둔다. 열쇠는 모두 사이트 접두사로 시작한다.
const key = (k: string) => SITE.prefix + k;

export function load<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key(k));
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

export function save<T>(k: string, v: T): void {
  try {
    localStorage.setItem(key(k), JSON.stringify(v));
  } catch {
    /* 저장 공간이 차면 화면 값은 유지된다 */
  }
}

export function clearAll(): void {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(SITE.prefix))
    .forEach((k) => localStorage.removeItem(k));
}

/** 값이 바뀔 때마다 저장되는 상태. 첫 값은 저장된 것이 있으면 그것, 없으면 init. */
export function useStore<T>(k: string, init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(() => load<T>(k, typeof init === 'function' ? (init as () => T)() : init));
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    save(k, v);
  }, [k, v]);
  const set = useCallback((n: T | ((p: T) => T)) => setV(n), []);
  return [v, set];
}

export const uid = () => Math.random().toString(36).slice(2, 10);
