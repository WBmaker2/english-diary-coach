import { allocateCustomPackId, withPackId } from "../domain/pack-codec";
import { BUILTIN_PACK_IDS } from "../domain/prompts";
import type { Prompt, PromptLevel, PromptPack } from "../domain/types";

export const CUSTOM_PACKS_KEY = "english-diary-coach:v1:customPacks";
const MAX_CUSTOM_PACKS = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** localStorage에서 사용자 질문 팩을 읽는다. 망가진 항목은 조용히 건너뛴다. */
export function readCustomPacks(): PromptPack[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(CUSTOM_PACKS_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const builtin = new Set(BUILTIN_PACK_IDS);
  const seen = new Set<string>();
  const packs: PromptPack[] = [];
  for (const item of parsed) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === "string" ? item.id : "";
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id) || builtin.has(id) || seen.has(id)) continue;
    if (typeof item.name !== "string" || typeof item.description !== "string") continue;
    if (!Array.isArray(item.prompts) || item.prompts.length < 1 || item.prompts.length > 100) continue;
    const prompts: Prompt[] = [];
    let valid = true;
    for (let index = 0; index < item.prompts.length; index++) {
      const prompt = item.prompts[index];
      if (!isRecord(prompt) || typeof prompt.text !== "string") {
        valid = false;
        break;
      }
      const text = prompt.text.trim().slice(0, 120);
      if (!text) {
        valid = false;
        break;
      }
      const level: PromptLevel =
        prompt.level === "easy" || prompt.level === "normal" || prompt.level === "challenge"
          ? prompt.level
          : "normal";
      prompts.push({
        id: `${id}-q${String(index + 1).padStart(2, "0")}`,
        text,
        level,
      });
    }
    if (!valid) continue;
    seen.add(id);
    packs.push({
      id,
      name: item.name.trim().slice(0, 40) || id,
      description: item.description.trim().slice(0, 120),
      prompts,
    });
  }
  return packs.slice(0, MAX_CUSTOM_PACKS);
}

export function writeCustomPacks(packs: readonly PromptPack[]): void {
  try {
    window.localStorage.setItem(
      CUSTOM_PACKS_KEY,
      JSON.stringify(
        packs.slice(0, MAX_CUSTOM_PACKS).map((pack) => ({
          id: pack.id,
          name: pack.name,
          description: pack.description,
          prompts: pack.prompts.map((prompt) => ({ text: prompt.text, level: prompt.level })),
        })),
      ),
    );
  } catch {
    throw new Error("브라우저 저장소에 질문 팩을 저장하지 못했어요.");
  }
}

export type PreparedPackImport = {
  pack: PromptPack;
  /** 같은 id의 사용자 팩을 새 내용으로 바꿨는지 */
  overwrote: boolean;
  /** 내장 팩 id와 겹쳐 새 사용자 팩 id를 만들었는지 */
  renamed: boolean;
};

/**
 * 검증된 질문 팩을 현재 팩 목록에 맞춰 준비한다.
 * - 내장 팩과 같은 id면 겹치지 않는 사용자 id를 새로 만든다.
 * - 기존 사용자 팩과 같은 id면 덮어쓴다.
 */
export function preparePackImport(candidate: PromptPack, existingCustom: readonly PromptPack[]): PreparedPackImport {
  if (BUILTIN_PACK_IDS.includes(candidate.id)) {
    const allIds = [...BUILTIN_PACK_IDS, ...existingCustom.map((pack) => pack.id)];
    const newId = allocateCustomPackId(candidate.id, allIds);
    return { pack: withPackId(candidate, newId), overwrote: false, renamed: true };
  }
  const overwrote = existingCustom.some((pack) => pack.id === candidate.id);
  return { pack: withPackId(candidate, candidate.id), overwrote, renamed: false };
}

export function upsertCustomPack(
  existing: readonly PromptPack[],
  pack: PromptPack,
): PromptPack[] {
  const found = existing.some((item) => item.id === pack.id);
  if (found) return existing.map((item) => (item.id === pack.id ? pack : item));
  if (existing.length >= MAX_CUSTOM_PACKS) {
    throw new Error("질문 팩은 최대 20개까지 저장할 수 있어요. 쓰지 않는 팩을 먼저 삭제해 주세요.");
  }
  return [...existing, pack];
}
