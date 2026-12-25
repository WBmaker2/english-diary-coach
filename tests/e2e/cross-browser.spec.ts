import { expect, test } from "@playwright/test";
import {
  BODY,
  addApiKey,
  mockGemini,
  startAiFeedbackFlow,
} from "./helpers";

/**
 * WebKit·Firefox에서도 핵심 흐름이 동작하는지 확인하는 스모크 테스트.
 * 클립보드·가짜 시계·서비스 워커 오프라인 등 브라우저별 편차가 큰 기능은 chromium 전용 스펙에서 검증한다.
 */
test("핵심 쓰기 흐름: 작성·자가 점검·저장·새로고침 유지", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1[data-view-heading]")).toBeVisible();
  await page.getByRole("link", { name: "오늘 일기 쓰기" }).click();
  await expect(page.locator("#entry-body")).toBeVisible();
  await page.locator("#entry-title").fill("크로스 브라우저 일기");
  await page.locator("#entry-body").fill(BODY);
  await page.locator(".check-row input").nth(0).check();
  await expect(page.locator("#body-counter")).toHaveText("3문장 · 67자 / 1,500자");
  await page.locator("#save-entry").click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.locator(".flash-success")).toContainText("일기를 저장했어요");
  await expect(page.locator("#today-card-title")).toContainText("크로스 브라우저 일기");
  await page.reload();
  await expect(page.locator("#today-card-title")).toContainText("크로스 브라우저 일기");
});

test("AI 첨삭(모킹) → 다시 쓰기 → 통계·리포트 인쇄·질문 카드", async ({ page }) => {
  const calls = await mockGemini(page);
  await addApiKey(page);
  await startAiFeedbackFlow(page, { title: "크로스 브라우저 첨삭", body: BODY });
  await expect(page.locator(".sentence-card")).toHaveCount(3);
  await expect(page.locator(".sentence-card").nth(1).locator(".diff-corrected .diff-text")).toHaveText(
    "I had lunch with my friend.",
  );
  expect(calls).toHaveLength(1);

  await page.locator("#load-corrected").click();
  await expect(page.locator("#rewrite-input")).toHaveValue(
    "Today I go to school. I had lunch with my friend. We shared kimbap, and it was fun!",
  );
  await page.locator("#save-rewrite").click();
  await expect(page.locator(".rewrite-source")).toHaveText("첨삭 문장을 불러와 저장");

  await page.goto("/#/history");
  await expect(page.locator(".bar-row").first()).toBeVisible();
  await expect(page.locator(".trend-table")).toBeVisible();
  await expect(page.locator(".history-row")).toHaveCount(1);

  await page.goto("/#/report");
  await expect(page.locator(".report-summary")).toContainText("쓴 날 1/7일");
  await expect(page.locator(".report-summary")).toContainText("다시 쓰기 1편");
  await expect(page.locator(".report-examples")).toContainText("I had lunch with my friend.");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".app-header")).toBeHidden();
  await expect(page.locator(".report-sheet")).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  await page.goto("/#/question-cards");
  await expect(page.locator(".question-card")).toHaveCount(30);
});
