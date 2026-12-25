import {
  FeedbackError,
  MAX_RAW_JSON_CHARS,
  parseFeedback,
  type FeedbackErrorCode,
} from "../domain/feedback";
import { MAX_SENTENCES, splitSentences } from "../domain/sentences";
import type { Feedback, PromptLevel } from "../domain/types";
import {
  DEFAULT_MODEL,
  PROMPT_VERSION,
  RETRY_NOTE_INVALID_JSON,
  RETRY_NOTE_INVALID_RESPONSE,
  SYSTEM_PROMPT,
  levelInstruction,
  retryNoteSentenceCount,
} from "./prompt";

export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const REQUEST_TIMEOUT_MS = 20_000;
export const TEST_TIMEOUT_MS = 15_000;
export { DEFAULT_MODEL, PROMPT_VERSION };

export type GeminiPart = { text: string };
export type GeminiRequestBody = {
  systemInstruction: { parts: GeminiPart[] };
  contents: { role: "user"; parts: GeminiPart[] }[];
  generationConfig: {
    responseMimeType: "application/json";
    temperature: number;
    maxOutputTokens: number;
  };
};

export type RequestFeedbackInput = {
  text: string;
  date: string;
  question: string;
  apiKey: string;
  model: string;
  signal: AbortSignal;
  /** 수준 모드(선택). 기본 normal은 추가 지시 없음 */
  level?: PromptLevel;
  /** 테스트용 타임아웃 재정의 */
  timeoutMs?: number;
};

export function buildRequestBody(args: {
  date: string;
  question: string;
  text: string;
  retryNote?: string;
  level?: PromptLevel;
}): GeminiRequestBody {
  const systemParts: GeminiPart[] = [{ text: SYSTEM_PROMPT }];
  const levelNote = levelInstruction(args.level);
  if (levelNote) systemParts.push({ text: levelNote });
  if (args.retryNote) systemParts.push({ text: args.retryNote });

  return {
    systemInstruction: { parts: systemParts },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Date: ${args.date}\nQuestion: ${args.question}\nDiary:\n${args.text}`,
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2,
      maxOutputTokens: 2048,
    },
  };
}

type AttemptSignal = {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
};

function createAttemptSignal(external: AbortSignal, timeoutMs: number): AttemptSignal {
  const controller = new AbortController();
  let timedOut = false;

  const onAbort = () => controller.abort();
  if (external.aborted) {
    controller.abort();
  } else {
    external.addEventListener("abort", onAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      external.removeEventListener("abort", onAbort);
    },
  };
}

function classifyFailure(external: AbortSignal, attempt: AttemptSignal): FeedbackError {
  if (external.aborted) return new FeedbackError("aborted");
  if (attempt.didTimeout()) return new FeedbackError("timeout");
  return new FeedbackError("network");
}

export function mapHttpStatus(status: number): FeedbackError {
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return new FeedbackError("auth");
  }
  if (status === 429) return new FeedbackError("rate-limit");
  return new FeedbackError("server");
}

function extractCandidateText(json: unknown): string | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  const candidates = (json as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return undefined;
  const first = candidates[0] as { content?: { parts?: unknown } } | undefined;
  const parts = first?.content?.parts;
  if (!Array.isArray(parts)) return undefined;
  const texts: string[] = [];
  for (const part of parts) {
    if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") {
      texts.push((part as { text: string }).text);
    }
  }
  return texts.length > 0 ? texts.join("") : undefined;
}

/** 모델이 JSON을 마크다운 코드 펜스로 감싼 경우만 벗겨 낸다. 스키마 검증은 그대로 한다. */
export function unwrapJsonFence(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? (fenced[1] ?? "").trim() : trimmed;
}

function retryNoteFor(code: FeedbackErrorCode, sentenceCount: number): string | undefined {
  if (code === "invalid-json") return RETRY_NOTE_INVALID_JSON;
  if (code === "sentence-count-mismatch") return retryNoteSentenceCount(sentenceCount);
  if (code === "invalid-response") return RETRY_NOTE_INVALID_RESPONSE;
  return undefined;
}

/**
 * Gemini generateContent 호출.
 * - API 키는 x-goog-api-key 헤더로만 보낸다 (URL·로그·에러 메시지에 남기지 않음)
 * - 20초 타임아웃, 사용자 취소(AbortSignal) 지원
 * - JSON 파싱 실패·문장 수 불일치·스키마 불일치는 자동으로 1회만 재요청
 */
export async function requestFeedback(input: RequestFeedbackInput): Promise<Feedback> {
  const { text, date, question, signal } = input;
  const apiKey = input.apiKey.trim();
  const model = input.model.trim();

  if (!apiKey) throw new FeedbackError("missing-key");
  if (!model) throw new FeedbackError("auth");

  const sentences = splitSentences(text);
  if (sentences.length === 0) throw new FeedbackError("empty");
  if (sentences.length > MAX_SENTENCES) throw new FeedbackError("too-many-sentences");
  if (signal.aborted) throw new FeedbackError("aborted");

  const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`;
  const timeoutMs = input.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let retryNote: string | undefined;
  let lastError: FeedbackError = new FeedbackError("invalid-response");

  for (let attemptIndex = 0; attemptIndex < 2; attemptIndex++) {
    const attempt = createAttemptSignal(signal, timeoutMs);
    try {
      const body = buildRequestBody({
        date,
        question,
        text,
        retryNote,
        level: input.level,
      });

      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(body),
          signal: attempt.signal,
        });
      } catch {
        throw classifyFailure(signal, attempt);
      }

      if (!response.ok) throw mapHttpStatus(response.status);

      let json: unknown;
      try {
        json = await response.json();
      } catch {
        if (signal.aborted || attempt.didTimeout()) throw classifyFailure(signal, attempt);
        throw new FeedbackError("invalid-response");
      }

      const rawText = extractCandidateText(json);
      if (typeof rawText !== "string" || rawText.length > MAX_RAW_JSON_CHARS) {
        throw new FeedbackError("invalid-response");
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(unwrapJsonFence(rawText));
      } catch {
        throw new FeedbackError("invalid-json");
      }

      return parseFeedback(parsed, sentences, model);
    } catch (error) {
      if (!(error instanceof FeedbackError)) throw error;
      lastError = error;
      const note = attemptIndex === 0 ? retryNoteFor(error.code, sentences.length) : undefined;
      if (!note) throw error;
      retryNote = note;
    } finally {
      attempt.cleanup();
    }
  }

  throw lastError;
}

