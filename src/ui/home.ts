import type { ViewContext, ViewResult } from "../app/router";
import { store } from "../app/store";
import { formatKoDate, formatShortDate, todayISO } from "../domain/dates";
import {
  DEFAULT_PACK_ID,
  LEVEL_GUIDE,
  LEVEL_LABEL,
  nextPrompt,
  resolvePromptForDate,
} from "../domain/prompts";
import { streakDays, thisWeekSummary } from "../domain/stats";
import type { Entry } from "../domain/types";
import { draftHasContent, getPromptChoice, readDraft, setPromptChoice } from "../storage/draft";
import { acknowledgeBackup, shouldShowBackupReminder } from "../storage/reminders";
import { entryBadges, entryDisplayTitle } from "./badges";
import { h } from "./dom";
import { icon } from "./icons";
import { flashBanner, homeHeader, mainEl } from "./layout";
import { openSelfCheckGuide } from "./self-check-panel";
import { openUpdateLog } from "./updatelog";

function snippet(text: string, max = 90): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(oneLine);
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : oneLine;
}

function statItem(label: string, value: string): HTMLElement {
  return h("div", { class: "stat" }, h("dt", { text: label }), h("dd", { text: value }));
}

function recentRow(entry: Entry): HTMLElement {
  return h(
    "li",
    { class: "recent-row" },
    h(
      "a",
      { class: "recent-link", href: `#/history?open=${encodeURIComponent(entry.id)}` },
      h("span", { class: "recent-date", text: formatShortDate(entry.date) }),
      h(
        "span",
        { class: "recent-main" },
        h("span", { class: "recent-title", text: entryDisplayTitle(entry) }),
        h("span", { class: "recent-snippet", text: snippet(entry.body, 64) }),
      ),
      h("span", { class: "badge-row recent-badges" }, ...entryBadges(entry)),
    ),
  );
}

