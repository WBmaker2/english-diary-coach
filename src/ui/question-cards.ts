import type { ViewContext, ViewResult } from "../app/router";
import { store } from "../app/store";
import { LEVEL_LABEL } from "../domain/prompts";
import { h } from "./dom";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";

/** 현재 질문 팩을 A4 카드로 인쇄하는 화면 (서버 없음, 브라우저 인쇄) */
export function mountQuestionCards(ctx: ViewContext): ViewResult {
  const pack = store.getActivePack();
  const previousTitle = document.title;
  document.title = `질문 카드 – ${pack.name}`;
  ctx.onCleanup(() => {
    document.title = previousTitle;
  });

  const printButton = h(
    "button",
    {
      type: "button",
      class: "btn btn-primary btn-small btn-pulse no-print",
      onclick: () => window.print(),
    },
    icon("print", 16),
    h("span", { text: "질문 카드 인쇄 / PDF" }),
  );

  const header = subHeader(ctx, {
    back: { href: "#/settings", label: "설정" },
    title: "질문 카드 인쇄",
    actions: [printButton],
  });

  const cards = pack.prompts.map((prompt, index) =>
    h(
      "article",
      { class: "question-card" },
      h(
        "div",
        { class: "question-card-top" },
        h("span", { class: "question-card-num", text: String(index + 1).padStart(2, "0") }),
        h("span", { class: "question-card-pack", text: pack.name }),
        h("span", { class: "question-card-level", text: LEVEL_LABEL[prompt.level] }),
      ),
      h("p", { class: "question-card-text", text: prompt.text }),
      h(
        "div",
        { class: "question-card-lines", "aria-hidden": "true" },
        h("span", {}),
        h("span", {}),
        h("span", {}),
      ),
    ),
  );

  const info = h(
    "div",
    { class: "card question-cards-info no-print" },
    h(
      "p",
      {},
      h("strong", { text: `‘${pack.name}’ 질문 ${pack.prompts.length}개` }),
      "를 A4 카드로 인쇄해요. 카드를 잘라 책상 위에 세워 두거나 게시판에 붙여 쓸 수 있어요.",
    ),
    h("p", {
      class: "hint",
      text: "인쇄 대화상자에서 ‘PDF로 저장’을 고르면 파일로도 남길 수 있어요. 다른 질문 팩으로 바꾸려면 설정 > 질문 팩에서 골라 주세요.",
    }),
  );

  const sheet = h(
    "section",
    { class: "question-cards-sheet", "aria-label": `${pack.name} 질문 카드 ${pack.prompts.length}개` },
    ...cards,
  );

  const el = h(
    "div",
    { class: "screen question-cards-screen" },
    header,
    mainEl(flashBanner(ctx.flash), info, sheet),
  );

  return { el };
}