export type TestApiKeyInput = {
  apiKey: string;
  model: string;
  signal?: AbortSignal;
  timeoutMs?: number;
};

/**
 * 연결 테스트: 모델 정보를 짧게 1회 조회해 키와 모델 ID가 유효한지 확인한다.
 * (토큰을 쓰지 않으며, 키는 헤더로만 보낸다)
 */
export async function testApiKey(input: TestApiKeyInput): Promise<void> {
  const apiKey = input.apiKey.trim();
  const model = input.model.trim();
  if (!apiKey) throw new FeedbackError("missing-key");
  if (!model) throw new FeedbackError("auth");

  const external = input.signal ?? new AbortController().signal;
  if (external.aborted) throw new FeedbackError("aborted");

  const attempt = createAttemptSignal(external, input.timeoutMs ?? TEST_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(model)}`, {
        method: "GET",
        headers: { "x-goog-api-key": apiKey },
        signal: attempt.signal,
      });
    } catch {
      throw classifyFailure(external, attempt);
    }
    if (!response.ok) throw mapHttpStatus(response.status);
  } finally {
    attempt.cleanup();
  }
}

export type FriendlyError = {
  code: FeedbackErrorCode | "unknown";
  message: string;
  retryable: boolean;
  needsSettings: boolean;
};

const FRIENDLY: Record<FeedbackErrorCode, Omit<FriendlyError, "code">> = {
  auth: {
    message: "API 키가 맞지 않거나 이 모델을 쓸 수 없어요. 설정에서 키와 모델을 확인해 주세요.",
    retryable: false,
    needsSettings: true,
  },
  "rate-limit": {
    message: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
    retryable: true,
    needsSettings: false,
  },
  server: {
    message: "지금은 첨삭 서버에 연결할 수 없어요. 자가 점검으로 계속할 수 있어요.",
    retryable: true,
    needsSettings: false,
  },
  network: {
    message: "지금은 첨삭 서버에 연결할 수 없어요. 자가 점검으로 계속할 수 있어요.",
    retryable: true,
    needsSettings: false,
  },
  timeout: {
    message: "지금은 첨삭 서버에 연결할 수 없어요. 자가 점검으로 계속할 수 있어요.",
    retryable: true,
    needsSettings: false,
  },
  "invalid-json": {
    message: "첨삭을 정리하지 못했어요. 자가 점검으로 계속해 주세요.",
    retryable: true,
    needsSettings: false,
  },
  "invalid-response": {
    message: "첨삭을 정리하지 못했어요. 자가 점검으로 계속해 주세요.",
    retryable: true,
    needsSettings: false,
  },
  "sentence-count-mismatch": {
    message: "첨삭을 정리하지 못했어요. 자가 점검으로 계속해 주세요.",
    retryable: true,
    needsSettings: false,
  },
  "too-many-sentences": {
    message: "오늘은 30문장까지만 첨삭할 수 있어요. 문장을 줄이거나 나눠서 써 보세요.",
    retryable: false,
    needsSettings: false,
  },
  empty: {
    message: "먼저 일기를 써 주세요.",
    retryable: false,
    needsSettings: false,
  },
  "missing-key": {
    message: "AI 첨삭을 쓰려면 설정에서 Gemini API 키를 입력해 주세요.",
    retryable: false,
    needsSettings: true,
  },
  offline: {
    message: "AI 첨삭은 인터넷 연결이 필요해요. 자가 점검만으로도 저장할 수 있어요.",
    retryable: true,
    needsSettings: false,
  },
  aborted: {
    message: "첨삭을 취소했어요. 일기는 그대로 있어요.",
    retryable: false,
    needsSettings: false,
  },
};

/** 오류 코드를 학생이 읽을 수 있는 원인 + 해결 안내로 바꾼다. */
export function describeFeedbackError(error: unknown): FriendlyError {
  if (error instanceof FeedbackError && error.code in FRIENDLY) {
    return { code: error.code, ...FRIENDLY[error.code] };
  }
  return { code: "unknown", ...FRIENDLY.network };
}

export function isSettingsError(error: unknown): error is FeedbackError {
  return error instanceof FeedbackError && (error.code === "auth" || error.code === "missing-key");
}
