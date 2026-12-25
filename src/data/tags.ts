import type { ErrorTag } from "../domain/types";

export type TagMeta = {
  id: ErrorTag;
  /** 한국어 라벨 */
  label: string;
  /** 한 줄 설명 */
  description: string;
  /** 짧은 예시 */
  example: string;
  /** 오류 노트북 연습 문장 3개 */
  practice: readonly string[];
};

/**
 * 오류 태그 10종 메타. 표시 순서(동점 정렬 기준)도 이 순서를 따른다.
 */
export const TAG_LIST: readonly TagMeta[] = [
  {
    id: "tense",
    label: "시제",
    description: "과거·현재·미래 시제를 문장 안에서 맞춰 써요.",
    example: "Yesterday I go to school. → Yesterday I went to school.",
    practice: [
      "Yesterday I go to school. → 과거 시제로 고쳐 보세요.",
      "Tomorrow I will played soccer. → 미래 시제로 고쳐 보세요.",
      "오늘 한 일을 과거 시제 3문장으로 써 보세요.",
    ],
  },
  {
    id: "article",
    label: "관사",
    description: "셀 수 있는 명사 앞에 a / an / the를 알맞게 붙여요.",
    example: "I bought book. → I bought a book.",
    practice: [
      "I bought book yesterday. → 고쳐 보세요.",
      "She is teacher. → 고쳐 보세요.",
      "내 방에 있는 물건 3개를 a/an/the로 소개해 보세요.",
    ],
  },
  {
    id: "preposition",
    label: "전치사",
    description: "in / on / at / to 중 상황에 맞는 전치사를 골라요.",
    example: "I arrived to school. → I arrived at school.",
    practice: [
      "I arrived to school late. → 고쳐 보세요.",
      "I am good in math. → 고쳐 보세요.",
      "오늘 공부한 장소와 시간을 in/on/at으로 써 보세요.",
    ],
  },
  {
    id: "word_order",
    label: "어순",
    description: "영어는 주어 → 동사 → 목적지 순서로 배열해요.",
    example: "I very like it. → I like it very much.",
    practice: [
      "I very like pizza. → 고쳐 보세요.",
      "She always is happy. → 고쳐 보세요.",
      "어제 한 일을 영어 어순으로 3문장 써 보세요.",
    ],
  },
  {
    id: "plural",
    label: "단수·복수",
    description: "둘 이상이면 명사에 -s를 붙이거나 불규칙 복수를 써요.",
    example: "two book → two books / three child → three children",
    practice: [
      "I have two book. → 고쳐 보세요.",
      "There are three child. → 고쳐 보세요.",
      "내 주변의 물건 3가지를 복수형으로 써 보세요.",
    ],
  },
  {
    id: "spelling",
    label: "철자",
    description: "단어의 철자를 정확히 써요.",
    example: "becuase → because",
    practice: [
      "becuase → 바르게 고쳐 보세요.",
      "tommorow → 바르게 고쳐 보세요.",
      "오늘 쓴 일기에서 헷갈리는 단어 3개를 골라 3번씩 써 보세요.",
    ],
  },
  {
    id: "vocabulary",
    label: "어휘",
    description: "내 뜻에 더 자연스러운 단어를 골라요.",
    example: "I did a big mistake. → I made a big mistake.",
    practice: [
      "I did a big mistake. → 더 자연스럽게 고쳐 보세요.",
      "I am very hungry. → 다른 표현으로 바꿔 보세요.",
      "오늘 기분을 나타내는 형용사 3개를 써 보세요.",
    ],
  },
  {
    id: "punctuation",
    label: "문장부호",
    description: "마침표·쉼표·대문자를 알맞게 써요.",
    example: "i like apples → I like apples.",
    practice: [
      "i like apples → 바르게 고쳐 보세요.",
      "We met on Monday and we played soccer → 쉼표를 넣어 보세요.",
      "오늘 일기를 다시 읽고 문장 첫 글자를 대문자로 고쳐 보세요.",
    ],
  },
  {
    id: "subject_verb",
    label: "주어-동사 수 일치",
    description: "주어가 he/she/it이면 동사에 -s를 붙여요.",
    example: "He go to school. → He goes to school.",
    practice: [
      "He go to school. → 고쳐 보세요.",
      "They plays soccer. → 고쳐 보세요.",
      "내 친구의 하루를 he/she로 3문장 써 보세요.",
    ],
  },
  {
    id: "korean_mixed",
    label: "한영 혼용",
    description: "한국어로 쓴 부분을 자연스러운 영어로 표현해요.",
    example: "I ate 김밥 for lunch. → I ate gimbap for lunch.",
    practice: [
      "I ate 김밥 for lunch. → 자연스러운 영어로 바꿔 보세요.",
      "오늘 친구랑 싸웠다. → 영어로 바꿔 보세요.",
      "한국어로 쓴 오늘 일기 한 문장을 영어로 바꿔 보세요.",
    ],
  },
];

const TAG_ORDER: Record<ErrorTag, number> = Object.fromEntries(
  TAG_LIST.map((meta, index) => [meta.id, index]),
) as Record<ErrorTag, number>;

const TAG_MAP = new Map<ErrorTag, TagMeta>(TAG_LIST.map((meta) => [meta.id, meta]));

export const ERROR_TAGS: readonly ErrorTag[] = TAG_LIST.map((meta) => meta.id);

export function isErrorTag(value: unknown): value is ErrorTag {
  return typeof value === "string" && TAG_MAP.has(value as ErrorTag);
}

export function tagMeta(tag: ErrorTag): TagMeta {
  return (
    TAG_MAP.get(tag) ?? {
      id: tag,
      label: tag,
      description: "",
      example: "",
      practice: [],
    }
  );
}

export function tagOrder(tag: ErrorTag): number {
  return TAG_ORDER[tag] ?? Number.MAX_SAFE_INTEGER;
}
