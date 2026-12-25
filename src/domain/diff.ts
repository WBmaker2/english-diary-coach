export type DiffOp = "eq" | "del" | "ins";

export type DiffPart = {
  op: DiffOp;
  text: string;
};

const TOKEN_RE = /\s+|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|[^\s]/gu;

export function tokenizeWords(text: string): string[] {
  if (!text) return [];
  return text.match(TOKEN_RE) ?? [];
}

/**
 * 단어 토큰 기준 LCS diff.
 * 공백 토큰도 함께 비교해 문장 사이 띄어쓰기를 보존한다.
 */
export function diffWords(before: string, after: string): DiffPart[] {
  const a = tokenizeWords(before);
  const b = tokenizeWords(after);

  if (a.length === 0 && b.length === 0) return [];
  if (a.length === 0) return [{ op: "ins", text: after }];
  if (b.length === 0) return [{ op: "del", text: before }];

  const n = a.length;
  const m = b.length;
  // dp[i][j] = a[i:], b[j:]의 LCS 길이
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const parts: DiffPart[] = [];
  const push = (op: DiffOp, text: string) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && last.op === op) {
      last.text += text;
    } else {
      parts.push({ op, text });
    }
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push("eq", a[i]!);
      i++;
      j++;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      push("del", a[i]!);
      i++;
    } else {
      push("ins", b[j]!);
      j++;
    }
  }
  while (i < n) {
    push("del", a[i]!);
    i++;
  }
  while (j < m) {
    push("ins", b[j]!);
    j++;
  }
  return parts;
}

/**
 * 문장에서 "몇 곳"을 고쳤는지 센다.
 * 공백만 다른 부분은 변경 지점을 나누지 않는다. (예: "친구랑 점심을 먹었다." → "I had lunch with my friend." = 1곳)
 */
export function countChangeGroups(parts: DiffPart[]): number {
  let groups = 0;
  let inChange = false;
  for (const part of parts) {
    const isWhitespaceOnly = part.text.trim().length === 0;
    if (part.op === "eq") {
      if (!isWhitespaceOnly) inChange = false;
    } else if (!isWhitespaceOnly) {
      if (!inChange) {
        groups++;
        inChange = true;
      }
    }
  }
  return groups;
}

export function buildOriginalParts(parts: DiffPart[]): DiffPart[] {
  return parts
    .filter((p) => p.op !== "ins")
    .map((p) => ({ op: p.op === "del" ? "del" : "eq", text: p.text }));
}

export function buildCorrectedParts(parts: DiffPart[]): DiffPart[] {
  return parts
    .filter((p) => p.op !== "del")
    .map((p) => ({ op: p.op === "ins" ? "ins" : "eq", text: p.text }));
}
