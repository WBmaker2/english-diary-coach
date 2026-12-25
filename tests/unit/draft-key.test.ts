// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  API_KEY_STORAGE_KEY,
  apiKeyHint,
  clearApiKey,
  getApiKeyLocation,
  getStoredApiKey,
  maskApiKey,
  moveApiKeyPersistence,
  saveApiKey,
} from "../../src/ai/api-key";
import {
  DRAFT_KEY,
  PROMPT_CHOICE_KEY,
  WEEKLY_GOAL_KEY,
  clearDraft,
  draftHasContent,
  getPromptChoice,
  getWeeklyGoal,
  prunePromptChoices,
  readDraft,
  readPromptChoices,
  saveDraft,
  setPromptChoice,
  setWeeklyGoal,
} from "../../src/storage/draft";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("API 키 저장", () => {
  const KEY = "AIzaTESTKEY1234567890";

  it("기본은 sessionStorage에만 저장한다", () => {
    expect(saveApiKey(KEY, false)).toBe(true);
    expect(sessionStorage.getItem(API_KEY_STORAGE_KEY)).toBe(KEY);
    expect(localStorage.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(getStoredApiKey()).toBe(KEY);
    expect(getApiKeyLocation()).toBe("session");
  });

  it("이 기기에 저장을 켜면 localStorage에만 저장한다", () => {
    saveApiKey(KEY, false);
    saveApiKey("AIzaSECONDKEY0987654321", true);
    expect(localStorage.getItem(API_KEY_STORAGE_KEY)).toBe("AIzaSECONDKEY0987654321");
    expect(sessionStorage.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(getApiKeyLocation()).toBe("local");
    expect(getStoredApiKey()).toBe("AIzaSECONDKEY0987654321");
  });

  it("보관 위치를 바꾸면 키를 옮기고 반대쪽은 지운다", () => {
    saveApiKey(KEY, false);
    expect(moveApiKeyPersistence(true)).toBe(true);
    expect(localStorage.getItem(API_KEY_STORAGE_KEY)).toBe(KEY);
    expect(sessionStorage.getItem(API_KEY_STORAGE_KEY)).toBeNull();

    expect(moveApiKeyPersistence(false)).toBe(true);
    expect(sessionStorage.getItem(API_KEY_STORAGE_KEY)).toBe(KEY);
    expect(localStorage.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(moveApiKeyPersistence(true)).toBe(true);
  });

  it("삭제하면 두 저장소 모두에서 사라진다", () => {
    localStorage.setItem(API_KEY_STORAGE_KEY, KEY);
    sessionStorage.setItem(API_KEY_STORAGE_KEY, KEY);
    clearApiKey();
    expect(localStorage.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem(API_KEY_STORAGE_KEY)).toBeNull();
    expect(getStoredApiKey()).toBe("");
    expect(getApiKeyLocation()).toBeNull();
    expect(moveApiKeyPersistence(true)).toBe(false);
  });

  it("빈 키는 저장하지 않는다", () => {
    expect(saveApiKey("   ", true)).toBe(false);
    expect(getStoredApiKey()).toBe("");
  });

  it("마스킹은 키 앞부분과 전체를 노출하지 않는다", () => {
    expect(maskApiKey(KEY)).toBe("••••••••7890");
    expect(maskApiKey(KEY)).not.toContain("AIza");
    expect(maskApiKey("short")).toBe("••••••••");
    expect(apiKeyHint(KEY)).toBe("끝 4자리 7890");
  });
});

describe("초안 저장", () => {
  it("초안을 저장하고 다시 읽고 삭제한다", () => {
    const draft = {
      date: "2026-12-25",
      title: "오늘의 기록",
      body: "Today I went to school.",
      question: "오늘 가장 기억에 남는 일은?",
      updatedAt: 123456,
      selfCheck: ["cap-start", "unknown"],
      editingId: null,
    };
    saveDraft(draft);
    expect(localStorage.getItem(DRAFT_KEY)).toContain("Today I went to school.");
    const loaded = readDraft();
    expect(loaded).toEqual({ ...draft, selfCheck: ["cap-start"] });
    expect(draftHasContent(loaded)).toBe(true);
    clearDraft();
    expect(readDraft()).toBeNull();
  });

  it("빈 초안은 내용이 없는 것으로 본다", () => {
    expect(
      draftHasContent({ date: "2026-12-25", title: "", body: "  ", question: "q", updatedAt: 1 }),
    ).toBe(false);
    expect(draftHasContent(null)).toBe(false);
  });

  it("망가진 초안 JSON은 무시한다", () => {
    localStorage.setItem(DRAFT_KEY, "{not json");
    expect(readDraft()).toBeNull();
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ date: "nope", title: "", body: "", question: "", updatedAt: 1 }));
    expect(readDraft()).toBeNull();
  });
});

describe("날짜별 질문 선택 (최근 7일)", () => {
  it("선택한 질문을 날짜별로 저장하고 7일이 지난 항목은 정리한다", () => {
    setPromptChoice("2026-12-25", "p05", "2026-12-25");
    setPromptChoice("2026-12-24", "p06", "2026-12-25");
    // 7일 밖의 날짜는 저장 즉시 정리된다
    setPromptChoice("2026-12-18", "p07", "2026-12-25");
    const choices = readPromptChoices();
    expect(choices).toEqual({ "2026-12-25": "p05", "2026-12-24": "p06" });
    expect(getPromptChoice("2026-12-25", "2026-12-25")).toBe("p05");
    expect(getPromptChoice("2026-12-18", "2026-12-25")).toBeNull();
    expect(Object.keys(JSON.parse(localStorage.getItem(PROMPT_CHOICE_KEY) ?? "{}"))).not.toContain("2026-12-18");
  });

  it("7일 전 경계는 남기고 8일 전은 버린다", () => {
    const pruned = prunePromptChoices(
      {
        "2026-12-19": "p01",
        "2026-12-18": "p02",
        "2026-12-25": "p03",
        "2026-12-26": "p04",
        "bad": "p05",
      },
      "2026-12-25",
    );
    expect(pruned).toEqual({ "2026-12-19": "p01", "2026-12-25": "p03" });
  });

  it("오늘이 지나면 오래된 선택은 조회되지 않는다", () => {
    setPromptChoice("2026-12-25", "p05", "2026-12-25");
    expect(getPromptChoice("2026-12-25", "2027-01-10")).toBeNull();
  });
});

describe("주간 목표 저장", () => {
  it("주 시작 날짜별로 목표를 저장하고 80자로 자른다", () => {
    setWeeklyGoal("2026-12-21", "가".repeat(100));
    expect(getWeeklyGoal("2026-12-21")).toHaveLength(80);
    expect(getWeeklyGoal("2026-12-28")).toBe("");
    setWeeklyGoal("not-a-date", "무시");
    setWeeklyGoal("2026-12-28", "  과거 시제 확인하기  ");
    expect(getWeeklyGoal("2026-12-28")).toBe("  과거 시제 확인하기  ");
    expect(localStorage.getItem(WEEKLY_GOAL_KEY)).toContain("2026-12-28");
  });
});
