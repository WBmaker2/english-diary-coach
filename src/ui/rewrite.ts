import { store } from "../app/store";
import { joinCorrectedSentences, correctedSentences } from "../domain/feedback";
import { applyRewrite } from "../domain/entry-ops";
import type { Entry, RewriteSource } from "../domain/types";
import { rewriteSourceLabel } from "./badges";
import { h, replaceChildrenSafe } from "./dom";
import { icon } from "./icons";

const MAX_REWRITE = 1500;

function createReadAloudButton(text: string): HTMLElement | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const label = h("span", { text: "읽어보기" });
  let speaking = false;
  const button = h(
    "button",
    { type: "button", class: "btn btn-ghost btn-small", title: "브라우저가 소리 내어 읽어 줘요. 발음 평가는 아니에요." },
    icon("volume", 16),
    label,
  );
  button.addEventListener("click", () => {
    try {
      if (speaking) {
        window.speechSynthesis.cancel();
        speaking = false;
        label.textContent = "읽어보기";
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.rate = 0.92;
      utterance.onend = () => {
        speaking = false;
        label.textContent = "읽어보기";
      };
      utterance.onerror = () => {
        speaking = false;
        label.textContent = "읽어보기";
      };
      speaking = true;
      label.textContent = "읽기 멈춤";
      window.speechSynthesis.speak(utterance);
    } catch {
      label.textContent = "읽어보기";
      speaking = false;
    }
  });
  return button;
}

/**
 * 다시 쓰기 영역.
 * - 저장 전: textarea + "고친 문장 불러오기" + "다시 쓰기 완료 저장"
 * - 저장 후: 내가 쓴 최종 문장 + "다시 쓰기 수정" / "기록·통계 보기"
 * - "고친 문장 불러오기"로 불러온 뒤 그대로 저장하면 rewriteSource="corrected-copied"로 기록된다.
 */
