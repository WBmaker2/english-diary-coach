// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PromptPack } from "../../src/domain/types";
import { getWeeklyGoalCheck, setWeeklyGoalCheck, WEEKLY_GOAL_CHECK_KEY } from "../../src/storage/draft";
import {
  EXPRESSION_NOTES_KEY,
  addNote,
  clearNotes,
  readNotes,
  removeNote,
} from "../../src/storage/notes";
import {
  CUSTOM_PACKS_KEY,
  preparePackImport,
  readCustomPacks,
  upsertCustomPack,
  writeCustomPacks,
} from "../../src/storage/question-packs";
import {
  BACKUP_REMINDER_KEY,
  acknowledgeBackup,
  readBackupReminderCount,
  shouldShowBackupReminder,
} from "../../src/storage/reminders";
import { showPwaUpdateBanner } from "../../src/ui/pwa-update";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.body.textContent = "";
});

describe("백업 알림 기준", () => {
  it("30개 미만이면 알리지 않는다", () => {
    expect(shouldShowBackupReminder(0, null)).toBe(false);
    expect(shouldShowBackupReminder(29, null)).toBe(false);
    expect(readBackupReminderCount()).toBeNull();
  });

  it("처음 30개에 도달하면 알리고, 기준 이후 30개가 더 쌓이면 다시 알린다", () => {
    expect(shouldShowBackupReminder(30, null)).toBe(true);
    acknowledgeBackup(30);
    expect(readBackupReminderCount()).toBe(30);
    expect(shouldShowBackupReminder(30)).toBe(false);
    expect(shouldShowBackupReminder(59)).toBe(false);
    expect(shouldShowBackupReminder(60)).toBe(true);
    acknowledgeBackup(60);
    expect(shouldShowBackupReminder(60)).toBe(false);
    expect(shouldShowBackupReminder(89)).toBe(false);
    expect(shouldShowBackupReminder(90)).toBe(true);
  });

  it("기준보다 적었다가 다시 30개 이상이 되면 다시 알린다", () => {
    acknowledgeBackup(90);
    expect(shouldShowBackupReminder(31)).toBe(true);
    expect(shouldShowBackupReminder(10)).toBe(false);
  });

  it("망가진 저장 값은 없는 것으로 본다", () => {
    localStorage.setItem(BACKUP_REMINDER_KEY, "not-a-number");
    expect(readBackupReminderCount()).toBeNull();
    localStorage.setItem(BACKUP_REMINDER_KEY, "-5");
    expect(readBackupReminderCount()).toBeNull();
  });
});

describe("표현 노트 저장", () => {
  it("표현을 담고 중복은 추가하지 않는다", () => {
    const first = addNote({ text: " I had lunch with my friend. ", original: "친구랑 점심을 먹었다.", date: "2026-12-25" }, 1000);
    expect(first.added).toBe(true);
    expect(first.note.text).toBe("I had lunch with my friend.");
    const second = addNote({ text: "I had lunch with my friend.", original: "다른 원문", date: "2026-12-25" }, 2000);
    expect(second.added).toBe(false);
    expect(second.notes).toHaveLength(1);
    const third = addNote({ text: "I ate lunch with my friend.", original: "친구랑 점심을 먹었다.", date: "2026-12-25" }, 3000);
    expect(third.notes.map((n) => n.text)).toEqual([
      "I ate lunch with my friend.",
      "I had lunch with my friend.",
    ]);
    expect(readNotes()).toHaveLength(2);
    expect(localStorage.getItem(EXPRESSION_NOTES_KEY)).toContain("I ate lunch");
  });

  it("표현을 삭제하고 전체를 비운다", () => {
    const a = addNote({ text: "First expression", original: "", date: "2026-12-25" }, 1000);
    addNote({ text: "Second expression", original: "", date: "2026-12-24" }, 1500);
    const remaining = removeNote(a.note.id);
    expect(remaining.map((n) => n.text)).toEqual(["Second expression"]);
    clearNotes();
    expect(readNotes()).toEqual([]);
  });

  it("망가진 노트 데이터는 무시한다", () => {
    localStorage.setItem(EXPRESSION_NOTES_KEY, "{broken");
    expect(readNotes()).toEqual([]);
    localStorage.setItem(
      EXPRESSION_NOTES_KEY,
      JSON.stringify([{ id: "x", text: "", original: "", date: "", createdAt: 1 }, { bad: true }]),
    );
    expect(readNotes()).toEqual([]);
  });
});

