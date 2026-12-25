export type ErrorTag =
  | "article"
  | "preposition"
  | "tense"
  | "word_order"
  | "plural"
  | "spelling"
  | "vocabulary"
  | "punctuation"
  | "subject_verb"
  | "korean_mixed";

export type SentenceFeedback = {
  original: string;
  corrected: string;
  changed: boolean;
  /** 짧은 한국어 설명 (≤ 120자) */
  reason: string;
  /** 0~2개, 각 ≤ 200자 */
  alternatives: string[];
  /** 0~3개, 허용 태그만 */
  tags: ErrorTag[];
};

export type Feedback = {
  sentences: SentenceFeedback[];
  encouragement: string;
  topTags: ErrorTag[];
  model: string;
  promptVersion: 1;
  createdAt: number;
  /** 안전 감지로 첨삭을 멈춘 응답 */
  safety?: "concern";
};

export type SafetyConcernFeedback = Feedback & {
  safety: "concern";
  sentences: [];
  encouragement: "";
};

export type EntryStatus = "draft" | "saved" | "feedbackOnly" | "rewritten";

export type RewriteSource = "student" | "corrected-copied";

export type Entry = {
  id: string;
  /** "YYYY-MM-DD" (로컬 날짜) */
  date: string;
  title: string;
  body: string;
  question: string;
  selfCheck: string[];
  finalText: string | null;
  rewriteSource: RewriteSource | null;
  feedback: Feedback | null;
  feedbackStale: boolean;
  status: EntryStatus;
  createdAt: number;
  updatedAt: number;
  rewriteCompletedAt: number | null;
};

export type Settings = {
  showQuestion: boolean;
  fontSize: "md" | "lg" | "xl";
  theme: "light" | "dark";
  reducedMotion: boolean;
  model: string;
  /** false면 sessionStorage, true면 localStorage에 키 보관 */
  storeKeyOnDevice: boolean;
  /** 쓰기 수준 모드: 프롬프트·화면 안내만 조정 */
  level: PromptLevel;
  /** 선택한 질문 팩 id (기본 "default" 또는 사용자 팩) */
  questionPack: string;
};

export type PromptLevel = "easy" | "normal" | "challenge";

export type Prompt = {
  id: string;
  text: string;
  level: PromptLevel;
};

export type PromptPack = {
  id: string;
  name: string;
  description: string;
  prompts: Prompt[];
  builtin?: boolean;
};

export type WeeklyReport = {
  /** "YYYY-MM-DD" 월요일 */
  weekStart: string;
  /** "YYYY-MM-DD" 일요일 */
  weekEnd: string;
  daysWritten: number;
  sentenceCount: number;
  rewrites: number;
  topTags: { tag: ErrorTag; count: number }[];
  examples: { before: string; after: string }[];
  goal: string;
};

export type ExportPayload = {
  format: "english-diary-coach";
  version: 1;
  exportedAt: string;
  entries: Entry[];
  settings: Settings;
};

export type Draft = {
  date: string;
  title: string;
  body: string;
  question: string;
  updatedAt: number;
  selfCheck?: string[];
  editingId?: string | null;
};

export type FlashMessage = {
  text: string;
  tone?: "info" | "success" | "error";
};