export function createRewriteSection(entry: Entry, onSaved: () => void): HTMLElement {
  const section = h("section", { class: "rewrite-section card", "aria-labelledby": "rewrite-title" });
  const feedback = entry.feedback;
  const correctedText = joinCorrectedSentences(feedback);
  const stale = Boolean(entry.feedbackStale);
  let lastLoadedCorrected: string | null =
    entry.finalText && entry.rewriteSource === "corrected-copied" ? entry.finalText : null;

  const heading = h(
    "div",
    { class: "section-head" },
    h("h2", { id: "rewrite-title" }, icon("pencil", 20), h("span", { text: "내 문장으로 다시 쓰기" })),
  );

  function renderSaved(focusAfter = false): void {
    const finalText = entry.finalText ?? "";
    const source = entry.rewriteSource;
    const readAloud = createReadAloudButton(finalText);

    const editButton = h(
      "button",
      { type: "button", class: "btn btn-secondary btn-small" },
      icon("pencil", 16),
      h("span", { text: "다시 쓰기 수정" }),
    );
    editButton.addEventListener("click", () => {
      lastLoadedCorrected = source === "corrected-copied" ? finalText : null;
      renderEdit(finalText);
    });

    const node = h(
      "div",
      { class: "rewrite-saved" },
      h(
        "div",
        { class: "rewrite-saved-top" },
        h("span", { class: "badge badge-rewrite" }, icon("check", 13), h("span", { text: "다시 쓰기 완료" })),
        h("span", { class: "rewrite-source", text: rewriteSourceLabel(source) }),
      ),
      h("blockquote", { class: "final-text-box" }, h("p", { class: "final-text", text: finalText })),
      source === "corrected-copied"
        ? h("p", {
            class: "hint",
            text: "첨삭 문장을 불러와 저장했어요. 괜찮으면 그대로 두고, 내 말로 고치고 싶다면 ‘다시 쓰기 수정’을 눌러 보세요.",
          })
        : h("p", { class: "hint", text: "내 말투로 직접 고친 문장이에요. 주간 리포트 ‘내가 고친 문장’에 이 문장이 실려요." }),
      h(
        "div",
        { class: "rewrite-actions" },
        editButton,
        readAloud,
        h(
          "a",
          { class: "btn btn-primary btn-pulse btn-small", href: "#/report" },
          icon("calendar", 16),
          h("span", { text: "주간 리포트 보기" }),
        ),
      ),
    );

    replaceChildrenSafe(section, heading, node);
    if (focusAfter) {
      const focusTarget = node.querySelector<HTMLElement>(".final-text-box");
      if (focusTarget) {
        focusTarget.tabIndex = -1;
        focusTarget.focus({ preventScroll: true });
      }
    }
  }

  function renderEdit(prefill: string | null): void {
    const errorEl = h("div", { class: "form-error", role: "alert", hidden: true });
    const textarea = h("textarea", {
      id: "rewrite-input",
      class: "input textarea rewrite-textarea",
      rows: 6,
      maxLength: MAX_REWRITE,
      "aria-describedby": "rewrite-hint rewrite-status",
      placeholder: "첨삭을 참고해서 내 문장으로 다시 써 보세요.",
    });
    textarea.value = prefill ?? "";
    const liveStatus = h("p", { id: "rewrite-status", class: "rewrite-status", role: "status", "aria-live": "polite" });
    const countEl = h("span", { class: "field-count", "aria-hidden": "true" });
    const updateCount = () => {
      countEl.textContent = `${Array.from(textarea.value).length}자 / ${MAX_REWRITE}자`;
    };
    updateCount();
    textarea.addEventListener("input", () => {
      errorEl.hidden = true;
      updateCount();
    });

    const loadButton = h(
      "button",
      { type: "button", class: "btn btn-secondary btn-small", id: "load-corrected" },
      icon("download", 16),
      h("span", { text: "고친 문장 불러오기" }),
    );
    loadButton.disabled = !correctedText;
    loadButton.addEventListener("click", () => {
      if (!correctedText) {
        liveStatus.textContent = "불러올 첨삭 문장이 없어요.";
        return;
      }
      textarea.value = correctedText;
      lastLoadedCorrected = correctedText;
      updateCount();
      errorEl.hidden = true;
      liveStatus.textContent =
        "첨삭한 문장을 불러왔어요. 그대로 저장해도 되고, 내 말로 고쳐도 돼요.";
      textarea.focus();
    });

    const saveLabel = h("span", { text: "다시 쓰기 완료 저장" });
    const saveButton = h(
      "button",
      { type: "button", class: "btn btn-primary btn-pulse", id: "save-rewrite" },
      icon("check", 18),
      saveLabel,
    );
    saveButton.addEventListener("click", () => {
      void (async () => {
        const value = textarea.value.trim();
        if (!value) {
          errorEl.textContent = "다시 쓴 문장을 먼저 입력해 주세요.";
          errorEl.hidden = false;
          textarea.focus();
          return;
        }
        if (value.length > MAX_REWRITE) {
          errorEl.textContent = `다시 쓴 문장은 ${MAX_REWRITE}자까지 저장할 수 있어요.`;
          errorEl.hidden = false;
          return;
        }
        const source: RewriteSource =
          lastLoadedCorrected !== null && value === lastLoadedCorrected.trim()
            ? "corrected-copied"
            : "student";
        saveButton.disabled = true;
        try {
          const updated = applyRewrite(entry, value, source, Date.now());
          await store.saveEntry(updated);
          onSaved();
        } catch (error) {
          saveButton.disabled = false;
          errorEl.textContent =
            error instanceof Error
              ? `저장하지 못했어요. ${error.message}`
              : "저장하지 못했어요. 저장 공간을 확인해 주세요.";
          errorEl.hidden = false;
        }
      })();
    });

    const cancelButton =
      entry.finalText !== null
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-ghost btn-small",
              onclick: () => renderSaved(false),
              text: "수정 취소",
            },
          )
        : null;

    const hasAlignedHint =
      correctedSentences(feedback).length > 0
        ? "‘고친 문장 불러오기’를 누르면 첨삭 문장이 들어가요. 그대로 저장해도 되고, 내 말로 고쳐도 돼요."
        : "첨삭 문장이 없어도 괜찮아요. 내 말투로 직접 다시 써 보세요.";

    const node = h(
      "div",
      { class: "rewrite-editor" },
      stale
        ? h(
            "p",
            { class: "field-notice" },
            icon("alert", 15),
            h("span", { text: "본문이 바뀐 뒤라 이전 첨삭 기준이에요. 다시 첨삭을 받은 뒤 다시 쓰는 걸 추천해요." }),
          )
        : null,
      h("label", { for: "rewrite-input", class: "field-label", text: "내 문장으로 다시 쓰기" }),
      h("p", { id: "rewrite-hint", class: "hint", text: hasAlignedHint }),
      textarea,
      h("div", { class: "rewrite-meta" }, countEl, liveStatus),
      errorEl,
      h(
        "div",
        { class: "rewrite-actions" },
        saveButton,
        loadButton,
        cancelButton,
      ),
    );

    replaceChildrenSafe(section, heading, node);
    textarea.focus({ preventScroll: true });
  }

  if (entry.finalText) {
    renderSaved(false);
  } else {
    renderEdit(null);
  }

  return section;
}
