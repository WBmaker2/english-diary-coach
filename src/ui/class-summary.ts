import type { ViewContext, ViewResult } from "../app/router";
import { tagMeta } from "../data/tags";
import {
  mergeClassSummaries,
  validateClassSummary,
  type ClassSummary,
  type MergedClassSummary,
} from "../domain/class-summary";
import { h, replaceChildrenSafe } from "./dom";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";

function buildMergedView(merged: MergedClassSummary): HTMLElement {
  const maxCount = merged.tagCounts[0]?.count ?? 0;
  const tags =
    merged.tagCounts.length > 0
      ? h(
          "div",
          { class: "class-summary-tags" },
          h("h3", { text: "자주 만난 태그" }),
          ...merged.tagCounts.map((item) => {
            const meta = tagMeta(item.tag);
            const width = Math.max(6, Math.round((item.count / maxCount) * 100));
            return h(
              "div",
              { class: "bar-row", dataset: { tag: item.tag } },
              h(
                "div",
                { class: "bar-label" },
                h("span", { class: "bar-name", text: meta.label }),
                h("span", { class: "bar-id", text: item.tag }),
              ),
              h(
                "div",
                { class: "bar-track", "aria-hidden": "true" },
                h("div", { class: "bar-fill", style: { width: `${width}%` } }),
              ),
              h("span", { class: "bar-count", text: `${item.count}회` }),
            );
          }),
        )
      : h("p", { class: "empty-note", text: "합친 요약에 AI 첨삭 태그가 아직 없어요." });

  return h(
    "section",
    { class: "card class-summary-card", "aria-labelledby": "merged-title" },
    h(
      "div",
      { class: "section-head" },
      h("h2", { id: "merged-title" }, icon("list", 20), h("span", { text: "합친 결과" })),
    ),
    h(
      "p",
      { class: "class-summary-line", id: "class-summary-line" },
      `요약 ${merged.summaries}개 · 일기 ${merged.entriesCount}개 · 문장 ${merged.sentenceCount}개 · 다시 쓰기 ${merged.rewrites}편 · 작성한 날 합계 ${merged.daysWritten}일`,
    ),
    tags,
    h("p", {
      class: "hint",
      text: "익명 요약에는 학생 이름·일기 제목·본문·id가 들어 있지 않아요. 같은 학생의 파일을 두 번 넣으면 두 번 합쳐지니 한 번씩만 넣어 주세요.",
    }),
  );
}

/** 학생들이 내보낸 익명 요약 JSON을 로컬에서 합쳐 보는 교사용 화면 (서버 없음) */
export function mountClassSummary(ctx: ViewContext): ViewResult {
  const header = subHeader(ctx, {
    back: { href: "#/settings", label: "설정" },
    title: "반 요약 합치기",
  });

  const message = h("div", { class: "flash", id: "class-summary-message", role: "status", hidden: true });
  const resultsHost = h("div", { class: "class-summary-results" });
  const fileInput = h("input", {
    type: "file",
    id: "class-summary-files",
    class: "input file-input",
    accept: ".json,application/json",
    multiple: true,
  });

  const setMessage = (text: string, tone: "info" | "success" | "error"): void => {
    if (!text) {
      replaceChildrenSafe(message);
      message.hidden = true;
      return;
    }
    message.hidden = false;
    message.className = `flash flash-${tone}`;
    message.setAttribute("role", tone === "error" ? "alert" : "status");
    replaceChildrenSafe(
      message,
      icon(tone === "error" ? "alert" : tone === "success" ? "check" : "info", 18),
      h("span", { text }),
    );
  };

  const emptyView = () =>
    h("p", {
      class: "empty-note",
      text: "아직 합친 요약이 없어요. 학생들이 각자 설정 > 데이터 > ‘익명 요약 내보내기’로 만든 JSON 파일을 여러 개 골라 보세요.",
    });
  replaceChildrenSafe(resultsHost, emptyView());

  fileInput.addEventListener("change", () => {
    void (async () => {
      const files = Array.from(fileInput.files ?? []);
      fileInput.value = "";
      if (files.length === 0) return;
      const loaded: ClassSummary[] = [];
      let invalid = 0;
      for (const file of files) {
        if (file.size > 2 * 1024 * 1024) {
          invalid++;
          continue;
        }
        try {
          const parsed: unknown = JSON.parse(await file.text());
          const summary = validateClassSummary(parsed);
          if (summary) loaded.push(summary);
          else invalid++;
        } catch {
          invalid++;
        }
      }
      if (loaded.length === 0) {
        replaceChildrenSafe(resultsHost, emptyView());
        setMessage(
          "읽을 수 있는 익명 요약 파일이 없어요. 설정 > 데이터 > ‘익명 요약 내보내기’로 만든 JSON인지 확인해 주세요.",
          "error",
        );
        return;
      }
      replaceChildrenSafe(resultsHost, buildMergedView(mergeClassSummaries(loaded)));
      setMessage(
        invalid > 0
          ? `요약 ${loaded.length}개를 합쳤어요. 잘못된 파일 ${invalid}개는 건너뛰었어요.`
          : `요약 ${loaded.length}개를 합쳤어요.`,
        "success",
      );
    })();
  });

  const el = h(
    "div",
    { class: "screen class-summary-screen" },
    header,
    mainEl(
      flashBanner(ctx.flash),
      h(
        "div",
        { class: "class-summary-stack" },
        h(
          "section",
          { class: "card upload-card", "aria-labelledby": "class-summary-upload-title" },
          h(
            "h2",
            { id: "class-summary-upload-title" },
            icon("upload", 20),
            h("span", { text: "학생 요약 파일 고르기" }),
          ),
          h("p", {
            class: "hint",
            text: "학생들이 각자 내보낸 익명 요약 JSON 파일을 한 번에 여러 개 골라 주세요. 파일은 이 브라우저 밖으로 나가지 않고, 이름·일기 제목·본문·id는 들어 있지 않아요.",
          }),
          h("label", {
            for: "class-summary-files",
            class: "field-label",
            text: "익명 요약 JSON 파일 (여러 개 선택 가능)",
          }),
          fileInput,
        ),
        message,
        resultsHost,
        h("p", {
          class: "hint",
          text: "반 전체의 평균 문장 수나 다시 쓰기 횟수를 보고 싶다면 합친 결과의 숫자를 반 학생 수로 나눠 보세요. 모든 계산은 이 브라우저 안에서만 이뤄져요.",
        }),
      ),
    ),
  );

  return { el };
}
