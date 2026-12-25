import type { ViewContext, ViewResult } from "../app/router";
import { store } from "../app/store";
import { tagMeta } from "../data/tags";
import { addDaysISO, formatKoDateFull, startOfWeekMonday, todayISO, weekRange } from "../domain/dates";
import { buildReportShareText, buildWeeklyReport } from "../domain/stats";
import {
  getWeeklyGoal,
  getWeeklyGoalCheck,
  setWeeklyGoal,
  setWeeklyGoalCheck,
} from "../storage/draft";
import { h } from "./dom";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";

export function mountWeeklyReport(ctx: ViewContext): ViewResult {
  const now = new Date();
  const weekStart = startOfWeekMonday(now);
  const { startISO, endISO } = weekRange(weekStart);
  const storedGoal = getWeeklyGoal(startISO);
  const report = buildWeeklyReport(store.entries, weekStart, storedGoal);

  const previousTitle = document.title;
  document.title = `주간 리포트 ${startISO} ~ ${endISO}`;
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
    h("span", { text: "인쇄 / PDF로 저장" }),
  );

  const header = subHeader(ctx, {
    back: { href: "#/history", label: "기록" },
    title: "주간 리포트",
    actions: [printButton],
  });

  const tagList =
    report.topTags.length > 0
      ? h(
          "ol",
          { class: "report-tags" },
          ...report.topTags.map((item, index) => {
            const meta = tagMeta(item.tag);
            return h(
              "li",
              {},
              h("span", { class: "report-tag-rank", text: `${index + 1}.` }),
              h("strong", { text: meta.label }),
              h("span", { class: "tag-id", text: `(${item.tag})` }),
              h("span", { class: "report-tag-count", text: `${item.count}회` }),
            );
          }),
        )
      : h("p", { class: "report-empty", text: "이번 주에는 새로 반복된 실수가 없어요." });

  const exampleList =
    report.examples.length > 0
      ? h(
          "div",
          { class: "report-examples" },
          ...report.examples.map((pair, index) =>
            h(
              "div",
              { class: "report-example" },
              h("p", { class: "report-example-line" }, h("span", { class: "report-example-label", text: "전:" }), h("span", { class: "report-example-before", text: pair.before })),
              h("p", { class: "report-example-line" }, h("span", { class: "report-example-label", text: "후:" }), h("span", { class: "report-example-after", text: pair.after })),
              index < report.examples.length - 1 ? h("hr", { class: "report-example-sep" }) : null,
            ),
          ),
        )
      : h("p", { class: "report-empty", text: "이번 주에는 다시 쓰기 예시가 아직 없어요. 첨삭을 읽고 내 문장으로 다시 써 보세요." });

  const goalText = h("span", { class: "goal-text" });
  const initialGoal = storedGoal.trim();
  goalText.textContent = initialGoal || "아직 정하지 않았어요";

  const goalInput = h("input", {
    type: "text",
    id: "weekly-goal",
    class: "input",
    maxLength: 80,
    placeholder: "예: 과거 시제 동사에 -ed를 붙였는지 확인하고 쓰기",
    autocomplete: "off",
    "aria-describedby": "weekly-goal-hint",
  });
  goalInput.value = storedGoal;
  goalInput.addEventListener("input", () => {
    setWeeklyGoal(startISO, goalInput.value);
    goalText.textContent = goalInput.value.trim() || "아직 정하지 않았어요";
  });

  const reportSheet = h(
    "article",
    { class: "report-sheet", "aria-labelledby": "report-heading" },
    h(
      "header",
      { class: "report-head" },
      h("p", { class: "report-kicker", text: "English Diary Weekly Report" }),
      h("h2", { id: "report-heading", class: "report-heading", text: "AI 영어일기 첨삭 노트 · 주간 리포트" }),
      h("p", { class: "report-period", text: `${report.weekStart} ~ ${report.weekEnd}` }),
    ),
    h(
      "section",
      { class: "report-summary", "aria-label": "이번 주 요약" },
      h(
        "p",
        { class: "report-summary-line" },
        h("strong", { text: `쓴 날 ${report.daysWritten}/7일` }),
        " · ",
        `문장 ${report.sentenceCount}개`,
        " · ",
        `다시 쓰기 ${report.rewrites}편`,
      ),
    ),
    h(
      "section",
      { class: "report-block" },
      h("h3", { class: "report-block-title", text: "이번 주 자주 만난 태그" }),
      tagList,
    ),
    h(
      "section",
      { class: "report-block" },
      h("h3", { class: "report-block-title", text: "내가 고친 문장" }),
      exampleList,
    ),
    h(
      "section",
      { class: "report-block report-goal-block" },
      h(
        "div",
        { class: "no-print report-goal-editor" },
        h("label", { for: "weekly-goal", class: "field-label", text: "다음 주 목표 (한 줄)" }),
        goalInput,
        h("p", { id: "weekly-goal-hint", class: "hint", text: "80자까지 쓸 수 있어요. 입력한 목표는 이 기기에만 저장돼요." }),
      ),
      h(
        "p",
        { class: "report-goal-print" },
        h("strong", { text: "다음 주 목표: " }),
        goalText,
      ),
    ),
    h(
      "footer",
      { class: "report-foot" },
      h("p", { class: "report-disclaimer", text: "※ AI 첨삭은 참고용이며 점수·평가가 아닙니다." }),
      h("p", {
        class: "report-generated",
        text: `${formatKoDateFull(todayISO(now))} 출력 · 내 기기에 저장된 일기 기준`,
      }),
    ),
  );

  // 지난주 목표 돌아보기 (화면 전용, 인쇄에는 넣지 않음)
  const prevStartISO = addDaysISO(startISO, -7);
  const prevGoal = getWeeklyGoal(prevStartISO).trim();
  let reflection: HTMLElement;
  if (prevGoal) {
    const goalCheck = h("input", {
      type: "checkbox",
      id: "goal-check",
      checked: getWeeklyGoalCheck(prevStartISO),
    });
    const goalStatus = h("span", { class: "sr-only", role: "status", "aria-live": "polite" });
    goalCheck.addEventListener("change", () => {
      setWeeklyGoalCheck(prevStartISO, goalCheck.checked);
      goalStatus.textContent = goalCheck.checked
        ? "지난주 목표를 지킨 것으로 체크했어요."
        : "지난주 목표 체크를 풀었어요.";
    });
    reflection = h(
      "section",
      { class: "card report-reflection no-print", "aria-labelledby": "reflection-title" },
      h("h3", { id: "reflection-title", class: "report-block-title", text: "지난주 목표 돌아보기" }),
      h(
        "label",
        { class: "checkbox-row", for: "goal-check" },
        goalCheck,
        h(
          "span",
          {},
          h("strong", { text: `지난주 목표 “${prevGoal}”를 지켜서 썼어요` }),
          h("span", { class: "checkbox-hint", text: "스스로 체크해 두면 이 기기에 저장돼요. 다음 주에 다시 확인할 수 있어요." }),
        ),
      ),
      goalStatus,
    );
  } else {
    reflection = h(
      "section",
      { class: "card report-reflection no-print", "aria-labelledby": "reflection-title" },
      h("h3", { id: "reflection-title", class: "report-block-title", text: "지난주 목표 돌아보기" }),
      h("p", {
        class: "hint",
        text: "지난주에 세운 목표가 없어요. 이번 주 목표를 정해 두면 다음 주에 돌아볼 수 있어요.",
      }),
    );
  }

  const shareText = buildReportShareText(report);
  const shareStatus = h("p", { class: "copy-status share-status", role: "status", "aria-live": "polite" });
  const toolbarButtons: HTMLElement[] = [printButton.cloneNode(true) as HTMLElement];
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    const shareButton = h(
      "button",
      { type: "button", class: "btn btn-secondary btn-small", id: "share-report" },
      icon("share", 16),
      h("span", { text: "공유하기" }),
    );
    shareButton.addEventListener("click", () => {
      void (async () => {
        try {
          await navigator.share({
            title: `AI 영어일기 주간 리포트 (${report.weekStart} ~ ${report.weekEnd})`,
            text: shareText,
          });
          shareStatus.textContent = "공유 창을 열었어요.";
        } catch (error) {
          if ((error as { name?: string } | null)?.name !== "AbortError") {
            shareStatus.textContent = "공유를 마치지 못했어요. 다시 시도해 주세요.";
          }
        }
      })();
    });
    toolbarButtons.push(shareButton);
  }

  const toolbar = h(
    "div",
    { class: "report-toolbar no-print" },
    ...toolbarButtons,
    h("span", {
      class: "hint",
      text: "A4 한 장에 맞춰 인쇄돼요. 인쇄 대화상자에서 ‘PDF로 저장’을 고르면 파일로도 남길 수 있어요.",
    }),
    shareStatus,
  );
  toolbar.querySelector("button")?.addEventListener("click", () => window.print());

  const el = h(
    "div",
    { class: "screen report-screen" },
    header,
    mainEl(flashBanner(ctx.flash), reportSheet, reflection, toolbar),
  );

  return { el };
}
