import { tagMeta, tagOrder } from "../data/tags";
import { formatShortDate } from "../domain/dates";
import {
  tagCounts,
  thisWeekSummary,
  weeklyTagTrend,
  type TagCount,
} from "../domain/stats";
import type { Entry, ErrorTag } from "../domain/types";
import { h } from "./dom";
import { icon } from "./icons";

function buildBarRow(item: TagCount, maxCount: number): HTMLElement {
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
}

function heatLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

function buildTrendBlock(entries: readonly Entry[], now: Date): HTMLElement {
  const trend = weeklyTagTrend(entries, 8, now);
  const totals = new Map<ErrorTag, number>();
  for (const week of trend) {
    for (const item of week.counts) {
      totals.set(item.tag, (totals.get(item.tag) ?? 0) + item.count);
    }
  }
  const topTags = [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || tagOrder(a[0]) - tagOrder(b[0]))
    .slice(0, 4)
    .map(([tag]) => tag);

  const heading = h(
    "div",
    { class: "section-head trend-head" },
    h("h3", { text: "최근 8주 태그 추이" }),
    h("span", { class: "hint", text: "숫자는 그 주에 받은 태그 횟수예요. 이번 주가 맨 오른쪽이에요." }),
  );

  if (topTags.length === 0) {
    return h(
      "div",
      { class: "trend-block" },
      heading,
      h("p", {
        class: "empty-note",
        text: "최근 8주 동안 AI 첨삭에서 나온 태그가 없어요. AI 첨삭을 받으면 주별 변화가 여기에 보여요.",
      }),
    );
  }

  const headRow = h(
    "tr",
    {},
    h("th", { scope: "col", class: "trend-tag-col", text: "태그" }),
    ...trend.map((week) =>
      h(
        "th",
        {
          scope: "col",
          title: `${week.weekStart} ~ ${week.weekEnd}`,
          "aria-label": `${formatShortDate(week.weekStart)} 주 (${week.weekStart} ~ ${week.weekEnd})`,
          text: formatShortDate(week.weekStart),
        },
      ),
    ),
  );

  const bodyRows = topTags.map((tag) => {
    const meta = tagMeta(tag);
    return h(
      "tr",
      {},
      h(
        "th",
        { scope: "row", class: "trend-tag-col" },
        h("span", { class: "trend-tag-label", text: meta.label }),
        h("span", { class: "tag-id", text: tag }),
      ),
      ...trend.map((week) => {
        const count = week.counts.find((item) => item.tag === tag)?.count ?? 0;
        return h(
          "td",
          { class: "trend-cell", dataset: { level: String(heatLevel(count)) } },
          h("span", { "aria-hidden": "true", text: count > 0 ? String(count) : "–" }),
          h("span", { class: "sr-only", text: `${count}회` }),
        );
      }),
    );
  });

  return h(
    "div",
    { class: "trend-block" },
    heading,
    h(
      "div",
      {
        class: "trend-scroll",
        tabIndex: 0,
        role: "region",
        "aria-label": "최근 8주 태그 추이 표. 좁은 화면에서는 가로로 스크롤할 수 있어요.",
      },
      h(
        "table",
        { class: "trend-table" },
        h("caption", { class: "sr-only", text: "최근 8주 동안 주별 AI 첨삭 태그 횟수" }),
        h("thead", {}, headRow),
        h("tbody", {}, ...bodyRows),
      ),
    ),
  );
}

/**
 * 최근 30일 AI 첨삭 태그 통계 + 8주 추이 + 이번 주 요약 + 상위 3개 태그 설명·연습 문장.
 * 막대그래프와 같은 값을 읽을 수 있는 수치 표(sr-only)를 함께 제공한다.
 */
export function buildStatsPanel(entries: readonly Entry[], now: Date = new Date()): HTMLElement {
  const counts = tagCounts(entries, 30, now);
  const top = counts.slice(0, 3);
  const maxCount = counts[0]?.count ?? 0;
  const summary = thisWeekSummary(entries, now);

  const chart =
    counts.length === 0
      ? h("p", {
          class: "empty-note",
          text: "최근 30일 동안 AI 첨삭에서 나온 오류 태그가 없어요. AI 첨삭을 받으면 자주 만난 태그가 여기에 모여요.",
        })
      : h(
          "div",
          { class: "bar-chart" },
          ...counts.map((item) => buildBarRow(item, maxCount)),
          h(
            "div",
            { class: "sr-only" },
            h(
              "table",
              {},
              h("caption", { text: "최근 30일 오류 태그 수치" }),
              h(
                "thead",
                {},
                h("tr", {}, h("th", { scope: "col", text: "태그" }), h("th", { scope: "col", text: "횟수" })),
              ),
              h(
                "tbody",
                {},
                ...counts.map((item) =>
                  h(
                    "tr",
                    {},
                    h("th", { scope: "row", text: `${tagMeta(item.tag).label} (${item.tag})` }),
                    h("td", { text: `${item.count}회` }),
                  ),
                ),
              ),
            ),
          ),
        );

  const topList =
    top.length > 0
      ? h(
          "div",
          { class: "top-tags" },
          h("h3", { text: "자주 만난 태그 top 3 · 오류 노트북" }),
          h(
            "ol",
            { class: "top-tag-list" },
            ...top.map((item) => {
              const meta = tagMeta(item.tag);
              return h(
                "li",
                { class: "top-tag-item" },
                h(
                  "div",
                  { class: "top-tag-head" },
                  h("strong", { text: meta.label }),
                  h("span", { class: "tag-id", text: item.tag }),
                  h("span", { class: "top-count", text: `${item.count}회` }),
                ),
                h("p", { class: "top-desc", text: meta.description }),
                h("p", { class: "top-example", text: `예: ${meta.example}` }),
                meta.practice.length > 0
                  ? h(
                      "details",
                      { class: "practice-details" },
                      h("summary", { text: `연습 문장 ${meta.practice.length}개` }),
                      h(
                        "ol",
                        { class: "practice-list" },
                        ...meta.practice.map((line) => h("li", { text: line })),
                      ),
                    )
                  : null,
              );
            }),
          ),
        )
      : null;

  return h(
    "section",
    { class: "stats-panel card", "aria-labelledby": "stats-title" },
    h(
      "div",
      { class: "section-head" },
      h("h2", { id: "stats-title" }, icon("target", 20), h("span", { text: "최근 30일 오류 태그" })),
      h("span", { class: "stats-week", text: `이번 주 ${summary.entries}편 · 다시 쓰기 ${summary.rewrites}편` }),
    ),
    h("p", {
      class: "hint",
      text: "AI 첨삭에서 받은 태그만 세요. 자가 점검·로컬 규칙, 본문이 바뀐 오래된 첨삭은 넣지 않아요.",
    }),
    chart,
    topList ? h("p", { class: "top-line", text: `top 3: ${top.map((item) => tagMeta(item.tag).label).join(" · ")}` }) : null,
    topList,
    buildTrendBlock(entries, now),
  );
}
