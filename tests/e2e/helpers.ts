import { expect, type Page, type Route } from "@playwright/test";

export const TEST_KEY = "AIzaTEST-KEY-abcdefghijklmnopqrstuvwx";
export const BODY =
  "Today I go to school. 친구랑 점심을 먹었다. We shared kimbap and it was fun!";
export const ORIGINALS = [
  "Today I go to school.",
  "친구랑 점심을 먹었다.",
  "We shared kimbap and it was fun!",
];

export const FEEDBACK_FIXTURE = {
  sentences: [
    {
      original: ORIGINALS[0],
      corrected: ORIGINALS[0],
      changed: false,
      reason: "",
      alternatives: [],
      tags: [],
    },
    {
      original: ORIGINALS[1],
      corrected: "I had lunch with my friend.",
      changed: true,
      reason: "한국어 부분을 자연스러운 영어로 바꿨어요.",
      alternatives: ["I ate lunch with my friend."],
      tags: ["korean_mixed", "tense"],
    },
    {
      original: ORIGINALS[2],
      corrected: "We shared kimbap, and it was fun!",
      changed: true,
      reason: "and 앞에 쉼표를 넣으면 문장이 읽기 쉬워요.",
      alternatives: ["We shared kimbap, and we had fun!"],
      tags: ["punctuation"],
    },
  ],
  encouragement: "오늘의 이야기를 영어로 끝까지 쓰려고 한 점이 멋져요!",
  topTags: ["korean_mixed", "tense", "punctuation"],
};

export type GeminiCall = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
};

export function geminiCandidateResponse(text: string): string {
  return JSON.stringify({
    candidates: [{ content: { parts: [{ text }] } }],
  });
}

export type GeminiResponder = (route: Route, callIndex: number, method: string) => Promise<void> | void;

/**
 * Gemini API 호출을 가로채고, 요청 기록을 남긴다.
 * 기본 동작: 모델 정보 GET은 200, generateContent POST는 FEEDBACK_FIXTURE 응답.
 */
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};

export async function mockGemini(page: Page, responder?: GeminiResponder): Promise<GeminiCall[]> {
  const calls: GeminiCall[] = [];
  await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
    const request = route.request();
    const method = request.method();
    if (method === "OPTIONS") {
      // WebKit 등 일부 브라우저는 custom header 때문에 CORS preflight를 보낸다.
      try {
        await route.fulfill({ status: 204, headers: CORS_HEADERS, body: "" });
      } catch {
        // ignore
      }
      return;
    }
    let body: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = request.postDataJSON();
      body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      body = null;
    }
    const headers = request.headers();
    const callIndex = calls.length;
    calls.push({ url: request.url(), method, headers, body });

    try {
      if (responder) {
        await responder(route, callIndex, method);
        return;
      }
      if (method === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: CORS_HEADERS,
          body: "{}",
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: CORS_HEADERS,
          body: geminiCandidateResponse(JSON.stringify(FEEDBACK_FIXTURE)),
        });
      }
    } catch {
      // 요청이 취소된 뒤 fulfill을 시도하면 브라우저가 거부할 수 있다.
    }
  });
  return calls;
}

export function fulfillFeedback(
  route: Route,
  feedback: unknown = FEEDBACK_FIXTURE,
  status = 200,
): Promise<void> {
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: CORS_HEADERS,
    body: geminiCandidateResponse(JSON.stringify(feedback)),
  });
}

export async function addApiKey(
  page: Page,
  options: { key?: string; persist?: boolean; goto?: boolean } = {},
): Promise<void> {
  const { key = TEST_KEY, persist = false, goto = true } = options;
  if (goto) {
    await page.goto("/#/settings");
    await expect(page.locator("h1[data-view-heading]")).toHaveText("설정");
  }
  await page.locator("#api-key-input").fill(key);
  if (persist) {
    await page.locator("#key-persist").check();
  }
  await page.locator("#save-api-key").click();
  await expect(page.locator("#key-message")).toContainText("API 키를 저장했어요");
}

export async function gotoNewDiary(page: Page): Promise<void> {
  await page.goto("/#/home");
  await page.getByRole("link", { name: "오늘 일기 쓰기" }).click();
  await expect(page.locator("#entry-body")).toBeVisible();
}

export async function fillDiary(
  page: Page,
  options: { title?: string; body?: string } = {},
): Promise<void> {
  const { title = "시험 끝난 날", body = BODY } = options;
  await page.locator("#entry-title").fill(title);
  await page.locator("#entry-body").fill(body);
}

export async function openConsentAndConfirm(
  page: Page,
  buttonSelector = "#ai-feedback-button",
  confirmName: string | RegExp = "동의하고 AI 첨삭 받기",
): Promise<void> {
  await page.locator(buttonSelector).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: confirmName }).click();
  await expect(dialog).toBeHidden();
}

export async function startAiFeedbackFlow(
  page: Page,
  options: { title?: string; body?: string } = {},
): Promise<void> {
  await gotoNewDiary(page);
  await fillDiary(page, options);
  await expect(page.locator("#ai-feedback-button")).toBeEnabled();
  await openConsentAndConfirm(page);
  await expect(page).toHaveURL(/#\/feedback\?id=/);
  await expect(page.locator(".feedback-content, .safety-card")).toBeVisible();
}

export async function saveDiaryWithoutAi(
  page: Page,
  options: { title?: string; body?: string; selfCheck?: number[] } = {},
): Promise<void> {
  await gotoNewDiary(page);
  await fillDiary(page, options);
  for (const index of options.selfCheck ?? []) {
    await page.locator(".check-row input").nth(index).check();
  }
  await page.locator("#save-entry").click();
  await expect(page).toHaveURL(/#\/home$/);
}

export async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return;
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
        setTimeout(resolve, 3000);
      });
    }
  });
}
