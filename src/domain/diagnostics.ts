import type { Settings } from "./types";

export const APP_VERSION = "1.1.0";

export type DiagnosticsInput = {
  entriesCount: number;
  settings: Settings;
  online: boolean;
  userAgent: string;
  language: string;
  customPackCount: number;
  storageError: string | null;
  now?: Date;
};

/**
 * 문제 확인용 진단 텍스트.
 * 일기 제목·본문·첨삭 내용·초안·API 키는 절대 넣지 않는다.
 */
export function buildDiagnostics(input: DiagnosticsInput): string {
  const now = input.now ?? new Date();
  return JSON.stringify(
    {
      app: "english-diary-coach",
      version: APP_VERSION,
      generatedAt: now.toISOString(),
      online: input.online,
      language: input.language,
      userAgent: input.userAgent.slice(0, 180),
      entriesCount: input.entriesCount,
      customPackCount: input.customPackCount,
      storageError: input.storageError ? "있음" : null,
      settings: {
        showQuestion: input.settings.showQuestion,
        fontSize: input.settings.fontSize,
        theme: input.settings.theme,
        reducedMotion: input.settings.reducedMotion,
        model: input.settings.model,
        level: input.settings.level,
        questionPack: input.settings.questionPack,
      },
    },
    null,
    2,
  );
}