describe("주간 목표 자기 체크", () => {
  it("주별로 체크를 저장하고 해제한다", () => {
    expect(getWeeklyGoalCheck("2026-12-14")).toBe(false);
    setWeeklyGoalCheck("2026-12-14", true);
    expect(getWeeklyGoalCheck("2026-12-14")).toBe(true);
    expect(getWeeklyGoalCheck("2026-12-21")).toBe(false);
    expect(JSON.parse(localStorage.getItem(WEEKLY_GOAL_CHECK_KEY) ?? "{}")).toEqual({ "2026-12-14": true });
    setWeeklyGoalCheck("2026-12-14", false);
    expect(getWeeklyGoalCheck("2026-12-14")).toBe(false);
    setWeeklyGoalCheck("not-a-date", true);
  });
});

describe("사용자 질문 팩 저장", () => {
  const candidate: PromptPack = {
    id: "our-class",
    name: "우리 반 질문",
    description: "선생님이 만든 질문",
    prompts: [
      { id: "our-class-q01", text: "질문 하나", level: "easy" },
      { id: "our-class-q02", text: "질문 둘", level: "normal" },
    ],
  };

  it("저장하고 다시 읽는다", () => {
    expect(readCustomPacks()).toEqual([]);
    writeCustomPacks([candidate]);
    expect(readCustomPacks()).toEqual([candidate]);
    expect(localStorage.getItem(CUSTOM_PACKS_KEY)).toContain("우리 반 질문");
  });

  it("내장 팩과 겹치면 새 사용자 id로 복사하고, 같은 사용자 팩은 덮어쓴다", () => {
    const builtinCopy = preparePackImport({ ...candidate, id: "default" }, []);
    expect(builtinCopy.renamed).toBe(true);
    expect(builtinCopy.overwrote).toBe(false);
    expect(builtinCopy.pack.id).toBe("custom-default");
    expect(builtinCopy.pack.prompts[0]?.id).toBe("custom-default-q01");

    const existing = preparePackImport(candidate, []);
    expect(existing.overwrote).toBe(false);
    expect(existing.pack.id).toBe("our-class");

    const overwrite = preparePackImport({ ...candidate, name: "바뀐 이름" }, [candidate]);
    expect(overwrite.overwrote).toBe(true);
    expect(overwrite.renamed).toBe(false);

    const upserted = upsertCustomPack([candidate], overwrite.pack);
    expect(upserted).toHaveLength(1);
    expect(upserted[0]?.name).toBe("바뀐 이름");
  });

  it("망가진 사용자 팩 항목은 건너뛴다", () => {
    localStorage.setItem(
      CUSTOM_PACKS_KEY,
      JSON.stringify([
        { id: "Bad ID", name: "x", description: "", prompts: [{ text: "q" }] },
        { id: "default", name: "내장과 충돌", description: "", prompts: [{ text: "q" }] },
        { id: "ok-pack", name: "정상", description: "", prompts: [{ text: "질문", level: "weird" }] },
        { id: "no-prompts", name: "질문 없음", description: "", prompts: [] },
      ]),
    );
    const packs = readCustomPacks();
    expect(packs).toHaveLength(1);
    expect(packs[0]).toMatchObject({ id: "ok-pack", name: "정상" });
    expect(packs[0]?.prompts[0]).toEqual({ id: "ok-pack-q01", text: "질문", level: "normal" });
  });
});

describe("PWA 업데이트 배너", () => {
  it("새 버전 배너를 띄우고 새로고침·나중에 버튼이 동작한다", async () => {
    const onReload = vi.fn();
    const banner = showPwaUpdateBanner(onReload);
    expect(document.getElementById("pwa-update-banner")).toBe(banner);
    expect(banner.getAttribute("role")).toBe("status");
    expect(banner.textContent).toContain("새 버전이 준비됐어요");

    // 중복 호출은 같은 배너를 돌려준다
    expect(showPwaUpdateBanner(onReload)).toBe(banner);

    const reload = banner.querySelector<HTMLButtonElement>("#pwa-update-reload")!;
    const later = banner.querySelector<HTMLButtonElement>("#pwa-update-later")!;
    reload.click();
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(reload.disabled).toBe(true);

    later.click();
    expect(document.getElementById("pwa-update-banner")).toBeNull();
  });
});
