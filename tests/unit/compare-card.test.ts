import { describe, expect, it } from "vitest";
import { computeTopTags } from "../../src/domain/feedback";
import type { Entry, Feedback, SentenceFeedback } from "../../src/domain/types";
import { buildCompareCardData, buildComparePairs } from "../../src/ui/compare-card";

function sentence(overrides: Partial<SentenceFeedback> = {}): SentenceFeedback {
  return {
    original: "Original sentence.",
    corrected: "Corrected sentence.",
    changed: true,
    reason: "이유",
    alternatives: [],
    tags: ["tense"],
    ...overrides,
  };
}

function feedback(sentences: SentenceFeedback[], topTags: Feedback["topTags"] = []): Feedback {
  return {
    sentences,
    encouragement: "잘했어요!",
    topTags,
    model: "m",
    promptVersion: 1,
    createdAt: 1,
  };
}

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: "e1",
    date: "2026-12-25",
    title: "제목",
    body: "I go school. It fun.",
    question: "",
    selfCheck: [],
    finalText: null,
    rewriteSource: null,
    feedback: null,
    feedbackStale: false,
    status: "saved",
    createdAt: 1,
    updatedAt: 1,
    rewriteCompletedAt: null,
    ...overrides,
  };
}

describe("비교 카드 데이터", () => {
  const fb = feedback([
    sentence({ original: "I go school.", corrected: "I went to school.", tags: ["tense"] }),
    sentence({ original: "It fun.", corrected: "It was fun.", tags: ["article"] }),
    sentence({ original: "We shared kimbap and it was fun!", corrected: "We shared kimbap, and it was fun!", tags: ["punctuation"] }),
  ]);

  it("다시 쓴 문장이 없으면 첨삭 문장으로 최대 2쌍을 만든다", () => {
    const pairs = buildComparePairs(entry({ feedback: fb }));
    expect(pairs).toEqual([
      { before: "I go school.", after: "I went to school." },
      { before: "It fun.", after: "It was fun." },
    ]);
  });

  it("최종문의 문장 수가 같으면 문장별로 짝을 맞춘다", () => {
    const pairs = buildComparePairs(
      entry({
        feedback: fb,
        finalText: "I went to school. It was really fun. We shared kimbap, and it was fun!",
        status: "rewritten",
      }),
    );
    expect(pairs).toEqual([
      { before: "I go school.", after: "I went to school." },
      { before: "It fun.", after: "It was really fun." },
    ]);
  });

  it("최종문의 문장 수가 다르면 전체 최종문 1쌍만 만든다", () => {
    const pairs = buildComparePairs(
      entry({
        feedback: fb,
        finalText: "I went to school and it was really fun today.",
        status: "rewritten",
      }),
    );
    expect(pairs).toEqual([
      { before: "I go school.", after: "I went to school and it was really fun today." },
    ]);
  });

  it("변경 없음·stale·첨삭 없음이면 카드를 만들지 않는다", () => {
    const unchanged = feedback([sentence({ original: "Same.", corrected: "Same.", changed: false })]);
    expect(buildComparePairs(entry({ feedback: unchanged }))).toEqual([]);
    expect(buildCompareCardData(entry({ feedback: unchanged }))).toBeNull();
    expect(buildCompareCardData(entry({ feedback: fb, feedbackStale: true }))).toBeNull();
    expect(buildCompareCardData(entry())).toBeNull();
    expect(buildCompareCardData(entry({ feedback: { ...fb, safety: "concern", sentences: [] } }))).toBeNull();
  });

  it("카드 데이터에 태그·격려·날짜·제목을 담고, 태그가 없으면 문장 태그에서 계산한다", () => {
    const data = buildCompareCardData(entry({ feedback: fb }));
    expect(data).not.toBeNull();
    expect(data?.tags).toEqual(computeTopTags(fb.sentences));
    expect(data?.tags).toContain("tense");
    expect(data?.encouragement).toBe("잘했어요!");
    expect(data?.date).toBe("2026-12-25");
    expect(data?.title).toBe("제목");
    expect(data?.pairs).toHaveLength(2);
  });
});
