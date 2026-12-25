import { getStoredApiKey } from "../ai/api-key";
import { requestFeedback } from "../ai/gemini";
import { isOnline, subscribeNetwork } from "../app/network";
import type { ViewContext, ViewResult } from "../app/router";
import { store } from "../app/store";
import {
  addDaysISO,
  formatKoDate,
  isValidISODate,
  todayISO,
  weekdayKo,
} from "../domain/dates";
import { applyEntryEdit, applyFeedback, createEntry } from "../domain/entry-ops";
import { FeedbackError, isSafetyConcern } from "../domain/feedback";
import { LEVEL_GUIDE, resolvePromptForDate } from "../domain/prompts";
import { countSentences, MAX_SENTENCES } from "../domain/sentences";
import type { Draft, Entry, Feedback } from "../domain/types";
import {
  clearDraft,
  draftHasContent,
  getPromptChoice,
  readDraft,
  saveDraft,
  setPromptChoice,
} from "../storage/draft";
import {
  askAiConsent,
  buildAiErrorNode,
  createLoadingPanel,
} from "./ai-runner";
import { h, replaceChildrenSafe } from "./dom";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";
import { createSelfCheckPanel } from "./self-check-panel";

const MAX_BODY = 1500;
const MAX_TITLE = 40;

type InitialState = {
  date: string;
  title: string;
  body: string;
  question: string;
  selfCheck: string[];
};

function fileNotFound(ctx: ViewContext): ViewResult {
  return {
    el: h(
      "div",
      { class: "screen" },
      subHeader(ctx, { back: { href: "#/home", label: "홈" }, title: "일기 고치기" }),
      mainEl(
        h(
          "section",
          { class: "card not-found-card" },
          h("h2", { text: "일기를 찾을 수 없어요" }),
          h("p", { text: "삭제된 일기이거나 다른 기기에서 저장한 일기예요." }),
          h(
            "div",
            { class: "today-actions" },
            h("a", { class: "btn btn-primary", href: "#/history" }, "기록 보기"),
            h("a", { class: "btn btn-secondary", href: "#/home" }, "홈으로"),
          ),
        ),
      ),
    ),
  };
}

