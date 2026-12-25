import { clearApiKey } from "../ai/api-key";
import { DEFAULT_MODEL } from "../ai/prompt";
import { isValidISODate } from "../domain/dates";
import {
  BUILTIN_PACKS,
  DEFAULT_PACK_ID,
  isPromptLevel,
} from "../domain/prompts";
import type { Entry, Prompt, PromptPack, Settings } from "../domain/types";
import {
  clearDraft,
  DRAFT_KEY,
  PROMPT_CHOICE_KEY,
  WEEKLY_GOAL_CHECK_KEY,
  WEEKLY_GOAL_KEY,
} from "../storage/draft";
import {
  deleteEntries as idbDeleteEntries,
  clearIndexedDbData,
  deleteEntry as idbDeleteEntry,
  getAllEntries,
  getSettings,
  putEntries,
  putEntry,
  saveSettings,
} from "../storage/idb";
import { EXPRESSION_NOTES_KEY } from "../storage/notes";
import {
  CUSTOM_PACKS_KEY,
  preparePackImport,
  readCustomPacks,
  upsertCustomPack,
  writeCustomPacks,
  type PreparedPackImport,
} from "../storage/question-packs";
import { BACKUP_REMINDER_KEY } from "../storage/reminders";

export const DEFAULT_SETTINGS: Settings = {
  showQuestion: true,
  fontSize: "md",
  theme: "light",
  reducedMotion: false,
  model: DEFAULT_MODEL,
  storeKeyOnDevice: false,
  level: "normal",
  questionPack: DEFAULT_PACK_ID,
};

export function normalizeSettings(raw: unknown): Settings {
  const settings: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw !== "object" || raw === null) return settings;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.showQuestion === "boolean") settings.showQuestion = obj.showQuestion;
  if (obj.fontSize === "md" || obj.fontSize === "lg" || obj.fontSize === "xl") {
    settings.fontSize = obj.fontSize;
  }
  if (obj.theme === "light" || obj.theme === "dark") settings.theme = obj.theme;
  if (typeof obj.reducedMotion === "boolean") settings.reducedMotion = obj.reducedMotion;
  if (typeof obj.model === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(obj.model.trim())) {
    settings.model = obj.model.trim();
  }
  if (typeof obj.storeKeyOnDevice === "boolean") settings.storeKeyOnDevice = obj.storeKeyOnDevice;
  if (isPromptLevel(obj.level)) settings.level = obj.level;
  if (typeof obj.questionPack === "string" && /^[a-z0-9][a-z0-9-]{1,39}$/.test(obj.questionPack)) {
    settings.questionPack = obj.questionPack;
  }
  return settings;
}

/** html 데이터 속성과 테마 색 메타를 설정에 맞춘다 */
export function applyDisplaySettings(settings: Settings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.fontSize = settings.fontSize;
  root.dataset.reducedMotion = settings.reducedMotion ? "true" : "false";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", settings.theme === "dark" ? "#141a20" : "#1a5a70");
}

export function sortEntries(entries: Entry[]): Entry[] {
  return entries.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      b.updatedAt - a.updatedAt ||
      b.createdAt - a.createdAt,
  );
}

type StoreListener = () => void;

class AppStore {
  entries: Entry[] = [];
  settings: Settings = { ...DEFAULT_SETTINGS };
  customPacks: PromptPack[] = [];
  storageError: string | null = null;
  private listeners = new Set<StoreListener>();

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  async init(): Promise<void> {
    try {
      const [entries, rawSettings] = await Promise.all([getAllEntries(), getSettings()]);
      this.entries = sortEntries(entries);
      this.settings = normalizeSettings(rawSettings);
      this.storageError = null;
    } catch (error) {
      this.storageError =
        error instanceof Error ? error.message : "브라우저 저장소를 열지 못했어요.";
    }
    this.customPacks = readCustomPacks().filter(
      (pack) => !BUILTIN_PACKS.some((builtin) => builtin.id === pack.id),
    );
    if (!this.getAllPacks().some((pack) => pack.id === this.settings.questionPack)) {
      this.settings = { ...this.settings, questionPack: DEFAULT_PACK_ID };
    }
    applyDisplaySettings(this.settings);
    this.notify();
  }

  getEntry(id: string | null | undefined): Entry | undefined {
    if (!id) return undefined;
    return this.entries.find((entry) => entry.id === id);
  }

  /** 같은 날짜의 항목 중 가장 최근에 수정한 것 */
  entryByDate(date: string): Entry | undefined {
    return this.entries.find((entry) => entry.date === date);
  }

  entriesByDate(date: string): Entry[] {
    return this.entries.filter((entry) => entry.date === date);
  }

  getAllPacks(): PromptPack[] {
    return [...BUILTIN_PACKS, ...this.customPacks];
  }

  getPack(id: string | null | undefined): PromptPack | undefined {
    if (!id) return undefined;
    return this.getAllPacks().find((pack) => pack.id === id);
  }

  getActivePack(): PromptPack {
    return this.getPack(this.settings.questionPack) ?? BUILTIN_PACKS[0]!;
  }

