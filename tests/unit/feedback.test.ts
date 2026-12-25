import { describe, expect, it } from "vitest";
import {
  FeedbackError,
  computeFeedbackStale,
  correctedSentences,
  feedbackMatchesBody,
  feedbackToMemoText,
  isSafetyConcern,
  joinCorrectedSentences,
  parseFeedback,
} from "../../src/domain/feedback";

const ORIGINALS = ["Today I go to school.", "친구랑 점심을 먹었다."];

function validRaw(overrides: Record<string, unknown> = {}) {
  return {
    sentences: [
      {
        original: ORIGINALS[0],
        corrected: "Today I went to school.",
        changed: true,
        reason: "오늘은 이미 지난 일이라 과거 시제 went를 써요.",
        alternatives: ["Today I attended school."],
        tags: ["tense"],
      },
      {
        original: ORIGINALS[1],
        corrected: "I had lunch with my friend.",
        changed: true,
        reason: "한국어 부분을 자연스러운 영어로 바꿨어요.",
        alternatives: [],
        tags: ["korean_mixed", "tense"],
      },
    ],
    encouragement: "오늘의 이야기를 끝까지 영어로 쓰려고 한 점이 멋져요!",
    topTags: ["tense"],
    ...overrides,
  };
}

function expectError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(FeedbackError);
    expect((error as FeedbackError).code).toBe(code);
    return;
  }
  throw new Error("오류가 발생하지 않았습니다.");
}

describe("parseFeedback", () => {
  it("정상 응답을 Feedback으로 정규화한다", () => {
    const result = parseFeedback(validRaw(), ORIGINALS, "gemini-test", 12345);
    expect(result.sentences).toHaveLength(2);
    expect(result.sentences[0]).toEqual({
      original: ORIGINALS[0],
      corrected: "Today I went to school.",
      changed: true,
      reason: "오늘은 이미 지난 일이라 과거 시제 went를 써요.",
      alternatives: ["Today I attended school."],
      tags: ["tense"],
    });
    expect(result.encouragement).toContain("멋져요");
    expect(result.topTags).toEqual(["tense"]);
    expect(result.model).toBe("gemini-test");
    expect(result.promptVersion).toBe(1);
    expect(result.createdAt).toBe(12345);
    expect(result.safety).toBeUndefined();
  });

  it("문장 수가 원문과 다르면 거부한다", () => {
    const raw = validRaw();
    raw.sentences = raw.sentences.slice(0, 1);
    expectError(() => parseFeedback(raw, ORIGINALS, "m"), "sentence-count-mismatch");
    expectError(() => parseFeedback(validRaw(), [...ORIGINALS, "One more."], "m"), "sentence-count-mismatch");
  });

  it("허용 밖 태그만 있으면 거부하고, 섞여 있으면 허용 태그만 남긴다", () => {
    const onlyBad = validRaw();
    onlyBad.sentences[0]!.tags = ["grammar", "unknown"];
    expectError(() => parseFeedback(onlyBad, ORIGINALS, "m"), "invalid-response");

    const mixed = validRaw();
    mixed.sentences[0]!.tags = ["tense", "nonsense", "tense", "article", "plural", "spelling"];
    const result = parseFeedback(mixed, ORIGINALS, "m");
    expect(result.sentences[0]?.tags).toEqual(["tense", "article", "plural"]);

    const withNumber = validRaw();
    (withNumber.sentences[0]!.tags as unknown[]) = ["tense", 123, null];
    expect(parseFeedback(withNumber, ORIGINALS, "m").sentences[0]?.tags).toEqual(["tense"]);
  });

  it("changed=false인데 문장이 다르면 원문으로 되돌린다", () => {
    const raw = validRaw();
    raw.sentences[0]!.changed = false;
    raw.sentences[0]!.corrected = "Something totally different.";
    const result = parseFeedback(raw, ORIGINALS, "m");
    expect(result.sentences[0]?.changed).toBe(false);
    expect(result.sentences[0]?.corrected).toBe(ORIGINALS[0]);
  });

  it("changed=true인데 원문과 같으면 changed=false로 맞춘다", () => {
    const raw = validRaw();
    raw.sentences[0]!.corrected = ORIGINALS[0];
    const result = parseFeedback(raw, ORIGINALS, "m");
    expect(result.sentences[0]?.changed).toBe(false);
    expect(result.sentences[0]?.corrected).toBe(ORIGINALS[0]);
  });

  it("길이 제한을 넘으면 거부한다", () => {
    const longReason = validRaw();
    longReason.sentences[0]!.reason = "가".repeat(121);
    expectError(() => parseFeedback(longReason, ORIGINALS, "m"), "invalid-response");

    const longEncouragement = validRaw({ encouragement: "가".repeat(121) });
    expectError(() => parseFeedback(longEncouragement, ORIGINALS, "m"), "invalid-response");

    const longAlt = validRaw();
    longAlt.sentences[0]!.alternatives = ["a".repeat(201)];
    expectError(() => parseFeedback(longAlt, ORIGINALS, "m"), "invalid-response");

    const tooManyAlt = validRaw();
    tooManyAlt.sentences[0]!.alternatives = ["a", "b", "c"];
    expectError(() => parseFeedback(tooManyAlt, ORIGINALS, "m"), "invalid-response");

    const maxReason = validRaw();
    maxReason.sentences[0]!.reason = "가".repeat(120);
    maxReason.encouragement = "나".repeat(120);
    maxReason.sentences[0]!.alternatives = ["a".repeat(200)];
    expect(parseFeedback(maxReason, ORIGINALS, "m").sentences[0]?.reason).toHaveLength(120);
  });

  it("필수 필드가 없거나 형식이 다르면 거부한다", () => {
    expectError(() => parseFeedback(null, ORIGINALS, "m"), "invalid-response");
    expectError(() => parseFeedback([], ORIGINALS, "m"), "invalid-response");
    expectError(() => parseFeedback({ encouragement: "x" }, ORIGINALS, "m"), "invalid-response");
    expectError(() => parseFeedback({ encouragement: "x", sentences: "nope" }, ORIGINALS, "m"), "invalid-response");
    expectError(() => parseFeedback(validRaw({ encouragement: undefined }), ORIGINALS, "m"), "invalid-response");

    const missingReason = validRaw();
    delete (missingReason.sentences[0] as Record<string, unknown>).reason;
    expectError(() => parseFeedback(missingReason, ORIGINALS, "m"), "invalid-response");

    const missingAlt = validRaw();
    delete (missingAlt.sentences[0] as Record<string, unknown>).alternatives;
    expectError(() => parseFeedback(missingAlt, ORIGINALS, "m"), "invalid-response");

    const missingTags = validRaw();
    delete (missingTags.sentences[0] as Record<string, unknown>).tags;
    expectError(() => parseFeedback(missingTags, ORIGINALS, "m"), "invalid-response");

    const emptyCorrected = validRaw();
    emptyCorrected.sentences[0]!.corrected = "   ";
    expectError(() => parseFeedback(emptyCorrected, ORIGINALS, "m"), "invalid-response");

    const wrongType = validRaw();
    (wrongType.sentences[0] as Record<string, unknown>).changed = "yes";
    expectError(() => parseFeedback(wrongType, ORIGINALS, "m"), "invalid-response");
  });

  it("30KB를 넘는 응답은 거부한다", () => {
    const huge = validRaw({ padding: "x".repeat(31_000) });
    expectError(() => parseFeedback(huge, ORIGINALS, "m"), "invalid-response");
  });

  it("safety=concern 응답을 별도로 처리한다", () => {
    const concern = parseFeedback({ safety: "concern" }, ORIGINALS, "m", 99);
    expect(concern.safety).toBe("concern");
    expect(concern.sentences).toEqual([]);
    expect(concern.encouragement).toBe("");
    expect(concern.topTags).toEqual([]);
    expect(concern.createdAt).toBe(99);
    expect(isSafetyConcern(concern)).toBe(true);
    expect(isSafetyConcern(parseFeedback(validRaw(), ORIGINALS, "m"))).toBe(false);
  });

  it("topTags가 없으면 문장 태그에서 상위 3개를 계산한다", () => {
    const raw = validRaw({ topTags: undefined });
    delete (raw as Record<string, unknown>).topTags;
    raw.sentences = [
      { ...raw.sentences[0]!, tags: ["tense", "article", "tense"] },
      { ...raw.sentences[1]!, tags: ["article", "tense", "plural"] },
    ];
    const result = parseFeedback(raw, ORIGINALS, "m");
    // tense(2문장), article(2문장) 동점 → TAG_LIST 순서(tense, article), 그다음 plural
    expect(result.topTags).toEqual(["tense", "article", "plural"]);
  });

  it("topTags는 허용 태그만 남기고 3개로 제한한다", () => {
    const raw = validRaw({ topTags: ["tense", "bad", "article", "tense", "plural", "spelling"] });
    expect(parseFeedback(raw, ORIGINALS, "m").topTags).toEqual(["tense", "article", "plural"]);

    const onlyBad = validRaw({ topTags: ["nope"] });
    expectError(() => parseFeedback(onlyBad, ORIGINALS, "m"), "invalid-response");
  });
});

