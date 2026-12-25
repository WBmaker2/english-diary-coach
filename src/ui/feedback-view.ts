import { getStoredApiKey } from "../ai/api-key";
import { requestFeedback } from "../ai/gemini";
import { isOnline, subscribeNetwork } from "../app/network";
import type { ViewContext, ViewResult } from "../app/router";
import { store } from "../app/store";
import { tagMeta } from "../data/tags";
import {
  buildCorrectedParts,
  buildOriginalParts,
  countChangeGroups,
  diffWords,
  type DiffPart,
} from "../domain/diff";
import { applyFeedback } from "../domain/entry-ops";
import {
  FeedbackError,
  computeTopTags,
  feedbackToMemoText,
  isSafetyConcern,
} from "../domain/feedback";
import type { Entry, ErrorTag, Feedback, SentenceFeedback } from "../domain/types";
import { addNote, readNotes } from "../storage/notes";
import { askAiConsent, buildAiErrorNode, createLoadingPanel } from "./ai-runner";
import { buildComparePairs, renderCompareCardBlob } from "./compare-card";
import { h, replaceChildrenSafe } from "./dom";
import { downloadBlob } from "./download";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";
import { createRewriteSection } from "./rewrite";

function tagChip(tag: ErrorTag): HTMLElement {
  const meta = tagMeta(tag);
  return h("span", {
    class: "tag-chip",
    dataset: { tag },
    title: `${meta.id} · ${meta.label}`,
    text: meta.label,
  });
}

function renderDiffParts(parts: DiffPart[], mode: "original" | "corrected"): (Node | string)[] {
  return parts.map((part) => {
    if (part.op === "eq") return part.text;
    if (mode === "original" && part.op === "del") {
      return h("del", { class: "diff-del", text: part.text });
    }
    if (mode === "corrected" && part.op === "ins") {
      return h("ins", { class: "diff-ins", text: part.text });
    }
    return part.text;
  });
}

function buildAltList(
  sentence: SentenceFeedback,
  entry: Entry,
  existingNotes: Set<string>,
): HTMLElement {
  return h(
    "ul",
    { class: "alt-list" },
    ...sentence.alternatives.map((alt) => {
      const already = existingNotes.has(alt);
      const label = h("span", { text: already ? "노트에 있음" : "노트에 담기" });
      const button = h(
        "button",
        {
          type: "button",
          class: "note-add-btn",
          "aria-label": `표현 노트에 담기: ${alt}`,
          disabled: already,
        },
        icon(already ? "check" : "plus", 13),
        label,
      );
      button.addEventListener("click", () => {
        try {
          const result = addNote({ text: alt, original: sentence.original, date: entry.date });
          existingNotes.add(alt);
          button.disabled = true;
          replaceChildrenSafe(
            button,
            icon("check", 13),
            h("span", { text: result.added ? "노트에 담았어요" : "이미 노트에 있어요" }),
          );
        } catch {
          label.textContent = "저장하지 못했어요";
        }
      });
      return h("li", { class: "alt-item" }, h("span", { class: "alt-text", text: alt }), button);
    }),
  );
}

