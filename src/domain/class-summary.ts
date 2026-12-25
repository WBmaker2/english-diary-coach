import { isErrorTag, tagOrder } from "../data/tags";
import { splitSentences } from "./sentences";
import { countTagsForEntries, type TagCount } from "./stats";
import type { Entry, ErrorTag } from "./types";

export const CLASS_SUMMARY_FORMAT = "english-diary-coach-class-summary" as const;
export const CLASS_SUMMARY_VERSION = 1 as const;

/**
 * 학생 1명의 익명 집계 요약.
 * 일기 제목·본문·id·날짜 목록은 넣지 않고 숫자와 태그 횟수만 담는다.
 */
export type ClassSummary = {
  format: typeof CLASS_SUMMARY_FORMAT;
  version: typeof CLASS_SUMMARY_VERSION;
  generatedAt: string;
  entriesCount: number;
  daysWritten: number;
  sentenceCount: number;
  rewrites: number;
  tagCounts: TagCount[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function buildClassSummary(entries: readonly Entry[], now: Date = new Date()): ClassSummary {
  const targets = entries.filter((entry) => entry.status !== "draft");
  const sentenceCount = targets.reduce(
    (sum, entry) => sum + splitSentences(entry.body).length,
    0,
  );
  const rewrites = targets.filter(
    (entry) => entry.status === "rewritten" && Boolean(entry.finalText?.trim()),
  ).length;

  return {
    format: CLASS_SUMMARY_FORMAT,
    version: CLASS_SUMMARY_VERSION,
    generatedAt: now.toISOString(),
    entriesCount: targets.length,
    daysWritten: new Set(targets.map((entry) => entry.date)).size,
    sentenceCount,
    rewrites,
    tagCounts: countTagsForEntries(targets),
  };
}

/** 가져온 익명 요약 검증. 형식이 다르면 null */
export function validateClassSummary(raw: unknown): ClassSummary | null {
  if (!isRecord(raw)) return null;
  if (raw.format !== CLASS_SUMMARY_FORMAT || raw.version !== CLASS_SUMMARY_VERSION) return null;
  if (
    !isCount(raw.entriesCount) ||
    !isCount(raw.daysWritten) ||
    !isCount(raw.sentenceCount) ||
    !isCount(raw.rewrites)
  ) {
    return null;
  }
  if (!Array.isArray(raw.tagCounts)) return null;
  const counts = new Map<ErrorTag, number>();
  for (const item of raw.tagCounts) {
    if (!isRecord(item) || !isErrorTag(item.tag) || !isCount(item.count)) return null;
    counts.set(item.tag, (counts.get(item.tag) ?? 0) + item.count);
  }
  const tagCounts: TagCount[] = [...counts.entries()]
    .filter(([, count]) => count > 0)
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || tagOrder(a.tag) - tagOrder(b.tag));

  return {
    format: CLASS_SUMMARY_FORMAT,
    version: CLASS_SUMMARY_VERSION,
    generatedAt: typeof raw.generatedAt === "string" ? raw.generatedAt.slice(0, 40) : "",
    entriesCount: raw.entriesCount,
    daysWritten: raw.daysWritten,
    sentenceCount: raw.sentenceCount,
    rewrites: raw.rewrites,
    tagCounts,
  };
}

export type MergedClassSummary = {
  summaries: number;
  entriesCount: number;
  daysWritten: number;
  sentenceCount: number;
  rewrites: number;
  tagCounts: TagCount[];
};

/** 여러 학생의 익명 요약을 로컬에서 합친다 */
export function mergeClassSummaries(summaries: readonly ClassSummary[]): MergedClassSummary {
  const counts = new Map<ErrorTag, number>();
  let entriesCount = 0;
  let daysWritten = 0;
  let sentenceCount = 0;
  let rewrites = 0;
  for (const summary of summaries) {
    entriesCount += summary.entriesCount;
    daysWritten += summary.daysWritten;
    sentenceCount += summary.sentenceCount;
    rewrites += summary.rewrites;
    for (const item of summary.tagCounts) {
      counts.set(item.tag, (counts.get(item.tag) ?? 0) + item.count);
    }
  }
  const tagCounts: TagCount[] = [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || tagOrder(a.tag) - tagOrder(b.tag));

  return {
    summaries: summaries.length,
    entriesCount,
    daysWritten,
    sentenceCount,
    rewrites,
    tagCounts,
  };
}
