export const MAX_SENTENCES = 30;

const ABBREVIATIONS = new Set([
  "mr",
  "mrs",
  "ms",
  "dr",
  "prof",
  "sr",
  "jr",
  "st",
  "vs",
  "etc",
  "e.g",
  "i.e",
  "a.m",
  "p.m",
  "u.s",
  "u.k",
  "no",
  "fig",
  "tel",
  "ex",
]);

function isAbbreviationDot(text: string, dotIndex: number): boolean {
  let start = dotIndex - 1;
  while (start >= 0 && /[A-Za-z.]/.test(text[start]!)) start--;
  const token = text.slice(start + 1, dotIndex);
  if (!token) return false;
  if (ABBREVIATIONS.has(token.toLowerCase())) return true;

  // 이니셜: "J. K. Rowling"처럼 한 글자 대문자 뒤에 공백과 대문자가 오면 자르지 않는다.
  if (/^[A-Z]$/.test(token)) {
    const rest = text.slice(dotIndex + 1);
    return /^\s+[A-Z]/.test(rest);
  }
  return false;
}

function isTerminator(ch: string): boolean {
  return ch === "." || ch === "!" || ch === "?";
}

function isClosingMark(ch: string): boolean {
  return ch === '"' || ch === "'" || ch === "”" || ch === "’" || ch === ")" || ch === "]";
}

/**
 * 일기 본문을 문장 단위로 나눈다.
 * - `.` `!` `?` 뒤에 공백/줄바꿈이 오거나 글자가 끝나면 자른다.
 * - 줄바꿈은 항상 문장 경계.
 * - 소수점(3.14), 약어(Mr., Dr., e.g., U.S.), 이니셜(J. K.)은 자르지 않는다.
 * - 빈 문장은 제거하고 앞뒤 공백만 정리해 보존한다.
 * - 한국어 문장도 하나의 문장으로 유지한다.
 */
export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  if (typeof text !== "string" || text.length === 0) return sentences;

  const push = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed.length > 0) sentences.push(trimmed);
  };

  let start = 0;
  let i = 0;
  const n = text.length;

  while (i < n) {
    const ch = text[i]!;

    if (ch === "\n" || ch === "\r") {
      push(text.slice(start, i));
      if (ch === "\r" && text[i + 1] === "\n") i++;
      i++;
      start = i;
      continue;
    }

    if (isTerminator(ch)) {
      let j = i + 1;
      while (j < n && isTerminator(text[j]!)) j++;

      let k = j;
      while (k < n && isClosingMark(text[k]!)) k++;

      const next = k < n ? text[k]! : "";
      const atBoundary = k >= n || /\s/.test(next);

      if (atBoundary) {
        const singleDot = ch === "." && j === i + 1;
        if (!(singleDot && isAbbreviationDot(text, i))) {
          push(text.slice(start, k));
          start = k;
          i = k;
          continue;
        }
      }
      i = j;
      continue;
    }

    i++;
  }

  push(text.slice(start));
  return sentences;
}

export function countSentences(text: string): number {
  return splitSentences(text).length;
}

export function isOverSentenceLimit(text: string): boolean {
  return countSentences(text) > MAX_SENTENCES;
}