function buildSentenceCard(
  sentence: SentenceFeedback,
  index: number,
  entry: Entry,
  existingNotes: Set<string>,
): HTMLElement {
  const diff = diffWords(sentence.original, sentence.corrected);
  const changeCount = Math.max(1, countChangeGroups(diff));

  const status = sentence.changed
    ? h(
        "span",
        { class: "status-badge status-changed" },
        icon("pencil", 14),
        h("span", { text: `${changeCount}곳 수정` }),
      )
    : h(
        "span",
        { class: "status-badge status-same" },
        icon("check", 14),
        h("span", { text: "변경 없음" }),
      );

  const tags = sentence.tags.length > 0 ? h("div", { class: "tag-row" }, ...sentence.tags.map(tagChip)) : null;

  const bodyChildren: (Node | null)[] = [];
  if (sentence.changed) {
    const originalParts = buildOriginalParts(diff);
    const correctedParts = buildCorrectedParts(diff);
    bodyChildren.push(
      h(
        "div",
        { class: "diff-row diff-original" },
        h("span", { class: "diff-label", text: "원문" }),
        h("p", { class: "diff-text" }, ...renderDiffParts(originalParts, "original")),
      ),
      h(
        "div",
        { class: "diff-row diff-corrected" },
        h("span", { class: "diff-label", text: "제안" }),
        h("p", { class: "diff-text" }, ...renderDiffParts(correctedParts, "corrected")),
      ),
      h(
        "p",
        { class: "reason-row" },
        h("span", { class: "row-label", text: "이유" }),
        h("span", {
          class: "row-value",
          text: sentence.reason || "표현을 더 자연스럽게 다듬어 보았어요.",
        }),
      ),
    );
    if (sentence.alternatives.length > 0) {
      bodyChildren.push(
        h(
          "div",
          { class: "alt-row" },
          h("span", { class: "row-label", text: "대안" }),
          buildAltList(sentence, entry, existingNotes),
        ),
      );
    }
  } else {
    bodyChildren.push(h("p", { class: "sentence-text", text: sentence.original }));
    if (sentence.reason) {
      bodyChildren.push(
        h(
          "p",
          { class: "reason-row" },
          h("span", { class: "row-label", text: "이유" }),
          h("span", { class: "row-value", text: sentence.reason }),
        ),
      );
    }
    if (sentence.alternatives.length > 0) {
      bodyChildren.push(
        h(
          "div",
          { class: "alt-row" },
          h("span", { class: "row-label", text: "대안" }),
          buildAltList(sentence, entry, existingNotes),
        ),
      );
    }
  }

  return h(
    "article",
    {
      class: sentence.changed ? "sentence-card is-changed" : "sentence-card is-same",
      "aria-labelledby": `sentence-title-${index}`,
      dataset: { index: String(index) },
    },
    h(
      "header",
      { class: "sentence-head" },
      h("h3", { id: `sentence-title-${index}`, class: "sentence-title", text: `문장 ${index + 1}` }),
      h("div", { class: "sentence-meta" }, status, tags),
    ),
    h("div", { class: "sentence-body" }, ...bodyChildren),
  );
}