describe("첨삭·본문 일치와 다시 쓰기 도우미", () => {
  const feedback = parseFeedback(validRaw(), ORIGINALS, "m");

  it("본문이 첨삭 당시 문장과 같은지 판별한다", () => {
    expect(feedbackMatchesBody(feedback, ORIGINALS.join(" "))).toBe(true);
    expect(feedbackMatchesBody(feedback, `${ORIGINALS.join(" ")}\nI was happy.`)).toBe(false);
    expect(computeFeedbackStale(feedback, ORIGINALS.join("\n"))).toBe(false);
    expect(computeFeedbackStale(feedback, "Today I go to school.")).toBe(true);
    expect(computeFeedbackStale(null, "anything")).toBe(false);
  });

  it("고친 문장을 불러오기용으로 합친다", () => {
    expect(correctedSentences(feedback)).toEqual([
      "Today I went to school.",
      "I had lunch with my friend.",
    ]);
    expect(joinCorrectedSentences(feedback)).toBe(
      "Today I went to school. I had lunch with my friend.",
    );
    expect(joinCorrectedSentences(null)).toBe("");
  });

  it("메모용 복사 텍스트에는 원문·제안·이유·태그가 들어가고 참고용 안내가 붙는다", () => {
    const memo = feedbackToMemoText(feedback);
    expect(memo).toContain("원문: Today I go to school.");
    expect(memo).toContain("제안: Today I went to school.");
    expect(memo).toContain("이유:");
    expect(memo).toContain("태그: tense");
    expect(memo).toContain("참고용");
    expect(feedbackToMemoText({ ...feedback, safety: "concern" })).toBe("");
  });
});
