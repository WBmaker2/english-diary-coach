import { describe, expect, it } from "vitest";
import {
  buildCorrectedParts,
  buildOriginalParts,
  countChangeGroups,
  diffWords,
  tokenizeWords,
} from "../../src/domain/diff";

const rebuild = (parts: { op: string; text: string }[], skipOp: string) =>
  parts
    .filter((p) => p.op !== skipOp)
    .map((p) => p.text)
    .join("");

describe("diffWords", () => {
  it("같은 문장은 하나의 eq로 돌려준다", () => {
    expect(diffWords("Today I went to school.", "Today I went to school.")).toEqual([
      { op: "eq", text: "Today I went to school." },
    ]);
  });

  it("단어 치환을 del/ins로 나타낸다", () => {
    const parts = diffWords("I go to school.", "I went to school.");
    expect(parts.some((p) => p.op === "del" && p.text.includes("go"))).toBe(true);
    expect(parts.some((p) => p.op === "ins" && p.text.includes("went"))).toBe(true);
    expect(rebuild(parts, "ins")).toBe("I go to school.");
    expect(rebuild(parts, "del")).toBe("I went to school.");
    expect(countChangeGroups(parts)).toBe(1);
  });

  it("단어 추가와 삭제를 처리한다", () => {
    const added = diffWords("I like apples.", "I really like apples.");
    expect(added.filter((p) => p.op === "ins").map((p) => p.text).join("").trim()).toBe("really");
    expect(rebuild(added, "ins")).toBe("I like apples.");
    expect(rebuild(added, "del")).toBe("I really like apples.");

    const removed = diffWords("I really like apples.", "I like apples.");
    expect(removed.filter((p) => p.op === "del").map((p) => p.text).join("").trim()).toBe("really");
    expect(rebuild(removed, "ins")).toBe("I really like apples.");
    expect(rebuild(removed, "del")).toBe("I like apples.");
  });

  it("여러 곳이 바뀌면 변경 묶음을 세고, 공백만 다른 부분은 나누지 않는다", () => {
    const fullSwap = diffWords("친구랑 점심을 먹었다.", "I had lunch with my friend.");
    expect(countChangeGroups(fullSwap)).toBe(1);

    const parts = diffWords("Yesterday I go to school.", "Yesterday I went to the school.");
    expect(parts.some((p) => p.op === "del")).toBe(true);
    expect(parts.some((p) => p.op === "ins")).toBe(true);
    expect(countChangeGroups(parts)).toBe(2);

    expect(
      countChangeGroups([
        { op: "eq", text: "a " },
        { op: "del", text: "b" },
        { op: "eq", text: " " },
        { op: "ins", text: "c" },
        { op: "ins", text: "d" },
      ]),
    ).toBe(1);
    expect(
      countChangeGroups([
        { op: "eq", text: "I " },
        { op: "del", text: "go" },
        { op: "eq", text: " to " },
        { op: "ins", text: "the " },
        { op: "eq", text: "school." },
      ]),
    ).toBe(2);
  });

  it("한국어·영어 혼합 문장도 단어 단위로 비교한다", () => {
    const parts = diffWords("I ate 김밥 yesterday.", "I ate gimbap yesterday.");
    expect(parts.some((p) => p.op === "del" && p.text.includes("김밥"))).toBe(true);
    expect(parts.some((p) => p.op === "ins" && p.text.includes("gimbap"))).toBe(true);
    expect(rebuild(parts, "ins")).toBe("I ate 김밥 yesterday.");
    expect(rebuild(parts, "del")).toBe("I ate gimbap yesterday.");
  });

  it("빈 문자열을 처리한다", () => {
    expect(diffWords("", "")).toEqual([]);
    expect(diffWords("", "Hello")).toEqual([{ op: "ins", text: "Hello" }]);
    expect(diffWords("Hello", "")).toEqual([{ op: "del", text: "Hello" }]);
  });

  it("원문/제안용 파트를 만든다", () => {
    const parts = diffWords("I go home.", "I went home.");
    const original = buildOriginalParts(parts);
    const corrected = buildCorrectedParts(parts);
    expect(original.map((p) => p.text).join("")).toBe("I go home.");
    expect(corrected.map((p) => p.text).join("")).toBe("I went home.");
    expect(original.some((p) => p.op === "ins")).toBe(false);
    expect(corrected.some((p) => p.op === "del")).toBe(false);
  });

  it("tokenizeWords는 공백과 단어를 나눈다", () => {
    expect(tokenizeWords("Hi, I'm here!")).toEqual(["Hi", ",", " ", "I'm", " ", "here", "!"]);
  });
});
