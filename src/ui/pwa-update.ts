import { h } from "./dom";
import { icon } from "./icons";

/**
 * 새 서비스 워커가 준비됐을 때 하단에 뜨는 업데이트 배너.
 * "새 버전으로 새로고침"을 누르면 새 서비스 워커를 활성화하고 페이지를 새로고침한다.
 */
export function showPwaUpdateBanner(onReload: () => void | Promise<void>): HTMLElement {
  const existing = document.getElementById("pwa-update-banner");
  if (existing) return existing;

  const reloadButton = h(
    "button",
    { type: "button", class: "btn btn-primary btn-small btn-pulse", id: "pwa-update-reload" },
    icon("refresh", 16),
    h("span", { text: "새 버전으로 새로고침" }),
  );
  const laterButton = h("button", {
    type: "button",
    class: "btn btn-ghost btn-small",
    id: "pwa-update-later",
    text: "나중에",
  });

  const banner = h(
    "div",
    {
      class: "pwa-banner",
      id: "pwa-update-banner",
      role: "status",
      "aria-live": "polite",
    },
    icon("info", 18),
    h("span", { class: "pwa-banner-text", text: "새 버전이 준비됐어요. 새로고침하면 최신 기능을 쓸 수 있어요." }),
    h("div", { class: "pwa-banner-actions" }, reloadButton, laterButton),
  );

  reloadButton.addEventListener("click", () => {
    reloadButton.disabled = true;
    void Promise.resolve(onReload()).catch(() => {
      reloadButton.disabled = false;
    });
  });
  laterButton.addEventListener("click", () => {
    banner.remove();
  });

  document.body.appendChild(banner);
  return banner;
}
