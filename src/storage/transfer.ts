import { isErrorTag } from "../data/tags";
import { isValidISODate } from "../domain/dates";
import { isPromptLevel } from "../domain/prompts";
import {
  LIMITS,
  charLength,
  computeFeedbackStale,
  isSafetyConcern,
} from "../domain/feedback";
import { sanitizeSelfCheck } from "../domain/self-check";
import { splitSentences } from "../domain/sentences";
import { createZip, readZip } from "./zip";
import type {
  Entry,
  EntryStatus,
  ErrorTag,
  ExportPayload,
  Feedback,
  RewriteSource,
  SentenceFeedback,
  Settings,
} from "../domain/types";

export const EXPORT_FORMAT = "english-diary-coach" as const;
export const EXPORT_VERSION = 1 as const;
export const MAX_ENTRIES = 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeSentenceFeedback(raw: unknown): SentenceFeedback | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.original !== "string" ||
    typeof raw.corrected !== "string" ||
    typeof raw.changed !== "boolean" ||
    typeof raw.reason !== "string"
  ) {
    return null;
  }
  if (!Array.isArray(raw.alternatives) || !Array.isArray(raw.tags)) return null;
  const alternatives: string[] = [];
  for (const alt of raw.alternatives) {
    if (typeof alt !== "string") return null;
    if (charLength(alt) > LIMITS.alternativeLength) return null;
    alternatives.push(alt);
  }
  if (alternatives.length > LIMITS.alternatives) return null;
  const tags: ErrorTag[] = [];
  for (const tag of raw.tags) {
    if (typeof tag !== "string" || !isErrorTag(tag)) return null;
    if (!tags.includes(tag)) tags.push(tag);
  }
  if (tags.length > LIMITS.tagsPerSentence) return null;
  return {
    original: raw.original.slice(0, 1500),
    corrected: raw.corrected.slice(0, 1500),
    changed: raw.changed,
    reason: raw.reason.slice(0, LIMITS.reason),
    alternatives,
    tags,
  };
}

function normalizeFeedback(raw: unknown): Feedback | null {
  if (!isRecord(raw)) return null;
  if (raw.safety === "concern") return null; // safety 응답은 저장하지 않는다
  if (!Array.isArray(raw.sentences) || raw.sentences.length > 30) return null;
  const sentences: SentenceFeedback[] = [];
  for (const sentence of raw.sentences) {
    const normalized = normalizeSentenceFeedback(sentence);
    if (!normalized) return null;
    sentences.push(normalized);
  }
  if (typeof raw.encouragement !== "string") return null;
  const encouragement = raw.encouragement.slice(0, LIMITS.encouragement);
  const topTags: ErrorTag[] = [];
  if (Array.isArray(raw.topTags)) {
    for (const tag of raw.topTags) {
      if (typeof tag === "string" && isErrorTag(tag) && !topTags.includes(tag)) {
        topTags.push(tag);
      }
    }
  }
  return {
    sentences,
    encouragement,
    topTags: topTags.slice(0, LIMITS.topTags),
    model: typeof raw.model === "string" ? raw.model.slice(0, 80) : "unknown",
    promptVersion: 1,
    createdAt: typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
  };
}

/**
 * 가져온 항목 1개를 검증·정규화한다. 필수값(id·date·body)이 잘못되면 null.
 * 선택 필드는 안전한 기본값으로 채운다.
 */
