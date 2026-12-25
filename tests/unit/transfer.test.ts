import { describe, expect, it } from "vitest";
import type { Entry, Settings } from "../../src/domain/types";
import {
  buildExportPayload,
  countDuplicates,
  exportToJSON,
  exportToText,
  mergeImportedEntries,
  validateExportPayload,
} from "../../src/storage/transfer";

const SECRET_KEY = "AIza-SECRET-KEY-987654321";

const SETTINGS: Settings = {
  showQuestion: true,
  fontSize: "md",
  theme: "light",
  reducedMotion: false,
  model: "gemini-3.8-flash",
  storeKeyOnDevice: false,
  level: "normal",
  questionPack: "default",
};

function makeEntry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: "entry-1",
    date: "2026-12-25",
    title: "오늘의 기록",
    body: "Today I went to school. It was fun.",
    question: "오늘 가장 기억에 남는 일은?",
    selfCheck: ["cap-start", "end-punct"],
    finalText: "Today I went to school. It was really fun.",
    rewriteSource: "student",
    feedback: {
      sentences: [
        {
          original: "Today I went to school.",
          corrected: "Today I went to school.",
          changed: false,
          reason: "",
          alternatives: [],
          tags: [],
        },
        {
          original: "It was fun.",
          corrected: "It was really fun.",
          changed: true,
          reason: "really를 넣으면 기분이 더 잘 드러나요.",
          alternatives: ["It was a lot of fun."],
          tags: ["vocabulary"],
        },
      ],
      encouragement: "오늘 하루를 잘 표현했어요!",
      topTags: ["vocabulary"],
      model: "gemini-3.8-flash",
      promptVersion: 1,
      createdAt: 1700000000000,
    },
    feedbackStale: false,
    status: "rewritten",
    createdAt: 1700000000000,
    updatedAt: 1700000001000,
    rewriteCompletedAt: 1700000002000,
    ...overrides,
  };
}

describe("내보내기", () => {
  it("내보내기 페이로드에 entries·settings만 들어가고 API 키·초안·임시 값은 없다", () => {
    const entries = [makeEntry()];
    const settingsWithLeak = { ...SETTINGS, apiKey: SECRET_KEY } as Settings;
    const payload = buildExportPayload(entries, settingsWithLeak, new Date("2026-12-25T12:00:00.000Z"));

    expect(payload.format).toBe("english-diary-coach");
    expect(payload.version).toBe(1);
    expect(payload.exportedAt).toBe("2026-12-25T12:00:00.000Z");
    expect(payload.entries).toEqual(entries);
    expect(payload.settings).toEqual(SETTINGS);

    const json = exportToJSON(entries, settingsWithLeak, new Date("2026-12-25T12:00:00.000Z"));
    expect(json).not.toContain(SECRET_KEY);
    expect(json).not.toContain("apiKey");
    expect(json).not.toContain("draft");
    expect(Object.keys(payload).sort()).toEqual(["entries", "exportedAt", "format", "settings", "version"]);
    expect(Object.keys(payload.settings).sort()).toEqual([
      "fontSize",
      "level",
      "model",
      "questionPack",
      "reducedMotion",
      "showQuestion",
      "storeKeyOnDevice",
      "theme",
    ]);
  });

  it("텍스트 내보내기에 일기·다시 쓴 문장·첨삭 메모가 들어가고 키는 없다", () => {
    const text = exportToText([makeEntry()], new Date("2026-12-25T12:00:00.000Z"));
    expect(text).toContain("AI 영어일기 첨삭 노트");
    expect(text).toContain("2026-12-25 · 오늘의 기록");
    expect(text).toContain("Today I went to school. It was fun.");
    expect(text).toContain("Today I went to school. It was really fun.");
    expect(text).toContain("원문: It was fun.");
    expect(text).toContain("제안: It was really fun.");
    expect(text).toContain("점수·평가가 아닙니다");
    expect(text).not.toContain(SECRET_KEY);
  });
});

