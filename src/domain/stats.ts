import { tagMeta, tagOrder } from "../data/tags";
import { addDaysISO, fromISODate, startOfWeekMonday, toISODate, todayISO, weekRange } from "./dates";
import { isSafetyConcern } from "./feedback";
import { splitSentences } from "./sentences";
import type { Entry, ErrorTag, WeeklyReport } from "./types";

export type TagCount = { tag: ErrorTag; count: number };

const REPORT_EXAMPLE_MAX_CHARS = 400;

function clipText(text: string, max = REPORT_EXAMPLE_MAX_CHARS): string {
  const chars = Array.from(text.trim());
  if (chars.length <= max) return chars.join("");
  return `${chars.slice(0, max - 1).join("")}…`;
}

/** 최근 `days`일(오늘 포함)의 시작 날짜 ISO */
export function windowStartISO(days: number, now: number | Date = Date.now()): string {
  const today = todayISO(now instanceof Date ? now : new Date(now));
  return addDaysISO(today, -(Math.max(1, days) - 1));
}

/**
 * AI 첨삭 태그 빈도(문장당 같은 태그 1회).
 * - `feedbackStale`인 첨삭과 safety 응답은 제외
 * - 로컬 규칙은 태그 통계에 포함하지 않는다
 */
export function countTagsForEntries(entries: readonly Entry[]): TagCount[] {
  const counts = new Map<ErrorTag, number>();
  for (const entry of entries) {
    const feedback = entry.feedback;
    if (!feedback || entry.feedbackStale || isSafetyConcern(feedback)) continue;
    for (const sentence of feedback.sentences) {
      for (const tag of new Set(sentence.tags)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || tagOrder(a.tag) - tagOrder(b.tag));
}

/** 최근 N일(오늘 포함, 로컬 날짜 기준) 오류 태그 빈도 전체 */
export function tagCounts(
  entries: readonly Entry[],
  days: number,
  now: number | Date = Date.now(),
): TagCount[] {
  const today = todayISO(now instanceof Date ? now : new Date(now));
  const startISO = windowStartISO(days, now);
  const inWindow = entries.filter((entry) => entry.date >= startISO && entry.date <= today);
  return countTagsForEntries(inWindow);
}

/** 최근 N일 오류 태그 상위 3개 */
export function topTags(
  entries: readonly Entry[],
  days: number,
  now: number | Date = Date.now(),
): TagCount[] {
  return tagCounts(entries, days, now).slice(0, 3);
}

export function entryInWeek(entry: Entry, startISO: string, endISO: string): boolean {
  return entry.date >= startISO && entry.date <= endISO;
}

/** 주간 리포트 대상: 그 주에 `saved` 또는 `rewritten` 상태인 항목 */
export function weeklyReportEntries(entries: readonly Entry[], weekStart: Date): Entry[] {
  const { startISO, endISO } = weekRange(weekStart);
  return entries
    .filter(
      (entry) =>
        entryInWeek(entry, startISO, endISO) &&
        (entry.status === "saved" || entry.status === "rewritten"),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

function buildExamples(targets: readonly Entry[]): { before: string; after: string }[] {
  const examples: { before: string; after: string }[] = [];

  for (const entry of targets) {
    const feedback = entry.feedback;
    if (!feedback || entry.feedbackStale || isSafetyConcern(feedback)) continue;

    const finalText = entry.finalText?.trim() ?? "";
    const finalSentences = finalText ? splitSentences(finalText) : null;
    const aligned =
      finalSentences !== null && finalSentences.length === feedback.sentences.length;

    for (let index = 0; index < feedback.sentences.length; index++) {
      if (examples.length >= 2) break;
      const sentence = feedback.sentences[index]!;
      if (!sentence.changed) continue;
      let after: string;
      if (finalText && aligned && finalSentences) {
        after = finalSentences[index] ?? finalText;
      } else if (finalText) {
        after = finalText;
      } else {
        after = sentence.corrected;
      }
      after = after.trim();
      if (after && after !== sentence.original) {
        examples.push({
          before: clipText(sentence.original),
          after: clipText(after),
        });
      }
      if (finalText && !aligned) break; // 문장 수가 다르면 전체 최종문 1쌍만 보여 준다.
    }

    if (examples.length >= 2) break;
  }

  return examples.slice(0, 2);
}

/** 월요일 ~ 일요일 주간 리포트 계산 */
export function buildWeeklyReport(
  entries: readonly Entry[],
  weekStart: Date,
  goal: string,
): WeeklyReport {
  const monday = startOfWeekMonday(weekStart);
  const { startISO, endISO } = weekRange(monday);
  const targets = weeklyReportEntries(entries, monday);

  const daysWritten = new Set(targets.map((entry) => entry.date)).size;
  const sentenceCount = targets.reduce(
    (sum, entry) => sum + splitSentences(entry.body).length,
    0,
  );
  const rewrites = targets.filter(
    (entry) => entry.status === "rewritten" && Boolean(entry.finalText?.trim()),
  ).length;
  const top = countTagsForEntries(targets).slice(0, 3);
  const examples = buildExamples(targets);

  return {
    weekStart: startISO,
    weekEnd: endISO,
    daysWritten,
    sentenceCount,
    rewrites,
    topTags: top,
    examples,
    goal: Array.from(goal.trim()).slice(0, 80).join(""),
  };
}

export type WeekSummary = {
  startISO: string;
  endISO: string;
  entries: number;
  days: number;
  rewrites: number;
};

/** 홈·통계 상단용 이번 주 요약 (초안 상태 제외) */
export function thisWeekSummary(
  entries: readonly Entry[],
  now: number | Date = Date.now(),
): WeekSummary {
  const monday = startOfWeekMonday(now instanceof Date ? now : new Date(now));
  const { startISO, endISO } = weekRange(monday);
  const targets = entries.filter(
    (entry) => entryInWeek(entry, startISO, endISO) && entry.status !== "draft",
  );
  return {
    startISO,
    endISO,
    entries: targets.length,
    days: new Set(targets.map((entry) => entry.date)).size,
    rewrites: targets.filter((entry) => entry.status === "rewritten").length,
  };
}

/** 오늘(또는 어제)부터 거꾸로 이어진 연속 작성 일수 */
export function streakDays(entries: readonly Entry[], today: string = toISODate(new Date())): number {
  const dates = new Set(
    entries.filter((entry) => entry.status !== "draft").map((entry) => entry.date),
  );
  if (dates.size === 0) return 0;
  let cursor = dates.has(today) ? today : addDaysISO(today, -1);
  if (!dates.has(cursor)) return 0;
  let streak = 0;
  while (dates.has(cursor)) {
    streak++;
    cursor = addDaysISO(cursor, -1);
  }
  return streak;
}

/** 최근 N일(오늘 포함) 항목 필터 */
export function entriesInRecentDays(
  entries: readonly Entry[],
  days: number,
  now: number | Date = Date.now(),
): Entry[] {
  const today = todayISO(now instanceof Date ? now : new Date(now));
  const startISO = windowStartISO(days, now);
  return entries.filter((entry) => entry.date >= startISO && entry.date <= today);
}

export type WeeklyTrend = {
  weekStart: string;
  weekEnd: string;
  counts: TagCount[];
  total: number;
};

/**
 * 최근 `weeks`주(이번 주 포함, 월~일)의 주별 태그 횟수. 오래된 주 → 이번 주 순서.
 * stale 첨삭·safety 응답은 제외한다.
 */
export function weeklyTagTrend(
  entries: readonly Entry[],
  weeks = 8,
  now: number | Date = Date.now(),
): WeeklyTrend[] {
  const baseDate = now instanceof Date ? now : new Date(now);
  const currentMondayISO = toISODate(startOfWeekMonday(baseDate));
  const trend: WeeklyTrend[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const weekStartISO = addDaysISO(currentMondayISO, -7 * i);
    const { startISO, endISO } = weekRange(fromISODate(weekStartISO));
    const weekEntries = entries.filter((entry) => entryInWeek(entry, startISO, endISO));
    const counts = countTagsForEntries(weekEntries);
    trend.push({
      weekStart: startISO,
      weekEnd: endISO,
      counts,
      total: counts.reduce((sum, item) => sum + item.count, 0),
    });
  }
  return trend;
}

/** Web Share 등으로 공유할 주간 리포트 요약 텍스트 */
export function buildReportShareText(report: WeeklyReport): string {
  const lines: string[] = [
    `[AI 영어일기 주간 리포트] ${report.weekStart} ~ ${report.weekEnd}`,
    `쓴 날 ${report.daysWritten}/7일 · 문장 ${report.sentenceCount}개 · 다시 쓰기 ${report.rewrites}편`,
  ];
  if (report.topTags.length > 0) {
    lines.push(
      `자주 만난 태그: ${report.topTags
        .map((item) => `${tagMeta(item.tag).label} ${item.count}회`)
        .join(", ")}`,
    );
  } else {
    lines.push("자주 만난 태그: 이번 주에는 새로 반복된 실수가 없어요.");
  }
  if (report.examples.length > 0) {
    lines.push("내가 고친 문장:");
    for (const pair of report.examples) {
      lines.push(`- 전: ${pair.before}`);
      lines.push(`  후: ${pair.after}`);
    }
  }
  if (report.goal.trim()) lines.push(`다음 주 목표: ${report.goal.trim()}`);
  lines.push("※ AI 첨삭은 참고용이며 점수·평가가 아닙니다.");
  return lines.join("\n");
}