export function normalizeImportedEntry(raw: unknown): Entry | null {
  if (!isRecord(raw)) return null;

  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!/^[A-Za-z0-9._:-]{1,100}$/.test(id)) return null;
  if (typeof raw.date !== "string" || !isValidISODate(raw.date)) return null;
  if (typeof raw.body !== "string") return null;
  if (raw.body.length === 0 || raw.body.length > 1500 || raw.body.trim().length === 0) return null;

  const date = raw.date;
  const body = raw.body;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 40) : "";
  const question = typeof raw.question === "string" ? raw.question.trim().slice(0, 120) : "";
  const selfCheck = sanitizeSelfCheck(raw.selfCheck);

  const now = Date.now();
  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) && raw.createdAt > 0
      ? raw.createdAt
      : now;
  const updatedAt =
    typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
      ? raw.updatedAt
      : createdAt;

  let finalText: string | null = null;
  if (typeof raw.finalText === "string") {
    const trimmed = raw.finalText.trim();
    if (trimmed.length > 0) {
      if (trimmed.length > 1500) return null;
      finalText = trimmed;
    }
  } else if (raw.finalText !== null && raw.finalText !== undefined) {
    return null;
  }

  let rewriteSource: RewriteSource | null = null;
  if (finalText) {
    rewriteSource =
      raw.rewriteSource === "corrected-copied"
        ? "corrected-copied"
        : raw.rewriteSource === "student"
          ? "student"
          : "student";
  }

  const feedback = normalizeFeedback(raw.feedback);
  const feedbackStale = feedback ? computeFeedbackStale(feedback, body) || raw.feedbackStale === true : false;

  const rawStatus = raw.status;
  const status: EntryStatus = finalText
    ? "rewritten"
    : rawStatus === "feedbackOnly" && feedback
      ? "feedbackOnly"
      : "saved";

  const rewriteCompletedAt = finalText
    ? typeof raw.rewriteCompletedAt === "number" &&
      Number.isFinite(raw.rewriteCompletedAt) &&
      raw.rewriteCompletedAt > 0
      ? raw.rewriteCompletedAt
      : updatedAt
    : null;

  return {
    id,
    date,
    title,
    body,
    question,
    selfCheck,
    finalText,
    rewriteSource,
    feedback,
    feedbackStale,
    status,
    createdAt,
    updatedAt,
    rewriteCompletedAt,
  };
}

function sanitizeSettingsForExport(settings: Settings): Settings {
  return {
    showQuestion: Boolean(settings.showQuestion),
    fontSize: settings.fontSize === "lg" || settings.fontSize === "xl" ? settings.fontSize : "md",
    theme: settings.theme === "dark" ? "dark" : "light",
    reducedMotion: Boolean(settings.reducedMotion),
    model: typeof settings.model === "string" ? settings.model : "",
    storeKeyOnDevice: Boolean(settings.storeKeyOnDevice),
    level: isPromptLevel(settings.level) ? settings.level : "normal",
    questionPack:
      typeof settings.questionPack === "string" && /^[a-z0-9][a-z0-9-]{1,39}$/.test(settings.questionPack)
        ? settings.questionPack
        : "default",
  };
}

function sanitizeEntryForExport(entry: Entry): Entry {
  const feedback = entry.feedback;
  return {
    id: entry.id,
    date: entry.date,
    title: entry.title,
    body: entry.body,
    question: entry.question,
    selfCheck: [...entry.selfCheck],
    finalText: entry.finalText,
    rewriteSource: entry.rewriteSource,
    feedback: feedback
      ? {
          sentences: feedback.sentences.map((s) => ({
            original: s.original,
            corrected: s.corrected,
            changed: s.changed,
            reason: s.reason,
            alternatives: [...s.alternatives],
            tags: [...s.tags],
          })),
          encouragement: feedback.encouragement,
          topTags: [...feedback.topTags],
          model: feedback.model,
          promptVersion: 1,
          createdAt: feedback.createdAt,
        }
      : null,
    feedbackStale: entry.feedbackStale,
    status: entry.status,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    rewriteCompletedAt: entry.rewriteCompletedAt,
  };
}

/**
 * 내보내기 페이로드 생성.
 * entries·settings만 명시적으로 복사하므로 API 키·초안·임시 값은 절대 포함되지 않는다.
 */
export function buildExportPayload(
  entries: readonly Entry[],
  settings: Settings,
  now: Date = new Date(),
): ExportPayload {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    entries: entries.map(sanitizeEntryForExport),
    settings: sanitizeSettingsForExport(settings),
  };
}

export function exportToJSON(
  entries: readonly Entry[],
  settings: Settings,
  now: Date = new Date(),
): string {
  return JSON.stringify(buildExportPayload(entries, settings, now), null, 2);
}

