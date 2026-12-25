import { isOnline, subscribeNetwork } from "../app/network";
import type { ViewContext } from "../app/router";
import type { FlashMessage } from "../domain/types";
import { h } from "./dom";
import { icon } from "./icons";

/** 라우트 이동 뒤 한 번만 보여 주는 알림 배너 */
export function flashBanner(flash: FlashMessage | null): HTMLElement | null {
  if (!flash) return null;
  const tone = flash.tone ?? "info";
  const role = tone === "error" ? "alert" : "status";
  const iconName = tone === "success" ? "check" : tone === "error" ? "alert" : "info";
  return h(
    "div",
    { class: `flash flash-${tone}`, role },
    icon(iconName, 18),
    h("span", { text: flash.text }),
  );
}

/** 오프라인일 때만 보이는 작은 표시 */
export function offlinePill(ctx: Pick<ViewContext, "onCleanup">): HTMLElement {
  const pill = h(
    "span",
    { class: "offline-pill", role: "status", hidden: true },
    icon("info", 16),
    h("span", { text: "오프라인 · AI 첨삭만 쉬어요" }),
  );
  const update = () => {
    pill.hidden = isOnline();
  };
  update();
  ctx.onCleanup(subscribeNetwork(update));
  return pill;
}

/** 홈 상단: 브랜드 + 기록/설정 내비게이션 */
export function homeHeader(ctx: ViewContext, active?: "home" | "history" | "settings"): HTMLElement {
  const navLink = (href: string, label: string, iconName: "calendar" | "settings", key: "history" | "settings") =>
    h(
      "a",
      {
        class: active === key ? "nav-link is-active" : "nav-link",
        href,
        "aria-current": active === key ? "page" : undefined,
      },
      icon(iconName, 18),
      h("span", { text: label }),
    );

  return h(
    "header",
    { class: "app-header" },
    h(
      "div",
      { class: "header-inner container" },
      h(
        "a",
        { class: "brand", href: "#/home", "aria-label": "AI 영어일기 첨삭 노트 홈" },
        h("span", { class: "brand-seal", "aria-hidden": "true" }, "Aa"),
        h(
          "span",
          { class: "brand-text" },
          h("span", { class: "brand-title", text: "AI 영어일기 첨삭 노트" }),
          h("span", { class: "brand-sub", text: "하루 3문장 · 직접 고쳐 쓰기" }),
        ),
      ),
      h(
        "div",
        { class: "header-right" },
        offlinePill(ctx),
        h(
          "nav",
          { class: "top-nav", "aria-label": "주요 메뉴" },
          navLink("#/history", "기록", "calendar", "history"),
          navLink("#/settings", "설정", "settings", "settings"),
        ),
      ),
    ),
  );
}

export type SubHeaderOptions = {
  back?: { href: string; label: string };
  title: string;
  /** 오른쪽에 둘 버튼·링크 */
  actions?: (Node | null)[];
  iconName?: Parameters<typeof icon>[0];
};

/** 하위 화면 상단: 뒤로가기 + h1 + 작업 버튼 */
export function subHeader(ctx: ViewContext, options: SubHeaderOptions): HTMLElement {
  const heading = h(
    "h1",
    { class: "page-title", "data-view-heading": "true", tabIndex: -1 },
    options.iconName ? icon(options.iconName, 22) : null,
    h("span", { text: options.title }),
  );

  const left = h(
    "div",
    { class: "sub-header-left" },
    options.back
      ? h(
          "a",
          { class: "back-link", href: options.back.href },
          icon("arrowLeft", 18),
          h("span", { text: options.back.label }),
        )
      : null,
    heading,
  );

  return h(
    "header",
    { class: "app-header sub-header" },
    h(
      "div",
      { class: "header-inner container" },
      left,
      h(
        "div",
        { class: "header-right" },
        offlinePill(ctx),
        options.actions && options.actions.length > 0
          ? h("div", { class: "header-actions" }, ...(options.actions as Node[]))
          : null,
      ),
    ),
  );
}

/** 본문 컨테이너 (id="main"은 건너뛰기 링크 대상) */
export function mainEl(...children: (Node | null | undefined | false | string)[]): HTMLElement {
  return h("main", { id: "main", class: "container main", tabIndex: -1 }, ...(children.filter(Boolean) as (Node | string)[]));
}
