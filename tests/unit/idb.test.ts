import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createEntry } from "../../src/domain/entry-ops";
import type { Entry, Settings } from "../../src/domain/types";
import {
  clearIndexedDbData,
  countEntries,
  deleteEntry,
  getAllEntries,
  getEntry,
  getSettings,
  putEntries,
  putEntry,
  saveSettings,
} from "../../src/storage/idb";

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

function entry(id: string, date: string, now: number): Entry {
  return createEntry({
    id,
    date,
    title: `제목 ${id}`,
    body: `Body of ${id}.`,
    question: "",
    selfCheck: [],
    now,
  });
}

beforeEach(async () => {
  await clearIndexedDbData();
});

describe("IndexedDB 저장소", () => {
  it("일기를 저장·조회·수정·삭제한다", async () => {
    const a = entry("a", "2026-12-24", 100);
    const b = entry("b", "2026-12-25", 200);
    await putEntry(a);
    await putEntry(b);

    expect(await countEntries()).toBe(2);
    expect(await getEntry("a")).toEqual(a);
    expect((await getAllEntries()).map((e) => e.id)).toEqual(["b", "a"]);

    await putEntry({ ...a, title: "고친 제목", updatedAt: 300 });
    expect((await getEntry("a"))?.title).toBe("고친 제목");

    await deleteEntry("b");
    expect(await countEntries()).toBe(1);
    expect(await getEntry("b")).toBeUndefined();
  });

  it("여러 항목을 한 번에 저장하고 같은 날짜는 업데이트 순으로 정렬한다", async () => {
    await putEntries([
      entry("old", "2026-12-25", 100),
      entry("new", "2026-12-25", 500),
      entry("prev", "2026-12-24", 900),
    ]);
    expect((await getAllEntries()).map((e) => e.id)).toEqual(["new", "old", "prev"]);
  });

  it("설정을 app 키로 저장하고 읽는다 (API 키 필드 없음)", async () => {
    expect(await getSettings()).toBeNull();
    await saveSettings({ ...SETTINGS, theme: "dark", fontSize: "lg" });
    expect(await getSettings()).toEqual({ ...SETTINGS, theme: "dark", fontSize: "lg" });
  });

  it("전체 삭제는 일기와 설정을 모두 비운다", async () => {
    await putEntry(entry("a", "2026-12-25", 100));
    await saveSettings(SETTINGS);
    await clearIndexedDbData();
    expect(await countEntries()).toBe(0);
    expect(await getSettings()).toBeNull();
  });
});
