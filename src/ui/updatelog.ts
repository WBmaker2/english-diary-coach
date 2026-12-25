import rawLog from "../../docs/UPDATELOG.md?raw";
import { h } from "./dom";
import { openModal } from "./modal";

export type UpdateLogItem = { text: string; depth: number };
export type UpdateLogSection = { date: string; items: UpdateLogItem[] };

function cleanMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s*[-*]\s+/, "")
    .trim();
}

/**
 * docs/UPDATELOG.md를 날짜별 섹션으로 읽는다.
 * 파일은 최신 날짜가 위에 있으므로, 화면에는 처음 제작 날짜부터(오래된 순) 보여 준다.
 */
export function parseUpdateLog(markdown: string): UpdateLogSection[] {
  const sections: UpdateLogSection[] = [];
  let current: UpdateLogSection | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const dateMatch = /^##\s+(.+?)\s*$/.exec(rawLine);
    if (dateMatch) {
      current = { date: cleanMarkdown(dateMatch[1] ?? ""), items: [] };
      sections.push(current);
      continue;
    }
    if (!current) continue;
    const bullet = /^(\s*)[-*]\s+(.+)$/.exec(rawLine);
    if (bullet) {
      const text = cleanMarkdown(bullet[2] ?? "");
      if (!text) continue;
      const depth = Math.min(1, Math.floor((bullet[1]?.length ?? 0) / 2));
      current.items.push({ text, depth });
    } else if (rawLine.trim() && !rawLine.startsWith("#") && current.items.length > 0) {
      // 줄바꿈으로 이어진 설명은 직전 항목에 붙인다.
      const last = current.items[current.items.length - 1]!;
      last.text = `${last.text} ${cleanMarkdown(rawLine)}`;
    }
  }

  return sections
    .map((section, index) => ({ section, index }))
    .sort((a, b) => a.section.date.localeCompare(b.section.date) || a.index - b.index)
    .map(({ section }) => section);
}

export async function openUpdateLog(): Promise<void> {
  const sections = parseUpdateLog(rawLog);
  const body = h("div", { class: "updatelog-body" });

  if (sections.length === 0) {
    body.appendChild(h("p", { text: "아직 기록된 업데이트 내역이 없어요." }));
  } else {
    for (const section of sections) {
      body.appendChild(h("h3", { class: "updatelog-date", text: section.date }));
      body.appendChild(
        h(
          "ul",
          { class: "updatelog-list" },
          ...section.items.map((item) =>
            h("li", {
              class: item.depth > 0 ? "updatelog-item is-nested" : "updatelog-item",
              text: item.text,
            }),
          ),
        ),
      );
    }
  }

  await openModal({
    title: "업데이트 내역",
    body,
    actions: [{ id: "close", label: "닫기", variant: "primary", autofocus: true }],
  });
}
