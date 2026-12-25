import { describe, expect, it } from "vitest";
import { TAG_LIST } from "../../src/data/tags";
import {
  mergeClassSummaries,
  buildClassSummary,
  validateClassSummary,
} from "../../src/domain/class-summary";
import {
  buildCleanupOptions,
  selectEntriesOlderThan,
  selectOldestBeyond,
  selectOldestCount,
} from "../../src/domain/cleanup";
import { APP_VERSION, buildDiagnostics } from "../../src/domain/diagnostics";
import {
  allocateCustomPackId,
  buildPackShareUrl,
  decodePackFromUrl,
  encodePackForUrl,
  normalizePackObject,
  packToJsonFile,
  validatePackFile,
  withPackId,
} from "../../src/domain/pack-codec";
import {
  BUILTIN_PACKS,
  BUILTIN_PACK_IDS,
  DEFAULT_PACK_ID,
  LEVEL_GUIDE,
  PROMPTS,
  eligiblePrompts,
  nextPrompt,
  resolvePromptForDate,
} from "../../src/domain/prompts";
import { CHECKLIST } from "../../src/domain/self-check";
import { buildReportShareText, buildWeeklyReport, weeklyTagTrend } from "../../src/domain/stats";
import type { Entry, ErrorTag, Feedback, PromptPack, Settings, SentenceFeedback } from "../../src/domain/types";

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

function feedback(sentences: SentenceFeedback[]): Feedback {
  return {
    sentences,
    encouragement: "잘했어요!",
    topTags: [],
    model: "test-model",
    promptVersion: 1,
    createdAt: 1000,
  };
}

