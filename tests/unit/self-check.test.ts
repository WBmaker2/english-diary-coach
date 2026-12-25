import { describe, expect, it } from "vitest";
import { CHECKLIST, localChecks, sanitizeSelfCheck } from "../../src/domain/self-check";

const ids = (text: string) => localChecks(text).map((c) => c.id);

describe("localChecks", () => {
  it("영문 소문자로 시작하는 문장을 알린다", () => {
    const checks = localChecks("today I went home.");
    expect(checks).toHaveLength(1);
    expect(checks[0]?.id).toBe("lower-start");
    expect(checks[0]?.message).toContain("1번 문장");
    expect(checks[0]?.message).toContain("문장 첫 글자를 대문자로 써 볼까요?");
  });

  it("끝 문장부호가 없는 문장을 알린다", () => {
    expect(ids("I went home")).toEqual(["no-end-punct"]);
    expect(localChecks("I went home")[0]?.message).toContain("마침표·물음표");
    expect(ids("오늘은 좋았다")).toEqual(["no-end-punct"]);
    expect(ids("오늘은 좋았다.")).toEqual([]);
  });

  it("단독 소문자 i를 알린다", () => {
    expect(ids("I think i am right.")).toEqual(["lower-i"]);
    expect(localChecks("I think i am right.")[0]?.message).toContain("대문자 I");
    expect(ids("I am fine.")).toEqual([]);
  });

  it("연속 공백 2칸 이상을 알린다", () => {
    expect(ids("I  am fine.")).toEqual(["double-space"]);
    expect(localChecks("I  am fine.")[0]?.message).toContain("공백이 두 칸 이상");
    expect(ids("I am fine.")).toEqual([]);
  });

  it("같은 영단어가 3회 이상 반복되면 알린다", () => {
    const checks = localChecks("I like like like pizza.");
    expect(checks.map((c) => c.id)).toEqual(["repeat-word"]);
    expect(checks[0]?.message).toContain("같은 단어가 반복되고 있어요");
    expect(ids("I like pizza and pasta.")).toEqual([]);
    // 3글자 미만 단어는 대상이 아니다
    expect(ids("No no no.")).toEqual([]);
  });

  it("정상 문장은 알림이 없다", () => {
    expect(localChecks("Today I went to school. It was fun!")).toEqual([]);
    expect(localChecks("")).toEqual([]);
  });

  it("여러 문장의 문제를 문장 번호와 함께 알린다", () => {
    const checks = localChecks("today I went home.\nI am fine");
    expect(checks.map((c) => c.id)).toEqual(["lower-start", "no-end-punct"]);
    expect(checks[0]?.sentenceIndex).toBe(0);
    expect(checks[1]?.sentenceIndex).toBe(1);
    expect(checks[1]?.message).toContain("2번 문장");

    const second = localChecks("I am fine.\nI  like i.");
    expect(second.map((c) => c.id)).toEqual(["lower-i", "double-space"]);
    expect(second.every((c) => c.sentenceIndex === 1)).toBe(true);
    expect(second[0]?.message).toContain("2번 문장");
  });
});

describe("CHECKLIST", () => {
  it("체크리스트 6개가 있다", () => {
    expect(CHECKLIST).toHaveLength(6);
    expect(CHECKLIST.map((item) => item.id)).toEqual([
      "cap-start",
      "end-punct",
      "subject-verb",
      "tense",
      "articles",
      "plural",
    ]);
  });

  it("sanitizeSelfCheck는 아는 id만 중복 없이 남긴다", () => {
    expect(sanitizeSelfCheck(["tense", "tense", "unknown", 3, "plural"])).toEqual(["tense", "plural"]);
    expect(sanitizeSelfCheck("tense")).toEqual([]);
  });
});
