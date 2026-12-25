import type { ViewContext, ViewResult } from "../app/router";
import { store } from "../app/store";
import { decodePackFromUrl } from "../domain/pack-codec";
import { LEVEL_LABEL } from "../domain/prompts";
import { h } from "./dom";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";

/** 공유 링크(#/pack?data=...)로 받은 질문 팩을 미리 보고 내 팩으로 추가하는 화면 */
export function mountPackShare(ctx: ViewContext): ViewResult {
  const header = subHeader(ctx, {
    back: { href: "#/home", label: "홈" },
    title: "공유받은 질문 팩",
  });

  const decoded = decodePackFromUrl(ctx.query.get("data"));
  if (!decoded.ok) {
    return {
      el: h(
        "div",
        { class: "screen pack-share-screen" },
        header,
        mainEl(
          flashBanner(ctx.flash),
          h(
            "section",
            { class: "card not-found-card", role: "alert" },
            h("h2", { text: "질문 팩을 열 수 없어요" }),
            h("p", { text: decoded.error }),
            h("p", {
              class: "hint",
              text: "공유 링크가 잘렸거나 다른 앱의 링크일 수 있어요. 링크를 보낸 사람에게 다시 받아 보세요.",
            }),
            h(
              "div",
              { class: "today-actions" },
              h("a", { class: "btn btn-primary", href: "#/home" }, icon("home", 18), h("span", { text: "홈으로" })),
              h(
                "a",
                { class: "btn btn-secondary", href: "#/settings" },
                icon("settings", 18),
                h("span", { text: "설정으로" }),
              ),
            ),
          ),
        ),
      ),
    };
  }

  const pack = decoded.pack;
  const existing = store.customPacks.some((item) => item.id === pack.id);
  const errorEl = h("div", { class: "form-error", role: "alert", hidden: true });

  const previewItems = pack.prompts
    .slice(0, 8)
    .map((prompt) => h("li", {}, h("span", { text: prompt.text }), h("span", { class: "tag-id", text: LEVEL_LABEL[prompt.level] })));
  if (pack.prompts.length > 8) {
    previewItems.push(h("li", { class: "pack-preview-more", text: `… 외 ${pack.prompts.length - 8}개 질문` }));
  }

  const addLabel = h("span", { text: "질문 팩 추가하고 시작하기" });
  const addButton = h(
    "button",
    { type: "button", class: "btn btn-primary btn-pulse", id: "add-shared-pack" },
    icon("plus", 18),
    addLabel,
  );
  addButton.addEventListener("click", () => {
    void (async () => {
      addButton.disabled = true;
      try {
        const result = await store.saveCustomPack(pack, true);
        ctx.navigate("/home", {
          flash: {
            text: result.overwrote
              ? `질문 팩 ‘${result.pack.name}’을 새 내용으로 바꿨어요. 이제 이 질문 팩에서 질문을 골라요.`
              : `질문 팩 ‘${result.pack.name}’을 추가했어요. 이제 이 질문 팩에서 질문을 골라요.`,
            tone: "success",
          },
        });
      } catch (error) {
        addButton.disabled = false;
        errorEl.textContent =
          error instanceof Error ? error.message : "질문 팩을 추가하지 못했어요.";
        errorEl.hidden = false;
      }
    })();
  });

  const card = h(
    "section",
    { class: "card pack-share-card", "aria-labelledby": "shared-pack-name" },
    h("p", { class: "eyebrow", text: "공유받은 질문 팩" }),
    h("h2", { id: "shared-pack-name", class: "pack-share-name", text: pack.name }),
    pack.description ? h("p", { class: "pack-share-desc", text: pack.description }) : null,
    h("p", {
      class: "hint",
      text: `질문 ${pack.prompts.length}개 · 내 기기에 ‘내 팩’으로 저장돼요. 저장한 팩은 설정에서 바꾸거나 삭제할 수 있어요.`,
    }),
    existing
      ? h("p", { class: "field-notice" }, icon("info", 15), h("span", { text: "같은 id의 내 팩이 이미 있어요. 추가하면 새 질문 내용으로 바뀌어요." }))
      : null,
    h("h3", { class: "pack-preview-title", text: "질문 미리 보기" }),
    h("ol", { class: "pack-preview-list" }, ...previewItems),
    errorEl,
    h(
      "div",
      { class: "today-actions" },
      addButton,
      h("a", { class: "btn btn-secondary", href: "#/home" }, h("span", { text: "추가하지 않고 홈으로" })),
    ),
    h("p", {
      class: "hint",
      text: "질문 팩은 이 링크 안에만 담겨 있어요. 추가하지 않으면 아무것도 저장되지 않아요.",
    }),
  );

  const el = h(
    "div",
    { class: "screen pack-share-screen" },
    header,
    mainEl(flashBanner(ctx.flash), card),
  );

  return { el };
}
