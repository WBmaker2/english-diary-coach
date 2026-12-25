import { describeFeedbackError } from "../ai/gemini";
import { splitSentences } from "../domain/sentences";
import { h } from "./dom";
import { icon } from "./icons";
import { openModal } from "./modal";

export type ConsentMode = "writer" | "again" | "retry";

export type ConsentInput = {
  text: string;
  date: string;
  question: string;
  mode?: ConsentMode;
  model?: string;
};

/**
 * AI로 보내기 전 확인 모달.
 * - 첫 포커스는 "취소", Esc·바깥 클릭·취소 모두 false
 * - "동의하고..."를 눌렀을 때만 true를 돌려준다 (호출은 이 함수 뒤에서만 일어남)
 */
export async function askAiConsent(input: ConsentInput): Promise<boolean> {
  const mode = input.mode ?? "writer";
  const count = splitSentences(input.text).length;
  const chars = Array.from(input.text).length;

  const title =
    mode === "again"
      ? "AI 첨삭을 다시 받을까요?"
      : mode === "retry"
        ? "같은 내용으로 다시 요청할까요?"
        : "AI 첨삭을 받을까요?";

  const body = h(
    "div",
    { class: "consent-body" },
    h(
      "p",
      {},
      "현재 일기 본문 ",
      h("strong", { text: `${count}문장 · ${chars}자` }),
      "와 날짜·질문이 ",
      h("strong", { text: "Google Gemini" }),
      "로 전송돼요.",
    ),
    h(
      "ul",
      { class: "consent-list" },
      h("li", { text: "이름·학교·전화번호·주소 같은 개인정보는 쓰지 마세요." }),
      h("li", { text: "민감한 고민이 담긴 일기는 보내지 않아도 괜찮아요. 자가 점검만으로도 저장하고 리포트를 만들 수 있어요." }),
      h("li", { text: "동의를 누르기 전에는 아무 내용도 전송되지 않아요." }),
      h("li", { text: "AI 첨삭은 참고용이며 점수·평가가 아니에요. 최종 문장은 내가 직접 다시 써요." }),
    ),
    h("p", {
      class: "consent-note",
      text: "내 API 키로 내 계정의 요청 한도를 사용해요. 기존 일기·설정·키는 전송하지 않아요.",
    }),
  );

  const result = await openModal({
    title,
    body,
    actions: [
      { id: "cancel", label: "취소", variant: "cancel", autofocus: true },
      {
        id: "confirm",
        label: mode === "writer" ? "동의하고 AI 첨삭 받기" : "동의하고 다시 요청하기",
        variant: "primary",
      },
    ],
  });
  return result === "confirm";
}

/** 요청 중 스켈레톤 + 진행 안내 + 취소 버튼 */
export function createLoadingPanel(onCancel: () => void): HTMLElement {
  const skeletonCard = () =>
    h(
      "div",
      { class: "skeleton-card", "aria-hidden": "true" },
      h("div", { class: "skeleton-line skeleton-w30" }),
      h("div", { class: "skeleton-line skeleton-w90" }),
      h("div", { class: "skeleton-line skeleton-w70" }),
    );

  return h(
    "section",
    { class: "ai-loading", "aria-busy": "true", "aria-label": "AI 첨삭 불러오는 중" },
    h(
      "div",
      { class: "flash flash-info", role: "status" },
      icon("sparkles", 18),
      h("span", { text: "AI가 문장을 하나씩 살펴보고 있어요. 보통 5초 안팎 걸려요." }),
    ),
    h("div", { class: "skeleton-list" }, skeletonCard(), skeletonCard()),
    h(
      "div",
      { class: "loading-actions" },
      h(
        "button",
        { type: "button", class: "btn btn-secondary", onclick: onCancel },
        icon("x", 18),
        h("span", { text: "첨삭 취소" }),
      ),
      h("span", { class: "hint", text: "20초가 지나면 자동으로 멈춰요." }),
    ),
  );
}

export type AiErrorHandlers = {
  onRetry?: () => void;
  onSettings?: () => void;
  onDismiss?: () => void;
  canRetry?: boolean;
};

/** 오류 원인 + 해결 방법 + 재시도/설정 버튼 */
export function buildAiErrorNode(error: unknown, handlers: AiErrorHandlers = {}): HTMLElement {
  const info = describeFeedbackError(error);
  const actions: HTMLElement[] = [];
  const canRetry = (handlers.canRetry ?? true) && info.retryable;
  if (canRetry && handlers.onRetry) {
    actions.push(
      h(
        "button",
        { type: "button", class: "btn btn-secondary btn-small", onclick: handlers.onRetry },
        icon("refresh", 16),
        h("span", { text: "다시 시도" }),
      ),
    );
  }
  if (info.needsSettings && handlers.onSettings) {
    actions.push(
      h(
        "button",
        { type: "button", class: "btn btn-primary btn-small", onclick: handlers.onSettings },
        icon("settings", 16),
        h("span", { text: "설정 열기" }),
      ),
    );
  }
  if (handlers.onDismiss) {
    actions.push(
      h("button", {
        type: "button",
        class: "btn btn-ghost btn-small",
        onclick: handlers.onDismiss,
        text: "닫기",
      }),
    );
  }

  return h(
    "div",
    { class: `ai-error ${info.code === "aborted" ? "ai-error-muted" : ""}`, role: info.code === "aborted" ? "status" : "alert" },
    icon(info.code === "aborted" ? "info" : "alert", 20),
    h(
      "div",
      { class: "ai-error-content" },
      h("p", { class: "ai-error-message", text: info.message }),
      actions.length > 0 ? h("div", { class: "ai-error-actions" }, ...actions) : null,
    ),
  );
}