export function mountHome(ctx: ViewContext): ViewResult {
  const now = new Date();
  const today = todayISO(now);
  const todayEntry = store.entryByDate(today);
  const draft = readDraft();
  const usableDraft = draftHasContent(draft) ? draft : null;
  const showQuestion = store.settings.showQuestion;

  const chosenId = getPromptChoice(today, today);
  const level = store.settings.level;
  const activePack = store.getActivePack();
  let currentPrompt = resolvePromptForDate(today, chosenId, todayEntry?.question, {
    pack: activePack,
    level,
  });

  const questionLive = h("span", { class: "sr-only", "aria-live": "polite" });
  const levelChip = h("span", { class: "level-chip", text: LEVEL_LABEL[currentPrompt.level] });
  const questionEl = h("h1", {
    class: "hero-question",
    id: "home-question",
    "data-view-heading": "true",
    tabIndex: -1,
    text: currentPrompt.text,
  });

  let promptCard: HTMLElement;
  if (showQuestion) {
    promptCard = h(
      "section",
      { class: "prompt-card", "aria-labelledby": "home-question" },
      h(
        "div",
        { class: "prompt-meta" },
        h("p", { class: "eyebrow", text: `오늘의 질문 · ${formatKoDate(today)} ${["일", "월", "화", "수", "목", "금", "토"][now.getDay()]}요일` }),
        levelChip,
      ),
      questionEl,
      h(
        "div",
        { class: "prompt-actions" },
        h(
          "button",
          {
            type: "button",
            class: "btn btn-secondary btn-small",
            onclick: () => {
              const next = nextPrompt(today, currentPrompt.id, { pack: activePack, level });
              currentPrompt = next;
              setPromptChoice(today, next.id, today);
              questionEl.textContent = next.text;
              levelChip.textContent = LEVEL_LABEL[next.level];
              questionLive.textContent = `질문을 바꿨어요. ${next.text}`;
            },
          },
          icon("refresh", 16),
          h("span", { text: "질문 바꾸기" }),
        ),
        questionLive,
      ),
    );
  } else {
    promptCard = h(
      "section",
      { class: "prompt-card prompt-card-plain", "aria-labelledby": "home-question" },
      h("p", { class: "eyebrow", text: `오늘의 기록 · ${formatKoDate(today)}` }),
      h("h1", {
        class: "home-heading",
        id: "home-question",
        "data-view-heading": "true",
        tabIndex: -1,
        text: "오늘의 영어일기",
      }),
      h("p", { class: "prompt-hidden-note", text: "오늘의 질문은 설정에서 다시 보여 줄 수 있어요." }),
    );
  }

  const levelGuide = LEVEL_GUIDE[level] ?? LEVEL_GUIDE.normal;
  const studyGuide = h(
    "p",
    { class: "study-guide", id: "study-guide" },
    icon("target", 16),
    h("span", {
      text: `${activePack.id !== DEFAULT_PACK_ID ? `질문 팩 ‘${activePack.name}’ · ` : ""}쓰기 수준 ${levelGuide.label} · ${levelGuide.sentences} 추천 — ${levelGuide.tip}`,
    }),
  );

  const guideButton = (extraClass = "btn btn-ghost") =>
    h(
      "button",
      { type: "button", class: extraClass, onclick: () => void openSelfCheckGuide() },
      icon("info", 18),
      h("span", { text: "자가 점검 안내" }),
    );

  let todayCard: HTMLElement;
  if (todayEntry) {
    todayCard = h(
      "section",
      { class: "today-card card is-done", "aria-labelledby": "today-card-title" },
      h(
        "div",
        { class: "today-card-top" },
        h("p", { class: "eyebrow", text: "오늘의 일기" }),
        h("div", { class: "badge-row" }, ...entryBadges(todayEntry)),
      ),
      h("h2", { class: "today-title", id: "today-card-title", text: entryDisplayTitle(todayEntry) }),
      h("p", { class: "today-preview", text: snippet(todayEntry.body, 140) }),
      h(
        "div",
        { class: "today-actions" },
        h(
          "a",
          { class: "btn btn-primary btn-pulse", href: `#/write?id=${encodeURIComponent(todayEntry.id)}` },
          icon("pencil", 18),
          h("span", { text: "오늘 일기 이어서 쓰기" }),
        ),
        todayEntry.feedback && !todayEntry.feedbackStale
          ? h(
              "a",
              { class: "btn btn-secondary", href: `#/feedback?id=${encodeURIComponent(todayEntry.id)}` },
              icon("sparkles", 18),
              h("span", { text: "첨삭 결과 보기" }),
            )
          : null,
        guideButton(),
      ),
    );
  } else if (usableDraft) {
    const resumeHref = usableDraft.editingId
      ? `#/write?id=${encodeURIComponent(usableDraft.editingId)}`
      : `#/write?date=${encodeURIComponent(usableDraft.date)}`;
    todayCard = h(
      "section",
      { class: "today-card card has-draft", "aria-labelledby": "today-card-title" },
      h("p", { class: "eyebrow", text: `임시 저장된 글 · ${formatKoDate(usableDraft.date)}` }),
      h("h2", {
        class: "today-title",
        id: "today-card-title",
        text: usableDraft.title.trim() || "쓰던 일기를 이어서 마저 써 볼까요?",
      }),
      h("p", { class: "today-preview", text: snippet(usableDraft.body || "본문이 아직 비어 있어요.", 140) }),
      h(
        "div",
        { class: "today-actions" },
        h(
          "a",
          { class: "btn btn-primary btn-pulse", href: resumeHref },
          icon("pencil", 18),
          h("span", { text: "이어서 쓰기" }),
        ),
        usableDraft.date !== today && !usableDraft.editingId
          ? h(
              "a",
              { class: "btn btn-secondary", href: `#/write?date=${encodeURIComponent(today)}` },
              icon("plus", 18),
              h("span", { text: "새 오늘 일기 쓰기" }),
            )
          : null,
        guideButton(),
      ),
    );
  } else {
    todayCard = h(
      "section",
      { class: "today-card card is-empty", "aria-labelledby": "today-card-title" },
      h("p", { class: "eyebrow", text: "오늘의 일기" }),
      h("h2", { class: "today-title", id: "today-card-title", text: "오늘 일기는 아직 비어 있어요" }),
      h("p", {
        class: "today-preview",
        text: "3문장이면 충분해요. 영어가 막히면 한국어를 섞어 써도 괜찮고, AI 없이 자가 점검만으로도 저장할 수 있어요.",
      }),
      h(
        "div",
        { class: "today-actions" },
        h(
          "a",
          { class: "btn btn-primary btn-pulse", href: `#/write?date=${encodeURIComponent(today)}` },
          icon("pencil", 18),
          h("span", { text: "오늘 일기 쓰기" }),
        ),
        guideButton(),
      ),
    );
  }

  let otherDraftNotice: HTMLElement | null = null;
  if (
    todayEntry &&
    usableDraft &&
    usableDraft.editingId !== todayEntry.id &&
    usableDraft.date !== today
  ) {
    const resumeHref = usableDraft.editingId
      ? `#/write?id=${encodeURIComponent(usableDraft.editingId)}`
      : `#/write?date=${encodeURIComponent(usableDraft.date)}`;
    otherDraftNotice = h(
      "p",
      { class: "draft-notice" },
      icon("clock", 15),
      h("span", { text: `${formatKoDate(usableDraft.date)}에 임시 저장한 글이 있어요. ` }),
      h("a", { href: resumeHref, text: "이어서 쓰기" }),
    );
  }

  const summary = thisWeekSummary(store.entries, now);
  const streak = streakDays(store.entries, today);
  const statStrip = h(
    "dl",
    { class: "stat-strip", "aria-label": "이번 주 학습 현황" },
    statItem("이번 주", `${summary.entries}편`),
    statItem("다시 쓰기", `${summary.rewrites}편`),
    statItem("연속 작성", `${streak}일`),
  );

  const recent = store.entries.slice(0, 3);
  const recentSection = h(
    "section",
    { class: "recent-section", "aria-labelledby": "recent-title" },
    h(
      "div",
      { class: "section-head" },
      h("h2", { id: "recent-title", text: "최근 일기" }),
      h("a", { class: "text-link", href: "#/history" }, icon("calendar", 16), h("span", { text: "전체 기록" })),
    ),
    recent.length > 0
      ? h("ul", { class: "recent-list" }, ...recent.map(recentRow))
      : h("p", { class: "empty-note", text: "아직 저장한 일기가 없어요. 오늘 첫 일기를 써 볼까요?" }),
  );

  const flashNode = flashBanner(ctx.flash);
  const storageError = store.storageError
    ? h(
        "div",
        { class: "flash flash-error", role: "alert" },
        icon("alert", 18),
        h("span", { text: `브라우저 저장소를 열지 못했어요. (${store.storageError})` }),
      )
    : null;

  let backupReminder: HTMLElement | null = null;
  if (shouldShowBackupReminder(store.entries.length)) {
    const dismissButton = h("button", {
      type: "button",
      class: "btn btn-ghost btn-small",
      id: "dismiss-backup-reminder",
      text: "나중에",
    });
    backupReminder = h(
      "div",
      { class: "flash flash-warn backup-reminder", id: "backup-reminder", role: "status" },
      icon("save", 18),
      h("span", {
        text: `일기가 ${store.entries.length}개 쌓였어요. 기기를 바꾸거나 저장소를 지우기 전에 JSON·ZIP으로 백업해 두세요.`,
      }),
      h("a", { class: "text-link", href: "#/settings", text: "설정에서 백업하기" }),
      dismissButton,
    );
    dismissButton.addEventListener("click", () => {
      acknowledgeBackup(store.entries.length);
      backupReminder?.remove();
    });
  }

  const nearLimitNotice =
    store.entries.length >= 900
      ? h(
          "div",
          { class: "flash flash-warn near-limit-notice", role: "status" },
          icon("alert", 18),
          h("span", {
            text: `일기가 ${store.entries.length}개예요. 1,000개에 가까워지고 있어요. 설정의 ‘오래된 일기 정리’로 공간을 만들어 두세요.`,
          }),
          h("a", { class: "text-link", href: "#/settings", text: "정리하러 가기" }),
        )
      : null;

  const el = h(
    "div",
    { class: "screen home-screen" },
    homeHeader(ctx, "home"),
    mainEl(
      flashNode,
      storageError,
      backupReminder,
      nearLimitNotice,
      promptCard,
      studyGuide,
      todayCard,
      otherDraftNotice,
      statStrip,
      recentSection,
      h(
        "div",
        { class: "home-footer" },
        h(
          "p",
          { class: "privacy-line" },
          icon("lock", 15),
          h("span", {
            text: "일기는 이 브라우저에만 저장돼요 · 서버 없음 · AI 첨삭은 동의한 현재 본문만 Gemini로 보내요",
          }),
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn-secondary btn-small",
            id: "open-updatelog",
            onclick: () => void openUpdateLog(),
          },
          icon("list", 16),
          h("span", { text: "업데이트 내역" }),
        ),
      ),
    ),
  );

  return { el };
}