describe("가져오기 검증", () => {
  const validPayload = () =>
    JSON.parse(JSON.stringify(buildExportPayload([makeEntry()], SETTINGS, new Date("2026-12-25T12:00:00.000Z"))));

  it("정상 파일을 검증하고 왕복한다", () => {
    const result = validateExportPayload(validPayload());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.invalidCount).toBe(0);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({
      id: "entry-1",
      body: "Today I went to school. It was fun.",
      status: "rewritten",
      finalText: "Today I went to school. It was really fun.",
      feedbackStale: false,
    });
    expect(result.entries[0]?.feedback?.sentences[1]?.tags).toEqual(["vocabulary"]);
    expect(result.settings).toEqual(SETTINGS);
  });

  it("format·version·entries가 다르면 거부한다", () => {
    const wrongFormat = validPayload();
    wrongFormat.format = "other-app";
    expect(validateExportPayload(wrongFormat)).toMatchObject({ ok: false });

    const wrongVersion = validPayload();
    wrongVersion.version = 2;
    const v = validateExportPayload(wrongVersion);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.error).toContain("version 1");

    const noEntries = validPayload();
    delete noEntries.entries;
    expect(validateExportPayload(noEntries)).toMatchObject({ ok: false });

    expect(validateExportPayload(null)).toMatchObject({ ok: false });
    expect(validateExportPayload("string")).toMatchObject({ ok: false });
    expect(validateExportPayload([])).toMatchObject({ ok: false });
  });

  it("1,000개를 넘는 파일은 거부한다", () => {
    const payload = validPayload();
    payload.entries = Array.from({ length: 1001 }, (_, i) => ({ ...payload.entries[0], id: `e${i}` }));
    const result = validateExportPayload(payload);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("1,000개");
  });

  it("잘못된 항목은 건너뛰고 건수를 센다", () => {
    const payload = validPayload();
    payload.entries = [
      payload.entries[0],
      { ...payload.entries[0], id: "bad-date", date: "2026-13-40" },
      { ...payload.entries[0], id: "empty-body", body: "   " },
      { ...payload.entries[0], id: "too-long", body: "a".repeat(1501) },
      { ...payload.entries[0], id: "bad id", date: "2026-12-23" },
      { ...payload.entries[0], id: "ok-2", date: "2026-12-24", feedback: null, finalText: null, status: "saved" },
    ];
    const result = validateExportPayload(payload);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entries.map((e) => e.id)).toEqual(["entry-1", "ok-2"]);
    expect(result.invalidCount).toBe(4);
    expect(result.entries[1]?.status).toBe("saved");
    expect(result.entries[1]?.feedback).toBeNull();
  });

  it("본문과 첨삭 원문이 다르면 stale로 표시하고, safety 첨삭은 버린다", () => {
    const payload = validPayload();
    payload.entries[0].body = "Today I go to school. It was fun.";
    payload.entries[0].feedbackStale = false;
    const result = validateExportPayload(payload);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.entries[0]?.feedbackStale).toBe(true);

    const safety = validPayload();
    safety.entries[0].feedback = { safety: "concern", sentences: [], encouragement: "" };
    const safetyResult = validateExportPayload(safety);
    expect(safetyResult.ok).toBe(true);
    if (safetyResult.ok) {
      expect(safetyResult.entries[0]?.feedback).toBeNull();
      expect(safetyResult.entries[0]?.feedbackStale).toBe(false);
    }
  });

  it("설정은 아는 필드만 검증해 받아들이고 API 키 같은 값은 무시한다", () => {
    const payload = validPayload();
    payload.settings = {
      ...payload.settings,
      theme: "neon",
      fontSize: "xl",
      level: "challenge",
      questionPack: "study-pack",
      apiKey: SECRET_KEY,
      storeKeyOnDevice: "yes",
    };
    const result = validateExportPayload(payload);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.settings).toEqual({
      showQuestion: true,
      fontSize: "xl",
      reducedMotion: false,
      model: "gemini-3.8-flash",
      level: "challenge",
      questionPack: "study-pack",
    });
    expect(JSON.stringify(result.settings)).not.toContain(SECRET_KEY);
    expect(result.settings).not.toHaveProperty("apiKey");
    expect(result.settings).not.toHaveProperty("storeKeyOnDevice");
  });
});

describe("중복 id 처리", () => {
  const existing = [makeEntry({ id: "a", date: "2026-12-20" }), makeEntry({ id: "b", date: "2026-12-21" })];
  const incoming = [
    makeEntry({ id: "b", date: "2026-12-21", title: "가져온 b" }),
    makeEntry({ id: "c", date: "2026-12-22" }),
  ];

  it("건너뛰기 모드는 같은 id를 제외한다", () => {
    const result = mergeImportedEntries(existing, incoming, "skip");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.toPut.map((e) => e.id)).toEqual(["c"]);
    expect(result.duplicates).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.total).toBe(3);
  });

  it("덮어쓰기 모드는 같은 id를 포함한다", () => {
    const result = mergeImportedEntries(existing, incoming, "overwrite");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.toPut.map((e) => e.id)).toEqual(["b", "c"]);
    expect(result.toPut[0]?.title).toBe("가져온 b");
    expect(result.duplicates).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.total).toBe(3);
  });

  it("합친 결과가 1,000개를 넘으면 거부한다", () => {
    const almostFull = Array.from({ length: 999 }, (_, i) => makeEntry({ id: `existing-${i}` }));
    const twoNew = [makeEntry({ id: "new-1" }), makeEntry({ id: "new-2" })];
    const rejected = mergeImportedEntries(almostFull, twoNew, "overwrite");
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error).toContain("1,000개");

    const oneNew = [makeEntry({ id: "new-1" })];
    expect(mergeImportedEntries(almostFull, oneNew, "overwrite")).toMatchObject({ ok: true, total: 1000 });

    // 덮어쓰기는 전체 개수를 늘리지 않는다
    const overwriteExisting = [makeEntry({ id: "existing-0" })];
    expect(mergeImportedEntries(almostFull, overwriteExisting, "overwrite")).toMatchObject({
      ok: true,
      total: 999,
      duplicates: 1,
    });
  });

  it("countDuplicates는 겹치는 id 개수를 센다", () => {
    expect(countDuplicates(existing, incoming)).toBe(1);
    expect(countDuplicates(existing, [makeEntry({ id: "z" })])).toBe(0);
  });
});
