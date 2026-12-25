import { splitSentences } from "./sentences";

export type SelfCheckId =
  | "cap-start"
  | "end-punct"
  | "subject-verb"
  | "tense"
  | "articles"
  | "plural";

export type ChecklistItem = {
  id: SelfCheckId;
  label: string;
  /** 항목별 짧은 도움말 */
  help: string;
};

export const CHECKLIST: readonly ChecklistItem[] = [
  {
    id: "cap-start",
    label: "문장 첫 글자를 대문자로 썼나요?",
    help: "문장의 첫 글자는 항상 대문자로 시작해요. 예: today → Today",
  },
  {
    id: "end-punct",
    label: "문장 끝에 마침표·물음표·느낌표가 있나요?",
    help: "평서문은 마침표(.), 질문은 물음표(?), 감탄은 느낌표(!)로 끝내요.",
  },
  {
    id: "subject-verb",
    label: "주어와 동사가 있나요?",
    help: "‘누가(주어) 무엇을 한다(동사)’가 들어갔는지 확인해요. 예: I / like / pizza.",
  },
  {
    id: "tense",
    label: "시제 단서(어제·오늘·내일)가 맞나요?",
    help: "yesterday·last week가 있으면 과거형, tomorrow·next week가 있으면 미래형(will)을 써요.",
  },
  {
    id: "articles",
    label: "a / an / the가 빠지지 않았나요?",
    help: "셀 수 있는 명사가 하나면 a/an, 이미 정해졌거나 여럿이면 the를 붙여요.",
  },
  {
    id: "plural",
    label: "단수·복수를 확인했나요?",
    help: "둘 이상이면 명사에 -s를 붙이고, child → children 같은 불규칙 복수도 확인해요.",
  },
];

export const SELF_CHECK_IDS: readonly string[] = CHECKLIST.map((item) => item.id);

export function sanitizeSelfCheck(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const valid = new Set<string>(SELF_CHECK_IDS);
  return Array.from(new Set(ids.filter((id): id is string => typeof id === "string" && valid.has(id))));
}

export type LocalCheckId =
  | "lower-start"
  | "no-end-punct"
  | "lower-i"
  | "double-space"
  | "repeat-word";

export type LocalCheck = {
  id: LocalCheckId;
  /** 화면에 보여 줄 안내 문구 (문장 번호 포함) */
  message: string;
  /** 0부터 시작하는 문장 인덱스 */
  sentenceIndex: number;
};

const LOWERCASE_I_RE = /(^|[^A-Za-z])i(?![A-Za-z])/;

/**
 * 로컬 휴리스틱 "확인해 볼 점" 5종.
 * 문장을 고치지 않으며, 정확도 100%를 보장하지 않는다.
 */
export function localChecks(text: string): LocalCheck[] {
  const checks: LocalCheck[] = [];
  const sentences = splitSentences(text);

  sentences.forEach((sentence, index) => {
    const no = index + 1;
    const core = sentence.replace(/^[\s"'“”‘’(\[]+/, "");
    const tail = sentence.replace(/[\s"'“”‘’)\]]+$/, "");

    // 1. 영문 소문자로 시작
    if (/^[a-z]/.test(core)) {
      checks.push({
        id: "lower-start",
        sentenceIndex: index,
        message: `${no}번 문장: 문장 첫 글자를 대문자로 써 볼까요?`,
      });
    }

    // 2. 끝 문장부호 없음 (영문/한글/숫자로 끝남)
    if (/[A-Za-z0-9가-힣]$/.test(tail)) {
      checks.push({
        id: "no-end-punct",
        sentenceIndex: index,
        message: `${no}번 문장: 문장 끝에 마침표·물음표를 붙여 볼까요?`,
      });
    }

    // 3. 단독 소문자 i
    if (LOWERCASE_I_RE.test(sentence)) {
      checks.push({
        id: "lower-i",
        sentenceIndex: index,
        message: `${no}번 문장: 나는 항상 대문자 I로 써요.`,
      });
    }

    // 4. 연속 공백 2칸 이상
    if (/[ \t]{2,}/.test(sentence)) {
      checks.push({
        id: "double-space",
        sentenceIndex: index,
        message: `${no}번 문장: 공백이 두 칸 이상이에요.`,
      });
    }

    // 5. 같은 영단어(3글자 이상)가 한 문장에 3회 이상
    const words = sentence.match(/[A-Za-z]{3,}/g) ?? [];
    const counts = new Map<string, number>();
    for (const raw of words) {
      const word = raw.toLowerCase();
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    for (const [word, count] of counts) {
      if (count >= 3) {
        checks.push({
          id: "repeat-word",
          sentenceIndex: index,
          message: `${no}번 문장: "${word}"가 ${count}번 반복돼요. 같은 단어가 반복되고 있어요. 바꿔 말해 볼까요?`,
        });
        break;
      }
    }
  });

  return checks;
}

export const LOCAL_CHECK_NOTICE =
  "로컬 규칙은 문장을 고치지 않으며, 100% 정확하지 않아요. ‘확인해 볼 점’으로만 봐 주세요.";
