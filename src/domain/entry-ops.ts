import { computeFeedbackStale, isSafetyConcern } from "./feedback";
import { sanitizeSelfCheck } from "./self-check";
import type { Entry, Feedback, RewriteSource } from "./types";

export type NewEntryInput = {
  id?: string;
  date: string;
  title: string;
  body: string;
  question: string;
  selfCheck: string[];
  now?: number;
};

export type EntryEditInput = {
  date: string;
  title: string;
  body: string;
  question: string;
  selfCheck: string[];
};

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `entry-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeBody(body: string): string {
  return body.replace(/\r\n/g, "\n").trim();
}

/** 새 일기 항목 (본문 저장 상태) */
export function createEntry(input: NewEntryInput): Entry {
  const now = input.now ?? Date.now();
  return {
    id: input.id ?? newId(),
    date: input.date,
    title: input.title.trim().slice(0, 40),
    body: normalizeBody(input.body),
    question: input.question.trim().slice(0, 120),
    selfCheck: sanitizeSelfCheck(input.selfCheck),
    finalText: null,
    rewriteSource: null,
    feedback: null,
    feedbackStale: false,
    status: "saved",
    createdAt: now,
    updatedAt: now,
    rewriteCompletedAt: null,
  };
}

/**
 * 기존 일기 본문 수정.
 * - 본문이 첨삭 당시 문장들과 달라지면 `feedbackStale=true`
 * - 다시 쓴 문장(finalText)이 있으면 상태는 rewritten 유지
 */
export function applyEntryEdit(existing: Entry, input: EntryEditInput, now: number = Date.now()): Entry {
  const body = normalizeBody(input.body);
  const feedback = existing.feedback;
  const feedbackStale = computeFeedbackStale(feedback, body);
  let status: Entry["status"];
  if (existing.finalText) status = "rewritten";
  else if (existing.status === "feedbackOnly" && feedback && !feedbackStale) status = "feedbackOnly";
  else status = "saved";

  return {
    ...existing,
    date: input.date,
    title: input.title.trim().slice(0, 40),
    body,
    question: input.question.trim().slice(0, 120),
    selfCheck: sanitizeSelfCheck(input.selfCheck),
    feedbackStale,
    status,
    updatedAt: now,
  };
}

/**
 * AI 첨삭 결과 저장.
 * - safety 응답은 저장하지 않고 기존 첨삭만 비운다.
 * - 정상 첨삭은 `feedbackStale=false`로 두고, 다시 쓴 문장이 있으면 rewritten 유지.
 */
export function applyFeedback(entry: Entry, feedback: Feedback, now: number = Date.now()): Entry {
  if (isSafetyConcern(feedback)) {
    return {
      ...entry,
      feedback: null,
      feedbackStale: false,
      status: entry.finalText ? "rewritten" : "saved",
      updatedAt: now,
    };
  }
  return {
    ...entry,
    feedback: { ...feedback, safety: undefined },
    feedbackStale: computeFeedbackStale(feedback, entry.body),
    status: entry.finalText ? "rewritten" : "saved",
    updatedAt: now,
  };
}

/** 다시 쓰기 완료 저장 */
export function applyRewrite(
  entry: Entry,
  finalText: string,
  source: RewriteSource,
  now: number = Date.now(),
): Entry {
  const trimmed = finalText.trim();
  return {
    ...entry,
    finalText: trimmed,
    rewriteSource: source,
    status: "rewritten",
    rewriteCompletedAt: now,
    updatedAt: now,
  };
}

/** 다시 쓰기 내용을 비우고 saved 상태로 되돌린다 (첨삭은 유지) */
export function clearRewrite(entry: Entry, now: number = Date.now()): Entry {
  return {
    ...entry,
    finalText: null,
    rewriteSource: null,
    rewriteCompletedAt: null,
    status: entry.feedback ? "saved" : "saved",
    updatedAt: now,
  };
}
