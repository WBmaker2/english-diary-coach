import { addDaysISO, isValidISODate, todayISO } from "../domain/dates";
import { sanitizeSelfCheck } from "../domain/self-check";
import type { Draft } from "../domain/types";

export const DRAFT_KEY = "english-diary-coach:v1:draft";
export const PROMPT_CHOICE_KEY = "english-diary-coach:v1:promptChoice";
export const WEEKLY_GOAL_KEY = "english-diary-coach:v1:weeklyGoal";
export const WEEKLY_GOAL_CHECK_KEY = "english-diary-coach:v1:weeklyGoalCheck";

const PROMPT_CHOICE_KEEP_DAYS = 7;
const WEEKLY_GOAL_KEEP_WEEKS = 12;

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장소가 막혀 있으면 조용히 무시한다.
  }
}

function storageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 초안 (오늘 작성 중인 내용)                                           */
/* ------------------------------------------------------------------ */

export function readDraft(): Draft | null {
  const raw = parseJson(storageGet(DRAFT_KEY));
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.date !== "string" || !isValidISODate(obj.date)) return null;
  if (
    typeof obj.title !== "string" ||
    typeof obj.body !== "string" ||
    typeof obj.question !== "string" ||
    typeof obj.updatedAt !== "number" ||
    !Number.isFinite(obj.updatedAt)
  ) {
    return null;
  }
  const draft: Draft = {
    date: obj.date,
    title: obj.title.slice(0, 40),
    body: obj.body.slice(0, 1500),
    question: obj.question.slice(0, 120),
    updatedAt: obj.updatedAt,
  };
  if (Array.isArray(obj.selfCheck)) draft.selfCheck = sanitizeSelfCheck(obj.selfCheck);
  if (typeof obj.editingId === "string" && obj.editingId.length > 0) {
    draft.editingId = obj.editingId;
  } else {
    draft.editingId = null;
  }
  return draft;
}

export function saveDraft(draft: Draft): void {
  storageSet(DRAFT_KEY, JSON.stringify(draft));
}

export function clearDraft(): void {
  storageRemove(DRAFT_KEY);
}

/** 초안에 사용자가 쓴 내용이 있는지 (빈 기본 초안과 구분) */
export function draftHasContent(draft: Draft | null | undefined): boolean {
  if (!draft) return false;
  return Boolean(
    draft.body.trim() ||
      draft.title.trim() ||
      (draft.selfCheck && draft.selfCheck.length > 0),
  );
}

/* ------------------------------------------------------------------ */
/* 날짜별 선택 질문 (최근 7일)                                          */
/* ------------------------------------------------------------------ */

export function prunePromptChoices(
  choices: Record<string, string>,
  today: string = todayISO(),
): Record<string, string> {
  const cutoff = addDaysISO(today, -(PROMPT_CHOICE_KEEP_DAYS - 1));
  const kept: Record<string, string> = {};
  for (const [date, promptId] of Object.entries(choices)) {
    if (!isValidISODate(date) || typeof promptId !== "string") continue;
    if (date >= cutoff && date <= today) kept[date] = promptId;
  }
  return kept;
}

export function readPromptChoices(): Record<string, string> {
  const raw = parseJson(storageGet(PROMPT_CHOICE_KEY));
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const choices: Record<string, string> = {};
  for (const [date, promptId] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof promptId === "string") choices[date] = promptId;
  }
  return prunePromptChoices(choices);
}

export function getPromptChoice(date: string, today: string = todayISO()): string | null {
  const raw = parseJson(storageGet(PROMPT_CHOICE_KEY));
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const value = (raw as Record<string, unknown>)[date];
  if (typeof value !== "string") return null;
  const cutoff = addDaysISO(today, -(PROMPT_CHOICE_KEEP_DAYS - 1));
  if (date < cutoff || date > today) return null;
  return value;
}

export function setPromptChoice(
  date: string,
  promptId: string,
  today: string = todayISO(),
): void {
  const raw = parseJson(storageGet(PROMPT_CHOICE_KEY));
  const existing: Record<string, string> = {};
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "string") existing[key] = value;
    }
  }
  existing[date] = promptId;
  storageSet(PROMPT_CHOICE_KEY, JSON.stringify(prunePromptChoices(existing, today)));
}

/* ------------------------------------------------------------------ */
/* 주간 리포트 "다음 주 목표" (주 시작 날짜별)                          */
/* ------------------------------------------------------------------ */

function readGoalMap(): Record<string, string> {
  const raw = parseJson(storageGet(WEEKLY_GOAL_KEY));
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const map: Record<string, string> = {};
  for (const [week, goal] of Object.entries(raw as Record<string, unknown>)) {
    if (isValidISODate(week) && typeof goal === "string") map[week] = goal.slice(0, 80);
  }
  return map;
}

export function getWeeklyGoal(weekStartISO: string): string {
  return readGoalMap()[weekStartISO] ?? "";
}

export function setWeeklyGoal(weekStartISO: string, goal: string): void {
  if (!isValidISODate(weekStartISO)) return;
  const map = readGoalMap();
  const trimmed = Array.from(goal).slice(0, 80).join("");
  map[weekStartISO] = trimmed;
  const weeks = Object.keys(map)
    .sort()
    .reverse()
    .slice(0, WEEKLY_GOAL_KEEP_WEEKS);
  const pruned: Record<string, string> = {};
  for (const week of weeks) pruned[week] = map[week] ?? "";
  storageSet(WEEKLY_GOAL_KEY, JSON.stringify(pruned));
}

/* ------------------------------------------------------------------ */
/* 주간 목표 자기 체크 ("지난주 목표를 지켰어요")                        */
/* ------------------------------------------------------------------ */

function readGoalCheckMap(): Record<string, boolean> {
  const raw = parseJson(storageGet(WEEKLY_GOAL_CHECK_KEY));
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const map: Record<string, boolean> = {};
  for (const [week, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isValidISODate(week) && typeof value === "boolean") map[week] = value;
  }
  return map;
}

export function getWeeklyGoalCheck(weekStartISO: string): boolean {
  return readGoalCheckMap()[weekStartISO] === true;
}

export function setWeeklyGoalCheck(weekStartISO: string, done: boolean): void {
  if (!isValidISODate(weekStartISO)) return;
  const map = readGoalCheckMap();
  if (done) map[weekStartISO] = true;
  else delete map[weekStartISO];
  const weeks = Object.keys(map)
    .sort()
    .reverse()
    .slice(0, WEEKLY_GOAL_KEEP_WEEKS);
  const pruned: Record<string, boolean> = {};
  for (const week of weeks) pruned[week] = map[week] === true;
  storageSet(WEEKLY_GOAL_CHECK_KEY, JSON.stringify(pruned));
}
