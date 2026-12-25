import { CHECKLIST, LOCAL_CHECK_NOTICE, localChecks } from "../domain/self-check";
import { h, replaceChildrenSafe } from "./dom";
import { icon } from "./icons";
import { openModal } from "./modal";

export type SelfCheckPanelOptions = {
  checked: readonly string[];
  onToggle?: (checked: string[]) => void;
  headingId?: string;
};

export type SelfCheckPanel = {
  el: HTMLElement;
  setBody: (body: string) => void;
  getChecked: () => string[];
};

/**
 * 자가 점검 체크리스트 6개 + 로컬 규칙 "확인해 볼 점".
 * 체크박스는 한 번만 그리고, 본문이 바뀌면 로컬 규칙 목록만 갱신한다(포커스 유지).
 */
export function createSelfCheckPanel(options: SelfCheckPanelOptions = { checked: [] }): SelfCheckPanel {
  const checked = new Set<string>(options.checked);
  const headingId = options.headingId ?? "self-check-title";
  const listEl = h("ul", { class: "local-checks", "aria-label": "로컬 규칙으로 확인해 볼 점" });
  const emptyEl = h("p", { class: "local-empty hint" });

  const fieldset = h("fieldset", { class: "check-list" });
  fieldset.appendChild(h("legend", { class: "sr-only", text: "자가 점검 체크리스트 6개" }));
  for (const item of CHECKLIST) {
    const inputId = `self-check-${item.id}`;
    const input = h("input", {
      type: "checkbox",
      id: inputId,
      name: "selfCheck",
      value: item.id,
      checked: checked.has(item.id),
      onchange: () => {
        if (input.checked) checked.add(item.id);
        else checked.delete(item.id);
        options.onToggle?.([...checked]);
      },
    });
    fieldset.appendChild(
      h(
        "div",
        { class: "check-row" },
        input,
        h("label", { for: inputId, text: item.label }),
      ),
    );
  }

  const el = h(
    "section",
    { class: "check-panel card", "aria-labelledby": headingId },
    h("div", { class: "panel-heading" }, icon("check", 18), h("h2", { id: headingId, text: "자가 점검 체크리스트" })),
    h("p", {
      class: "hint",
      text: "AI 없이도 스스로 확인해요. 정답을 채점하는 것이 아니라, 쓴 문장을 한 번 더 살펴보는 체크리스트예요.",
    }),
    fieldset,
    h(
      "details",
      { class: "check-guide" },
      h("summary", { text: "각 항목은 이렇게 확인해요" }),
      h(
        "ul",
        { class: "check-guide-list" },
        ...CHECKLIST.map((item) =>
          h("li", {}, h("strong", { text: `${item.label} ` }), h("span", { text: item.help })),
        ),
      ),
    ),
    h(
      "div",
      { class: "local-check-box" },
      h("h3", { class: "local-check-title", text: "확인해 볼 점" }),
      listEl,
      emptyEl,
      h("p", { class: "local-notice" }, icon("info", 15), h("span", { text: LOCAL_CHECK_NOTICE })),
    ),
  );

  function setBody(body: string): void {
    const checks = localChecks(body);
    if (!body.trim()) {
      replaceChildrenSafe(listEl);
      emptyEl.textContent = "본문을 쓰면 로컬 규칙으로 확인해 볼 점을 알려 드려요.";
      emptyEl.hidden = false;
      return;
    }
    if (checks.length === 0) {
      replaceChildrenSafe(listEl);
      emptyEl.textContent = "로컬 규칙에서 크게 눈에 띄는 점은 없어요. (정확한 첨삭은 아니에요)";
      emptyEl.hidden = false;
      return;
    }
    emptyEl.hidden = true;
    emptyEl.textContent = "";
    replaceChildrenSafe(
      listEl,
      ...checks.map((check) =>
        h(
          "li",
          { class: "local-check-item", dataset: { rule: check.id } },
          icon("info", 15),
          h("span", { text: check.message }),
        ),
      ),
    );
  }

  setBody("");

  return {
    el,
    setBody,
    getChecked: () => [...checked],
  };
}

/** 홈·작성 화면에서 여는 자가 점검 안내 */
export async function openSelfCheckGuide(): Promise<void> {
  const body = h(
    "div",
    { class: "guide-body" },
    h("p", {
      text: "AI 첨삭을 쓰지 않아도 아래 6가지를 직접 확인하며 일기를 마칠 수 있어요. 저장과 리포트는 그대로 동작해요.",
    }),
    h(
      "ul",
      { class: "guide-list" },
      ...CHECKLIST.map((item) =>
        h("li", {}, h("strong", { text: item.label }), h("span", { text: ` ${item.help}` })),
      ),
    ),
    h("h3", { text: "로컬 규칙 ‘확인해 볼 점’" }),
    h("p", {
      text: "문장 첫 글자 소문자, 끝 문장부호 없음, 단독 소문자 i, 연속 공백 2칸, 같은 영단어 3회 반복을 가볍게 알려 줘요.",
    }),
    h("p", {
      class: "local-notice",
      text: `${LOCAL_CHECK_NOTICE} 로컬 규칙은 문장을 대신 고치지 않고, 오류 태그 통계에도 넣지 않아요.`,
    }),
    h("h3", { text: "개인정보를 지키는 방법" }),
    h("p", {
      text: "일기는 이 브라우저 기기에만 저장돼요. AI 첨삭을 누를 때만 현재 본문이 Gemini로 전송되며, 이름·학교·연락처는 쓰지 않아요.",
    }),
  );
  await openModal({
    title: "자가 점검 안내",
    body,
    actions: [{ id: "close", label: "확인했어요", variant: "primary", autofocus: true }],
  });
}