function entry(overrides: Partial<Entry> = {}): Entry {
  const now = Date.UTC(2026, 11, 25, 3);
  return {
    id: `id-${Math.random().toString(36).slice(2)}`,
    date: "2026-12-25",
    title: "비밀 제목",
    body: "Today I went to school. It was fun.",
    question: "오늘의 질문",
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

const NOW = new Date(2026, 11, 25, 12).getTime();

describe("질문 팩 데이터와 수준 모드", () => {
  it("내장 질문 팩 5종이 있고 각각 30문항이다", () => {
    expect(BUILTIN_PACKS).toHaveLength(5);
    expect(BUILTIN_PACK_IDS).toEqual(["default", "exam", "vacation", "travel", "career"]);
    const allIds = new Set<string>();
    const allTexts = new Set<string>();
    for (const pack of BUILTIN_PACKS) {
      expect(pack.prompts).toHaveLength(30);
      for (const prompt of pack.prompts) {
        expect(allIds.has(prompt.id)).toBe(false);
        allIds.add(prompt.id);
        expect(prompt.text.trim().length).toBeGreaterThan(0);
        expect(Array.from(prompt.text).length).toBeLessThanOrEqual(120);
        expect(["easy", "normal", "challenge"]).toContain(prompt.level);
        allTexts.add(`${pack.id}:${prompt.text}`);
      }
    }
    expect(PROMPTS).toHaveLength(30);
    expect(DEFAULT_PACK_ID).toBe("default");
  });

  it("수준 모드에 맞는 질문 풀만 사용하고, 해당 수준 질문이 없으면 전체를 쓴다", () => {
    const defaultPack = BUILTIN_PACKS[0]!;
    const easy = eligiblePrompts(defaultPack, "easy");
    const challenge = eligiblePrompts(defaultPack, "challenge");
    expect(easy.length).toBeGreaterThan(0);
    expect(easy.every((prompt) => prompt.level === "easy")).toBe(true);
    expect(challenge.every((prompt) => prompt.level === "challenge")).toBe(true);

    // easy 풀이 아닌 질문 id를 선택해 두어도 수준에 맞는 질문으로 시작
    const chosen = resolvePromptForDate("2026-12-25", "p01", null, {
      pack: defaultPack,
      level: "easy",
    });
    expect(chosen.level).toBe("easy");

    // 다음 질문은 easy 풀 안에서만 순환
    const firstEasy = easy[0]!;
    const next = nextPrompt("2026-12-25", firstEasy.id, { pack: defaultPack, level: "easy" });
    expect(next.id).toBe(easy[1]!.id);
    const wrapped = nextPrompt("2026-12-25", easy[easy.length - 1]!.id, {
      pack: defaultPack,
      level: "easy",
    });
    expect(wrapped.id).toBe(easy[0]!.id);

    // 사용자 팩에 easy 질문이 없으면 전체에서 고른다
    const custom: PromptPack = {
      id: "custom-test",
      name: "내 팩",
      description: "",
      prompts: [
        { id: "custom-test-q01", text: "질문 하나", level: "normal" },
        { id: "custom-test-q02", text: "질문 둘", level: "normal" },
      ],
    };
    expect(eligiblePrompts(custom, "easy")).toHaveLength(2);
    expect(resolvePromptForDate("2026-12-25", null, null, { pack: custom, level: "easy" }).id).toMatch(/^custom-test-q0[12]$/);
  });

  it("질문 팩 안에서 질문을 고르고, 저장된 일기의 질문을 우선 살린다", () => {
    const exam = BUILTIN_PACKS.find((pack) => pack.id === "exam")!;
    const picked = resolvePromptForDate("2026-12-25", exam.prompts[3]!.id, null, {
      pack: exam,
      level: exam.prompts[3]!.level,
    });
    expect(picked.id).toBe(exam.prompts[3]!.id);

    const fromSaved = resolvePromptForDate("2026-12-25", null, exam.prompts[5]!.text, {
      pack: exam,
      level: "easy",
    });
    expect(fromSaved.id).toBe(exam.prompts[5]!.id);

    // 다른 팩의 질문 id는 무시하고 현재 팩에서 고른다
    const otherPackPrompt = resolvePromptForDate("2026-12-25", "p01", null, { pack: exam, level: "normal" });
    expect(otherPackPrompt.id.startsWith("exam-")).toBe(true);

    // 팩에 없는 질문(과거 저장)은 그대로 유지
    const customSaved = resolvePromptForDate("2026-12-25", null, "우리 집에서 만든 질문", { pack: exam });
    expect(customSaved.text).toBe("우리 집에서 만든 질문");
  });

  it.each(["easy", "normal", "challenge"] as const)("수준 모드 %s 안내 문구가 있다", (level) => {
    expect(LEVEL_GUIDE[level].sentences.length).toBeGreaterThan(0);
    expect(LEVEL_GUIDE[level].tip.length).toBeGreaterThan(0);
  });
});

describe("질문 팩 파일·공유 링크 코덱", () => {
  const candidate = {
    id: "our-class",
    name: "우리 반 질문",
    description: "선생님이 만든 질문",
    prompts: [{ text: "오늘 급식은 어땠나요?", level: "easy" }, { text: "내일 기대되는 일은?" }],
  };

  it("질문 팩 객체를 검증하고 질문 id를 다시 붙인다", () => {
    const result = normalizePackObject(candidate);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pack.id).toBe("our-class");
    expect(result.pack.prompts).toEqual([
      { id: "our-class-q01", text: "오늘 급식은 어땠나요?", level: "easy" },
      { id: "our-class-q02", text: "내일 기대되는 일은?", level: "normal" },
    ]);
  });

  it("잘못된 질문 팩은 이유를 담아 거부한다", () => {
    const cases: [unknown, string][] = [
      [null, "형식"],
      [{ ...candidate, id: "Bad ID!" }, "id"],
      [{ ...candidate, name: "  " }, "이름"],
      [{ ...candidate, prompts: [] }, "1개 이상"],
      [{ ...candidate, prompts: Array.from({ length: 101 }, (_, i) => ({ text: `질문 ${i}` })) }, "100개"],
      [{ ...candidate, prompts: [{ text: "" }] }, "비어"],
      [{ ...candidate, prompts: [{ text: "가".repeat(121) }] }, "120자"],
    ];
    for (const [raw, expected] of cases) {
      const result = normalizePackObject(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain(expected);
    }
  });

  it("파일로 내보내고 다시 검증해 가져온다 (내장 팩은 사용자 id로 복사)", () => {
    const file = JSON.parse(packToJsonFile(withPackId(BUILTIN_PACKS[0]!, "default")));
    expect(file.format).toBe("english-diary-coach-pack");
    expect(file.version).toBe(1);
    expect(file.pack.id).toBe("custom-default");
    const validation = validatePackFile(file);
    expect(validation.ok).toBe(true);
    if (validation.ok) {
      expect(validation.pack.prompts).toHaveLength(30);
      expect(validation.pack.id).toBe("custom-default");
    }

    const customPack: PromptPack = {
      id: "our-class",
      name: "우리 반 질문",
      description: "",
      prompts: [{ id: "our-class-q01", text: "질문", level: "normal" }],
    };
    const file2 = JSON.parse(packToJsonFile(customPack, []));
    expect(file2.pack.id).toBe("our-class");

    expect(validatePackFile({ format: "other", version: 1, pack: candidate })).toMatchObject({ ok: false });
    expect(validatePackFile({ format: "english-diary-coach-pack", version: 2, pack: candidate })).toMatchObject({ ok: false });
  });

  it("한글 질문 팩을 공유 링크로 부호화·복호화한다", () => {
    const normalized = normalizePackObject(candidate);
    if (!normalized.ok) throw new Error("fixture invalid");
    const data = encodePackForUrl(normalized.pack);
    expect(data).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = decodePackFromUrl(data);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.pack.name).toBe("우리 반 질문");
      expect(decoded.pack.prompts.map((p) => p.text)).toEqual(["오늘 급식은 어땠나요?", "내일 기대되는 일은?"]);
    }
    expect(decodePackFromUrl(null)).toMatchObject({ ok: false });
    expect(decodePackFromUrl("!!!not-base64!!!")).toMatchObject({ ok: false });
    expect(decodePackFromUrl(encodePackForUrl({ ...normalized.pack, prompts: [] }))).toMatchObject({ ok: false });

    const url = buildPackShareUrl(normalized.pack, {
      origin: "https://example.test",
      pathname: "/english-diary-coach/",
    });
    expect(url.startsWith("https://example.test/english-diary-coach/#/pack?data=")).toBe(true);
  });

  it("내장 팩과 겹치지 않는 사용자 팩 id를 만든다", () => {
    expect(allocateCustomPackId("default", [])).toBe("custom-default");
    expect(allocateCustomPackId("default", ["custom-default"])).toBe("custom-default-2");
    expect(allocateCustomPackId("default", ["custom-default", "custom-default-2"])).toBe("custom-default-3");
  });
});

