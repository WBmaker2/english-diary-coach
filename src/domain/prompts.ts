import rawPrompts from "../data/prompts.json";
import rawThemedPacks from "../data/question-packs.json";
import type { Prompt, PromptLevel, PromptPack } from "../domain/types";

export const DEFAULT_PACK_ID = "default";

export const PROMPTS: readonly Prompt[] = rawPrompts as unknown as Prompt[];

type RawThemedPack = {
  id: string;
  name: string;
  description: string;
  prompts: Prompt[];
};

export const BUILTIN_PACKS: readonly PromptPack[] = [
  {
    id: DEFAULT_PACK_ID,
    name: "기본 질문",
    description: "매일의 학교·친구·가족·기분을 묻는 기본 질문 30개",
    prompts: [...PROMPTS],
    builtin: true,
  },
  ...(rawThemedPacks as unknown as RawThemedPack[]).map((pack) => ({
    ...pack,
    builtin: true,
  })),
];

export const BUILTIN_PACK_IDS: readonly string[] = BUILTIN_PACKS.map((pack) => pack.id);

export function isPromptLevel(value: unknown): value is PromptLevel {
  return value === "easy" || value === "normal" || value === "challenge";
}

export function getBuiltinPack(id: string | null | undefined): PromptPack | undefined {
  if (!id) return undefined;
  return BUILTIN_PACKS.find((pack) => pack.id === id);
}

export function getBuiltinPackPrompts(id: string | null | undefined): readonly Prompt[] | undefined {
  return getBuiltinPack(id)?.prompts;
}

export const LEVEL_LABEL: Record<PromptLevel, string> = {
  easy: "입문",
  normal: "보통",
  challenge: "도전",
};

export type LevelGuide = {
  label: string;
  /** 권장 문장 수 */
  sentences: string;
  tip: string;
};

export const LEVEL_GUIDE: Record<PromptLevel, LevelGuide> = {
  easy: {
    label: "입문",
    sentences: "2문장",
    tip: "짧은 문장 2개면 충분해요. 영어 단어가 기억나지 않으면 한국어로 섞어 써도 괜찮아요.",
  },
  normal: {
    label: "보통",
    sentences: "3문장",
    tip: "오늘 있었던 일을 3문장 안팎으로 써 보세요. First, Then 같은 말로 이어 볼 수 있어요.",
  },
  challenge: {
    label: "도전",
    sentences: "5문장",
    tip: "5문장 이상으로 쓰고, 왜 그렇게 느꼈는지 이유를 꼭 붙여 보세요.",
  },
};

/** 날짜 문자열로 결정적인 기본 질문 인덱스 선택 */
export function promptIndexForDate(date: string, pool: readonly Prompt[] = PROMPTS): number {
  const size = Math.max(1, pool.length);
  let hash = 2166136261;
  for (let i = 0; i < date.length; i++) {
    hash ^= date.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % size;
}

export function getPromptById(
  id: string | null | undefined,
  prompts: readonly Prompt[] = PROMPTS,
): Prompt | undefined {
  if (!id) return undefined;
  return prompts.find((prompt) => prompt.id === id);
}

/** 수준 모드에 맞는 질문 풀. 해당 수준 질문이 없으면(사용자 팩 등) 전체 질문을 쓴다. */
export function eligiblePrompts(
  pack: PromptPack | undefined,
  level: PromptLevel | undefined,
): readonly Prompt[] {
  const prompts = pack?.prompts.length ? pack.prompts : PROMPTS;
  if (!level) return prompts;
  const matched = prompts.filter((prompt) => prompt.level === level);
  return matched.length > 0 ? matched : prompts;
}

export type PromptOptions = {
  pack?: PromptPack;
  level?: PromptLevel;
};

/**
 * 그날의 질문 결정:
 * 1) 기기에 저장된 선택(현재 수준의 질문 풀 안에서)
 * 2) 저장된 일기의 질문(팩 안에서 일치하면 그 질문)
 * 3) 날짜 시드 기본값(현재 수준의 질문 풀)
 */
export function resolvePromptForDate(
  date: string,
  chosenId?: string | null,
  savedQuestion?: string | null,
  options: PromptOptions = {},
): Prompt {
  const pack = options.pack ?? BUILTIN_PACKS[0]!;
  const pool = eligiblePrompts(pack, options.level);
  const chosen = getPromptById(chosenId, pool);
  if (chosen) return chosen;

  if (savedQuestion) {
    const matched = pack.prompts.find((prompt) => prompt.text === savedQuestion);
    if (matched) return matched;
    return { id: `saved-${date}`, text: savedQuestion.slice(0, 120), level: "normal" };
  }

  return pool[promptIndexForDate(date, pool)] ?? PROMPTS[0]!;
}

/** 현재 수준의 질문 풀 안에서 다음 질문으로 순환 */
export function nextPrompt(date: string, currentId?: string | null, options: PromptOptions = {}): Prompt {
  const pack = options.pack ?? BUILTIN_PACKS[0]!;
  const pool = eligiblePrompts(pack, options.level);
  const currentIndex = pool.findIndex((prompt) => prompt.id === currentId);
  if (currentIndex >= 0) {
    return pool[(currentIndex + 1) % pool.length]!;
  }
  const baseIndex = promptIndexForDate(date, pool);
  return pool[(baseIndex + 1) % pool.length]!;
}