function buildFeedbackContent(entry: Entry, feedback: Feedback, onRewriteSaved: () => void): HTMLElement {
  const summaryTags =
    feedback.topTags.length > 0 ? feedback.topTags : computeTopTags(feedback.sentences);

  const existingNotes = new Set(readNotes().map((note) => note.text));
  const cards = h(
    "div",
    { class: "sentence-cards", id: "sentence-cards" },
    ...feedback.sentences.map((sentence, index) => buildSentenceCard(sentence, index, entry, existingNotes)),
  );

  const encouragement = feedback.encouragement
    ? h(
        "div",
        { class: "encouragement" },
        icon("sparkles", 20),
        h(
          "div",
          {},
          h("p", { class: "encouragement-label", text: "코치의 한마디" }),
          h("p", { class: "encouragement-text", text: feedback.encouragement }),
        ),
      )
    : null;

  const summary =
    summaryTags.length > 0
      ? h(
          "div",
          { class: "tag-summary" },
          h("h2", { class: "tag-summary-title", text: "이번 글의 태그" }),
          h("div", { class: "tag-row" }, ...summaryTags.map(tagChip)),
        )
      : h(
          "div",
          { class: "tag-summary" },
          h("h2", { class: "tag-summary-title", text: "이번 글의 태그" }),
          h("p", { class: "hint", text: "이번 글에서 새로 반복된 태그는 없어요." }),
        );

  const copyStatus = h("p", { class: "copy-status", role: "status", "aria-live": "polite" });
  const collapseLabel = h("span", { text: "결과 접기" });
  const collapseBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary btn-small",
      "aria-expanded": "true",
      "aria-controls": "sentence-cards",
      id: "toggle-feedback-cards",
    },
    icon("chevronDown", 16),
    collapseLabel,
  );
  collapseBtn.addEventListener("click", () => {
    const nowCollapsed = !cards.hidden;
    cards.hidden = nowCollapsed;
    collapseBtn.setAttribute("aria-expanded", String(!nowCollapsed));
    collapseBtn.classList.toggle("is-collapsed", nowCollapsed);
    collapseLabel.textContent = nowCollapsed ? "결과 펼치기" : "결과 접기";
  });

  const copyBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary btn-small",
      id: "copy-feedback",
      title: "메모용으로 복사해요. 완성된 일기를 대신 써 주는 기능이 아니에요.",
    },
    icon("copy", 16),
    h("span", { text: "결과 복사 (메모용)" }),
  );

  let compareBtn: HTMLButtonElement | null = null;
  if (buildComparePairs(entry).length > 0) {
    compareBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-secondary btn-small",
        id: "save-compare-card",
        title: "첨삭 전과 내가 다시 쓴 문장을 1080×1350 PNG 이미지로 저장해요.",
      },
      icon("download", 16),
      h("span", { text: "비교 카드 PNG 저장" }),
    );
    compareBtn.addEventListener("click", () => {
      if (!compareBtn) return;
      const button = compareBtn;
      void (async () => {
        button.disabled = true;
        try {
          const blob = await renderCompareCardBlob(entry);
          downloadBlob(blob, `english-diary-coach-compare-${entry.date}.png`);
          copyStatus.textContent = "비교 카드를 PNG 이미지로 저장했어요.";
        } catch {
          copyStatus.textContent = "비교 카드를 만들지 못했어요. 다시 시도해 주세요.";
        } finally {
          button.disabled = false;
        }
      })();
    });
  }
  copyBtn.addEventListener("click", () => {
    void (async () => {
      const memo = feedbackToMemoText(feedback);
      try {
        if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
        await navigator.clipboard.writeText(memo);
        copyStatus.textContent =
          "첨삭 메모를 복사했어요. 메모용이며, 최종 문장은 내가 직접 다시 써요.";
      } catch {
        copyStatus.textContent = "복사하지 못했어요. 화면의 글을 직접 선택해 복사해 주세요.";
      }
    })();
  });

  const tools = h(
    "div",
    { class: "feedback-tools" },
    copyBtn,
    compareBtn,
    collapseBtn,
    h(
      "a",
      { class: "btn btn-ghost btn-small", href: "#/notes", id: "open-notes-link" },
      icon("book", 16),
      h("span", { text: "표현 노트" }),
    ),
  );

  return h(
    "div",
    { class: "feedback-content" },
    encouragement,
    cards,
    summary,
    tools,
    copyStatus,
    h(
      "p",
      { class: "disclaimer" },
      icon("info", 16),
      h("span", { text: "AI 첨삭은 참고용이며 점수·평가가 아니에요. 완성된 문장은 내가 직접 다시 써요." }),
    ),
    createRewriteSection(entry, onRewriteSaved),
  );
}

function buildSafetyCard(entry: Entry): HTMLElement {
  return h(
    "section",
    { class: "card safety-card", "aria-labelledby": "safety-title" },
    h("div", { class: "safety-icon" }, icon("shield", 30)),
    h("h2", { id: "safety-title", text: "힘든 이야기가 나와서 첨삭을 멈췄어요" }),
    h("p", {
      text: "가까운 어른이나 선생님과 이야기해 주세요. 혼자 감당하기 어려운 일이라면 꼭 주변에 도움을 요청해 주세요.",
    }),
    h("p", {
      class: "hint",
      text: "일기는 그대로 저장해 두었어요. 이 일기는 AI 첨삭 태그 통계에 넣지 않았어요.",
    }),
    h(
      "div",
      { class: "today-actions" },
      h(
        "a",
        { class: "btn btn-primary", href: `#/write?id=${encodeURIComponent(entry.id)}` },
        icon("pencil", 18),
        h("span", { text: "일기 보기" }),
      ),
      h("a", { class: "btn btn-secondary", href: "#/home" }, icon("home", 18), h("span", { text: "홈으로" })),
    ),
  );
}