describe("오래된 일기 정리 선택", () => {
  it("1년 이상 지난 일기를 고른다", () => {
    const entries = [
      entry({ id: "old", date: "2025-12-25" }), // 365일 전 → 포함
      entry({ id: "young", date: "2025-12-26" }),
      entry({ id: "today", date: "2026-12-25" }),
    ];
    expect(selectEntriesOlderThan(entries, 365, NOW).map((e) => e.id)).toEqual(["old"]);
  });

  it("최근 N개만 남기고 오래된 일기와 가장 오래된 N개를 고른다", () => {
    const entries = [
      entry({ id: "d1", date: "2026-12-21" }),
      entry({ id: "d2", date: "2026-12-22" }),
      entry({ id: "d3", date: "2026-12-23" }),
      entry({ id: "d4", date: "2026-12-24" }),
    ];
    expect(selectOldestBeyond(entries, 2).map((e) => e.id)).toEqual(["d2", "d1"]);
    expect(selectOldestCount(entries, 2).map((e) => e.id)).toEqual(["d1", "d2"]);
    expect(selectOldestCount(entries, 0)).toEqual([]);
  });

  it("정리 선택지를 상황에 맞게 만든다", () => {
    expect(buildCleanupOptions([entry(), entry()], NOW)).toEqual([]);
    const hundredFive = Array.from({ length: 105 }, (_, i) =>
      entry({ id: `e${i}`, date: `2026-${String(((i % 12) + 1)).padStart(2, "0")}-01` }),
    );
    const options = buildCleanupOptions(hundredFive, nowWithNoOld());
    expect(options.some((o) => o.id === "oldest-100" && o.entries.length === 100)).toBe(true);
    expect(options.some((o) => o.id === "older-than-year")).toBe(false);

    const many = Array.from({ length: 505 }, (_, i) => entry({ id: `m${i}`, date: "2026-06-01" }));
    const manyOptions = buildCleanupOptions(many, nowWithNoOld());
    expect(manyOptions.find((o) => o.id === "keep-500")?.entries).toHaveLength(5);
    expect(manyOptions.find((o) => o.id === "oldest-100")?.entries).toHaveLength(100);
  });

  it("1년 이상 된 일기 선택지가 추가된다", () => {
    const entries = [entry({ id: "old", date: "2020-01-01" }), entry({ id: "new", date: "2026-12-25" })];
    const options = buildCleanupOptions(entries, NOW);
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ id: "older-than-year", label: "1년 이상 지난 일기 1개 정리" });
  });
});

