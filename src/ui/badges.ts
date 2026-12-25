import type { Entry, RewriteSource } from "../domain/types";
import { h } from "./dom";
import { icon } from "./icons";

export function badge(
  text: string,
  tone: "feedback" | "rewrite" | "self" | "warn" | "muted",
  iconName?: "check" | "pencil" | "alert" | "refresh",
): HTMLElement {
  return h(
    "span",
    { class: `badge badge-${tone}` },
    iconName ? icon(iconName, 13) : null,
    h("span", { text }),
  );
}

/** 목록·상세에서 쓰는 상태 배지 */
export function entryBadges(entry: Entry): HTMLElement[] {
  const badges: HTMLElement[] = [];
  if (entry.feedbackStale) {
    badges.push(badge("첨삭 다시 필요", "warn", "alert"));
  } else if (entry.feedback) {
    badges.push(badge("첨삭 봄", "feedback", "check"));
  }
  if (entry.status === "rewritten" || entry.finalText) {
    badges.push(badge("다시 쓰기 완료", "rewrite", "pencil"));
  }
  if (!entry.feedback && !entry.feedbackStale) {
    badges.push(badge("자가 점검만", "self", "check"));
  }
  if (entry.status === "draft") {
    badges.push(badge("작성 중", "muted"));
  }
  return badges;
}

export function rewriteSourceLabel(source: RewriteSource | null): string {
  if (source === "corrected-copied") return "첨삭 문장을 불러와 저장";
  if (source === "student") return "내가 직접 고친 문장";
  return "다시 쓴 문장";
}

export function entryDisplayTitle(entry: Entry): string {
  const title = entry.title.trim();
  if (title) return title;
  const firstLine = entry.body.split("\n").find((line) => line.trim()) ?? "";
  return firstLine.trim().slice(0, 40) || "제목 없는 일기";
}
