import { addDaysISO, todayISO } from "./dates";
import type { Entry } from "./types";

function newestFirst(entries: readonly Entry[]): Entry[] {
  return [...entries].sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      b.updatedAt - a.updatedAt ||
      b.createdAt - a.createdAt ||
      a.id.localeCompare(b.id),
  );
}

/** `days`일 이상 지난(날짜가 오늘-days 이하인) 일기 */
export function selectEntriesOlderThan(
  entries: readonly Entry[],
  days: number,
  now: number | Date = Date.now(),
): Entry[] {
  const today = todayISO(now instanceof Date ? now : new Date(now));
  const cutoff = addDaysISO(today, -Math.max(0, Math.floor(days)));
  return entries.filter((entry) => entry.date <= cutoff);
}

/** 최신 `keepLatest`개만 남기고 오래된 일기 (최신순 정렬 뒤 뒤쪽) */
export function selectOldestBeyond(entries: readonly Entry[], keepLatest: number): Entry[] {
  return newestFirst(entries).slice(Math.max(0, Math.floor(keepLatest)));
}

/** 가장 오래된 `count`개 (최신순 정렬의 끝에서부터, 오래된 순으로 반환) */
export function selectOldestCount(entries: readonly Entry[], count: number): Entry[] {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) return [];
  return newestFirst(entries).slice(-n).reverse();
}

export type CleanupOptionId = "older-than-year" | "keep-500" | "oldest-100";

export type CleanupOption = {
  id: CleanupOptionId;
  label: string;
  entries: Entry[];
};

/** 설정의 '오래된 일기 정리'에 보여 줄 선택지 목록 (정리할 항목이 있는 것만) */
export function buildCleanupOptions(
  entries: readonly Entry[],
  now: number | Date = Date.now(),
): CleanupOption[] {
  const options: CleanupOption[] = [];
  const old = selectEntriesOlderThan(entries, 365, now);
  if (old.length > 0) {
    options.push({
      id: "older-than-year",
      label: `1년 이상 지난 일기 ${old.length}개 정리`,
      entries: old,
    });
  }
  if (entries.length > 500) {
    const beyond = selectOldestBeyond(entries, 500);
    options.push({
      id: "keep-500",
      label: `최근 500개만 남기고 오래된 ${beyond.length}개 정리`,
      entries: beyond,
    });
  }
  if (entries.length > 100) {
    const oldest = selectOldestCount(entries, 100);
    options.push({
      id: "oldest-100",
      label: `가장 오래된 100개 정리`,
      entries: oldest,
    });
  }
  return options;
}
