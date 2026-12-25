import { mountClassSummary } from "../ui/class-summary";
import { mountFeedback } from "../ui/feedback-view";
import { mountHistory } from "../ui/history";
import { mountHome } from "../ui/home";
import { mountNotes } from "../ui/notes";
import { mountPackShare } from "../ui/pack-share";
import { mountQuestionCards } from "../ui/question-cards";
import { mountWeeklyReport } from "../ui/weekly-report";
import { mountSettings } from "../ui/settings";
import { mountWriter } from "../ui/writer";
import type { FlashMessage } from "../domain/types";
import { h } from "../ui/dom";

export type FlashInput = FlashMessage | string | null | undefined;

export type NavigateOptions = {
  flash?: FlashInput;
  replace?: boolean;
};

export type ViewContext = {
  routePath: string;
  query: URLSearchParams;
  flash: FlashMessage | null;
  navigate: (to: string, options?: NavigateOptions) => void;
  refresh: (options?: { flash?: FlashInput }) => void;
  onCleanup: (fn: () => void) => void;
};

export type ViewResult = {
  el: HTMLElement;
  cleanup?: () => void;
};

export type ViewMount = (ctx: ViewContext) => ViewResult;

const ROUTES: Record<string, ViewMount> = {
  "/home": mountHome,
  "/write": mountWriter,
  "/feedback": mountFeedback,
  "/history": mountHistory,
  "/report": mountWeeklyReport,
  "/settings": mountSettings,
  "/question-cards": mountQuestionCards,
  "/pack": mountPackShare,
  "/class-summary": mountClassSummary,
  "/notes": mountNotes,
};

const ROUTE_ALIASES: Record<string, string> = {
  "/": "/home",
  "": "/home",
  "/stats": "/history",
  "/questions": "/question-cards",
};

let currentCleanup: (() => void) | null = null;
let pendingFlash: FlashMessage | null = null;
let started = false;

function toFlash(input: FlashInput): FlashMessage | null {
  if (!input) return null;
  if (typeof input === "string") return { text: input, tone: "success" };
  return input;
}

function parseLocation(): { path: string; query: URLSearchParams } {
  const raw = window.location.hash.replace(/^#/, "");
  const [rawPath = "", rawQuery = ""] = raw.split("?");
  const path = rawPath || "/home";
  return { path, query: new URLSearchParams(rawQuery) };
}

function renderCurrent(): void {
  const app = document.getElementById("app");
  if (!app) return;

  if (currentCleanup) {
    try {
      currentCleanup();
    } catch {
      // 정리 중 오류는 무시하고 다음 화면을 그린다.
    }
    currentCleanup = null;
  }

  let { path, query } = parseLocation();
  if (ROUTE_ALIASES[path]) {
    const alias = ROUTE_ALIASES[path]!;
    const target = alias === "/home" ? "#/home" : `#${alias}${query.toString() ? `?${query}` : ""}`;
    history.replaceState(null, "", target);
    path = alias;
  }
  let mount = ROUTES[path];
  if (!mount) {
    history.replaceState(null, "", "#/home");
    path = "/home";
    query = new URLSearchParams();
    mount = mountHome;
  }

  const cleanups: Array<() => void> = [];
  const flash = pendingFlash;
  pendingFlash = null;

  const ctx: ViewContext = {
    routePath: path,
    query,
    flash,
    navigate,
    refresh,
    onCleanup: (fn) => {
      cleanups.push(fn);
    },
  };

  let result: ViewResult;
  try {
    result = mount(ctx);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "화면을 그리는 중 문제가 생겼어요.";
    result = {
      el: h(
        "div",
        { class: "screen" },
        h(
          "main",
          { id: "main", class: "container main", tabIndex: -1 },
          h("h1", { class: "page-title", "data-view-heading": "true", tabIndex: -1 }, "문제가 생겼어요"),
          h("div", { class: "card", role: "alert" }, `화면을 다시 불러와 주세요. (${message})`),
          h("a", { class: "btn btn-primary", href: "#/home" }, "홈으로 돌아가기"),
        ),
      ),
    };
  }

  app.replaceChildren(result.el);
  currentCleanup = () => {
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
    result.cleanup?.();
  };

  window.scrollTo(0, 0);
  const heading = result.el.querySelector<HTMLElement>("[data-view-heading]");
  if (heading) {
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }
}

export function navigate(to: string, options: NavigateOptions = {}): void {
  const normalized = to.startsWith("#") ? to.slice(1) : to;
  const targetHash = `#${normalized.startsWith("/") ? normalized : `/${normalized}`}`;
  const flash = options.flash !== undefined ? toFlash(options.flash) : null;
  if (options.flash !== undefined) pendingFlash = flash;

  if (window.location.hash === targetHash) {
    renderCurrent();
    return;
  }
  if (options.replace) {
    history.replaceState(null, "", targetHash);
    renderCurrent();
    return;
  }
  window.location.hash = targetHash;
  // hashchange 이벤트가 renderCurrent를 호출한다.
}

export function refresh(options: { flash?: FlashInput } = {}): void {
  if (options.flash !== undefined) pendingFlash = toFlash(options.flash);
  renderCurrent();
}

export function startRouter(): void {
  if (started) return;
  started = true;

  if (!window.location.hash.startsWith("#/")) {
    history.replaceState(null, "", "#/home");
  }
  window.addEventListener("hashchange", () => {
    if (!window.location.hash.startsWith("#/")) return;
    renderCurrent();
  });
  renderCurrent();
}
