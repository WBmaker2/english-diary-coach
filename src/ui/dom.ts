export type Child = Node | string | number | boolean | null | undefined | Child[];
export type Props = Record<string, unknown>;

function appendChildren(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || typeof child === "boolean") continue;
    if (Array.isArray(child)) {
      appendChildren(parent, child);
    } else if (child instanceof Node) {
      parent.appendChild(child);
    } else {
      parent.appendChild(document.createTextNode(String(child)));
    }
  }
}

export function appendChildNodes(parent: Node, children: Child | Child[]): void {
  appendChildren(parent, Array.isArray(children) ? children : [children]);
}

function applyStyle(el: HTMLElement, style: unknown): void {
  if (typeof style !== "object" || style === null) return;
  for (const [key, value] of Object.entries(style as Record<string, unknown>)) {
    if (value === null || value === undefined) continue;
    const prop = key.startsWith("--") ? key : key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
    el.style.setProperty(prop, String(value));
  }
}

function applyProps(el: HTMLElement, props: Props): void {
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue;
    if (key === "class") {
      el.className = Array.isArray(value) ? value.filter(Boolean).join(" ") : String(value);
    } else if (key === "text") {
      el.textContent = String(value);
    } else if (key === "dataset") {
      if (typeof value === "object" && value !== null) {
        for (const [dk, dv] of Object.entries(value as Record<string, unknown>)) {
          if (dv !== null && dv !== undefined) el.dataset[dk] = String(dv);
        }
      }
    } else if (key === "style") {
      applyStyle(el, value);
    } else if (key.startsWith("on") && key.length > 2 && typeof value === "function") {
      const eventName = key.slice(2).toLowerCase();
      el.addEventListener(eventName, value as EventListener);
    } else if (key === "for") {
      el.setAttribute("for", String(value));
    } else if (!key.includes("-") && key in el) {
      try {
        let nextValue = value;
        if (key === "spellcheck" && typeof value === "string") {
          nextValue = value !== "false";
        }
        (el as unknown as Record<string, unknown>)[key] = nextValue;
      } catch {
        el.setAttribute(key, value === true ? "" : String(value));
      }
    } else {
      if (value === false) continue;
      el.setAttribute(key, value === true ? "" : String(value));
    }
  }
}

/**
 * 안전한 DOM 생성 헬퍼. 문자열 자식은 항상 textContent/TextNode로만 들어간다 (innerHTML 미사용).
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Props | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) applyProps(el, props);
  appendChildren(el, children);
  return el;
}

export function replaceChildrenSafe(parent: Element, ...children: Child[]): void {
  parent.textContent = "";
  appendChildren(parent, children);
}

export function setHidden(el: HTMLElement, hidden: boolean): void {
  el.hidden = hidden;
}

export function isActivationKey(event: KeyboardEvent): boolean {
  return event.key === "Enter" || event.key === " ";
}

export function todayLongLabel(date: Date = new Date()): string {
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return `${date.getMonth() + 1}월 ${date.getDate()}일 (${days[date.getDay()]})`;
}
