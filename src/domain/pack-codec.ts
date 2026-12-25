import { isPromptLevel } from "./prompts";
import type { Prompt, PromptLevel, PromptPack } from "./types";

export const PACK_FORMAT = "english-diary-coach-pack" as const;
export const PACK_VERSION = 1 as const;
export const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
export const MAX_PACK_PROMPTS = 100;
export const MAX_PACK_NAME = 40;
export const MAX_PACK_DESCRIPTION = 120;
export const MAX_PACK_PROMPT_LENGTH = 120;

export type PackValidation =
  | { ok: true; pack: PromptPack }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function makePromptId(packId: string, index: number): string {
  return `${packId}-q${String(index + 1).padStart(2, "0")}`;
}

export function withPackId(pack: PromptPack, id: string): PromptPack {
  return {
    ...pack,
    id,
    prompts: pack.prompts.map((prompt, index) => ({ ...prompt, id: makePromptId(id, index) })),
  };
}

/** 질문 팩 객체를 검증해 표준 PromptPack으로 만든다 (id는 규칙 검사 후 prompt id 재생성). */
export function normalizePackObject(raw: unknown): PackValidation {
  if (!isRecord(raw)) {
    return { ok: false, error: "질문 팩 형식이 아니에요." };
  }
  const id = typeof raw.id === "string" ? raw.id.trim().toLowerCase() : "";
  if (!PACK_ID_RE.test(id)) {
    return {
      ok: false,
      error: "질문 팩 id는 영문 소문자·숫자·하이픈(-)으로 2~40자여야 해요.",
    };
  }
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name || Array.from(name).length > MAX_PACK_NAME) {
    return { ok: false, error: `질문 팩 이름은 1~${MAX_PACK_NAME}자로 써 주세요.` };
  }
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (Array.from(description).length > MAX_PACK_DESCRIPTION) {
    return { ok: false, error: `질문 팩 설명은 ${MAX_PACK_DESCRIPTION}자까지 쓸 수 있어요.` };
  }
  if (!Array.isArray(raw.prompts)) {
    return { ok: false, error: "질문 목록(prompts)이 없어요." };
  }
  if (raw.prompts.length < 1 || raw.prompts.length > MAX_PACK_PROMPTS) {
    return {
      ok: false,
      error: `질문은 1개 이상 ${MAX_PACK_PROMPTS}개 이하로 넣어 주세요.`,
    };
  }

  const prompts: Prompt[] = [];
  for (let index = 0; index < raw.prompts.length; index++) {
    const item = raw.prompts[index];
    let text = "";
    let level: PromptLevel = "normal";
    if (typeof item === "string") {
      text = item.trim();
    } else if (isRecord(item)) {
      text = typeof item.text === "string" ? item.text.trim() : "";
      if (isPromptLevel(item.level)) level = item.level;
    }
    if (!text) {
      return { ok: false, error: `${index + 1}번째 질문이 비어 있어요.` };
    }
    if (Array.from(text).length > MAX_PACK_PROMPT_LENGTH) {
      return {
        ok: false,
        error: `${index + 1}번째 질문이 ${MAX_PACK_PROMPT_LENGTH}자를 넘어요. 짧게 줄여 주세요.`,
      };
    }
    prompts.push({ id: makePromptId(id, index), text, level });
  }

  return {
    ok: true,
    pack: { id, name, description, prompts },
  };
}

/** 파일로 내보내는 질문 팩 JSON (질문 id는 다시 붙이므로 빼고 담는다) */
export function packToJsonFile(pack: PromptPack, existingIds: readonly string[] = []): string {
  let target = pack;
  // 내장 팩을 내보내면 받는 사람이 '내 팩'으로 가져올 수 있게 id를 복사본으로 바꾼다.
  if (pack.builtin) {
    target = withPackId(pack, allocateCustomPackId(pack.id, existingIds));
  }
  return JSON.stringify(
    {
      format: PACK_FORMAT,
      version: PACK_VERSION,
      pack: {
        id: target.id,
        name: target.name,
        description: target.description,
        prompts: target.prompts.map((prompt) => ({ text: prompt.text, level: prompt.level })),
      },
    },
    null,
    2,
  );
}

/** 파일에서 읽은 JSON을 검증한다. */
export function validatePackFile(raw: unknown): PackValidation {
  if (!isRecord(raw)) {
    return { ok: false, error: "질문 팩 JSON 파일을 읽지 못했어요." };
  }
  if (raw.format !== PACK_FORMAT) {
    return { ok: false, error: "이 앱에서 내보낸 질문 팩 파일이 아니에요. (format 값이 달라요)" };
  }
  if (raw.version !== PACK_VERSION) {
    return {
      ok: false,
      error: "지원하지 않는 질문 팩 버전이에요. version 1 파일만 가져올 수 있어요.",
    };
  }
  return normalizePackObject(raw.pack);
}

/* ------------------------------------------------------------------ */
/* 공유 링크 (해시 + base64url)                                          */
/* ------------------------------------------------------------------ */

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(data: string): Uint8Array {
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** 질문 팩을 URL 해시에 담을 수 있는 문자열로 압축 없이 부호화한다. */
export function encodePackForUrl(pack: PromptPack): string {
  const payload = {
    id: pack.id,
    name: pack.name,
    description: pack.description,
    prompts: pack.prompts.map((prompt) => ({ text: prompt.text, level: prompt.level })),
  };
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
}

/** 공유 링크의 data 값을 검증해 질문 팩으로 되돌린다. */
export function decodePackFromUrl(data: string | null | undefined): PackValidation {
  if (!data) {
    return { ok: false, error: "공유 링크에 질문 팩 데이터가 없어요." };
  }
  try {
    const bytes = base64UrlToBytes(data);
    const text = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(text);
    return normalizePackObject(parsed);
  } catch {
    return { ok: false, error: "공유 링크가 손상됐거나 질문 팩 형식이 아니에요." };
  }
}

export function buildPackShareUrl(pack: PromptPack, locationLike: { origin: string; pathname: string }): string {
  return `${locationLike.origin}${locationLike.pathname}#/pack?data=${encodePackForUrl(pack)}`;
}

/** 기존 id와 겹치지 않는 사용자 팩 id 만들기 (내장 팩 id와 겹치면 복사본으로) */
export function allocateCustomPackId(baseId: string, existingIds: readonly string[]): string {
  const existing = new Set(existingIds);
  const cleanedBase = baseId.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "") || "pack";
  const base = `custom-${cleanedBase}`;
  let candidate = base.slice(0, 40);
  let n = 2;
  while (existing.has(candidate)) {
    const suffix = `-${n}`;
    candidate = `${base.slice(0, 40 - suffix.length)}${suffix}`;
    n++;
  }
  return candidate;
}