/** 사람이 읽는 텍스트(.txt) 내보내기. API 키는 포함하지 않는다. */
export function exportToText(entries: readonly Entry[], now: Date = new Date()): string {
  const lines: string[] = [];
  lines.push("AI 영어일기 첨삭 노트 – 내 일기 모음");
  lines.push(`내보낸 날짜: ${now.toISOString().slice(0, 10)}`);
  lines.push(`일기 ${entries.length}개`);
  lines.push("");

  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
  for (const entry of sorted) {
    lines.push("========================================");
    lines.push(`${entry.date}${entry.title ? ` · ${entry.title}` : ""}`);
    if (entry.question) lines.push(`질문: ${entry.question}`);
    lines.push("");
    lines.push("[일기]");
    lines.push(entry.body);
    lines.push("");
    if (entry.finalText) {
      lines.push(
        entry.rewriteSource === "corrected-copied"
          ? "[다시 쓰기 – 첨삭 문장을 불러와 저장]"
          : "[다시 쓰기 – 내가 직접 고친 문장]",
      );
      lines.push(entry.finalText);
      lines.push("");
    }
    if (entry.feedback && !entry.feedbackStale && !isSafetyConcern(entry.feedback)) {
      lines.push("[AI 첨삭 메모]");
      entry.feedback.sentences.forEach((s, index) => {
        if (!s.changed) return;
        lines.push(`문장 ${index + 1}`);
        lines.push(`  원문: ${s.original}`);
        lines.push(`  제안: ${s.corrected}`);
        if (s.reason) lines.push(`  이유: ${s.reason}`);
        if (s.alternatives.length > 0) lines.push(`  대안: ${s.alternatives.join(" / ")}`);
        if (s.tags.length > 0) lines.push(`  태그: ${s.tags.join(", ")}`);
      });
      lines.push("");
    }
  }
  lines.push("========================================");
  lines.push("※ AI 첨삭은 참고용이며 점수·평가가 아닙니다.");
  return lines.join("\n");
}

export const ZIP_JSON_NAME = "english-diary-coach.json";
export const ZIP_TEXT_NAME = "english-diary-coach.txt";
export const ZIP_README_NAME = "READ_ME.txt";

/**
 * ZIP 백업 파일(비압축 STORE) 만들기.
 * JSON·텍스트·복원 안내만 들어가며 API 키·초안은 들어가지 않는다.
 */
export function buildZipBackup(
  entries: readonly Entry[],
  settings: Settings,
  now: Date = new Date(),
): Uint8Array {
  const json = exportToJSON(entries, settings, now);
  const text = exportToText(entries, now);
  const readme = [
    "AI 영어일기 첨삭 노트 – ZIP 백업",
    "",
    "이 압축 파일에는 아래 파일이 들어 있어요.",
    `- ${ZIP_JSON_NAME}: 설정에서 'JSON 가져오기'로 복원할 수 있는 일기·설정 데이터`,
    `- ${ZIP_TEXT_NAME}: 사람이 읽는 일기 모음`,
    "",
    "복원 방법: 앱의 설정 > 데이터 > JSON 가져오기에서 이 ZIP 파일을 그대로 골라 주세요.",
    "API 키와 임시 초안은 백업에 포함되지 않아요.",
    "",
  ].join("\n");
  return createZip(
    [
      { name: ZIP_JSON_NAME, data: json },
      { name: ZIP_TEXT_NAME, data: text },
      { name: ZIP_README_NAME, data: readme },
    ],
    now,
  );
}

/** 이 앱이 만든 ZIP 백업에서 일기 JSON 문자열을 꺼낸다. */
export function extractImportJsonFromZip(data: Uint8Array): string {
  let entries;
  try {
    entries = readZip(data);
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "ZIP 백업을 읽지 못했어요. 이 앱에서 내보낸 ZIP 파일인지 확인해 주세요.",
    );
  }
  const jsonEntry = entries.find((entry) => entry.name === ZIP_JSON_NAME);
  if (!jsonEntry) {
    const anyJson = entries.find((entry) => entry.name.toLowerCase().endsWith(".json"));
    if (!anyJson) {
      throw new Error("ZIP 안에 일기 JSON 파일이 없어요. 이 앱에서 내보낸 ZIP 백업인지 확인해 주세요.");
    }
    return new TextDecoder().decode(anyJson.data);
  }
  return new TextDecoder().decode(jsonEntry.data);
}

export type ImportValidation =
  | {
      ok: true;
      entries: Entry[];
      invalidCount: number;
      settings: Partial<Settings> | null;
    }
  | { ok: false; error: string };