function nowWithNoOld(): Date {
  return new Date(2026, 11, 25, 12);
}

describe("익명 반 요약", () => {
  const entries = [
    entry({
      id: "secret-id-1",
      date: "2026-12-24",
      title: "비밀 제목",
      body: "Today I go to school. It was fun.",
      status: "rewritten",
      finalText: "Today I went to school. It was fun.",
      feedback: feedback([sentence(["tense"]), sentence(["tense", "article"], { changed: true })]),
    }),
    entry({
      id: "secret-id-2",
      date: "2026-12-25",
      body: "I like pizza.",
      status: "saved",
      feedback: feedback([sentence(["plural"])]),
    }),
  ];

  it("제목·본문·id 없이 숫자와 태그만 담는다", () => {
    const summary = buildClassSummary(entries, new Date("2026-12-25T12:00:00.000Z"));
    expect(summary).toEqual({
      format: "english-diary-coach-class-summary",
      version: 1,
      generatedAt: "2026-12-25T12:00:00.000Z",
      entriesCount: 2,
      daysWritten: 2,
      sentenceCount: 3,
      rewrites: 1,
      tagCounts: [
        { tag: "tense", count: 2 },
        { tag: "article", count: 1 },
        { tag: "plural", count: 1 },
      ],
    });
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("비밀 제목");
    expect(serialized).not.toContain("Today I go to school");
    expect(serialized).not.toContain("secret-id");
  });

  it("요약을 검증하고 여러 개를 합친다", () => {
    const a = buildClassSummary(entries, new Date("2026-12-25T00:00:00.000Z"));
    const b = {
      ...a,
      entriesCount: 1,
      daysWritten: 1,
      sentenceCount: 2,
      rewrites: 0,
      tagCounts: [{ tag: "tense", count: 3 }, { tag: "tense", count: 1 }, { tag: "punctuation", count: 2 }],
    };
    const validated = validateClassSummary(b);
    expect(validated?.tagCounts).toEqual([
      { tag: "tense", count: 4 },
      { tag: "punctuation", count: 2 },
    ]);

    const merged = mergeClassSummaries([a, validated!]);
    expect(merged).toMatchObject({
      summaries: 2,
      entriesCount: 3,
      daysWritten: 3,
      sentenceCount: 5,
      rewrites: 1,
    });
    expect(merged.tagCounts[0]).toEqual({ tag: "tense", count: 6 });

    expect(validateClassSummary(null)).toBeNull();
    expect(validateClassSummary({ ...a, format: "other" })).toBeNull();
    expect(validateClassSummary({ ...a, version: 2 })).toBeNull();
    expect(validateClassSummary({ ...a, entriesCount: -1 })).toBeNull();
    expect(validateClassSummary({ ...a, tagCounts: [{ tag: "unknown", count: 1 }] })).toBeNull();
  });
});

describe("진단 정보", () => {
  it("일기 내용·키 없이 설정과 환경 요약만 만든다", () => {
    const settings: Settings = {
      showQuestion: true,
      fontSize: "xl",
      theme: "dark",
      reducedMotion: true,
      model: "gemini-3.8-flash",
      storeKeyOnDevice: true,
      level: "challenge",
      questionPack: "exam",
    };
    const text = buildDiagnostics({
      entriesCount: 12,
      settings,
      online: true,
      userAgent: "TestBrowser/1.0 " + "x".repeat(300),
      language: "ko-KR",
      customPackCount: 2,
      storageError: null,
      now: new Date("2026-12-25T12:00:00.000Z"),
    });
    const parsed = JSON.parse(text);
    expect(parsed).toMatchObject({
      app: "english-diary-coach",
      version: APP_VERSION,
      generatedAt: "2026-12-25T12:00:00.000Z",
      entriesCount: 12,
      customPackCount: 2,
      online: true,
      language: "ko-KR",
      settings: {
        fontSize: "xl",
        theme: "dark",
        level: "challenge",
        questionPack: "exam",
      },
    });
    expect(APP_VERSION).toBe("1.1.0");
    expect(parsed.userAgent.length).toBeLessThanOrEqual(180);
    expect(text).not.toContain("apiKey");
    expect(text).not.toContain("storeKeyOnDevice");
    expect(parsed.settings).not.toHaveProperty("storeKeyOnDevice");
  });
});

