import type { ViewContext, ViewResult } from "../app/router";
import { store } from "../app/store";
import { tagMeta } from "../data/tags";
import {
  formatKoDate,
  formatMonthParam,
  formatShortDate,
  fromISODate,
  monthMatrix,
  parseMonthParam,
  shiftMonth,
  todayISO,
  WEEKDAYS_KO_MON_FIRST,
  weekdayKo,
} from "../domain/dates";
import { entriesInRecentDays } from "../domain/stats";
import { CHECKLIST } from "../domain/self-check";
import type { Entry } from "../domain/types";
import { entryBadges, rewriteSourceLabel } from "./badges";
import { h, replaceChildrenSafe } from "./dom";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";
import { openModal } from "./modal";
import { buildStatsPanel } from "./stats";

function snippet(text: string, max = 80): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(oneLine);
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : oneLine;
}

function checklistLabel(id: string): string {
  return CHECKLIST.find((item) => item.id === id)?.label ?? id;
}

export function mountHistory(ctx: ViewContext): ViewResult {
  const now = new Date();
  const today = todayISO(now);

  const openId = ctx.query.get("open");
  const openEntry = store.getEntry(openId);
  const monthParam = parseMonthParam(ctx.query.get("month"));

  let monthState = openEntry
    ? { year: Number(openEntry.date.slice(0, 4)), month: Number(openEntry.date.slice(5, 7)) - 1 }
    : (monthParam ?? { year: now.getFullYear(), month: now.getMonth() });
  let selectedDate: string | null = openEntry ? openEntry.date : null;
  let searchTimer: number | null = null;

  let detailFrame: number | null = null;
  ctx.onCleanup(() => {
    if (searchTimer !== null) window.clearTimeout(searchTimer);
    if (detailFrame !== null) window.cancelAnimationFrame(detailFrame);
  });

  /* ----------------------------- 헤더 ----------------------------- */

  const header = subHeader(ctx, {
    back: { href: "#/home", label: "홈" },
    title: "기록·통계",
    actions: [
      h(
        "a",
        { class: "btn btn-primary btn-small", href: "#/report" },
        icon("calendar", 16),
        h("span", { text: "주간 리포트" }),
      ),
    ],
  });

  /* ----------------------------- 달력 ----------------------------- */

  const monthLabel = h("h2", { id: "calendar-title", class: "calendar-title", text: "" });
  const calendarHost = h("div", { class: "calendar-host" });

  const calendarSection = h(
    "section",
    { class: "card calendar-card", "aria-labelledby": "calendar-title" },
    h(
      "div",
      { class: "calendar-head" },
      h(
        "button",
        {
          type: "button",
          class: "icon-btn",
          "aria-label": "이전 달",
          onclick: () => moveMonth(-1),
        },
        icon("chevronLeft", 20),
      ),
      monthLabel,
      h(
        "button",
        {
          type: "button",
          class: "icon-btn",
          "aria-label": "다음 달",
          onclick: () => moveMonth(1),
        },
        icon("chevronRight", 20),
      ),
    ),
    calendarHost,
    h("p", { class: "hint calendar-hint", text: "일기가 있는 날은 날짜를 눌러 내용을 보고, 수정하거나 삭제할 수 있어요." }),
  );

  const detailHost = h("div", { class: "detail-host", "aria-live": "off" });

  function entriesMap(): Map<string, Entry[]> {
    const map = new Map<string, Entry[]>();
    for (const entry of store.entries) {
      const list = map.get(entry.date);
      if (list) list.push(entry);
      else map.set(entry.date, [entry]);
    }
    return map;
  }

  function dayAriaLabel(iso: string, count: number, includesRewrite: boolean): string {
    const [, m, d] = iso.split("-").map(Number);
    const base = `${m}월 ${d}일 ${weekdayKo(iso)}요일`;
    if (count === 0) return `${base}, 일기 없음`;
    return `${base}, 일기 ${count}개${includesRewrite ? ", 다시 쓰기 완료 포함" : ""}`;
  }

  function renderCalendarTable(): void {
    const { year, month } = monthState;
    monthLabel.textContent = `${year}년 ${month + 1}월`;
    const cells = monthMatrix(year, month);
    const byDate = entriesMap();

    const thead = h(
      "thead",
      {},
      h(
        "tr",
        {},
        ...WEEKDAYS_KO_MON_FIRST.map((day) =>
          h("th", { scope: "col", abbr: day, text: day }),
        ),
      ),
    );

    const tbody = h("tbody", {});
    for (let week = 0; week < 6; week++) {
      const row = h("tr", {});
      for (let day = 0; day < 7; day++) {
        const cell = cells[week * 7 + day]!;
        const dayEntries = byDate.get(cell.iso) ?? [];
        const hasEntry = dayEntries.length > 0;
        const includesRewrite = dayEntries.some((entry) => entry.status === "rewritten" || entry.finalText);
        const classes = ["cal-day"];
        if (!cell.inCurrentMonth) classes.push("is-outside");
        if (cell.iso === today) classes.push("is-today");
        if (hasEntry) classes.push("has-entry");
        if (cell.iso === selectedDate) classes.push("is-selected");

        let content: HTMLElement;
        if (hasEntry) {
          const button = h(
            "button",
            {
              type: "button",
              class: classes.join(" "),
              dataset: { date: cell.iso },
              "aria-pressed": cell.iso === selectedDate ? "true" : "false",
              "aria-label": dayAriaLabel(cell.iso, dayEntries.length, includesRewrite),
            },
            h("span", { class: "cal-num", text: String(cell.day) }),
            h(
              "span",
              { class: "cal-mark", "aria-hidden": "true" },
              h("span", { class: "cal-dot" }),
              dayEntries.length > 1 ? h("span", { class: "cal-count", text: `+${dayEntries.length - 1}` }) : null,
            ),
          );
          button.addEventListener("click", () => selectDate(cell.iso));
          content = button;
        } else {
          content = h(
            "span",
            { class: classes.join(" "), "aria-label": dayAriaLabel(cell.iso, 0, false) },
            h("span", { class: "cal-num", text: String(cell.day) }),
          );
        }
        row.appendChild(h("td", { class: cell.inCurrentMonth ? "" : "is-outside-cell" }, content));
      }
      tbody.appendChild(row);
    }

    replaceChildrenSafe(
      calendarHost,
      h(
        "table",
        { class: "calendar-table" },
        h("caption", { class: "sr-only", text: `${year}년 ${month + 1}월 달력. 일기가 있는 날짜를 선택할 수 있어요.` }),
        thead,
        tbody,
      ),
    );
  }

  function moveMonth(delta: number): void {
    monthState = shiftMonth(monthState.year, monthState.month, delta);
    renderCalendarTable();
    try {
      history.replaceState(null, "", `#/history?month=${formatMonthParam(monthState.year, monthState.month)}`);
    } catch {
      // ignore
    }
  }

  function selectDate(iso: string): void {
    selectedDate = iso;
    calendarHost.querySelectorAll<HTMLButtonElement>(".cal-day.has-entry").forEach((button) => {
      const active = button.dataset.date === iso;
      button.classList.toggle("is-selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
    renderDetail(iso);
  }

  /* ----------------------------- 삭제 확인 ----------------------------- */

  async function confirmDelete(entry: Entry): Promise<void> {
    const result = await openModal({
      title: "일기를 삭제할까요?",
      body: h(
        "div",
        {},
        h(
          "p",
          {},
          h("strong", { text: `${formatKoDate(entry.date)}${entry.title ? ` · ${entry.title}` : ""}` }),
          " 일기를 삭제하면 첨삭·다시 쓴 문장과 함께 이 기기에서 사라져요. 되돌릴 수 없어요.",
        ),
      ),
      actions: [
        { id: "cancel", label: "취소", variant: "cancel", autofocus: true },
        { id: "delete", label: "삭제", variant: "danger" },
      ],
    });
    if (result !== "delete") return;
    try {
      await store.deleteEntry(entry.id);
      ctx.refresh({ flash: { text: "일기를 삭제했어요.", tone: "success" } });
    } catch (error) {
      ctx.refresh({
        flash: {
          text:
            error instanceof Error
              ? `삭제하지 못했어요. ${error.message}`
              : "삭제하지 못했어요. 잠시 후 다시 시도해 주세요.",
          tone: "error",
        },
      });
    }
  }

  /* ----------------------------- 선택한 날짜 상세 ----------------------------- */

  function renderEntryDetail(entry: Entry): HTMLElement {
    const feedback = entry.feedback;
    const feedbackStale = entry.feedbackStale;

    const tagChips =
      feedback && !feedbackStale
        ? feedback.topTags.length > 0
          ? h(
              "div",
              { class: "tag-row" },
              ...feedback.topTags.map((tag) =>
                h("span", { class: "tag-chip", dataset: { tag }, text: tagMeta(tag).label }),
              ),
            )
          : null
        : null;

    const actions = h(
      "div",
      { class: "detail-actions" },
      h(
        "a",
        { class: "btn btn-secondary btn-small", href: `#/write?id=${encodeURIComponent(entry.id)}` },
        icon("pencil", 16),
        h("span", { text: "수정" }),
      ),
      feedback
        ? h(
            "a",
            { class: "btn btn-primary btn-small", href: `#/feedback?id=${encodeURIComponent(entry.id)}` },
            icon("sparkles", 16),
            h("span", { text: feedbackStale ? "이전 첨삭 보기·다시 받기" : "첨삭 결과 보기" }),
          )
        : h(
            "a",
            { class: "btn btn-primary btn-small", href: `#/write?id=${encodeURIComponent(entry.id)}` },
            icon("sparkles", 16),
            h("span", { text: "AI 첨삭 받으러 가기" }),
          ),
      h(
        "button",
        { type: "button", class: "btn btn-danger-ghost btn-small" },
        icon("trash", 16),
        h("span", { text: "삭제" }),
      ),
    );
    const deleteBtn = actions.querySelector<HTMLButtonElement>("button");
    deleteBtn?.addEventListener("click", () => void confirmDelete(entry));

    return h(
      "article",
      { class: "entry-detail" },
      h(
        "div",
        { class: "detail-head" },
        h("h4", { class: "detail-title", text: entry.title.trim() || "제목 없는 일기" }),
        h("div", { class: "badge-row" }, ...entryBadges(entry)),
      ),
      entry.question ? h("p", { class: "detail-question", text: `질문: ${entry.question}` }) : null,
      h("p", { class: "detail-body", text: entry.body }),
      entry.selfCheck.length > 0
        ? h(
            "div",
            { class: "detail-selfcheck" },
            h("h5", { text: "스스로 체크한 자가 점검" }),
            h(
              "ul",
              { class: "check-summary" },
              ...entry.selfCheck.map((id) =>
                h("li", {}, icon("check", 14), h("span", { text: checklistLabel(id) })),
              ),
            ),
          )
        : null,
      feedback
        ? h(
            "div",
            { class: "detail-feedback" },
            feedbackStale
              ? h(
                  "p",
                  { class: "stale-note" },
                  icon("alert", 15),
                  h("span", { text: "본문이 바뀌어 다시 첨삭이 필요해요. 아래 태그는 통계에 넣지 않아요." }),
                )
              : null,
            !feedbackStale
              ? h(
                  "p",
                  { class: "detail-feedback-line" },
                  h("span", { text: feedback.encouragement || "AI 첨삭을 받았어요." }),
                )
              : null,
            tagChips,
          )
        : h("p", { class: "detail-no-feedback", text: "AI 첨삭 없이 자가 점검만으로 저장한 일기예요." }),
      entry.finalText
        ? h(
            "div",
            { class: "detail-final" },
            h("h5", { text: `내가 다시 쓴 문장 · ${rewriteSourceLabel(entry.rewriteSource)}` }),
            h("blockquote", { class: "final-text-box" }, h("p", { class: "final-text", text: entry.finalText })),
          )
        : null,
      actions,
    );
  }

  function renderDetail(dateISO: string | null): void {
    if (!dateISO) {
      replaceChildrenSafe(detailHost);
      return;
    }
    const dayEntries = store.entriesByDate(dateISO);
    if (dayEntries.length === 0) {
      replaceChildrenSafe(detailHost);
      return;
    }
    const [, month, day] = dateISO.split("-").map(Number);
    const heading = h("h3", {
      id: "detail-title",
      class: "detail-day-title",
      "data-detail-heading": "true",
      tabIndex: -1,
    });
    replaceChildrenSafe(
      heading,
      `${month}월 ${day}일 (${weekdayKo(dateISO)}) 일기`,
      h("span", { class: "detail-count", text: `${dayEntries.length}편` }),
    );
    replaceChildrenSafe(
      detailHost,
      h(
        "section",
        { class: "card detail-card", "aria-labelledby": "detail-title" },
        heading,
        ...dayEntries.map((entry) => renderEntryDetail(entry)),
      ),
    );
  }

  /* ----------------------------- 최근 일기 + 검색 ----------------------------- */

  const searchInput = h("input", {
    type: "search",
    id: "history-search",
    name: "search",
    class: "input search-input",
    placeholder: "제목·본문 검색",
    autocomplete: "off",
    "aria-label": "일기 검색 (제목·본문)",
  });
  const listLabel = h("h3", { class: "recent-list-label", id: "recent-list-label" });
  const listHost = h("div", { class: "history-list-host" });
  const listStatus = h("p", { class: "sr-only", role: "status", "aria-live": "polite" });

  function renderRecent(queryText: string): void {
    const q = queryText.trim().toLowerCase();
    const results = q
      ? store.entries.filter(
          (entry) =>
            entry.title.toLowerCase().includes(q) ||
            entry.body.toLowerCase().includes(q) ||
            (entry.finalText ?? "").toLowerCase().includes(q),
        )
      : entriesInRecentDays(store.entries, 30, new Date());

    listLabel.textContent = q
      ? `검색 결과 ${results.length}개`
      : `최근 30일 · ${results.length}개`;

    if (results.length === 0) {
      replaceChildrenSafe(
        listHost,
        h("p", {
          class: "empty-note",
          text: q
            ? `"${queryText.trim()}"에 맞는 일기를 찾지 못했어요. 다른 낱말로 검색해 보세요.`
            : "최근 30일 동안 저장한 일기가 없어요. 오늘 일기를 쓰면 여기에 보여요.",
        }),
      );
    } else {
      replaceChildrenSafe(
        listHost,
        h(
          "ul",
          { class: "history-list" },
          ...results.map((entry) => {
            const viewBtn = h(
              "button",
              { type: "button", class: "btn btn-secondary btn-small" },
              icon("eye", 16),
              h("span", { text: "보기" }),
            );
            viewBtn.addEventListener("click", () => {
              const target = fromISODate(entry.date);
              if (target.getFullYear() !== monthState.year || target.getMonth() !== monthState.month) {
                monthState = { year: target.getFullYear(), month: target.getMonth() };
                renderCalendarTable();
              }
              selectDate(entry.date);
              detailHost.scrollIntoView({ block: "nearest" });
            });

            const delBtn = h(
              "button",
              { type: "button", class: "btn btn-danger-ghost btn-small", "aria-label": `${formatKoDate(entry.date)} 일기 삭제` },
              icon("trash", 16),
              h("span", { text: "삭제" }),
            );
            delBtn.addEventListener("click", () => void confirmDelete(entry));

            return h(
              "li",
              { class: "history-row" },
              h("span", { class: "recent-date", text: formatShortDate(entry.date) }),
              h(
                "span",
                { class: "history-row-main" },
                h("span", { class: "history-row-title", text: entry.title.trim() || snippet(entry.body, 40) }),
                h("span", { class: "history-row-snippet", text: snippet(entry.body, 70) }),
                h("span", { class: "badge-row" }, ...entryBadges(entry)),
              ),
              h("span", { class: "history-row-actions" }, viewBtn, delBtn),
            );
          }),
        ),
      );
    }

    if (searchTimer !== null) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      searchTimer = null;
      listStatus.textContent = q
        ? `검색 결과 ${results.length}개`
        : `최근 30일 일기 ${results.length}개`;
    }, 300);
  }

  searchInput.addEventListener("input", () => renderRecent(searchInput.value));

  const recentSection = h(
    "section",
    { class: "card recent-card", "aria-labelledby": "recent-list-label" },
    h(
      "div",
      { class: "section-head recent-head" },
      h("h2", { id: "recent-list-heading", text: "최근 일기" }),
      h(
        "div",
        { class: "search-box" },
        icon("search", 16),
        searchInput,
      ),
    ),
    listLabel,
    listHost,
    listStatus,
  );

  /* ----------------------------- 조립 ----------------------------- */

  const statsPanel = buildStatsPanel(store.entries, now);
  const flashNode = flashBanner(ctx.flash);

  const el = h(
    "div",
    { class: "screen history-screen" },
    header,
    mainEl(flashNode, calendarSection, detailHost, statsPanel, recentSection),
  );

  renderCalendarTable();
  renderDetail(selectedDate);
  renderRecent("");
  if (openEntry) {
    detailFrame = window.requestAnimationFrame(() => {
      detailFrame = null;
      const heading = detailHost.querySelector<HTMLElement>("[data-detail-heading]");
      heading?.focus({ preventScroll: false });
    });
  }

  return { el };
}
