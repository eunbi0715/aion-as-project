// Harness 의 「검증」 — AI 가 돌려준 글을 규칙으로 확인하고, 떨어진 규칙만 모아 다시 시키는 지시문을 만든다.
export type Check = {
  id: string;
  label: string;                       // 화면에 보이는 규칙
  test: (text: string) => boolean;     // 통과하면 true
  fix: string;                         // 떨어졌을 때 다시 시킬 말
};

export type CheckResult = { id: string; label: string; pass: boolean; fix: string };

export function runChecks(text: string, checks: Check[]): CheckResult[] {
  return checks.map((c) => {
    let pass = false;
    try { pass = c.test(text); } catch { pass = false; }
    return { id: c.id, label: c.label, pass, fix: c.fix };
  });
}

/**
 * 다시 시키는 지시문. 수강생이 복사해 쓰는 글이라 상황 · 고칠 것 · 형식 · 조건을 갖춘다
 * (SCORE 60 이상 — 떨어진 기준이 1개뿐인 짧은 경우에도. 2026-12-09 옛 글은 31~51점이었다).
 */
export function retryPrompt(results: CheckResult[], n: number, max: number): string {
  const failed = results.filter((r) => !r.pass);
  if (!failed.length) return '';
  return [
    `[상황] 너는 방금 이 일을 맡아 결과를 낸 담당자야. 그 결과를 검증 기준 ${results.length}가지로 확인했더니 ${failed.length}가지를 지키지 못했어. (다시 쓰기 ${n}/${max}회)`,
    '',
    `[고칠 것] 아래 ${failed.length}가지만 고쳐줘. 이미 통과한 부분은 바꾸지 말고 그대로 둬.`,
    ...failed.map((r, i) => `${i + 1}. ${r.label} → ${r.fix}`),
    '',
    '[형식] 처음 지시한 형식 그대로 결과 전체를 다시 써줘. 맨 끝에 「바꾼 내용」 제목을 달고, 고친 곳을 한 줄에 하나씩 적어줘.',
    '',
    '[조건] 확인할 수 없는 내용은 지어내지 말고, 처음 지시문에서 정한 표시(정한 것이 없으면 「확인 필요」)로 적어줘. 받은 자료에 없는 수치 · 이름 · 주소는 새로 넣지 마. 이번에도 지키지 못한 기준이 있으면 숨기지 말고 맨 끝에 까닭을 1문장으로 적어줘.',
  ].join('\n');
}

// 자주 쓰는 규칙 조각
export const has = (...words: string[]) => (t: string) => words.every((w) => t.includes(w));
export const hasAny = (...words: string[]) => (t: string) => words.some((w) => t.includes(w));
export const hasUrl = (min = 1) => (t: string) => (t.match(/https?:\/\/[^\s)\]]+/g) ?? []).length >= min;
export const hasDate = (t: string) => /\d{4}[-.\/년]\s?\d{1,2}[-.\/월]\s?\d{1,2}/.test(t);
export const hasTable = (t: string) => /\|.+\|/.test(t) && /\|\s*:?-{2,}/.test(t);
export const minLen = (n: number) => (t: string) => t.trim().length >= n;

/** 글 속의 수를 모은다(쉼표 제거). 근거 표에 없는 수를 찾을 때 쓴다. */
export function numbersIn(text: string): number[] {
  return (text.match(/-?\d[\d,]*(\.\d+)?/g) ?? []).map((s) => Number(s.replace(/,/g, ''))).filter((n) => Number.isFinite(n));
}