describe("8주 태그 추이와 공유 텍스트", () => {
  it("최근 8주를 오래된 주 → 이번 주 순서로 집계하고 stale은 뺀다", () => {
    const entries = [
      entry({
        date: "2026-12-24",
        feedback: feedback([sentence(["tense"]), sentence(["article"])]),
      }),
      entry({
        date: "2026-12-14", // 지난주
        feedback: feedback([sentence(["tense"]), sentence(["tense"])]),
      }),
      entry({
        date: "2026-11-02", // 8주 전 주(10/26~11/1) 다음 주 → 포함
        feedback: feedback([sentence(["plural"])]),
      }),
      entry({
        date: "2026-10-25", // 8주 창 밖
        feedback: feedback([sentence(["spelling"])]),
      }),
      entry({
        date: "2026-12-23",
        feedback: feedback([sentence(["vocabulary"])]),
        feedbackStale: true,
      }),
    ];
    const trend = weeklyTagTrend(entries, 8, NOW);
    expect(trend).toHaveLength(8);
    expect(trend[0]?.weekStart).toBe("2026-11-02");
    expect(trend[7]?.weekStart).toBe("2026-12-21");
    expect(trend[7]?.weekEnd).toBe("2026-12-27");
    expect(trend[7]?.counts).toEqual([
      { tag: "tense", count: 1 },
      { tag: "article", count: 1 },
    ]);
    expect(trend[7]?.total).toBe(2);
    expect(trend[6]?.counts).toEqual([{ tag: "tense", count: 2 }]);
    expect(trend[0]?.counts).toEqual([{ tag: "plural", count: 1 }]);
    expect(trend.flatMap((w) => w.counts).some((c) => c.tag === "spelling" || c.tag === "vocabulary")).toBe(false);
  });

  it("주간 리포트 공유 텍스트에 요약·예시·목표·면책이 들어간다", () => {
    const weekStart = new Date(2026, 11, 21);
    const report = buildWeeklyReport(
      [
        entry({
          date: "2026-12-22",
          body: "I go school. It fun.",
          status: "rewritten",
          finalText: "I went to school. It was fun.",
          feedback: feedback([
            sentence(["tense"], { original: "I go school.", corrected: "I went to school." }),
            sentence(["article"], { original: "It fun.", corrected: "It was fun." }),
          ]),
        }),
      ],
      weekStart,
      "과거 시제 확인하기",
    );
    const text = buildReportShareText(report);
    expect(text).toContain("2026-12-21 ~ 2026-12-27");
    expect(text).toContain("쓴 날 1/7일");
    expect(text).toContain("시제");
    expect(text).toContain("전: I go school.");
    expect(text).toContain("후: I went to school.");
    expect(text).toContain("다음 주 목표: 과거 시제 확인하기");
    expect(text).toContain("참고용이며 점수·평가가 아닙니다");

    const empty = buildReportShareText(buildWeeklyReport([], weekStart, ""));
    expect(empty).toContain("이번 주에는 새로 반복된 실수가 없어요");
  });
});

describe("오류 태그 연습 문장과 자가 점검 도움말", () => {
  it("모든 태그에 연습 문장 3개가 있다", () => {
    expect(TAG_LIST).toHaveLength(10);
    for (const tag of TAG_LIST) {
      expect(tag.practice).toHaveLength(3);
      expect(tag.practice.every((line) => line.trim().length > 0)).toBe(true);
    }
  });

  it("체크리스트 6개에 각각 도움말이 있다", () => {
    expect(CHECKLIST).toHaveLength(6);
    for (const item of CHECKLIST) {
      expect(item.help.length).toBeGreaterThan(5);
    }
  });
});
