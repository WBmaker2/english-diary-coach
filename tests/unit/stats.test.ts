import { describe, expect, it } from "vitest";
import { buildWeeklyReport, streakDays, tagCounts, thisWeekSummary, topTags } from "../../src/domain/stats";
import type { Entry, ErrorTag, Feedback, SentenceFeedback } from "../../src/domain/types";

function sentence(tags: ErrorTag[], overrides: Partial<SentenceFeedback> = {}): SentenceFeedback {
  return {
    original: "Original sentence.",
    corrected: "Corrected sentence.",
    changed: true,
    reason: "이유",
    alternatives: [],
    tags,
    ...overrides,
  };
}

function feedback(sentences: SentenceFeedback[], extra: Partial<Feedback> = {}): Feedback {
  return {
    sentences,
    encouragement: "잘했어요!",
    topTags: [],
    model: "test-model",
    promptVersion: 1,
    createdAt: 1000,
    ...extra,
  };
}

function entry(overrides: Partial<Entry> = {}): Entry {
  const now = Date.UTC(2026, 11, 25, 3);
  return {
    id: `id-${Math.random().toString(36).slice(2)}`,
    date: "2026-12-25",
    title: "",
    body: "Today I went to school. It was fun.",
    question: "",
    selfCheck: [],
    finalText: null,
    rewriteSource: null,
    feedback: null,
    feedbackStale: false,
    status: "saved",
    createdAt: now,
    updatedAt: now,
    rewriteCompletedAt: null,
    ...overrides,
  };
}

const NOW = new Date(2026, 11, 25, 12, 0, 0).getTime(); // 2026-12-25 낮 (로컬)

describe("topTags / tagCounts", () => {
  it("문장 태그 빈도를 세고 문장당 같은 태그는 1회만 센다", () => {
    const e = entry({
      date: "2026-12-24",
      feedback: feedback([
        sentence(["tense", "tense", "article"]),
        sentence(["tense"]),
        sentence(["plural", "article"]),
      ]),
    });
    const counts = tagCounts([e], 30, NOW);
    expect(counts).toEqual([
      { tag: "tense", count: 2 },
      { tag: "article", count: 2 },
      { tag: "plural", count: 1 },
    ]);
    // 동점이면 TAG_LIST 순서(tense → article)
    expect(topTags([e], 30, NOW).map((t) => t.tag)).toEqual(["tense", "article", "plural"]);
  });

  it("상위 3개만 돌려주고 많이 나온 순으로 정렬한다", () => {
    const e = entry({
      date: "2026-12-24",
      feedback: feedback([
        sentence(["article"]),
        sentence(["article"]),
        sentence(["article"]),
        sentence(["tense"]),
        sentence(["tense"]),
        sentence(["plural"]),
        sentence(["preposition"]),
      ]),
    });
    expect(topTags([e], 30, NOW)).toEqual([
      { tag: "article", count: 3 },
      { tag: "tense", count: 2 },
      { tag: "preposition", count: 1 },
    ]);
    expect(tagCounts([e], 30, NOW)).toHaveLength(4);
  });

  it("stale 첨삭과 safety 응답, 첨삭 없는 일기는 제외한다", () => {
    const entries = [
      entry({
        date: "2026-12-20",
        feedback: feedback([sentence(["tense"])]),
        feedbackStale: true,
      }),
      entry({
        date: "2026-12-20",
        feedback: feedback([], { safety: "concern" }),
      }),
      entry({ date: "2026-12-20", feedback: null }),
      entry({ date: "2026-12-20", feedback: feedback([sentence(["article"])]) }),
    ];
    expect(tagCounts(entries, 30, NOW)).toEqual([{ tag: "article", count: 1 }]);
  });

  it("최근 30일 경계를 로컬 날짜로 계산한다 (오늘 포함)", () => {
    const make = (date: string, tag: ErrorTag) =>
      entry({ date, feedback: feedback([sentence([tag])]) });
    const edges = [
      make("2026-11-26", "tense"), // 29일 전 → 포함
      make("2026-11-25", "plural"), // 30일 전 → 제외
      make("2026-12-25", "article"), // 오늘 → 포함
      make("2026-12-26", "spelling"), // 미래 → 제외
    ];
    expect(tagCounts(edges, 30, NOW)).toEqual([
      { tag: "tense", count: 1 },
      { tag: "article", count: 1 },
    ]);
  });

  it("첨삭이 없으면 빈 배열을 돌려준다", () => {
    expect(tagCounts([], 30, NOW)).toEqual([]);
    expect(topTags([entry()], 30, NOW)).toEqual([]);
  });
});

