import { describe, expect, it } from "vitest";
import { countSentences, isOverSentenceLimit, MAX_SENTENCES, splitSentences } from "../../src/domain/sentences";

describe("splitSentences", () => {
  it("마침표·물음표·느낌표 뒤에서 문장을 나눈다", () => {
    expect(
      splitSentences("Today I went to school. 친구랑 점심을 먹었다. We shared kimbap and it was fun!"),
    ).toEqual(["Today I went to school.", "친구랑 점심을 먹었다.", "We shared kimbap and it was fun!"]);
    expect(splitSentences("What did you do? I studied. Great!")).toEqual([
      "What did you do?",
      "I studied.",
      "Great!",
    ]);
  });

  it("줄바꿈을 문장 경계로 보고 빈 문장은 제거한다", () => {
    expect(splitSentences("First line\nSecond line\n\n  \nThird line")).toEqual([
      "First line",
      "Second line",
      "Third line",
    ]);
    expect(splitSentences("   ")).toEqual([]);
    expect(splitSentences("")).toEqual([]);
  });

  it("소수점은 자르지 않는다", () => {
    expect(splitSentences("Pi is 3.14. I like it.")).toEqual(["Pi is 3.14.", "I like it."]);
  });

  it("일반적인 약어는 자르지 않는다", () => {
    expect(splitSentences("Mr. Smith met Dr. Kim at 3 p.m. today. They talked.")).toEqual([
      "Mr. Smith met Dr. Kim at 3 p.m. today.",
      "They talked.",
    ]);
    expect(splitSentences("I like fruits, e.g. apples and grapes. They are sweet.")).toEqual([
      "I like fruits, e.g. apples and grapes.",
      "They are sweet.",
    ]);
    expect(splitSentences("J. K. Rowling wrote it. I read it.")).toEqual([
      "J. K. Rowling wrote it.",
      "I read it.",
    ]);
  });

  it("닫는 따옴표가 붙은 문장부호도 함께 유지한다", () => {
    expect(splitSentences('He said "Hi." She waved.')).toEqual(['He said "Hi."', "She waved."]);
    expect(splitSentences("Wait... What? Really?!")).toEqual(["Wait...", "What?", "Really?!"]);
  });

  it("한국어 문장은 하나의 문장으로 유지한다", () => {
    expect(splitSentences("오늘 친구랑 싸웠다")).toEqual(["오늘 친구랑 싸웠다"]);
    expect(splitSentences("오늘은 즐거웠다\n내일도 기대된다")).toEqual([
      "오늘은 즐거웠다",
      "내일도 기대된다",
    ]);
    expect(splitSentences("오늘 점심을 먹었다. 정말 맛있었다.")).toEqual([
      "오늘 점심을 먹었다.",
      "정말 맛있었다.",
    ]);
  });

  it("문장 앞뒤 공백만 정리해 보존한다", () => {
    expect(splitSentences("  Hello world.   How are you?  ")).toEqual(["Hello world.", "How are you?"]);
  });

  it("30문장 초과를 감지한다", () => {
    const thirty = Array.from({ length: MAX_SENTENCES }, (_, i) => `Sentence ${i + 1}.`).join(" ");
    const thirtyOne = `${thirty} One more.`;
    expect(countSentences(thirty)).toBe(MAX_SENTENCES);
    expect(isOverSentenceLimit(thirty)).toBe(false);
    expect(countSentences(thirtyOne)).toBe(31);
    expect(isOverSentenceLimit(thirtyOne)).toBe(true);
  });
});
