import {
  apiKeyHint,
  clearApiKey,
  getApiKeyLocation,
  getStoredApiKey,
  maskApiKey,
  moveApiKeyPersistence,
  saveApiKey,
} from "../ai/api-key";
import { describeFeedbackError, testApiKey } from "../ai/gemini";
import { DEFAULT_MODEL } from "../ai/prompt";
import { isOnline, subscribeNetwork } from "../app/network";
import type { ViewContext, ViewResult } from "../app/router";
import { store } from "../app/store";
import { buildClassSummary } from "../domain/class-summary";
import { buildCleanupOptions } from "../domain/cleanup";
import { todayISO } from "../domain/dates";
import { APP_VERSION, buildDiagnostics } from "../domain/diagnostics";
import {
  buildPackShareUrl,
  packToJsonFile,
  validatePackFile,
} from "../domain/pack-codec";
import { LEVEL_GUIDE, LEVEL_LABEL, isPromptLevel } from "../domain/prompts";
import type { Settings } from "../domain/types";
import { acknowledgeBackup } from "../storage/reminders";
import {
  buildZipBackup,
  countDuplicates,
  exportToJSON,
  exportToText,
  extractImportJsonFromZip,
  mergeImportedEntries,
  validateExportPayload,
  type DuplicateMode,
} from "../storage/transfer";
import { isZipBytes } from "../storage/zip";
import { h, replaceChildrenSafe } from "./dom";
import { downloadBytes, downloadText } from "./download";
import { icon } from "./icons";
import { flashBanner, mainEl, subHeader } from "./layout";
import { openModal } from "./modal";

type MessageTone = "info" | "success" | "error";

function setMessage(el: HTMLElement, text: string, tone: MessageTone): void {
  if (!text) {
    replaceChildrenSafe(el);
    el.hidden = true;
    el.removeAttribute("role");
    return;
  }
  el.hidden = false;
  el.className = `flash flash-${tone} settings-message`;
  el.setAttribute("role", tone === "error" ? "alert" : "status");
  replaceChildrenSafe(
    el,
    icon(tone === "error" ? "alert" : tone === "success" ? "check" : "info", 18),
    h("span", { text }),
  );
}

function settingRow(
  labelText: string,
  control: HTMLElement,
  options: { hint?: string; hintId?: string; htmlFor?: string; hintEl?: HTMLElement } = {},
): HTMLElement {
  const label = h("label", {
    for: options.htmlFor,
    class: "field-label",
    text: labelText,
  });
  return h(
    "div",
    { class: "setting-row" },
    h("div", { class: "setting-row-main" }, label),
    h(
      "div",
      { class: "setting-row-control" },
      control,
      options.hintEl ?? (options.hint ? h("p", { id: options.hintId, class: "hint", text: options.hint }) : null),
    ),
  );
}