describe("buildWeeklyReport", () => {
  const weekStart = new Date(2026, 11, 21, 0, 0, 0); // 월요일

  it("월~일 경계와 대상 상태(saved/rewritten)를 지킨다", () => {
    const entries = [
      entry({ id: "prev-sun", date: "2026-12-20", status: "saved" }),
      entry({ id: "mon", date: "2026-12-21", status: "saved" }),
      entry({ id: "wed", date: "2026-12-23", status: "rewritten", finalText: "Today I went to school. It was fun." }),
      entry({ id: "sun", date: "2026-12-27", status: "saved" }),
      entry({ id: "next-mon", date: "2026-12-28", status: "saved" }),
      entry({ id: "draft-in-week", date: "2026-12-22", status: "draft" }),
      entry({ id: "feedback-only", date: "2026-12-24", status: "feedbackOnly" }),
    ];
    const report = buildWeeklyReport(entries, weekStart, "  과거 시제 확인하기  ");
    expect(report.weekStart).toBe("2026-12-21");
    expect(report.weekEnd).toBe("2026-12-27");
    expect(report.daysWritten).toBe(3); // 21, 23, 27
    expect(report.sentenceCount).toBe(6); // 2문장 × 3편
    expect(report.rewrites).toBe(1);
    expect(report.goal).toBe("과거 시제 확인하기");
    expect(report.topTags).toEqual([]);
    expect(report.examples).toEqual([]);
  });

  it("topTags 상위 3개와 다시 쓰기 예시 1~2쌍을 만든다", () => {
    const e1 = entry({
      id: "e1",
      date: "2026-12-21",
      body: "Today I go to school. I am happy.",
      status: "rewritten",
      finalText: "Today I went to school. I was happy.",
      rewriteCompletedAt: 123,
      feedback: feedback([
        sentence(["tense"], {
          original: "Today I go to school.",
          corrected: "Today I went to school.",
        }),
        sentence(["tense", "article"], {
          original: "I am happy.",
          corrected: "I was happy.",
        }),
      ]),
    });
    const e2 = entry({
      id: "e2",
      date: "2026-12-22",
      body: "I ate lunch. I played soccer.",
      status: "saved",
      finalText: null,
      feedback: feedback([
        sentence([], {
          original: "I ate lunch.",
          corrected: "I ate lunch.",
          changed: false,
        }),
        sentence(["plural", "article"], {
          original: "I played soccer.",
          corrected: "I played soccer with my friends.",
        }),
      ]),
    });
    const e3 = entry({
      id: "e3",
      date: "2026-12-23",
      body: "I read book. It was good. I slept early.",
      status: "saved",
      feedback: feedback([
        sentence(["article"], { original: "I read book.", corrected: "I read a book." }),
        sentence([], { original: "It was good.", corrected: "It was good.", changed: false }),
        sentence([], { original: "I slept early.", corrected: "I slept early.", changed: false }),
      ]),
    });
    const stale = entry({
      id: "stale",
      date: "2026-12-27",
      feedback: feedback([sentence(["vocabulary"], { original: "Old text." })]),
      feedbackStale: true,
    });

    const report = buildWeeklyReport([e1, e2, e3, stale], weekStart, "");
    expect(report.daysWritten).toBe(4); // stale이어도 저장된 일기라 작성 일수에는 포함
    expect(report.rewrites).toBe(1);
    expect(report.examples).toEqual([
      { before: "Today I go to school.", after: "Today I went to school." },
      { before: "I am happy.", after: "I was happy." },
    ]);
    expect(report.topTags).toEqual([
      { tag: "article", count: 3 },
      { tag: "tense", count: 2 },
      { tag: "plural", count: 1 },
    ]);
  });

  it("다시 쓰기 문장이 없으면 첨삭 문장을 예시로 쓰고, 최종문이 한 덩어리면 1쌍만 만든다", () => {
    const noRewrite = entry({
      id: "a",
      date: "2026-12-21",
      body: "I go school. It fun.",
      status: "saved",
      feedback: feedback([
        sentence(["tense", "article"], { original: "I go school.", corrected: "I went to school." }),
        sentence(["article"], { original: "It fun.", corrected: "It was fun." }),
      ]),
    });
    expect(buildWeeklyReport([noRewrite], weekStart, "").examples).toEqual([
      { before: "I go school.", after: "I went to school." },
      { before: "It fun.", after: "It was fun." },
    ]);

    const wholeFinal = entry({
      id: "b",
      date: "2026-12-22",
      body: "I go school. It fun.",
      status: "rewritten",
      finalText: "I went to school and it was really fun today.",
      feedback: noRewrite.feedback,
    });
    const report = buildWeeklyReport([wholeFinal], weekStart, "");
    expect(report.examples).toEqual([
      { before: "I go school.", after: "I went to school and it was really fun today." },
    ]);
  });

  it("데이터가 없으면 0과 빈 목록을 돌려주고, 목표는 80자로 자른다", () => {
    const report = buildWeeklyReport([], weekStart, "가".repeat(100));
    expect(report).toMatchObject({
      weekStart: "2026-12-21",
      weekEnd: "2026-12-27",
      daysWritten: 0,
      sentenceCount: 0,
      rewrites: 0,
      topTags: [],
      examples: [],
    });
    expect(report.goal).toHaveLength(80);
  });

  it("월요일이 아닌 날짜를 넘겨도 그 주 월요일 기준으로 계산한다", () => {
    const report = buildWeeklyReport([], new Date(2026, 11, 25), ""); // 금요일
    expect(report.weekStart).toBe("2026-12-21");
    expect(report.weekEnd).toBe("2026-12-27");
  });
});

