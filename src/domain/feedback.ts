import { isErrorTag, tagOrder } from "../data/tags";
import { splitSentences } from "./sentences";
import type {
  ErrorTag,
  Feedback,
  SafetyConcernFeedback,
  SentenceFeedback,
} from "./types";

export const MAX_RAW_JSON_CHARS = 30_000;
export const LIMITS = {
  reason: 120,
  encouragement: 120,
  alternatives: 2,
  alternativeLength: 200,
  tagsPerSentence: 3,
  topTags: 3,
} as const;

export type FeedbackErrorCode =
  | "empty"
  | "too-many-sentences"
  | "missing-key"
  | "offline"
  | "auth"
  | "rate-limit"
  | "server"
  | "network"
  | "timeout"
  | "aborted"
  | "invalid-json"
  | "invalid-response"
  | "sentence-count-mismatch";

export class FeedbackError extends Error {
  readonly code: FeedbackErrorCode;

  constructor(code: FeedbackErrorCode, message?: string) {
    super(message ?? code);
    this.name = "FeedbackError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 코드 포인트 기준 길이 (한글·이모지도 1자) */
export function charLength(value: string): number {
  return Array.from(value).length;
}

export function computeTopTags(sentences: SentenceFeedback[], limit = LIMITS.topTags): ErrorTag[] {
  const counts = new Map<ErrorTag, number>();
  for (const sentence of sentences) {
    for (const tag of new Set(sentence.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || tagOrder(a[0]) - tagOrder(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag);
}

function normalizeTags(raw: unknown, allowEmpty: boolean): ErrorTag[] {
  if (!Array.isArray(raw)) throw new FeedbackError("invalid-response");
  const valid: ErrorTag[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().toLowerCase();
    if (isErrorTag(trimmed) && !valid.includes(trimmed)) valid.push(trimmed);
  }
  // 허용 목록 밖 태그만 있는 경우는 실패 처리 (빈 배열은 허용)
  if (!allowEmpty && raw.length > 0 && valid.length === 0) {
    throw new FeedbackError("invalid-response");
  }
  return valid.slice(0, LIMITS.tagsPerSentence);
}

/**
 * Gemini가 돌려준 JSON(파싱된 객체)을 검증해 Feedback으로 정규화한다.
 * 문장 수 불일치·필수 필드 누락·길이 초과·허용 밖 태그만 있는 경우 등은 FeedbackError를 던진다.
 */
export function parseFeedback(
  rawJson: unknown,
  originalSentences: string[],
  model: string,
  now: number = Date.now(),
): Feedback {
  if (!isRecord(rawJson)) throw new FeedbackError("invalid-response");

  let serialized: string;
  try {
    serialized = JSON.stringify(rawJson);
  } catch {
    throw new FeedbackError("invalid-response");
  }
  if (serialized.length > MAX_RAW_JSON_CHARS) {
    throw new FeedbackError("invalid-response");
  }

  if (rawJson.safety === "concern") {
    const safetyFeedback: SafetyConcernFeedback = {
      sentences: [],
      encouragement: "",
      topTags: [],
      model,
      promptVersion: 1,
      createdAt: now,
      safety: "concern",
    };
    return safetyFeedback;
  }

  if (!Array.isArray(rawJson.sentences)) throw new FeedbackError("invalid-response");
  if (rawJson.sentences.length !== originalSentences.length) {
    throw new FeedbackError("sentence-count-mismatch");
  }

  if (typeof rawJson.encouragement !== "string") throw new FeedbackError("invalid-response");
  const encouragement = rawJson.encouragement.trim();
  if (charLength(encouragement) > LIMITS.encouragement) {
    throw new FeedbackError("invalid-response");
  }

  const sentences: SentenceFeedback[] = rawJson.sentences.map((item, index) => {
    if (!isRecord(item)) throw new FeedbackError("invalid-response");
    const original = originalSentences[index] ?? "";

    if (typeof item.original !== "string") throw new FeedbackError("invalid-response");
    if (typeof item.corrected !== "string") throw new FeedbackError("invalid-response");
    if (typeof item.changed !== "boolean") throw new FeedbackError("invalid-response");
    if (typeof item.reason !== "string") throw new FeedbackError("invalid-response");

    const reason = item.reason.trim();
    if (charLength(reason) > LIMITS.reason) throw new FeedbackError("invalid-response");

    if (!Array.isArray(item.alternatives)) throw new FeedbackError("invalid-response");
    if (item.alternatives.length > LIMITS.alternatives) throw new FeedbackError("invalid-response");
    const alternatives: string[] = [];
    for (const alt of item.alternatives) {
      if (typeof alt !== "string") throw new FeedbackError("invalid-response");
      const trimmed = alt.trim();
      if (!trimmed) continue;
      if (charLength(trimmed) > LIMITS.alternativeLength) {
        throw new FeedbackError("invalid-response");
      }
      alternatives.push(trimmed);
    }

    const tags = normalizeTags(item.tags, false);

    let corrected = item.corrected.trim();
    if (!corrected) throw new FeedbackError("invalid-response");

    let changed = item.changed;
    if (!changed) {
      // changed=false인데 문장이 다르면 원문으로 되돌린다.
      corrected = original;
    } else if (corrected === original) {
      changed = false;
    }

    return {
      original,
      corrected,
      changed,
      reason,
      alternatives,
      tags,
    };
  });

  let topTags: ErrorTag[];
  if (rawJson.topTags === undefined) {
    topTags = computeTopTags(sentences, LIMITS.topTags);
  } else {
    if (!Array.isArray(rawJson.topTags)) throw new FeedbackError("invalid-response");
    const seen = new Set<ErrorTag>();
    const valid: ErrorTag[] = [];
    for (const item of rawJson.topTags) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim().toLowerCase();
      if (isErrorTag(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        valid.push(trimmed);
      }
    }
    if (rawJson.topTags.length > 0 && valid.length === 0) {
      throw new FeedbackError("invalid-response");
    }
    topTags = valid.slice(0, LIMITS.topTags);
  }

  return {
    sentences,
    encouragement,
    topTags,
    model,
    promptVersion: 1,
    createdAt: now,
  };
}

export function isSafetyConcern(feedback: Feedback | null | undefined): feedback is SafetyConcernFeedback {
  return Boolean(feedback && feedback.safety === "concern");
}

/** 저장된 첨삭이 지금 본문과 같은 문장들로 만들어졌는지 비교 */
export function feedbackMatchesBody(feedback: Feedback | null | undefined, body: string): boolean {
  if (!feedback) return true;
  if (isSafetyConcern(feedback)) return false;
  const sentences = splitSentences(body);
  if (sentences.length !== feedback.sentences.length) return false;
  return sentences.every((sentence, index) => feedback.sentences[index]?.original === sentence);
}

/** 본문을 고친 뒤 첨삭이 오래되었는지 판정 */
export function computeFeedbackStale(
  feedback: Feedback | null | undefined,
  body: string,
): boolean {
  if (!feedback) return false;
  return !feedbackMatchesBody(feedback, body);
}

/** 다시 쓰기 textarea에 불러올 고친 문장들 */
export function correctedSentences(feedback: Feedback | null | undefined): string[] {
  if (!feedback || isSafetyConcern(feedback)) return [];
  return feedback.sentences.map((s) => s.corrected);
}

export function joinCorrectedSentences(feedback: Feedback | null | undefined): string {
  return correctedSentences(feedback).join(" ");
}

/** 메모용 복사 텍스트 (제출·붙여넣기용 완성문이 아님을 문구로 알린다) */
export function feedbackToMemoText(feedback: Feedback): string {
  if (isSafetyConcern(feedback)) return "";
  const lines: string[] = ["[AI 첨삭 메모 · 참고용]", ""];
  feedback.sentences.forEach((s, i) => {
    lines.push(`문장 ${i + 1}`);
    lines.push(`원문: ${s.original}`);
    lines.push(`제안: ${s.corrected}`);
    if (s.reason) lines.push(`이유: ${s.reason}`);
    if (s.alternatives.length > 0) lines.push(`대안: ${s.alternatives.join(" / ")}`);
    if (s.tags.length > 0) lines.push(`태그: ${s.tags.join(", ")}`);
    lines.push("");
  });
  if (feedback.encouragement) lines.push(`한마디: ${feedback.encouragement}`);
  lines.push("※ 이 메모는 참고용이에요. 최종 문장은 내가 직접 다시 써요.");
  return lines.join("\n");
}
