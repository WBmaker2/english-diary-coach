import type { ViewContext, ViewResult } from "../app/router";
import { clearNotes, readNotes, removeNote, type ExpressionNote } from "../storage/notes";
import { h, replaceChildrenSafe } from "./dom";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";
import { openModal } from "./modal";

/** AI 첨삭의 대안 표현을 모아 둔 표현 노트 (localStorage, 서버 없음) */
export function mountNotes(ctx: ViewContext): ViewResult {
  let notes: ExpressionNote[] = readNotes();

  const status = h("p", {
    class: "copy-status notes-status",
    id: "notes-status",
    role: "status",
    "aria-live": "polite",
  });

  const copyButton = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "copy-notes" },
    icon("copy", 16),
    h("span", { text: "전체 복사" }),
  );
  const clearButton = h(
    "button",
    { type: "button", class: "btn btn-danger-ghost btn-small", id: "clear-notes" },
    icon("trash", 16),
    h("span", { text: "전체 비우기" }),
  );

  const header = subHeader(ctx, {
    back: { href: "#/home", label: "홈" },
    title: "표현 노트",
    actions: [copyButton, clearButton],
  });

  const countEl = h("p", { class: "hint notes-count", id: "notes-count" });
  const listHost = h("div", { class: "notes-list-host" });

  function renderList(): void {
    countEl.textContent = `담은 표현 ${notes.length}개 · 이 브라우저에만 저장돼요.`;
    copyButton.disabled = notes.length === 0;
    clearButton.disabled = notes.length === 0;
    if (notes.length === 0) {
      replaceChildrenSafe(
        listHost,
        h("p", {
          class: "empty-note",
          text: "아직 담은 표현이 없어요. AI 첨삭 결과에서 ‘대안’ 표현 옆의 ‘노트에 담기’를 누르면 여기에 모여요.",
        }),
      );
      return;
    }
    replaceChildrenSafe(
      listHost,
      h(
        "ul",
        { class: "notes-list" },
        ...notes.map((note) => {
          const deleteButton = h(
            "button",
            {
              type: "button",
              class: "btn btn-danger-ghost btn-small",
              "aria-label": `표현 노트에서 삭제: ${note.text}`,
            },
            icon("trash", 15),
            h("span", { text: "삭제" }),
          );
          deleteButton.addEventListener("click", () => {
            try {
              notes = removeNote(note.id);
              renderList();
              status.textContent = "표현을 노트에서 지웠어요.";
            } catch (error) {
              status.textContent =
                error instanceof Error ? `삭제하지 못했어요. ${error.message}` : "삭제하지 못했어요.";
            }
          });
          return h(
            "li",
            { class: "note-item" },
            h(
              "div",
              { class: "note-main" },
              h("p", { class: "note-text", text: note.text }),
              h("p", {
                class: "note-meta",
                text: note.original ? `원문: ${note.original} · ${note.date}` : note.date,
              }),
            ),
            deleteButton,
          );
        }),
      ),
    );
  }

  copyButton.addEventListener("click", () => {
    void (async () => {
      if (notes.length === 0) return;
      const text = notes
        .map((note, index) => `${index + 1}. ${note.text}\n   원문: ${note.original} (${note.date})`)
        .join("\n\n");
      try {
        if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
        await navigator.clipboard.writeText(text);
        status.textContent = `표현 노트 ${notes.length}개를 텍스트로 복사했어요.`;
      } catch {
        status.textContent = "복사하지 못했어요. 화면의 글을 직접 선택해 복사해 주세요.";
      }
    })();
  });

  clearButton.addEventListener("click", () => {
    void (async () => {
      if (notes.length === 0) return;
      const confirmed = await openModal({
        title: "표현 노트를 모두 비울까요?",
        body: h(
          "div",
          {},
          h("p", { text: `담아 둔 표현 ${notes.length}개가 모두 사라져요. 되돌릴 수 없어요.` }),
          h("p", { class: "hint", text: "일기와 첨삭 결과는 그대로 남아요. 표현 노트만 비워요." }),
        ),
        actions: [
          { id: "cancel", label: "취소", variant: "cancel", autofocus: true },
          { id: "clear", label: "모두 비우기", variant: "danger" },
        ],
      });
      if (confirmed !== "clear") return;
      try {
        clearNotes();
        notes = [];
        renderList();
        status.textContent = "표현 노트를 모두 비웠어요.";
      } catch (error) {
        status.textContent =
          error instanceof Error ? `비우지 못했어요. ${error.message}` : "비우지 못했어요.";
      }
    })();
  });

  renderList();

  const el = h(
    "div",
    { class: "screen notes-screen" },
    header,
    mainEl(
      flashBanner(ctx.flash),
      h(
        "section",
        { class: "card notes-card", "aria-labelledby": "notes-title" },
        h("div", { class: "section-head" }, h("h2", { id: "notes-title" }, icon("book", 20), h("span", { text: "내가 담은 표현" })), countEl),
        h("p", {
          class: "hint",
          text: "첨삭의 대안 표현을 모아 둔 노트예요. 내 문장으로 다시 쓸 때 참고해 보세요. 노트는 이 브라우저에만 저장돼요.",
        }),
        listHost,
        status,
      ),
    ),
  );

  return { el };
}