describe("이번 주 요약과 연속 작성 일수", () => {
  it("이번 주 작성 편수·다시 쓰기 수를 센다", () => {
    const entries = [
      entry({ date: "2026-12-20", status: "saved" }),
      entry({ date: "2026-12-21", status: "saved" }),
      entry({ date: "2026-12-23", status: "rewritten", finalText: "x" }),
      entry({ date: "2026-12-24", status: "draft" }),
    ];
    const summary = thisWeekSummary(entries, NOW);
    expect(summary).toMatchObject({ startISO: "2026-12-21", endISO: "2026-12-27", entries: 2, days: 2, rewrites: 1 });
  });

  it("오늘부터 거꾸로 이어진 연속 일수를 센다", () => {
    const entries = [
      entry({ date: "2026-12-25" }),
      entry({ date: "2026-12-24" }),
      entry({ date: "2026-12-23" }),
      entry({ date: "2026-12-21" }),
    ];
    expect(streakDays(entries, "2026-12-25")).toBe(3);
    // 오늘 아직 안 썼으면 어제까지 이어진 연속을 센다
    expect(streakDays(entries, "2026-12-26")).toBe(3);
    // 어제도 없으면 0
    expect(streakDays(entries, "2026-12-27")).toBe(0);
    expect(streakDays([], "2026-12-25")).toBe(0);
    // 같은 날 여러 편은 하루로 센다
    expect(streakDays([entry({ date: "2026-12-25" }), entry({ date: "2026-12-25" })], "2026-12-25")).toBe(1);
  });
});
