import { appendChildNodes, h, type Child } from "./dom";

export type ModalVariant = "primary" | "cancel" | "danger" | "ghost";

export type ModalAction = {
  id: string;
  label: string;
  variant?: ModalVariant;
  autofocus?: boolean;
};

export type ModalOptions = {
  title: string;
  body?: Child;
  actions: ModalAction[];
  /** 첫 포커스를 받을 버튼 id (지정 없으면 autofocus 또는 첫 버튼) */
  initialFocusId?: string;
  wide?: boolean;
};

let modalSeq = 0;

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hidden && el.getAttribute("aria-hidden") !== "true",
  );
}

/**
 * 접근 가능한 모달 대화상자.
 * - role="dialog" aria-modal="true", 바깥 앱은 inert 처리
 * - 첫 포커스는 취소 버튼(autofocus), Esc로 닫기, 포커스 트랩, 닫힌 뒤 원래 요소로 포커스 복귀
 * - 선택한 action id(또는 null)로 resolve
 */
export function openModal(options: ModalOptions): Promise<string | null> {
  const titleId = `modal-title-${++modalSeq}`;
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const app = document.getElementById("app");
  const skip = document.getElementById("skip-link");
  const inertTargets = [app, skip].filter((el): el is HTMLElement => Boolean(el));
  const previousInert = inertTargets.map((el) => el.hasAttribute("inert"));
  for (const el of inertTargets) el.setAttribute("inert", "");

  const dialog = h("div", {
    class: options.wide ? "modal modal-wide" : "modal",
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": titleId,
    tabIndex: -1,
  });

  const title = h("h2", { id: titleId, class: "modal-title", text: options.title });
  const body = h("div", { class: "modal-body" });
  if (options.body !== undefined) appendChildNodes(body, options.body);

  const actions = h("div", { class: "modal-actions" });
  const buttons: HTMLButtonElement[] = [];
  for (const action of options.actions) {
    const variant = action.variant ?? (action.id === "cancel" ? "cancel" : "primary");
    const className =
      variant === "primary"
        ? "btn btn-primary"
        : variant === "danger"
          ? "btn btn-danger"
          : variant === "ghost"
            ? "btn btn-ghost"
            : "btn btn-secondary";
    const button = h(
      "button",
      {
        type: "button",
        class: className,
        dataset: { action: action.id },
        onclick: () => close(action.id),
      },
      action.label,
    );
    if (
      action.autofocus ||
      action.id === options.initialFocusId ||
      (options.initialFocusId === undefined &&
        !options.actions.some((a) => a.autofocus) &&
        action === options.actions[0])
    ) {
      button.dataset.autofocus = "true";
    }
    buttons.push(button);
    actions.appendChild(button);
  }
  dialog.append(title, body, actions);

  const overlay = h("div", { class: "modal-overlay" }, dialog);
  let closed = false;
  let resolveFn: (value: string | null) => void = () => undefined;
  const promise = new Promise<string | null>((resolve) => {
    resolveFn = resolve;
  });

  function close(result: string | null): void {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKeyDown, true);
    overlay.remove();
    inertTargets.forEach((el, index) => {
      if (!previousInert[index]) el.removeAttribute("inert");
    });
    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
    resolveFn(result);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(null);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = getFocusable(dialog);
    if (focusable.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !dialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dialog.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close(null);
  });
  document.addEventListener("keydown", onKeyDown, true);
  document.body.appendChild(overlay);

  const initial =
    buttons.find((b) => b.dataset.autofocus === "true") ?? buttons[0] ?? dialog;
  initial.focus({ preventScroll: true });

  return promise;
}