function normalizeImportedSettings(raw: unknown): Partial<Settings> | null {
  if (!isRecord(raw)) return null;
  const out: Partial<Settings> = {};
  if (typeof raw.showQuestion === "boolean") out.showQuestion = raw.showQuestion;
  if (raw.fontSize === "md" || raw.fontSize === "lg" || raw.fontSize === "xl") {
    out.fontSize = raw.fontSize;
  }
  if (raw.theme === "light" || raw.theme === "dark") out.theme = raw.theme;
  if (typeof raw.reducedMotion === "boolean") out.reducedMotion = raw.reducedMotion;
  if (typeof raw.model === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(raw.model)) {
    out.model = raw.model;
  }
  if (typeof raw.storeKeyOnDevice === "boolean") out.storeKeyOnDevice = raw.storeKeyOnDevice;
  if (isPromptLevel(raw.level)) out.level = raw.level;
  if (typeof raw.questionPack === "string" && /^[a-z0-9][a-z0-9-]{1,39}$/.test(raw.questionPack)) {
    out.questionPack = raw.questionPack;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * 내보내기 JSON 파싱 결과 검증.
 * - format/version/entries 배열이 다르면 실패
 * - 잘못된 항목은 건너뛰고 invalidCount로 센다
 */
export function validateExportPayload(raw: unknown): ImportValidation {
  if (!isRecord(raw)) {
    return { ok: false, error: "JSON 파일을 읽지 못했어요. 이 앱에서 내보낸 파일인지 확인해 주세요." };
  }
  if (raw.format !== EXPORT_FORMAT) {
    return { ok: false, error: "이 앱에서 내보낸 JSON 파일이 아니에요. (format 값이 달라요)" };
  }
  if (raw.version !== EXPORT_VERSION) {
    return { ok: false, error: "지원하지 않는 파일 버전이에요. version 1 파일만 가져올 수 있어요." };
  }
  if (!Array.isArray(raw.entries)) {
    return { ok: false, error: "일기 목록(entries)이 없어서 가져올 수 없어요." };
  }
  if (raw.entries.length > MAX_ENTRIES) {
    return { ok: false, error: "한 번에 1,000개까지만 가져올 수 있어요. 파일을 나눠 주세요." };
  }

  const entries: Entry[] = [];
  let invalidCount = 0;
  for (const item of raw.entries) {
    const entry = normalizeImportedEntry(item);
    if (entry) entries.push(entry);
    else invalidCount++;
  }

  return {
    ok: true,
    entries,
    invalidCount,
    settings: normalizeImportedSettings(raw.settings),
  };
}

export type DuplicateMode = "overwrite" | "skip";

export type MergeResult =
  | {
      ok: true;
      /** 실제로 DB에 저장할 항목 (skip이면 중복 제외) */
      toPut: Entry[];
      /** 가져온 항목 중 이미 있던 같은 id 개수 */
      duplicates: number;
      /** 건너뛴 중복 개수 */
      skipped: number;
      /** 합친 뒤 전체 항목 수 */
      total: number;
    }
  | { ok: false; error: string };

export function mergeImportedEntries(
  existing: readonly Entry[],
  incoming: readonly Entry[],
  mode: DuplicateMode,
): MergeResult {
  const existingIds = new Set(existing.map((entry) => entry.id));
  const uniqueIncoming = new Map<string, Entry>();
  for (const entry of incoming) uniqueIncoming.set(entry.id, entry);

  let duplicates = 0;
  let newCount = 0;
  const toPut: Entry[] = [];
  for (const entry of uniqueIncoming.values()) {
    const isDuplicate = existingIds.has(entry.id);
    if (isDuplicate) {
      duplicates++;
      if (mode === "skip") continue;
    } else {
      newCount++;
    }
    toPut.push(entry);
  }

  const total = existing.length + newCount;
  if (total > MAX_ENTRIES) {
    return {
      ok: false,
      error: "합치면 일기가 1,000개를 넘어요. 오래된 일기를 정리한 뒤 다시 가져와 주세요.",
    };
  }

  return {
    ok: true,
    toPut,
    duplicates,
    skipped: mode === "skip" ? duplicates : 0,
    total,
  };
}

export function countDuplicates(existing: readonly Entry[], incoming: readonly Entry[]): number {
  const existingIds = new Set(existing.map((entry) => entry.id));
  const ids = new Set(incoming.map((entry) => entry.id).filter((id) => existingIds.has(id)));
  return ids.size;
}

/** 참고: 가져온 항목의 문장 수는 원문 기준 */
export function importedSentenceCount(entry: Entry): number {
  return splitSentences(entry.body).length;
}
