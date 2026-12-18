// 한글 초성 검색 — ‘ㅎㅂ’ 로 ‘한빛정밀’ 을 찾는다. 초성만 적은 검색어는 초성끼리, 그 밖에는 글자 그대로(대소문자 · 빈칸 무시) 견준다.
const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
/** 글의 초성(한글이 아닌 글자는 그대로) */
export const chosung = (s: string) => [...s].map((ch) => { const c = ch.charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch; }).join('');
const isCho = (s: string) => /^[ㄱ-ㅎ]+$/.test(s);
const flat = (s: string) => s.toLowerCase().replace(/\s+/g, '');
/** 여러 글 가운데 하나라도 검색어를 품으면 참. 빈 검색어는 늘 참 */
export function matchText(q: string, texts: string[]): boolean {
  const w = flat(q);
  if (!w) return true;
  if (isCho(w)) return texts.some((t) => chosung(flat(t)).includes(w));
  return texts.some((t) => flat(t).includes(w));
}