export function mountSettings(ctx: ViewContext): ViewResult {
  let testing = false;
  let testController: AbortController | null = null;

  ctx.onCleanup(() => {
    if (testController) {
      testController.abort();
      testController = null;
    }
  });

  const header = subHeader(ctx, {
    back: { href: "#/home", label: "홈" },
    title: "설정",
  });

  /* ================================================================ */
  /* AI 첨삭 (Gemini)                                                   */
  /* ================================================================ */

  const keyMessage = h("div", { id: "key-message", class: "flash", role: "status", hidden: true });
  const dataMessage = h("div", { id: "data-message", class: "flash", role: "status", hidden: true });
  const displayMessage = h("div", { id: "display-message", class: "flash", role: "status", hidden: true });
  const packMessage = h("div", { id: "pack-message", class: "flash", role: "status", hidden: true });
  const keyStatus = h("div", { class: "key-status", id: "api-key-status", "aria-live": "polite" });

  const keyInput = h("input", {
    type: "password",
    id: "api-key-input",
    name: "gemini-api-key",
    class: "input",
    placeholder: "AIza... 로 시작하는 내 Gemini API 키",
    autocomplete: "off",
    spellcheck: "false",
    autocapitalize: "off",
    "aria-describedby": "api-key-hint key-status",
  });

  const toggleLabel = h("span", { text: "보기" });
  const toggleKeyBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary btn-small",
      id: "toggle-key-visibility",
      "aria-label": "입력한 키 보기",
      "aria-pressed": "false",
    },
    icon("eye", 16),
    toggleLabel,
  );

  const saveKeyBtn = h(
    "button",
    { type: "button", class: "btn btn-primary btn-small", id: "save-api-key" },
    icon("save", 16),
    h("span", { text: "키 저장" }),
  );

  const deleteKeyBtn = h(
    "button",
    { type: "button", class: "btn btn-danger-ghost btn-small", id: "delete-api-key" },
    icon("trash", 16),
    h("span", { text: "키 삭제" }),
  );

  const persistCheckbox = h("input", {
    type: "checkbox",
    id: "key-persist",
    checked: store.settings.storeKeyOnDevice,
  });

  const testLabel = h("span", { text: "연결 테스트" });
  const testBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "test-api-key" },
    icon("shield", 16),
    testLabel,
  );

  let keyVisible = false;

  function resetKeyInput(): void {
    keyInput.value = "";
    keyInput.type = "password";
    keyVisible = false;
    toggleKeyBtn.setAttribute("aria-pressed", "false");
    toggleKeyBtn.setAttribute("aria-label", "입력한 키 보기");
    replaceChildrenSafe(toggleKeyBtn, icon("eye", 16), h("span", { text: "보기" }));
  }

  function renderKeyStatus(): void {
    const key = getStoredApiKey();
    const location = getApiKeyLocation();
    const online = isOnline();

    if (key) {
      replaceChildrenSafe(
        keyStatus,
        h("span", { class: "badge badge-feedback" }, icon("lock", 13), h("span", { text: "키 저장됨" })),
        h("span", { class: "masked-key", title: apiKeyHint(key), text: maskApiKey(key) }),
        h("span", {
          class: "hint key-location",
          text:
            location === "local"
              ? "이 기기에 저장됨 · 브라우저를 닫아도 남아요"
              : "이 탭에서만 유지 · 탭을 닫으면 사라져요",
        }),
      );
    } else {
      replaceChildrenSafe(
        keyStatus,
        h("span", {
          class: "hint",
          text: "저장된 API 키가 없어요. AI 첨삭을 쓰려면 본인 소유의 Gemini API 키를 입력해 주세요.",
        }),
      );
    }

    deleteKeyBtn.disabled = !key;
    testBtn.disabled = testing || !key || !online;
    testLabel.textContent = testing ? "확인 중…" : "연결 테스트";
    testBtn.title = !key
      ? "먼저 API 키를 저장해 주세요."
      : !online
        ? "연결 테스트는 인터넷 연결이 필요해요."
        : "키와 모델이 유효한지 짧게 확인해요.";
  }

  toggleKeyBtn.addEventListener("click", () => {
    keyVisible = !keyVisible;
    keyInput.type = keyVisible ? "text" : "password";
    toggleKeyBtn.setAttribute("aria-pressed", String(keyVisible));
    toggleKeyBtn.setAttribute("aria-label", keyVisible ? "입력한 키 숨기기" : "입력한 키 보기");
    replaceChildrenSafe(
      toggleKeyBtn,
      icon(keyVisible ? "eyeOff" : "eye", 16),
      h("span", { text: keyVisible ? "숨기기" : "보기" }),
    );
    keyInput.focus();
  });

  async function handleSaveKey(): Promise<void> {
    const raw = keyInput.value.trim();
    if (!raw) {
      setMessage(keyMessage, "API 키를 입력해 주세요.", "error");
      keyInput.focus();
      return;
    }
    const persist = persistCheckbox.checked;
    saveApiKey(raw, persist);
    let settingSaved = true;
    try {
      if (store.settings.storeKeyOnDevice !== persist) {
        await store.updateSettings({ storeKeyOnDevice: persist });
      }
    } catch {
      settingSaved = false;
    }
    resetKeyInput();
    renderKeyStatus();
    setMessage(
      keyMessage,
      settingSaved
        ? "API 키를 저장했어요. ‘연결 테스트’로 확인하거나 바로 일기를 쓰러 가 보세요."
        : "키는 저장했지만 보관 설정을 기기에 기록하지 못했어요. 설정 화면을 다시 열어 확인해 주세요.",
      settingSaved ? "success" : "error",
    );
  }

  saveKeyBtn.addEventListener("click", () => void handleSaveKey());
  keyInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void handleSaveKey();
    }
  });

  deleteKeyBtn.addEventListener("click", () => {
    clearApiKey();
    resetKeyInput();
    renderKeyStatus();
    setMessage(keyMessage, "API 키를 삭제했어요. 이 브라우저의 두 저장소에서 모두 지웠어요.", "success");
    keyInput.focus();
  });

  persistCheckbox.addEventListener("change", () => {
    void (async () => {
      const persist = persistCheckbox.checked;
      try {
        moveApiKeyPersistence(persist);
        await store.updateSettings({ storeKeyOnDevice: persist });
        renderKeyStatus();
        setMessage(
          keyMessage,
          persist
            ? "이 기기에 키를 저장해요. 공용 기기에서는 체크를 끄고, 사용 후 ‘키 삭제’를 눌러 주세요."
            : "이제 탭을 닫으면 키가 사라져요. 이 기기에는 저장하지 않아요.",
          "info",
        );
      } catch {
        persistCheckbox.checked = store.settings.storeKeyOnDevice;
        renderKeyStatus();
        setMessage(keyMessage, "보관 설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.", "error");
      }
    })();
  });

  testBtn.addEventListener("click", () => {
    void (async () => {
      const key = getStoredApiKey();
      if (!key) {
        setMessage(keyMessage, "먼저 API 키를 저장해 주세요.", "error");
        return;
      }
      if (!isOnline()) {
        setMessage(keyMessage, "연결 테스트는 인터넷 연결이 필요해요.", "error");
        return;
      }
      if (testController) testController.abort();
      const controller = new AbortController();
      testController = controller;
      testing = true;
      renderKeyStatus();
      setMessage(keyMessage, "연결을 확인하고 있어요. 잠시만 기다려 주세요.", "info");
      try {
        await testApiKey({ apiKey: key, model: store.settings.model, signal: controller.signal });
        if (testController !== controller) return;
        setMessage(keyMessage, "연결 성공! 이 키와 모델로 AI 첨삭을 쓸 수 있어요.", "success");
      } catch (error) {
        if (testController !== controller) return;
        const info = describeFeedbackError(error);
        if (info.code !== "aborted") {
          setMessage(
            keyMessage,
            info.code === "auth"
              ? "연결하지 못했어요. API 키와 모델 ID가 맞는지 확인해 주세요."
              : info.code === "rate-limit"
                ? "요청이 너무 많아요. 잠시 후 연결 테스트를 다시 해 주세요."
                : info.message,
            "error",
          );
        }
      } finally {
        if (testController === controller) {
          testing = false;
          testController = null;
          renderKeyStatus();
        }
      }
    })();
  });

  // 고급: 모델 ID
  const modelInput = h("input", {
    type: "text",
    id: "model-input",
    name: "model",
    class: "input",
    maxLength: 80,
    autocomplete: "off",
    spellcheck: "false",
    "aria-describedby": "model-hint model-status",
  });
  modelInput.value = store.settings.model;
  const modelStatus = h("p", { id: "model-status", class: "hint", role: "status", "aria-live": "polite" });
  const saveModelBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "save-model" },
    h("span", { text: "모델 저장" }),
  );
  const resetModelBtn = h(
    "button",
    { type: "button", class: "btn btn-ghost btn-small", id: "reset-model" },
    h("span", { text: "기본값으로" }),
  );

  async function saveModel(value: string, statusText: string): Promise<void> {
    const model = value.trim();
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(model)) {
      modelStatus.textContent = "모델 ID는 영문·숫자·점(.)·하이픈(-)만 쓸 수 있어요.";
      return;
    }
    try {
      await store.updateSettings({ model });
      modelInput.value = model;
      modelStatus.textContent = statusText.replace("{model}", model);
      renderKeyStatus();
    } catch {
      modelStatus.textContent = "모델 ID를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
    }
  }

  saveModelBtn.addEventListener("click", () => {
    void saveModel(modelInput.value, "모델을 저장했어요: {model}");
  });
  resetModelBtn.addEventListener("click", () => {
    void saveModel(DEFAULT_MODEL, "기본 모델로 되돌렸어요: {model}");
  });

  const keyPanel = h(
    "section",
    { class: "card settings-card", "aria-labelledby": "api-title" },
    h(
      "div",
      { class: "section-head" },
      h("h2", { id: "api-title" }, icon("sparkles", 20), h("span", { text: "AI 첨삭 (Gemini)" })),
      h("span", { class: "badge badge-self", text: "선택 기능 · 내 키로 사용" }),
    ),
    keyStatus,
    h(
      "div",
      { class: "field" },
      h("label", { for: "api-key-input", class: "field-label", text: "Gemini API 키" }),
      h("div", { class: "key-input-row" }, keyInput, toggleKeyBtn, saveKeyBtn, deleteKeyBtn),
      h("p", {
        id: "api-key-hint",
        class: "hint",
        text: "키는 이 브라우저에만 저장되고 이 앱의 서버는 없어요. 기본은 탭을 닫으면 사라지고, ‘이 기기에 키 저장’을 켤 때만 기기에 남아요. 저장한 키는 다시 보여 주지 않아요.",
      }),
    ),
    h(
      "label",
      { class: "checkbox-row", for: "key-persist" },
      persistCheckbox,
      h(
        "span",
        {},
        h("strong", { text: "이 기기에 키 저장" }),
        h("span", { class: "checkbox-hint", text: "공용 기기에서는 끄고, 사용 후 ‘키 삭제’를 눌러 주세요." }),
      ),
    ),
    h(
      "div",
      { class: "key-test-row" },
      testBtn,
      h("span", { class: "hint", text: "짧은 요청 1회로 키와 모델이 유효한지 확인해요. 토큰을 쓰지 않아요." }),
    ),
    h("div", { id: "key-message-host" }, keyMessage),
    h(
      "details",
      { class: "advanced" },
      h("summary", { text: "고급 설정 · 모델 ID" }),
      h(
        "div",
        { class: "advanced-body" },
        h("label", { for: "model-input", class: "field-label", text: "Gemini 모델 ID" }),
        h("div", { class: "key-input-row" }, modelInput, saveModelBtn, resetModelBtn),
        h("p", {
          id: "model-hint",
          class: "hint",
          text: `기본값: ${DEFAULT_MODEL} (출시 시점 Gemini Flash 안정 모델). 모델 ID를 바꾸면 연결 테스트와 AI 첨삭에 바로 쓰여요.`,
        }),
        modelStatus,
      ),
    ),
    h(
      "ul",
      { class: "settings-notes" },
      h("li", { text: "키는 브라우저에만 저장되고 이 앱의 서버는 없어요." }),
      h("li", { text: "공용 기기에서는 사용 후 ‘키 삭제’를 눌러 주세요." }),
      h(
        "li",
        {
          text: "BYOK 방식이라 브라우저에서 키가 보일 수 있어요. 본인 소유의 제한된 키만 쓰고, 제공자 콘솔에서 가능하면 앱 출처(HTTP referrer)를 제한해 주세요. 운영자·학교 공용 키는 넣지 마세요.",
        },
      ),
      h("li", { text: "AI 호출은 ‘AI 첨삭 받기’를 누르고 전송 확인에 동의할 때만 Google Gemini로 나가요." }),
    ),
  );

  /* ================================================================ */
  /* 화면 설정                                                          */
  /* ================================================================ */

  const showQuestionInput = h("input", {
    type: "checkbox",
    id: "setting-show-question",
    checked: store.settings.showQuestion,
  });
  const fontSelect = h(
    "select",
    { id: "setting-font-size", class: "input select" },
    h("option", { value: "md", text: "기본" }),
    h("option", { value: "lg", text: "크게" }),
    h("option", { value: "xl", text: "아주 크게" }),
  );
  const themeSelect = h(
    "select",
    { id: "setting-theme", class: "input select" },
    h("option", { value: "light", text: "밝게" }),
    h("option", { value: "dark", text: "어둡게" }),
  );
  const motionInput = h("input", {
    type: "checkbox",
    id: "setting-reduced-motion",
    checked: store.settings.reducedMotion,
  });

  function syncDisplayControlsFromStore(): void {
    showQuestionInput.checked = store.settings.showQuestion;
    fontSelect.value = store.settings.fontSize;
    themeSelect.value = store.settings.theme;
    motionInput.checked = store.settings.reducedMotion;
    persistCheckbox.checked = store.settings.storeKeyOnDevice;
    modelInput.value = store.settings.model;
  }
  syncDisplayControlsFromStore();

  async function updateSetting(patch: Partial<Settings>): Promise<void> {
    try {
      await store.updateSettings(patch);
      setMessage(displayMessage, "", "info");
    } catch {
      syncDisplayControlsFromStore();
      syncPackControls();
      setMessage(displayMessage, "설정을 저장하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요.", "error");
    }
  }

  showQuestionInput.addEventListener("change", () => {
    void updateSetting({ showQuestion: showQuestionInput.checked });
  });
  fontSelect.addEventListener("change", () => {
    void updateSetting({
      fontSize: fontSelect.value === "xl" ? "xl" : fontSelect.value === "lg" ? "lg" : "md",
    });
  });
  themeSelect.addEventListener("change", () => {
    void updateSetting({ theme: themeSelect.value === "dark" ? "dark" : "light" });
  });
  motionInput.addEventListener("change", () => {
    void updateSetting({ reducedMotion: motionInput.checked });
  });

  const displayPanel = h(
    "section",
    { class: "card settings-card", "aria-labelledby": "display-title" },
    h("div", { class: "section-head" }, h("h2", { id: "display-title" }, icon("book", 20), h("span", { text: "화면" }))),
    settingRow("오늘의 질문 보여 주기", showQuestionInput, {
      htmlFor: "setting-show-question",
      hint: "끄면 홈과 일기 쓰기에서 오늘의 질문을 숨겨요. 일기는 그대로 쓸 수 있어요.",
    }),
    settingRow("글자 크기", fontSelect, {
      htmlFor: "setting-font-size",
      hint: "기본 / 크게 / 아주 크게 중에서 고를 수 있어요. 글자와 버튼이 함께 커져요.",
    }),
    settingRow("테마", themeSelect, { htmlFor: "setting-theme", hint: "밝게/어둡게를 바로 바꿔요." }),
    settingRow("모션 줄이기", motionInput, {
      htmlFor: "setting-reduced-motion",
      hint: "스켈레톤 반짝임·페이드·스피너 회전을 줄여요. 기기의 ‘동작 줄이기’ 설정도 함께 존중해요.",
    }),
    displayMessage,
  );

  /* ================================================================ */
  /* 질문 팩 · 수준 모드                                                */
  /* ================================================================ */

  const levelSelect = h(
    "select",
    { id: "setting-level", class: "input select" },
    h("option", { value: "easy", text: "입문 · 2문장" }),
    h("option", { value: "normal", text: "보통 · 3문장" }),
    h("option", { value: "challenge", text: "도전 · 5문장·이유" }),
  );
  const levelHint = h("p", { id: "level-hint", class: "hint" });

  const packSelect = h("select", { id: "setting-question-pack", class: "input select" });
  const packDesc = h("p", { id: "pack-desc", class: "hint" });
  const packFileInput = h("input", {
    type: "file",
    id: "import-pack-file",
    class: "sr-only",
    accept: ".json,application/json",
    tabIndex: -1,
    "aria-hidden": "true",
  });

  const exportPackBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "export-pack" },
    icon("download", 16),
    h("span", { text: "현재 팩 JSON 내보내기" }),
  );
  const importPackBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "import-pack" },
    icon("upload", 16),
    h("span", { text: "질문 팩 가져오기" }),
  );
  const sharePackBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "share-pack" },
    icon("share", 16),
    h("span", { text: "공유 링크 만들기" }),
  );
  const questionCardsLink = h(
    "a",
    { class: "btn btn-secondary btn-small", href: "#/question-cards", id: "open-question-cards" },
    icon("print", 16),
    h("span", { text: "질문 카드 인쇄" }),
  );
  const deletePackBtn = h(
    "button",
    { type: "button", class: "btn btn-danger-ghost btn-small", id: "delete-pack" },
    icon("trash", 16),
    h("span", { text: "내 팩 삭제" }),
  );
  const shareUrlInput = h("input", {
    type: "text",
    id: "pack-share-url",
    class: "input",
    readOnly: true,
    hidden: true,
    "aria-label": "질문 팩 공유 링크",
  });
  const shareUrlWrap = h("div", { class: "pack-share-row", hidden: true }, shareUrlInput);

  function renderPackOptions(): void {
    const activeId = store.getActivePack().id;
    replaceChildrenSafe(
      packSelect,
      ...store.getAllPacks().map((pack) =>
        h("option", {
          value: pack.id,
          text: pack.builtin ? pack.name : `${pack.name} (내 팩)`,
        }),
      ),
    );
    packSelect.value = activeId;
  }

  function syncPackControls(): void {
    const level = isPromptLevel(store.settings.level) ? store.settings.level : "normal";
    const guide = LEVEL_GUIDE[level];
    levelSelect.value = level;
    levelHint.textContent = `${LEVEL_LABEL[level]} 모드 · ${guide.sentences} 추천 — ${guide.tip}`;
    const active = store.getActivePack();
    packDesc.textContent = `${active.description || "설명이 없는 질문 팩이에요."} · 질문 ${active.prompts.length}개`;
    deletePackBtn.disabled = Boolean(active.builtin);
  }

  renderPackOptions();
  syncPackControls();

  levelSelect.addEventListener("change", () => {
    void (async () => {
      const value = isPromptLevel(levelSelect.value) ? levelSelect.value : "normal";
      await updateSetting({ level: value });
      syncPackControls();
    })();
  });

  packSelect.addEventListener("change", () => {
    void (async () => {
      await updateSetting({ questionPack: packSelect.value });
      syncPackControls();
      setMessage(packMessage, `질문 팩을 ‘${store.getActivePack().name}’으로 바꿨어요.`, "info");
    })();
  });

  exportPackBtn.addEventListener("click", () => {
    const active = store.getActivePack();
    const json = packToJsonFile(
      active,
      store.customPacks.map((pack) => pack.id),
    );
    downloadText(json, `${active.id}-questions.json`, "application/json");
    setMessage(
      packMessage,
      `질문 팩 ‘${active.name}’을 JSON 파일로 내보냈어요. 다른 기기나 친구가 ‘질문 팩 가져오기’로 쓸 수 있어요.`,
      "success",
    );
  });

  importPackBtn.addEventListener("click", () => {
    packFileInput.click();
  });

  packFileInput.addEventListener("change", () => {
    void (async () => {
      const file = packFileInput.files?.[0];
      packFileInput.value = "";
      if (!file) return;
      if (file.size > 1024 * 1024) {
        setMessage(packMessage, "질문 팩 파일은 1MB 이하만 가져올 수 있어요.", "error");
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        setMessage(packMessage, "질문 팩 JSON 파일을 읽지 못했어요. 파일 형식을 확인해 주세요.", "error");
        return;
      }
      const validation = validatePackFile(parsed);
      if (!validation.ok) {
        setMessage(packMessage, validation.error, "error");
        return;
      }
      try {
        const result = await store.saveCustomPack(validation.pack, true);
        renderPackOptions();
        syncPackControls();
        const pack = result.pack;
        const message = result.overwrote
          ? `질문 팩 ‘${pack.name}’을 새 내용으로 바꾸고 선택했어요. (질문 ${pack.prompts.length}개)`
          : `질문 팩 ‘${pack.name}’을 추가하고 선택했어요. (질문 ${pack.prompts.length}개${result.renamed ? " · 내장 팩과 id가 겹쳐 내 팩으로 복사했어요" : ""})`;
        setMessage(packMessage, message, "success");
      } catch (error) {
        setMessage(
          packMessage,
          error instanceof Error ? error.message : "질문 팩을 저장하지 못했어요.",
          "error",
        );
      }
    })();
  });

  sharePackBtn.addEventListener("click", () => {
    void (async () => {
      const active = store.getActivePack();
      const url = buildPackShareUrl(active, {
        origin: window.location.origin,
        pathname: window.location.pathname,
      });
      shareUrlInput.value = url;
      shareUrlWrap.hidden = false;
      try {
        if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
        await navigator.clipboard.writeText(url);
        setMessage(
          packMessage,
          "공유 링크를 만들어 클립보드에 복사했어요. 링크를 받은 사람은 ‘질문 팩 추가하고 시작하기’를 누르면 돼요.",
          "success",
        );
      } catch {
        setMessage(
          packMessage,
          "공유 링크를 만들었어요. 자동으로 복사되지 않으면 아래 링크를 길게 눌러 복사해 주세요.",
          "info",
        );
      }
    })();
  });

  deletePackBtn.addEventListener("click", () => {
    void (async () => {
      const active = store.getActivePack();
      if (active.builtin) return;
      const confirmed = await openModal({
        title: "질문 팩을 삭제할까요?",
        body: h(
          "div",
          {},
          h("p", {
            text: `내 팩 ‘${active.name}’과 질문 ${active.prompts.length}개를 삭제하고 기본 질문 팩으로 돌아가요.`,
          }),
          h("p", {
            class: "hint",
            text: "이미 저장한 일기와 첨삭은 그대로 남아요. 질문 팩만 삭제돼요.",
          }),
        ),
        actions: [
          { id: "cancel", label: "취소", variant: "cancel", autofocus: true },
          { id: "delete-pack", label: "팩 삭제", variant: "danger" },
        ],
      });
      if (confirmed !== "delete-pack") return;
      try {
        await store.deleteCustomPack(active.id);
        renderPackOptions();
        syncPackControls();
        shareUrlWrap.hidden = true;
        shareUrlInput.value = "";
        setMessage(packMessage, "질문 팩을 삭제하고 기본 질문 팩으로 돌아왔어요.", "success");
      } catch (error) {
        setMessage(
          packMessage,
          error instanceof Error ? error.message : "질문 팩을 삭제하지 못했어요.",
          "error",
        );
      }
    })();
  });

  const packPanel = h(
    "section",
    { class: "card settings-card", "aria-labelledby": "pack-title" },
    h(
      "div",
      { class: "section-head" },
      h("h2", { id: "pack-title" }, icon("list", 20), h("span", { text: "질문 팩 · 수준 모드" })),
      h("span", { class: "badge badge-self", text: "파일·링크로 공유" }),
    ),
    settingRow("쓰기 수준 모드", levelSelect, { htmlFor: "setting-level", hintEl: levelHint }),
    settingRow("오늘의 질문 팩", packSelect, {
      htmlFor: "setting-question-pack",
      hintEl: packDesc,
    }),
    h(
      "div",
      { class: "button-row" },
      exportPackBtn,
      importPackBtn,
      packFileInput,
      sharePackBtn,
      questionCardsLink,
      deletePackBtn,
    ),
    shareUrlWrap,
    packMessage,
    h("p", {
      class: "hint",
      text: "질문 팩은 JSON 파일이나 공유 링크로 선생님·친구와 나눌 수 있어요. 링크를 받으면 내 질문 팩으로 추가해서 쓸 수 있고, 모든 과정은 서버 없이 브라우저에서만 이뤄져요.",
    }),
  );

  /* ================================================================ */
  /* 데이터                                                             */
  /* ================================================================ */

  const dataCount = h("p", { class: "data-count", id: "data-count" });
  function renderDataCount(): void {
    const count = store.entries.length;
    dataCount.textContent = `저장된 일기 ${count}개 / 1,000개`;
    dataCount.classList.toggle("is-near-limit", count >= 900);
  }
  renderDataCount();

  const fileInput = h("input", {
    type: "file",
    id: "import-file",
    class: "sr-only",
    accept: ".json,application/json,.zip,application/zip",
    tabIndex: -1,
    "aria-hidden": "true",
  });

  const exportJsonBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "export-json" },
    icon("download", 16),
    h("span", { text: "JSON 내보내기" }),
  );
  const exportTextBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "export-text" },
    icon("download", 16),
    h("span", { text: "텍스트(.txt) 내보내기" }),
  );
  const exportZipBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "export-zip" },
    icon("download", 16),
    h("span", { text: "ZIP 백업 내보내기" }),
  );
  const importBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "import-json" },
    icon("upload", 16),
    h("span", { text: "JSON·ZIP 가져오기" }),
  );
  const cleanupBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "cleanup-old-entries" },
    icon("list", 16),
    h("span", { text: "오래된 일기 정리" }),
  );
  const exportClassSummaryBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "export-class-summary" },
    icon("download", 16),
    h("span", { text: "익명 요약 내보내기" }),
  );
  const classSummaryLink = h(
    "a",
    { class: "btn btn-secondary btn-small", href: "#/class-summary", id: "open-class-summary" },
    icon("list", 16),
    h("span", { text: "반 요약 합치기" }),
  );
  const notesLink = h(
    "a",
    { class: "btn btn-secondary btn-small", href: "#/notes", id: "open-notes" },
    icon("book", 16),
    h("span", { text: "표현 노트" }),
  );
  const deleteAllBtn = h(
    "button",
    { type: "button", class: "btn btn-danger-ghost btn-small", id: "delete-all-data" },
    icon("trash", 16),
    h("span", { text: "전체 삭제" }),
  );

  exportJsonBtn.addEventListener("click", () => {
    const json = exportToJSON(store.entries, store.settings);
    downloadText(json, `english-diary-coach-${todayISO()}.json`, "application/json");
    acknowledgeBackup(store.entries.length);
    setMessage(
      dataMessage,
      `일기 ${store.entries.length}개와 설정을 JSON으로 내보냈어요. API 키·임시 초안은 파일에 넣지 않았어요.`,
      "success",
    );
  });

  exportTextBtn.addEventListener("click", () => {
    const text = exportToText(store.entries);
    downloadText(text, `english-diary-coach-${todayISO()}.txt`, "text/plain;charset=utf-8");
    acknowledgeBackup(store.entries.length);
    setMessage(dataMessage, `일기 ${store.entries.length}개를 텍스트 파일로 내보냈어요.`, "success");
  });

  exportZipBtn.addEventListener("click", () => {
    const bytes = buildZipBackup(store.entries, store.settings);
    downloadBytes(bytes, `english-diary-coach-backup-${todayISO()}.zip`, "application/zip");
    acknowledgeBackup(store.entries.length);
    setMessage(
      dataMessage,
      `일기 ${store.entries.length}개를 ZIP 백업으로 내보냈어요. 안에 JSON·텍스트·복원 안내가 들어 있고 API 키는 빠져요.`,
      "success",
    );
  });

  exportClassSummaryBtn.addEventListener("click", () => {
    const summary = buildClassSummary(store.entries);
    downloadText(
      JSON.stringify(summary, null, 2),
      `english-diary-coach-summary-${todayISO()}.json`,
      "application/json",
    );
    setMessage(
      dataMessage,
      `익명 요약을 내보냈어요. 일기 ${summary.entriesCount}개를 숫자와 태그 횟수로만 정리했고 제목·본문·id·API 키는 들어 있지 않아요.`,
      "success",
    );
  });

  importBtn.addEventListener("click", () => {
    fileInput.click();
  });

  fileInput.addEventListener("change", () => {
    void (async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) {
        setMessage(dataMessage, "파일이 너무 커요. 10MB 이하의 JSON·ZIP 파일만 가져올 수 있어요.", "error");
        return;
      }
      const isZipName = file.name.toLowerCase().endsWith(".zip");
      let jsonText: string;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (isZipBytes(bytes) || isZipName) {
          jsonText = extractImportJsonFromZip(bytes);
        } else {
          jsonText = new TextDecoder().decode(bytes);
        }
      } catch (error) {
        setMessage(
          dataMessage,
          error instanceof Error
            ? error.message
            : "파일을 읽지 못했어요. 이 앱에서 내보낸 파일인지 확인해 주세요.",
          "error",
        );
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        setMessage(
          dataMessage,
          isZipName
            ? "ZIP 안의 일기 데이터를 읽지 못했어요. 이 앱에서 내보낸 ZIP 백업인지 확인해 주세요."
            : "JSON 파일을 읽지 못했어요. 이 앱에서 내보낸 파일인지 확인해 주세요.",
          "error",
        );
        return;
      }
      const validation = validateExportPayload(parsed);
      if (!validation.ok) {
        setMessage(dataMessage, validation.error, "error");
        return;
      }
      const incoming = validation.entries;
      if (incoming.length === 0) {
        setMessage(
          dataMessage,
          validation.invalidCount > 0
            ? `가져올 수 있는 일기가 없어요. 잘못된 항목 ${validation.invalidCount}개는 건너뛰었어요.`
            : "파일에 가져올 일기가 없어요.",
          "error",
        );
        return;
      }

      const duplicates = countDuplicates(store.entries, incoming);
      let mode: DuplicateMode = "skip";
      if (duplicates > 0) {
        const choice = await openModal({
          title: "같은 일기가 이미 있어요",
          body: h(
            "div",
            {},
            h("p", {
              text: `이미 저장된 일기와 id가 같은 항목이 ${duplicates}개 있어요. 어떻게 가져올까요?`,
            }),
            h(
              "ul",
              { class: "consent-list" },
              h("li", { text: "건너뛰기: 지금 있는 일기는 그대로 두고, 새로운 일기만 가져와요." }),
              h("li", { text: "덮어쓰기: 같은 id의 일기를 파일 내용으로 바꿔요." }),
            ),
          ),
          actions: [
            { id: "cancel", label: "취소", variant: "cancel", autofocus: true },
            { id: "skip", label: "건너뛰기", variant: "ghost" },
            { id: "overwrite", label: "덮어쓰기", variant: "primary" },
          ],
        });
        if (!choice || choice === "cancel") {
          setMessage(dataMessage, "가져오기를 취소했어요. 저장된 일기는 그대로예요.", "info");
          return;
        }
        mode = choice === "overwrite" ? "overwrite" : "skip";
      }

      const merged = mergeImportedEntries(store.entries, incoming, mode);
      if (!merged.ok) {
        setMessage(dataMessage, merged.error, "error");
        return;
      }

      try {
        await store.importEntries(merged.toPut);
        if (validation.settings) {
          await store.applyImportedSettings(validation.settings);
          syncDisplayControlsFromStore();
        }
        renderDataCount();
        renderPackOptions();
        syncPackControls();
        const parts = [`일기 ${merged.toPut.length}개를 가져왔어요.`];
        if (validation.invalidCount > 0) parts.push(`잘못된 항목 ${validation.invalidCount}개는 건너뛰었어요.`);
        if (merged.skipped > 0) parts.push(`중복 ${merged.skipped}개는 건너뛰었어요.`);
        if (mode === "overwrite" && merged.duplicates > 0) parts.push(`같은 id ${merged.duplicates}개는 덮어썼어요.`);
        parts.push("API 키는 파일에 없어서 지금 쓰는 키가 그대로 유지돼요.");
        setMessage(dataMessage, parts.join(" "), "success");
      } catch (error) {
        setMessage(
          dataMessage,
          `가져오지 못했어요. ${error instanceof Error ? error.message : "파일을 확인해 주세요."}`,
          "error",
        );
      }
    })();
  });

  cleanupBtn.addEventListener("click", () => {
    void (async () => {
      const options = buildCleanupOptions(store.entries, new Date());
      if (options.length === 0) {
        await openModal({
          title: "오래된 일기 정리",
          body: h(
            "div",
            {},
            h("p", { text: "지금은 정리할 오래된 일기가 없어요." }),
            h("p", {
              class: "hint",
              text: "1년 이상 지난 일기, 100개를 넘는 일기, 또는 1,000개 한도에 가까워지면 여기서 오래된 일기를 정리할 수 있어요.",
            }),
          ),
          actions: [{ id: "close", label: "확인", variant: "primary", autofocus: true }],
        });
        return;
      }
      const choice = await openModal({
        title: "오래된 일기 정리",
        body: h(
          "div",
          {},
          h("p", {
            text: `지금 일기 ${store.entries.length}개가 저장되어 있어요. 정리할 방법을 고르면 바로 삭제되고 되돌릴 수 없어요.`,
          }),
          h(
            "ul",
            { class: "consent-list" },
            ...options.map((option) => h("li", { text: option.label })),
          ),
          h("p", {
            class: "hint",
            text: "삭제하기 전에 ‘ZIP 백업 내보내기’로 백업해 두길 권해요. 질문 팩·표현 노트·설정은 그대로 남아요.",
          }),
        ),
        actions: [
          { id: "cancel", label: "취소", variant: "cancel", autofocus: true },
          ...options.map((option) => ({
            id: option.id,
            label: option.label,
            variant: "danger" as const,
          })),
        ],
      });
      const selected = options.find((option) => option.id === choice);
      if (!selected) return;
      try {
        const ids = selected.entries.map((entry) => entry.id);
        await store.deleteEntries(ids);
        renderDataCount();
        setMessage(
          dataMessage,
          `오래된 일기 ${ids.length}개를 정리했어요. 이제 ${store.entries.length}개가 남았어요.`,
          "success",
        );
      } catch (error) {
        setMessage(
          dataMessage,
          `정리하지 못했어요. ${error instanceof Error ? error.message : "잠시 후 다시 시도해 주세요."}`,
          "error",
        );
      }
    })();
  });

  deleteAllBtn.addEventListener("click", () => {
    void (async () => {
      const confirmed = await openModal({
        title: "모든 데이터를 삭제할까요?",
        body: h(
          "div",
          {},
          h("p", {
            text: `이 기기에 저장된 일기 ${store.entries.length}개, 첨삭, 다시 쓴 문장, 설정, 임시 초안, API 키, 주간 목표가 모두 사라져요. 되돌릴 수 없어요.`,
          }),
          h("p", { class: "hint", text: "필요한 일기는 먼저 ‘JSON 내보내기’나 ‘ZIP 백업 내보내기’로 백업해 둘 수 있어요." }),
        ),
        actions: [
          { id: "cancel", label: "취소", variant: "cancel", autofocus: true },
          { id: "delete-all", label: "모두 삭제", variant: "danger" },
        ],
      });
      if (confirmed !== "delete-all") return;
      try {
        await store.clearAllData();
        syncDisplayControlsFromStore();
        renderPackOptions();
        syncPackControls();
        renderDataCount();
        shareUrlWrap.hidden = true;
        shareUrlInput.value = "";
        resetKeyInput();
        renderKeyStatus();
        setMessage(keyMessage, "", "info");
        setMessage(packMessage, "", "info");
        setMessage(dataMessage, "모든 데이터를 삭제했어요. 설정은 기본값으로 돌아갔어요.", "success");
      } catch (error) {
        setMessage(
          dataMessage,
          `삭제하지 못했어요. ${error instanceof Error ? error.message : "잠시 후 다시 시도해 주세요."}`,
          "error",
        );
      }
    })();
  });

  const dataPanel = h(
    "section",
    { class: "card settings-card", "aria-labelledby": "data-title" },
    h("div", { class: "section-head" }, h("h2", { id: "data-title" }, icon("save", 20), h("span", { text: "데이터" })), dataCount),
    h("p", {
      class: "hint",
      text: "일기는 이 브라우저에만 저장돼요. JSON·ZIP 내보내기에는 일기와 설정만 들어가고 API 키·임시 초안은 빠져요. ZIP 백업은 설정에서 그대로 다시 가져올 수 있어요.",
    }),
    h(
      "div",
      { class: "button-row" },
      exportJsonBtn,
      exportZipBtn,
      exportTextBtn,
      importBtn,
      fileInput,
      cleanupBtn,
      deleteAllBtn,
    ),
    h(
      "div",
      { class: "button-row data-secondary-row" },
      exportClassSummaryBtn,
      classSummaryLink,
      notesLink,
    ),
    dataMessage,
  );

  /* ================================================================ */
  /* 안내: 개인정보·한계·도움말                                          */
  /* ================================================================ */

  const diagnosticsMessage = h("p", {
    class: "copy-status diagnostics-status",
    id: "diagnostics-message",
    role: "status",
    "aria-live": "polite",
  });
  const diagnosticsBtn = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", id: "copy-diagnostics" },
    icon("copy", 16),
    h("span", { text: "진단 정보 복사" }),
  );
  diagnosticsBtn.addEventListener("click", () => {
    void (async () => {
      const text = buildDiagnostics({
        entriesCount: store.entries.length,
        settings: store.settings,
        online: isOnline(),
        userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent,
        language: typeof navigator === "undefined" ? "" : navigator.language,
        customPackCount: store.customPacks.length,
        storageError: store.storageError,
      });
      try {
        if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
        await navigator.clipboard.writeText(text);
        diagnosticsMessage.textContent =
          "진단 정보를 복사했어요. 일기 제목·본문·API 키는 들어 있지 않아요.";
      } catch {
        diagnosticsMessage.textContent =
          "복사하지 못했어요. 이 브라우저에서는 클립보드 복사를 쓸 수 없어요.";
      }
    })();
  });

  const guidePanel = h(
    "section",
    { class: "card settings-card", "aria-labelledby": "guide-title" },
    h("div", { class: "section-head" }, h("h2", { id: "guide-title" }, icon("shield", 20), h("span", { text: "안내 · 개인정보와 한계 · 도움말" }))),
    h(
      "details",
      { class: "guide-details", open: true },
      h("summary", { text: "개인정보와 한계" }),
      h(
        "div",
        { class: "guide-content" },
        h(
          "ul",
          {},
          h("li", {
            text: "일기는 이 브라우저(IndexedDB)에만 저장돼요. 계정도 서버도 없어요.",
          }),
          h("li", {
            text: "AI 첨삭은 ‘AI 첨삭 받기’를 누르고 전송 확인에 동의할 때만 현재 일기 본문·날짜·질문을 Google Gemini API로 보내요. 이전 일기, 설정, API 키는 보내지 않아요.",
          }),
          h("li", {
            text: "이름·학교·전화번호·주소·계정처럼 나를 알아볼 수 있는 정보는 쓰지 마세요. 민감한 고민이 담긴 일기는 AI로 보내지 않아도 저장·자가 점검·리포트가 모두 동작해요.",
          }),
          h("li", {
            text: "AI 첨삭은 문법·표현을 위한 참고용이며 점수·평가·등급이 아니에요. 모델과 네트워크에 따라 품질이 달라질 수 있어요.",
          }),
          h("li", {
            text: "로컬 자가 점검 규칙은 휴리스틱이라 100% 정확하지 않아요. ‘확인해 볼 점’으로만 봐 주세요.",
          }),
          h("li", {
            text: "자해·폭력·학대나 위기 상황이 언급되면 첨삭을 멈추고 안내만 보여 줘요. 힘든 일이 있다면 가까운 어른이나 선생님께 도움을 요청해 주세요.",
          }),
        ),
      ),
    ),
    h(
      "details",
      { class: "guide-details" },
      h("summary", { text: "교사용 5분 수업 가이드 · 오프라인 진행" }),
      h(
        "div",
        { class: "guide-content" },
        h("h3", { text: "5분 수업 루틴" }),
        h(
          "ol",
          {},
          h("li", { text: "0~1분: 오늘의 질문을 함께 읽고, 오늘 기억에 남는 일을 한 가지 떠올려요." }),
          h("li", { text: "1~4분: 각자 3문장을 써요. 모르는 단어는 한국어로 섞어 써도 괜찮아요." }),
          h("li", { text: "4~5분: 자가 점검 체크리스트 6개로 스스로 확인하고, 한 문장씩 짝과 나눠요." }),
        ),
        h("h3", { text: "오프라인으로 진행하기" }),
        h("p", {
          text: "인터넷이나 API 키가 없어도 자가 점검·저장·기록·통계·주간 리포트 인쇄까지 그대로 돼요. AI 첨삭 버튼만 비활성화되고 이유가 표시돼요.",
        }),
        h("h3", { text: "AI 사용 윤리" }),
        h(
          "ul",
          {},
          h("li", { text: "학생이 직접 전송 확인 모달에서 ‘동의하고 AI 첨삭 받기’를 누르게 해 주세요." }),
          h("li", { text: "이름·학교·연락처를 쓰지 않도록 미리 안내해 주세요." }),
          h("li", { text: "첨삭 문장을 그대로 제출하지 않고 ‘내 문장으로 다시 쓰기’로 직접 고쳐 쓰게 해 주세요. 완성문 대필이나 점수 예측 용도로 쓰지 않아요." }),
        ),
        h("h3", { text: "질문 팩·질문 카드" }),
        h("p", {
          text: "기본 질문 팩과 시험 기간·방학·여행·진로 질문 팩(각 30문항)이 들어 있어요. 설정에서 질문 팩을 바꾸거나 JSON 파일·공유 링크로 우리 반 질문을 더할 수 있고, ‘질문 카드 인쇄’로 A4 카드를 만들 수 있어요. 선택한 질문은 날짜별로 최근 7일 동안 이 기기에 저장돼요.",
        }),
      ),
    ),
    h("div", { class: "button-row guide-tools" }, diagnosticsBtn),
    diagnosticsMessage,
    h(
      "p",
      { class: "app-info" },
      `AI 영어일기 첨삭 노트 · 버전 ${APP_VERSION} · 일기는 내 기기에만, AI 첨삭은 참고용`,
    ),
  );

  ctx.onCleanup(subscribeNetwork(() => renderKeyStatus()));
  renderKeyStatus();

  const el = h(
    "div",
    { class: "screen settings-screen" },
    header,
    mainEl(
      flashBanner(ctx.flash),
      h("div", { class: "settings-stack" }, keyPanel, displayPanel, packPanel, dataPanel, guidePanel),
    ),
  );

  return { el };
}