function buildEmptyCard(entry: Entry): HTMLElement {
  return h(
    "section",
    { class: "card empty-feedback" },
    h("h2", { text: "아직 첨삭 결과가 없어요" }),
    h("p", {
      text: "일기 쓰기에서 AI 첨삭을 받거나, 자가 점검만으로 저장해도 괜찮아요. 자가 점검만 한 일기도 기록과 리포트에 그대로 남아요.",
    }),
    h(
      "div",
      { class: "today-actions" },
      h(
        "a",
        { class: "btn btn-primary", href: `#/write?id=${encodeURIComponent(entry.id)}` },
        icon("pencil", 18),
        h("span", { text: "일기 쓰기로 돌아가기" }),
      ),
      h("a", { class: "btn btn-secondary", href: "#/history" }, icon("calendar", 18), h("span", { text: "기록 보기" })),
    ),
  );
}

function buildNotFound(ctx: ViewContext): ViewResult {
  const header = subHeader(ctx, { back: { href: "#/home", label: "홈" }, title: "AI 첨삭 결과" });
  return {
    el: h(
      "div",
      { class: "screen" },
      header,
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

export function mountFeedback(ctx: ViewContext): ViewResult {
  const id = ctx.query.get("id");
  const entry = store.getEntry(id);
  if (!entry) return buildNotFound(ctx);
  const entryId = entry.id;

  const notice = ctx.query.get("notice");
  const initialFeedback = entry.feedback;
  const initialHasFeedback = Boolean(initialFeedback && !isSafetyConcern(initialFeedback));
  const showSafetyNotice = notice === "safety" || Boolean(initialFeedback && isSafetyConcern(initialFeedback));

  let aiBusy = false;
  let aiController: AbortController | null = null;

  const retryLabel = h("span", { text: initialHasFeedback ? "다시 받기" : "AI 첨삭 받기" });
  const retryBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary btn-small",
      id: "ai-feedback-retry",
      "aria-describedby": "feedback-ai-hint",
    },
    icon("refresh", 16),
    retryLabel,
  );
  retryBtn.hidden = showSafetyNotice;
  const aiHint = h("p", { id: "feedback-ai-hint", class: "ai-hint" });

  const header = subHeader(ctx, {
    back: { href: `#/write?id=${encodeURIComponent(entry.id)}`, label: "일기" },
    title: "AI 첨삭 결과",
    actions: [retryBtn],
  });

  function buildContent(entryNow: Entry): HTMLElement {
    const feedback = entryNow.feedback;
    if (!feedback || isSafetyConcern(feedback)) {
      return showSafetyNotice ? buildSafetyCard(entryNow) : buildEmptyCard(entryNow);
    }
    return buildFeedbackContent(entryNow, feedback, () => {
      ctx.refresh({
        flash: { text: "다시 쓰기를 저장했어요! 이제 주간 리포트에 내 문장이 실려요.", tone: "success" },
      });
    });
  }

  const currentContent = buildContent(entry);
  const resultHost = h("div", { class: "result-host" }, currentContent);

  const staleBanner =
    initialHasFeedback && entry.feedbackStale
      ? h(
          "div",
          { class: "flash flash-warn", role: "status" },
          icon("alert", 18),
          h("span", { text: "본문이 바뀌어 다시 첨삭이 필요해요. 아래 첨삭은 이전 본문 기준이에요." }),
        )
      : null;

  function updateAiControls(): void {
    if (showSafetyNotice) {
      retryBtn.hidden = true;
      aiHint.hidden = true;
      replaceChildrenSafe(aiHint);
      return;
    }
    const online = isOnline();
    const hasKey = Boolean(getStoredApiKey());
    retryBtn.hidden = false;
    retryBtn.disabled = aiBusy || !online || !hasKey;
    retryLabel.textContent = aiBusy
      ? "첨삭 받는 중…"
      : initialHasFeedback
        ? "다시 받기"
        : "AI 첨삭 받기";

    if (!online) {
      replaceChildrenSafe(
        aiHint,
        icon("info", 16),
        h("span", { text: "AI 첨삭은 인터넷 연결이 필요해요. 자가 점검만으로도 일기를 마칠 수 있어요." }),
      );
      aiHint.hidden = false;
    } else if (!hasKey) {
      replaceChildrenSafe(
        aiHint,
        icon("info", 16),
        h("span", { text: "AI 첨삭을 쓰려면 설정에서 Gemini API 키를 입력해 주세요. " }),
        h("button", {
          type: "button",
          class: "inline-link-btn",
          onclick: () => ctx.navigate("/settings"),
          text: "설정 열기",
        }),
      );
      aiHint.hidden = false;
    } else {
      replaceChildrenSafe(aiHint);
      aiHint.hidden = true;
    }
  }

  function showRetryError(errorNode: HTMLElement): void {
    resultHost.replaceChildren(errorNode, currentContent);
    errorNode.tabIndex = -1;
    errorNode.focus({ preventScroll: true });
  }

  function handleRetryFailure(error: unknown): void {
    aiBusy = false;
    aiController = null;
    updateAiControls();
    const errorNode = buildAiErrorNode(error, {
      canRetry: isOnline(),
      onRetry: () => void startRetry(),
      onSettings: () => ctx.navigate("/settings"),
      onDismiss: () => {
        errorNode.remove();
      },
    });
    showRetryError(errorNode);
  }

  function cancelRetry(): void {
    if (aiController) {
      aiController.abort();
      aiController = null;
    }
    if (!aiBusy) return;
    aiBusy = false;
    updateAiControls();
    const errorNode = buildAiErrorNode(new FeedbackError("aborted"), {
      onDismiss: () => {
        errorNode.remove();
      },
    });
    showRetryError(errorNode);
    retryBtn.focus({ preventScroll: true });
  }

  async function startRetry(): Promise<void> {
    if (aiBusy) return;
    const entryNow = store.getEntry(entryId);
    if (!entryNow) return;
    if (!isOnline() || !getStoredApiKey()) {
      updateAiControls();
      return;
    }
    const agreed = await askAiConsent({
      text: entryNow.body,
      date: entryNow.date,
      question: entryNow.question,
      mode: "again",
    });
    if (!agreed) {
      retryBtn.focus();
      return;
    }

    aiBusy = true;
    const controller = new AbortController();
    aiController = controller;
    updateAiControls();
    const loading = createLoadingPanel(() => cancelRetry());
    resultHost.replaceChildren(loading);
    (loading.querySelector("button") as HTMLButtonElement | null)?.focus({ preventScroll: true });

    try {
      const feedback = await requestFeedback({
        text: entryNow.body,
        date: entryNow.date,
        question: entryNow.question,
        apiKey: getStoredApiKey(),
        model: store.settings.model,
        level: store.settings.level,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      const updated = applyFeedback(entryNow, feedback, Date.now());
      try {
        await store.saveEntry(updated);
      } catch (saveError) {
        aiBusy = false;
        aiController = null;
        updateAiControls();
        const message =
          saveError instanceof Error
            ? `첨삭 결과를 저장하지 못했어요. ${saveError.message}`
            : "첨삭 결과를 저장하지 못했어요. 저장 공간을 확인해 주세요.";
        const node = h(
          "div",
          { class: "ai-error", role: "alert" },
          icon("alert", 20),
          h("div", { class: "ai-error-content" }, h("p", { class: "ai-error-message", text: message })),
        );
        showRetryError(node);
        return;
      }

      aiBusy = false;
      aiController = null;
      if (isSafetyConcern(feedback)) {
        ctx.navigate(`/feedback?id=${encodeURIComponent(entryNow.id)}&notice=safety`, { replace: true });
      } else {
        ctx.refresh({ flash: { text: "AI 첨삭을 다시 받았어요.", tone: "success" } });
      }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof FeedbackError && error.code === "aborted")) {
        return;
      }
      handleRetryFailure(error);
    }
  }
  retryBtn.addEventListener("click", () => void startRetry());

  ctx.onCleanup(subscribeNetwork(() => updateAiControls()));
  ctx.onCleanup(() => {
    if (aiController) {
      aiController.abort();
      aiController = null;
    }
  });
  updateAiControls();

  const el = h(
    "div",
    { class: "screen feedback-screen" },
    header,
    mainEl(flashBanner(ctx.flash), staleBanner, aiHint, resultHost),
  );

  return { el };
}