export function mountWriter(ctx: ViewContext): ViewResult {
  const nowDate = new Date();
  const today = todayISO(nowDate);
  const yesterday = addDaysISO(today, -1);
  const idParam = ctx.query.get("id");
  const rawDateParam = ctx.query.get("date");
  const dateParam = rawDateParam && isValidISODate(rawDateParam) ? rawDateParam : today;
  const draft = readDraft();

  let editing: Entry | undefined;
  let resumedDraft = false;

  if (idParam) {
    editing = store.getEntry(idParam);
    if (!editing) return fileNotFound(ctx);
    if (draft && draftHasContent(draft) && draft.editingId === editing.id && draft.updatedAt >= editing.updatedAt) {
      resumedDraft = true;
    }
  } else {
    // 주소에 id가 없으면: 같은 날짜의 저장된 일기 → 임시 초안 순으로 이어 쓴다.
    const draftEntry = draft?.editingId ? store.getEntry(draft.editingId) : undefined;
    const dateEntry = store.entryByDate(dateParam);
    if (draftEntry && draftEntry.id === dateEntry?.id) {
      editing = draftEntry;
      if (draft && draftHasContent(draft)) resumedDraft = true;
    } else if (dateEntry) {
      editing = dateEntry;
      if (draft && draftHasContent(draft) && draft.editingId === dateEntry.id) resumedDraft = true;
    } else if (
      draft &&
      draftHasContent(draft) &&
      draft.editingId == null &&
      draft.date === dateParam
    ) {
      resumedDraft = true;
    }
  }

  const defaultQuestion = (date: string): string => {
    const existing = store.entryByDate(date);
    return resolvePromptForDate(date, getPromptChoice(date, today), existing?.question, {
      pack: store.getActivePack(),
      level: store.settings.level,
    }).text;
  };

  let initial: InitialState;
  if (resumedDraft && draft) {
    initial = {
      date: draft.date,
      title: draft.title,
      body: draft.body,
      question: draft.question || defaultQuestion(draft.date),
      selfCheck: draft.selfCheck ?? [],
    };
  } else if (editing) {
    initial = {
      date: editing.date,
      title: editing.title,
      body: editing.body,
      question: editing.question || defaultQuestion(editing.date),
      selfCheck: [...editing.selfCheck],
    };
  } else {
    initial = {
      date: dateParam,
      title: "",
      body: "",
      question: defaultQuestion(dateParam),
      selfCheck: [],
    };
  }

  let editingId: string | null = editing?.id ?? null;
  let currentDate = initial.date;
  let currentQuestion = initial.question;
  let saved = false;
  let aiBusy = false;
  let aiController: AbortController | null = null;
  let draftTimer: number | null = null;
  let counterLiveTimer: number | null = null;
  let aiErrorShown = false;
  const writerLevelGuide = LEVEL_GUIDE[store.settings.level] ?? LEVEL_GUIDE.normal;

  /* ----------------------------- 헤더/상태 ----------------------------- */

  const saveStatus = h("span", {
    id: "draft-status",
    class: "save-status",
    role: "status",
    "aria-live": "polite",
    text: resumedDraft ? "임시 저장 불러옴" : editing ? "저장된 일기" : "아직 저장 전",
  });

  const header = subHeader(ctx, {
    back: { href: "#/home", label: "홈" },
    title: editing ? "일기 고치기" : "오늘 일기",
    actions: [saveStatus],
  });

  /* ----------------------------- 입력 필드 ----------------------------- */

  const titleInput = h("input", {
    type: "text",
    id: "entry-title",
    name: "title",
    class: "input",
    maxLength: MAX_TITLE,
    placeholder: "예: 시험 끝난 날 (선택)",
    autocomplete: "off",
    value: initial.title,
    "aria-describedby": "title-hint",
  });
  titleInput.addEventListener("input", () => handleChange("title"));

  const dateSelect = h("select", { id: "entry-date", name: "date", class: "input select" });
  const dateOption = (iso: string) => {
    const prefix = iso === today ? "오늘" : iso === yesterday ? "어제" : "";
    const label = `${formatKoDate(iso)} (${weekdayKo(iso)})`;
    return h("option", {
      value: iso,
      text: prefix ? `${prefix} · ${label}` : label,
      selected: iso === currentDate,
    });
  };
  const dateCandidates: string[] = [];
  if (initial.date !== today && initial.date !== yesterday) dateCandidates.push(initial.date);
  dateCandidates.push(today, yesterday);
  for (const iso of dateCandidates) {
    dateSelect.appendChild(dateOption(iso));
  }
  dateSelect.value = currentDate;
  dateSelect.addEventListener("change", () => handleDateChange());

  const dateNotice = h("p", { class: "field-notice", role: "status", hidden: true });

  const bodyInput = h("textarea", {
    id: "entry-body",
    name: "body",
    class: "input textarea diary-textarea",
    rows: 11,
    maxLength: MAX_BODY,
    placeholder: "Today I went to school. 친구랑 점심을 먹었다.\nWe shared kimbap and it was fun!",
    "aria-describedby": "body-hint body-counter sentence-warning",
    spellcheck: "true",
  });
  bodyInput.value = initial.body;
  bodyInput.addEventListener("input", () => handleChange("body"));

  const titleCount = h("span", { class: "field-count", "aria-hidden": "true", text: `${initial.title.length}/${MAX_TITLE}` });
  titleInput.addEventListener("input", () => {
    titleCount.textContent = `${titleInput.value.length}/${MAX_TITLE}`;
  });

  const questionTextEl = h("span", { id: "writer-question-text", text: currentQuestion });

  const insertAtCursor = (insertText: string): void => {
    if (aiBusy) return;
    const start = bodyInput.selectionStart ?? bodyInput.value.length;
    const end = bodyInput.selectionEnd ?? start;
    const before = bodyInput.value.slice(0, start);
    const after = bodyInput.value.slice(end);
    const room = MAX_BODY - (before.length + after.length);
    if (room <= 0) {
      showFormError("본문은 1,500자까지 쓸 수 있어요.");
      bodyInput.focus();
      return;
    }
    const text = insertText.slice(0, room);
    bodyInput.value = `${before}${text}${after}`;
    const cursor = before.length + text.length;
    bodyInput.setSelectionRange(cursor, cursor);
    bodyInput.focus();
    handleChange("body");
  };

  const chips = [
    h(
      "button",
      { type: "button", class: "chip", "data-chip": "question", onclick: () => insertAtCursor(`"${currentQuestion}"\n`) },
      icon("plus", 14),
      h("span", { text: "질문 넣기" }),
    ),
    h(
      "button",
      { type: "button", class: "chip", "data-chip": "first", onclick: () => insertAtCursor("First, ") },
      h("span", { text: "First, " }),
    ),
    h(
      "button",
      { type: "button", class: "chip", "data-chip": "then", onclick: () => insertAtCursor("Then, ") },
      h("span", { text: "Then, " }),
    ),
  ];

  const questionBlock = store.settings.showQuestion
    ? h(
        "div",
        { class: "writer-question" },
        h(
          "p",
          { class: "question-line" },
          h("span", { class: "q-label", text: "오늘의 질문" }),
          questionTextEl,
        ),
        h(
          "div",
          { class: "chip-row", role: "group", "aria-label": "본문에 넣을 문장 아이디어" },
          ...chips,
        ),
      )
    : null;

  /* ----------------------------- 자가 점검 ----------------------------- */

  const selfCheck = createSelfCheckPanel({
    checked: initial.selfCheck,
    onToggle: () => handleChange("check"),
    headingId: "writer-check-title",
  });
  selfCheck.setBody(initial.body);

  /* ----------------------------- 카운터 ----------------------------- */

  const counterEl = h("p", { id: "body-counter", class: "counter", "aria-hidden": "true" });
  const counterLive = h("p", { class: "sr-only", role: "status", "aria-live": "polite" });
  const sentenceWarning = h("p", { id: "sentence-warning", class: "sentence-warning", hidden: true });

  const updateCounter = (immediate = false): void => {
    const body = bodyInput.value;
    const count = countSentences(body);
    counterEl.textContent = `${count}문장 · ${body.length}자 / 1,500자`;
    if (count > MAX_SENTENCES) {
      sentenceWarning.textContent = `오늘은 ${MAX_SENTENCES}문장까지만 첨삭할 수 있어요. 지금 ${count}문장이에요.`;
      sentenceWarning.hidden = false;
    } else {
      sentenceWarning.hidden = true;
      sentenceWarning.textContent = "";
    }
    if (counterLiveTimer !== null) {
      window.clearTimeout(counterLiveTimer);
      counterLiveTimer = null;
    }
    if (immediate) {
      counterLive.textContent = `${count}문장 · ${body.length}자`;
    } else {
      counterLiveTimer = window.setTimeout(() => {
        counterLiveTimer = null;
        const current = bodyInput.value;
        counterLive.textContent = `${countSentences(current)}문장 · ${current.length}자`;
      }, 500);
    }
  };

  /* ----------------------------- 작업 버튼 ----------------------------- */

  const formError = h("div", { class: "form-error", role: "alert", hidden: true });
  const showFormError = (message: string): void => {
    formError.textContent = message;
    formError.hidden = !message;
  };

  const saveLabel = editing ? "수정 저장" : "저장";
  const saveBtn = h(
    "button",
    { type: "submit", class: "btn btn-primary btn-pulse", id: "save-entry" },
    icon("save", 18),
    h("span", { text: saveLabel }),
  );

  const aiBtnLabel = h("span", { text: editing?.feedback ? "AI 첨삭 다시 받기" : "AI 첨삭 받기" });
  const aiBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-ai btn-pulse",
      id: "ai-feedback-button",
      "aria-describedby": "ai-reason",
    },
    icon("sparkles", 18),
    aiBtnLabel,
  );
  aiBtn.addEventListener("click", () => void startAiRequest());

  const aiReason = h("p", { id: "ai-reason", class: "ai-reason" });
  const aiPanelHost = h("div", { class: "ai-panel-host", id: "ai-panel" });

  const editingNote =
    editing?.feedback && !editing.feedbackStale
      ? h(
          "p",
          { class: "editor-note" },
          icon("info", 15),
          h("span", { text: "이 일기에는 AI 첨삭이 있어요. 본문을 바꾸면 ‘다시 첨삭이 필요해요’ 표시가 붙어요. 다시 쓰기를 마치면 리포트에 내 문장이 실려요." }),
        )
      : null;

  /* ----------------------------- 초안 ----------------------------- */

  const setSaveStatus = (text: string, state: "idle" | "pending" | "saved"): void => {
    saveStatus.textContent = text;
    saveStatus.dataset.state = state;
  };

  const buildDraft = (): Draft => ({
    date: currentDate,
    title: titleInput.value.slice(0, MAX_TITLE),
    body: bodyInput.value.slice(0, MAX_BODY),
    question: currentQuestion,
    updatedAt: Date.now(),
    selfCheck: selfCheck.getChecked(),
    editingId,
  });

  const flushDraft = (): void => {
    if (draftTimer !== null) {
      window.clearTimeout(draftTimer);
      draftTimer = null;
    }
    if (saved) return;
    const next = buildDraft();
    if (draftHasContent(next)) {
      saveDraft(next);
      setSaveStatus("임시 저장됨 ✓", "saved");
    } else {
      clearDraft();
      setSaveStatus("아직 저장 전", "idle");
    }
  };

  const scheduleDraft = (): void => {
    if (saved || aiBusy) return;
    if (draftTimer !== null) window.clearTimeout(draftTimer);
    setSaveStatus("임시 저장 중…", "pending");
    draftTimer = window.setTimeout(flushDraft, 1000);
  };

  /* ----------------------------- AI 상태 ----------------------------- */

  const updateAiState = (): void => {
    const body = bodyInput.value;
    const count = countSentences(body);
    const online = isOnline();
    const hasKey = Boolean(getStoredApiKey());

    let reason = "";
    let showSettings = false;
    let settingsLabel = "설정 열기";

    if (aiBusy) {
      reason = "AI가 첨삭을 만들고 있어요. 아래에서 취소할 수 있어요.";
    } else if (!online) {
      reason = "AI 첨삭은 인터넷 연결이 필요해요. 자가 점검만으로도 저장할 수 있어요.";
    } else if (!hasKey) {
      reason = "AI 첨삭을 쓰려면 설정에서 Gemini API 키를 입력해 주세요.";
      showSettings = true;
      settingsLabel = "설정에서 키 입력하기";
    } else if (!body.trim()) {
      reason = "본문을 쓰면 AI 첨삭을 받을 수 있어요.";
    } else if (count > MAX_SENTENCES) {
      reason = `오늘은 ${MAX_SENTENCES}문장까지만 첨삭할 수 있어요. 지금 ${count}문장이에요.`;
    } else if (count === 0) {
      reason = "본문을 쓰면 AI 첨삭을 받을 수 있어요.";
    }

    aiBtn.disabled = Boolean(reason);
    aiBtnLabel.textContent = aiBusy
      ? "첨삭 받는 중…"
      : editing?.feedback
        ? "AI 첨삭 다시 받기"
        : "AI 첨삭 받기";

    replaceChildrenSafe(
      aiReason,
      h("span", { text: reason }),
      showSettings && !aiBusy
        ? h("button", {
            type: "button",
            class: "inline-link-btn",
            onclick: () => {
              flushDraft();
              ctx.navigate("/settings");
            },
            text: settingsLabel,
          })
        : null,
    );
  };

  const setBusyUi = (busy: boolean): void => {
    const controls: Array<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement> = [
      dateSelect,
      titleInput,
      bodyInput,
      saveBtn,
      ...(chips as HTMLButtonElement[]),
      ...Array.from(selfCheck.el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')),
    ];
    for (const control of controls) control.disabled = busy;
    aiBtn.disabled = busy;
  };

  const showAiError = (error: unknown): void => {
    const node = buildAiErrorNode(error, {
      canRetry: isOnline(),
      onRetry: () => void startAiRequest("retry"),
      onSettings: () => {
        flushDraft();
        ctx.navigate("/settings");
      },
      onDismiss: () => {
        aiErrorShown = false;
        replaceChildrenSafe(aiPanelHost);
      },
    });
    aiErrorShown = true;
    aiPanelHost.replaceChildren(node);
    node.tabIndex = -1;
    node.focus({ preventScroll: true });
  }

  /* ----------------------------- 입력 처리 ----------------------------- */

  function handleChange(source: "body" | "title" | "date" | "check"): void {
    showFormError("");
    if (source === "body") {
      updateCounter();
      selfCheck.setBody(bodyInput.value);
      if (aiErrorShown && !aiBusy) {
        aiErrorShown = false;
        replaceChildrenSafe(aiPanelHost);
      }
    }
    updateAiState();
    scheduleDraft();
  }

  function handleDateChange(): void {
    const nextDate = dateSelect.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || nextDate === currentDate) return;
    const existingOther = store.entryByDate(nextDate);
    if (existingOther && existingOther.id !== editingId) {
      dateSelect.value = currentDate;
      dateNotice.hidden = false;
      replaceChildrenSafe(
        dateNotice,
        `이 날짜에는 이미 저장한 일기가 있어요. `,
        h("a", { href: `#/history?open=${encodeURIComponent(existingOther.id)}`, text: "그 일기 보기" }),
        "하거나 다른 날짜를 골라 주세요.",
      );
      return;
    }
    dateNotice.hidden = true;
    replaceChildrenSafe(dateNotice);
    currentDate = nextDate;
    if (!editingId) {
      // 새 일기는 날짜에 맞는 오늘의 질문으로 바뀐다
      currentQuestion = defaultQuestion(nextDate);
      questionTextEl.textContent = currentQuestion;
    }
    handleChange("date");
  }

  /* ----------------------------- 저장 ----------------------------- */

  function rememberPromptChoice(date: string, question: string): void {
    const matched = store
      .getAllPacks()
      .flatMap((pack) => pack.prompts)
      .find((prompt) => prompt.text === question);
    if (matched) setPromptChoice(date, matched.id, today);
  }

  async function saveDiary(): Promise<void> {
    if (aiBusy) return;
    const body = bodyInput.value.trim();
    if (!body) {
      showFormError("일기 본문을 먼저 써 주세요.");
      bodyInput.focus();
      return;
    }
    if (body.length > MAX_BODY) {
      showFormError("본문은 1,500자까지 쓸 수 있어요.");
      bodyInput.focus();
      return;
    }
    const existingOther = store.entryByDate(currentDate);
    if (existingOther && existingOther.id !== editingId) {
      showFormError("이 날짜에는 이미 저장한 일기가 있어요. 날짜를 바꾸거나 기록에서 그 일기를 열어 주세요.");
      return;
    }

    const existing = editingId ? store.getEntry(editingId) : undefined;
    const now = Date.now();
    const fields = {
      date: currentDate,
      title: titleInput.value,
      body,
      question: currentQuestion,
      selfCheck: selfCheck.getChecked(),
    };
    const entry = existing
      ? applyEntryEdit(existing, fields, now)
      : createEntry({ ...fields, now });

    saveBtn.disabled = true;
    try {
      await store.saveEntry(entry);
    } catch (error) {
      saveBtn.disabled = false;
      showFormError(
        error instanceof Error
          ? `저장하지 못했어요. ${error.message}`
          : "저장하지 못했어요. 저장 공간을 확인해 주세요.",
      );
      return;
    }

    saved = true;
    if (draftTimer !== null) {
      window.clearTimeout(draftTimer);
      draftTimer = null;
    }
    clearDraft();
    rememberPromptChoice(currentDate, currentQuestion);
    const hadFeedback = Boolean(entry.feedback);
    ctx.navigate("/home", {
      flash: hadFeedback
        ? { text: "일기를 저장했어요. 다시 쓰기를 마치면 리포트에 내 문장이 실려요.", tone: "success" }
        : { text: "일기를 저장했어요.", tone: "success" },
    });
  }

  /* ----------------------------- AI 요청 ----------------------------- */

  async function startAiRequest(trigger: "button" | "retry" = "button"): Promise<void> {
    if (aiBusy) return;
    if (!isOnline() || !getStoredApiKey() || !bodyInput.value.trim() || countSentences(bodyInput.value) > MAX_SENTENCES) {
      updateAiState();
      return;
    }

    const text = bodyInput.value.trim();
    const agreed = await askAiConsent({
      text,
      date: currentDate,
      question: currentQuestion,
      mode: trigger === "retry" ? "retry" : "writer",
    });
    if (!agreed) {
      aiBtn.focus();
      return;
    }

    // 응답을 기다리는 동안 본문이 유실되지 않게 초안을 먼저 저장한다.
    flushDraft();
    aiBusy = true;
    aiErrorShown = false;
    setBusyUi(true);
    updateAiState();
    const controller = new AbortController();
    aiController = controller;
    const loading = createLoadingPanel(() => cancelAiRequest());
    aiPanelHost.replaceChildren(loading);
    (loading.querySelector("button") as HTMLButtonElement | null)?.focus({ preventScroll: true });

    try {
      const feedback = await requestFeedback({
        text,
        date: currentDate,
        question: currentQuestion,
        apiKey: getStoredApiKey(),
        model: store.settings.model,
        level: store.settings.level,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      await saveAiResult(feedback);
    } catch (error) {
      if (controller.signal.aborted || (error instanceof FeedbackError && error.code === "aborted")) {
        return;
      }
      aiBusy = false;
      aiController = null;
      setBusyUi(false);
      updateAiState();
      showAiError(error);
    }
  }

  function cancelAiRequest(): void {
    if (aiController) {
      aiController.abort();
      aiController = null;
    }
    if (!aiBusy) return;
    aiBusy = false;
    setBusyUi(false);
    updateAiState();
    const node = buildAiErrorNode(new FeedbackError("aborted"), {
      onDismiss: () => {
        aiErrorShown = false;
        replaceChildrenSafe(aiPanelHost);
      },
    });
    aiErrorShown = true;
    aiPanelHost.replaceChildren(node);
    aiBtn.focus({ preventScroll: true });
  }

  async function saveAiResult(feedback: Feedback): Promise<void> {
    const now = Date.now();
    const existing = editingId ? store.getEntry(editingId) : undefined;
    const fields = {
      date: currentDate,
      title: titleInput.value,
      body: bodyInput.value.trim(),
      question: currentQuestion,
      selfCheck: selfCheck.getChecked(),
    };
    const base = existing
      ? applyEntryEdit(existing, fields, now)
      : createEntry({ ...fields, now });
    const entry = applyFeedback(base, feedback, now);

    try {
      await store.saveEntry(entry);
    } catch (error) {
      aiBusy = false;
      aiController = null;
      setBusyUi(false);
      updateAiState();
      const message =
        error instanceof Error
          ? `첨삭 결과를 저장하지 못했어요. ${error.message}`
          : "첨삭 결과를 저장하지 못했어요. 저장 공간을 확인해 주세요.";
      const node = h("div", { class: "ai-error", role: "alert" }, icon("alert", 20), h("p", { class: "ai-error-message", text: message }));
      aiErrorShown = true;
      aiPanelHost.replaceChildren(node);
      return;
    }

    saved = true;
    if (draftTimer !== null) {
      window.clearTimeout(draftTimer);
      draftTimer = null;
    }
    clearDraft();
    rememberPromptChoice(currentDate, currentQuestion);
    aiBusy = false;
    aiController = null;

    if (isSafetyConcern(feedback)) {
      ctx.navigate(`/feedback?id=${encodeURIComponent(entry.id)}&notice=safety`);
    } else {
      ctx.navigate(`/feedback?id=${encodeURIComponent(entry.id)}`, {
        flash: { text: "AI 첨삭이 도착했어요. 읽고 내 문장으로 다시 써 보세요.", tone: "success" },
      });
    }
  }

  /* ----------------------------- 폼 조립 ----------------------------- */

  const form = h(
    "form",
    {
      class: "writer-form",
      novalidate: true,
      onsubmit: (event: Event) => {
        event.preventDefault();
        void saveDiary();
      },
    },
    h(
      "div",
      { class: "writer-grid" },
      h(
        "section",
        { class: "writer-main card", "aria-label": "일기 입력" },
        h(
          "div",
          { class: "field-row two-col" },
          h(
            "div",
            { class: "field" },
            h("label", { for: "entry-date", class: "field-label", text: "날짜" }),
            dateSelect,
            dateNotice,
          ),
          h(
            "div",
            { class: "field" },
            h(
              "div",
              { class: "label-row" },
              h("label", { for: "entry-title", class: "field-label", text: "제목 (선택)" }),
              titleCount,
            ),
            titleInput,
            h("p", { id: "title-hint", class: "hint", text: "40자까지 쓸 수 있어요." }),
          ),
        ),
        questionBlock,
        h(
          "div",
          { class: "field" },
          h("label", { for: "entry-body", class: "field-label", text: "일기 본문" }),
          h("p", { id: "body-hint", class: "hint" }, "영어로 쓰다가 막히면 한국어를 섞어 써도 괜찮아요. 3~5문장을 권장해요. (최대 1,500자)"),
          h(
            "p",
            { class: "study-guide", id: "writer-level-guide" },
            icon("target", 16),
            h("span", {
              text: `쓰기 수준 ${writerLevelGuide.label} · ${writerLevelGuide.sentences} 추천 — ${writerLevelGuide.tip}`,
            }),
          ),
          bodyInput,
          h("div", { class: "counter-row" }, counterEl, counterLive),
          sentenceWarning,
          editingNote,
        ),
      ),
      h("div", { class: "writer-side" }, selfCheck.el),
    ),
    formError,
    h(
      "div",
      { class: "writer-actions card" },
      h("div", { class: "action-buttons" }, saveBtn, aiBtn),
      aiReason,
      h(
        "ul",
        { class: "ai-notes" },
        h("li", {}, icon("lock", 14), h("span", { text: "AI 첨삭을 누르면 현재 본문이 Google Gemini로 전송돼요. 동의 전에는 전송하지 않아요." })),
        h("li", {}, icon("shield", 14), h("span", { text: "이름·학교·연락처는 쓰지 마세요. 민감한 고민은 AI 없이 저장해도 괜찮아요." })),
      ),
      aiPanelHost,
    ),
  );

  /* ----------------------------- 이벤트/정리 ----------------------------- */

  const onBeforeUnload = (): void => {
    flushDraft();
  };
  window.addEventListener("beforeunload", onBeforeUnload);
  ctx.onCleanup(subscribeNetwork(() => updateAiState()));
  ctx.onCleanup(() => {
    window.removeEventListener("beforeunload", onBeforeUnload);
    if (draftTimer !== null) window.clearTimeout(draftTimer);
    if (counterLiveTimer !== null) window.clearTimeout(counterLiveTimer);
    if (aiController) {
      aiController.abort();
      aiController = null;
    }
    if (!saved) flushDraft();
  });

  // 초기 표시
  updateCounter(true);
  updateAiState();
  if (!resumedDraft && !editing && draft && draftHasContent(draft) && draft.editingId == null && draft.date !== currentDate) {
    // 다른 날짜의 임시 초안이 남아 있음을 알린다 (덮어쓰기 전까지는 그대로 유지)
    setSaveStatus("아직 저장 전", "idle");
  }

  const flashNode = flashBanner(ctx.flash);
  const el = h(
    "div",
    { class: "screen writer-screen" },
    header,
    mainEl(flashNode, form),
  );

  return { el };
}