  /** 현재 질문 팩 + 수준 모드에 맞는 질문 목록 */
  getPromptPool(level = this.settings.level): readonly Prompt[] {
    const pack = this.getActivePack();
    const prompts = pack.prompts.length > 0 ? pack.prompts : BUILTIN_PACKS[0]!.prompts;
    if (!level) return prompts;
    const matched = prompts.filter((prompt) => prompt.level === level);
    return matched.length > 0 ? matched : prompts;
  }

  async saveEntry(entry: Entry): Promise<void> {
    const existing = this.getEntry(entry.id);
    if (!existing && this.entries.length >= 1000) {
      throw new Error(
        "일기가 1,000개를 넘었어요. 설정의 ‘오래된 일기 정리’에서 오래된 일기를 정리한 뒤 저장해 주세요.",
      );
    }
    await putEntry(entry);
    if (existing) {
      this.entries = this.entries.map((item) => (item.id === entry.id ? entry : item));
    } else {
      this.entries.push(entry);
    }
    this.entries = sortEntries(this.entries);
    this.storageError = null;
    this.notify();
  }

  async importEntries(entriesToPut: readonly Entry[]): Promise<void> {
    await putEntries(entriesToPut);
    const byId = new Map(this.entries.map((entry) => [entry.id, entry]));
    for (const entry of entriesToPut) byId.set(entry.id, entry);
    this.entries = sortEntries([...byId.values()]);
    this.storageError = null;
    this.notify();
  }

  async deleteEntry(id: string): Promise<void> {
    await idbDeleteEntry(id);
    this.entries = this.entries.filter((entry) => entry.id !== id);
    this.notify();
  }

  async deleteEntries(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await idbDeleteEntries(ids);
    const removing = new Set(ids);
    this.entries = this.entries.filter((entry) => !removing.has(entry.id));
    this.notify();
  }

  async updateSettings(patch: Partial<Settings>): Promise<void> {
    const next = normalizeSettings({ ...this.settings, ...patch });
    if (!this.getAllPacks().some((pack) => pack.id === next.questionPack)) {
      next.questionPack = DEFAULT_PACK_ID;
    }
    await saveSettings(next);
    this.settings = next;
    applyDisplaySettings(next);
    this.notify();
  }

  /** 가져온 설정 중 화면 설정만 반영하고, 키 보관 위치 설정은 유지한다 */
  async applyImportedSettings(partial: Partial<Settings>): Promise<void> {
    const rest: Partial<Settings> = { ...partial };
    delete rest.storeKeyOnDevice;
    if (rest.questionPack && !this.getAllPacks().some((pack) => pack.id === rest.questionPack)) {
      delete rest.questionPack;
    }
    if (Object.keys(rest).length === 0) return;
    await this.updateSettings(rest);
  }

  /**
   * 사용자 질문 팩 추가/갱신.
   * 내장 팩과 id가 겹치면 새 사용자 id로 복사본을 만들고, 같은 사용자 id면 덮어쓴다.
   */
  async saveCustomPack(candidate: PromptPack, select = true): Promise<PreparedPackImport> {
    const prepared = preparePackImport(candidate, this.customPacks);
    const next = upsertCustomPack(this.customPacks, prepared.pack);
    writeCustomPacks(next);
    this.customPacks = next;
    if (select) {
      await this.updateSettings({ questionPack: prepared.pack.id });
    } else {
      this.notify();
    }
    return prepared;
  }

  async deleteCustomPack(id: string): Promise<void> {
    if (BUILTIN_PACKS.some((pack) => pack.id === id)) return;
    const next = this.customPacks.filter((pack) => pack.id !== id);
    writeCustomPacks(next);
    this.customPacks = next;
    if (this.settings.questionPack === id) {
      await this.updateSettings({ questionPack: DEFAULT_PACK_ID });
    } else {
      this.notify();
    }
  }

  async clearAllData(): Promise<void> {
    await clearIndexedDbData();
    clearApiKey();
    clearDraft();
    try {
      window.localStorage.removeItem(PROMPT_CHOICE_KEY);
      window.localStorage.removeItem(WEEKLY_GOAL_KEY);
      window.localStorage.removeItem(WEEKLY_GOAL_CHECK_KEY);
      window.localStorage.removeItem(DRAFT_KEY);
      window.localStorage.removeItem(CUSTOM_PACKS_KEY);
      window.localStorage.removeItem(EXPRESSION_NOTES_KEY);
      window.localStorage.removeItem(BACKUP_REMINDER_KEY);
    } catch {
      // ignore
    }
    this.entries = [];
    this.customPacks = [];
    this.settings = { ...DEFAULT_SETTINGS };
    applyDisplaySettings(this.settings);
    this.notify();
  }
}

export const store = new AppStore();

/** 날짜 문자열이 이상한 값이면 fallback으로 대체 */
export function safeDateParam(value: string | null, fallback: string): string {
  return value && isValidISODate(value) ? value : fallback;
}
