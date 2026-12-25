import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import {
  BODY,
  TEST_KEY,
  addApiKey,
  fillDiary,
  gotoNewDiary,
  mockGemini,
  openConsentAndConfirm,
  startAiFeedbackFlow,
} from "./helpers";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(widths.scroll, `${label} 화면이 가로로 넘쳐요 (${widths.scroll} > ${widths.inner})`).toBeLessThanOrEqual(
    widths.inner + 1,
  );
}

/* ====================================================================== */
test("일기가 30개 넘게 쌓이면 백업을 알리고, 오래된 일기 정리 도구로 100개를 정리한다", async ({
  page,
}) => {
  await page.goto("/#/settings");
  const dates = await page.evaluate((count) => {
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const p = (n: number) => String(n).padStart(2, "0");
      out.push(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
    }
    return out;
  }, 105);
  const entries = dates.map((date, i) => ({
    id: `bulk-${i}`,
    date,
    title: `벌크 일기 ${i}`,
    body: "Today I studied English.",
    question: "",
    selfCheck: [],
    finalText: null,
    rewriteSource: null,
    feedback: null,
    feedbackStale: false,
    status: "saved",
    createdAt: 1000 + i,
    updatedAt: 1000 + i,
    rewriteCompletedAt: null,
  }));
  const payload = {
    format: "english-diary-coach",
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
  };

  await page.locator("#import-file").setInputFiles({
    name: "bulk.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(payload), "utf8"),
  });
  await expect(page.locator("#data-message")).toContainText("일기 105개를 가져왔어요.");
  await expect(page.locator("#data-count")).toHaveText("저장된 일기 105개 / 1,000개");

  // 홈 백업 배너
  await page.goto("/#/home");
  const reminder = page.locator("#backup-reminder");
  await expect(reminder).toBeVisible();
  await expect(reminder).toContainText("일기가 105개 쌓였어요");
  await page.locator("#dismiss-backup-reminder").click();
  await expect(reminder).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#backup-reminder")).toHaveCount(0);

  // 오래된 일기 정리: 가장 오래된 100개
  await page.goto("/#/settings");
  await page.locator("#cleanup-old-entries").click();
  const modal = page.getByRole("dialog");
  await expect(modal.locator(".modal-title")).toHaveText("오래된 일기 정리");
  await expect(modal).toContainText("가장 오래된 100개 정리");
  await expect(modal.getByRole("button", { name: "취소" })).toBeFocused();
  await modal.getByRole("button", { name: "가장 오래된 100개 정리" }).click();
  await expect(page.locator("#data-message")).toContainText(
    "오래된 일기 100개를 정리했어요. 이제 5개가 남았어요.",
  );
  await expect(page.locator("#data-count")).toHaveText("저장된 일기 5개 / 1,000개");

  // 정리할 것이 없으면 안내만
  await page.locator("#cleanup-old-entries").click();
  const emptyModal = page.getByRole("dialog");
  await expect(emptyModal).toContainText("지금은 정리할 오래된 일기가 없어요.");
  await emptyModal.getByRole("button", { name: "확인" }).click();

  await page.goto("/#/home");
  await expect(page.locator("#backup-reminder")).toHaveCount(0);
  await expect(page.locator(".recent-list")).toContainText("벌크 일기 0");
  await expect(page.locator(".recent-list")).not.toContainText("벌크 일기 5");
});

/* ====================================================================== */
test("글자 크기 아주 크게와 진단 정보 복사가 동작하고 진단에 비밀·일기 내용이 없다", async ({ page }) => {
  await page.goto("/#/settings");
  await page.locator("#setting-font-size").selectOption("xl");
  await expect(page.locator("html")).toHaveAttribute("data-font-size", "xl");
  await page.waitForTimeout(200);
  await page.reload();
  await expect(page.locator("#setting-font-size")).toHaveValue("xl");
  await expect(page.locator("html")).toHaveAttribute("data-font-size", "xl");

  await page.locator("#copy-diagnostics").click();
  await expect(page.locator("#diagnostics-message")).toContainText("진단 정보를 복사했어요");
  const diagnostics = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(diagnostics).toMatchObject({
    app: "english-diary-coach",
    version: "1.1.0",
    entriesCount: 0,
    customPackCount: 0,
    settings: { fontSize: "xl" },
  });
  expect(JSON.stringify(diagnostics)).not.toContain("apiKey");

  // 기본 크기로 되돌리기
  await page.locator("#setting-font-size").selectOption("md");
  await expect(page.locator("html")).toHaveAttribute("data-font-size", "md");
});

/* ====================================================================== */
test("수준 모드: 화면 안내가 바뀌고 AI 요청 시스템 지시에 입문·도전 모드가 실린다", async ({
  page,
}) => {
  const calls = await mockGemini(page);
  await addApiKey(page);

  await page.goto("/#/settings");
  await page.locator("#setting-level").selectOption("easy");
  await expect(page.locator("#level-hint")).toContainText("2문장");
  await page.waitForTimeout(200);
  await page.reload();
  await expect(page.locator("#setting-level")).toHaveValue("easy");

  await page.goto("/#/home");
  await expect(page.locator("#study-guide")).toContainText("쓰기 수준 입문 · 2문장");
  await gotoNewDiary(page);
  await expect(page.locator("#writer-level-guide")).toContainText("쓰기 수준 입문 · 2문장");
  await fillDiary(page);
  await openConsentAndConfirm(page);
  await expect(page).toHaveURL(/#\/feedback\?id=/);

  let parts = (
    calls[calls.length - 1]!.body as { systemInstruction: { parts: { text: string }[] } }
  ).systemInstruction.parts;
  expect(parts).toHaveLength(2);
  expect(parts[1]!.text).toContain("Level mode: beginner");

  // 도전 모드로 바꾸고 다시 첨삭 받기
  await page.goto("/#/settings");
  await page.locator("#setting-level").selectOption("challenge");
  await expect(page.locator("#level-hint")).toContainText("5문장");
  await page.goto("/#/home");
  await page.getByRole("link", { name: "오늘 일기 이어서 쓰기" }).click();
  await expect(page.locator("#writer-level-guide")).toContainText("쓰기 수준 도전 · 5문장");
  await expect(page.locator("#ai-feedback-button")).toContainText("AI 첨삭 다시 받기");
  await openConsentAndConfirm(page);
  await expect(page.locator(".flash-success")).toContainText("AI 첨삭이 도착했어요");
  await expect(page.locator(".sentence-card")).toHaveCount(3);
  parts = (
    calls[calls.length - 1]!.body as { systemInstruction: { parts: { text: string }[] } }
  ).systemInstruction.parts;
  expect(parts).toHaveLength(2);
  expect(parts[1]!.text).toContain("Level mode: challenge");
});

/* ====================================================================== */
test("질문 팩: 내장 팩 전환·JSON 내보내기·내 팩 가져오기·공유 링크·질문 카드 인쇄·삭제", async ({
  page,
}) => {
  const customQuestions = [
    "오늘 급식은 어땠나요?",
    "오늘 쉬는 시간에 무엇을 했나요?",
    "내일 기대되는 일은 무엇인가요?",
  ];

  await page.goto("/#/settings");
  const packSelect = page.locator("#setting-question-pack");
  await expect(packSelect.locator("option")).toHaveCount(5);
  await expect(packSelect).toHaveValue("default");

  await packSelect.selectOption("exam");
  await expect(page.locator("#pack-message")).toContainText("질문 팩을 ‘시험 기간’으로 바꿨어요");
  await expect(page.locator("#pack-desc")).toContainText("질문 30개");
  await page.waitForTimeout(200);
  await page.reload();
  await expect(page.locator("#setting-question-pack")).toHaveValue("exam");

  await page.goto("/#/home");
  await expect(page.locator("#study-guide")).toContainText("질문 팩 ‘시험 기간’");

  // 내보내기 → 사용자 팩용 JSON 구조 확인
  await page.goto("/#/settings");
  const [packDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export-pack").click(),
  ]);
  const exported = JSON.parse(fs.readFileSync((await packDownload.path())!, "utf8"));
  expect(exported.format).toBe("english-diary-coach-pack");
  expect(exported.version).toBe(1);
  expect(exported.pack.id).toBe("custom-exam");
  expect(exported.pack.name).toBe("시험 기간");
  expect(exported.pack.prompts).toHaveLength(30);
  expect(JSON.stringify(exported)).not.toContain(TEST_KEY);

  // 사용자 질문 팩 가져오기
  await page.locator("#setting-level").selectOption("normal");
  const customPackFile = {
    format: "english-diary-coach-pack",
    version: 1,
    pack: {
      id: "our-class",
      name: "우리 반 질문",
      description: "우리 반 전용 질문",
      prompts: customQuestions.map((text) => ({ text, level: "easy" })),
    },
  };
  await page.locator("#import-pack-file").setInputFiles({
    name: "our-class.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(customPackFile), "utf8"),
  });
  await expect(page.locator("#pack-message")).toContainText(
    "질문 팩 ‘우리 반 질문’을 추가하고 선택했어요. (질문 3개",
  );
  await expect(packSelect).toHaveValue("our-class");
  await expect(packSelect.locator('option[value="our-class"]')).toContainText("(내 팩)");
  await expect(page.locator("#delete-pack")).toBeEnabled();
  await expect(page.locator("#pack-desc")).toContainText("질문 3개");

  // 홈 질문이 사용자 팩에서 나온다
  await page.goto("/#/home");
  await expect(page.locator("#study-guide")).toContainText("질문 팩 ‘우리 반 질문’");
  expect(customQuestions).toContain(await page.locator("h1[data-view-heading]").innerText());

  // 공유 링크 만들기 → 링크로 열어 다시 추가
  await page.goto("/#/settings");
  await page.locator("#share-pack").click();
  await expect(page.locator("#pack-message")).toContainText("공유 링크를 만들어 클립보드에 복사했어요");
  const shareUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(shareUrl).toMatch(/^http:\/\/127\.0\.0\.1:4317\/#\/pack\?data=[A-Za-z0-9_-]+$/);
  await expect(page.locator("#pack-share-url")).toHaveValue(shareUrl);

  await page.goto(shareUrl);
  await expect(page.locator(".pack-share-card")).toContainText("우리 반 질문");
  await expect(page.locator(".pack-share-card")).toContainText("질문 3개");
  await expect(page.locator(".pack-share-card")).toContainText("같은 id의 내 팩이 이미 있어요");
  await expect(page.locator(".pack-preview-list li")).toHaveCount(3);
  await page.locator("#add-shared-pack").click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.locator(".flash-success")).toContainText(
    "질문 팩 ‘우리 반 질문’을 새 내용으로 바꿨어요",
  );

  // 질문 카드 인쇄 화면
  await page.goto("/#/question-cards");
  await expect(page.locator("h1[data-view-heading]")).toHaveText("질문 카드 인쇄");
  const cards = page.locator(".question-card");
  await expect(cards).toHaveCount(3);
  expect(await cards.locator(".question-card-text").allTextContents()).toEqual(customQuestions);
  await expect(page.locator(".question-cards-info")).toContainText("질문 3개");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".app-header")).toBeHidden();
  await expect(page.locator(".question-cards-info")).toBeHidden();
  await expect(cards.first()).toBeVisible();
  const printCardsDisplay = await page.locator(".question-cards-sheet").evaluate((el) => getComputedStyle(el).display);
  expect(printCardsDisplay).toBe("grid");
  await page.emulateMedia({ media: "screen" });

  // 내 팩 삭제 → 기본 팩으로 복귀
  await page.goto("/#/settings");
  await expect(page.locator("#delete-pack")).toBeEnabled();
  await page.locator("#delete-pack").click();
  const deleteModal = page.getByRole("dialog");
  await expect(deleteModal.locator(".modal-title")).toHaveText("질문 팩을 삭제할까요?");
  await expect(deleteModal.getByRole("button", { name: "취소" })).toBeFocused();
  await deleteModal.getByRole("button", { name: "팩 삭제" }).click();
  await expect(page.locator("#pack-message")).toContainText("질문 팩을 삭제하고 기본 질문 팩으로 돌아왔어요");
  await expect(packSelect).toHaveValue("default");
  await expect(page.locator("#delete-pack")).toBeDisabled();
  await expect(packSelect.locator("option")).toHaveCount(5);

  // 잘못된 질문 팩 파일·공유 링크 안내
  await page.locator("#import-pack-file").setInputFiles({
    name: "other.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "other", version: 1 }), "utf8"),
  });
  await expect(page.locator("#pack-message")).toContainText("이 앱에서 내보낸 질문 팩 파일이 아니에요");

  await page.goto("/#/pack?data=not-a-valid-pack");
  await expect(page.locator(".not-found-card")).toContainText("질문 팩을 열 수 없어요");
});

/* ====================================================================== */
test("비교 카드 PNG 저장과 표현 노트 담기·복사·삭제가 동작한다", async ({ page }) => {
  await mockGemini(page);
  await addApiKey(page);
  await startAiFeedbackFlow(page);

  // 비교 카드 PNG 다운로드
  const compareButton = page.locator("#save-compare-card");
  await expect(compareButton).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), compareButton.click()]);
  expect(download.suggestedFilename()).toMatch(/^english-diary-coach-compare-\d{4}-\d{2}-\d{2}\.png$/);
  const png = fs.readFileSync((await download.path())!);
  expect(Array.from(png.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(png.length).toBeGreaterThan(20_000);
  await expect(page.locator(".copy-status")).toContainText("비교 카드를 PNG 이미지로 저장했어요");

  // 대안 표현을 표현 노트에 담기
  const secondCard = page.locator(".sentence-card").nth(1);
  const noteButton = secondCard.locator(".note-add-btn");
  await expect(noteButton).toHaveCount(1);
  await noteButton.click();
  await expect(noteButton).toContainText("노트에 담았어요");
  await expect(noteButton).toBeDisabled();

  await page.locator("#open-notes-link").click();
  await expect(page).toHaveURL(/#\/notes$/);
  await expect(page.locator(".note-text")).toHaveText("I ate lunch with my friend.");
  await expect(page.locator(".note-meta")).toContainText("원문: 친구랑 점심을 먹었다.");
  await expect(page.locator("#notes-count")).toContainText("담은 표현 1개");

  await page.reload();
  await expect(page.locator(".note-text")).toHaveText("I ate lunch with my friend.");

  await page.locator("#copy-notes").click();
  await expect(page.locator("#notes-status")).toContainText("표현 노트 1개를 텍스트로 복사했어요");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("1. I ate lunch with my friend.");
  expect(copied).toContain("원문: 친구랑 점심을 먹었다.");

  await page.getByRole("button", { name: /표현 노트에서 삭제/ }).click();
  await expect(page.locator(".empty-note")).toContainText("아직 담은 표현이 없어요");
  await expect(page.locator("#copy-notes")).toBeDisabled();
  await page.reload();
  await expect(page.locator(".empty-note")).toContainText("아직 담은 표현이 없어요");
});

/* ====================================================================== */
test("8주 태그 추이·연습 문장·지난주 목표 돌아보기·리포트 공유가 동작한다", async ({ page }) => {
  await page.addInitScript(() => {
    const store: unknown[] = [];
    (window as unknown as { __shared: unknown[] }).__shared = store;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: unknown) => {
        store.push(data);
      },
    });
  });
  await mockGemini(page);
  await addApiKey(page);
  await startAiFeedbackFlow(page);

  // 8주 추이 히트맵 + 연습 문장
  await page.goto("/#/history");
  await expect(page.locator(".trend-table")).toBeVisible();
  await expect(page.locator(".trend-table thead th")).toHaveCount(9); // 태그 + 8주
  await expect(page.locator(".trend-table tbody tr")).toHaveCount(3);
  await expect(page.locator(".trend-cell[data-level='1']")).toHaveCount(3);
  const firstCountCell = page.locator(".trend-cell[data-level='1']").first();
  await expect(firstCountCell.locator("[aria-hidden='true']")).toHaveText("1");
  await expect(firstCountCell.locator(".sr-only")).toHaveText("1회");

  const practice = page.locator(".practice-details");
  await expect(practice).toHaveCount(3);
  await practice.first().locator("summary").click();
  await expect(practice.first().locator(".practice-list li")).toHaveCount(3);
  await expect(practice.first().locator(".practice-list")).toContainText("과거 시제");

  // 지난주 목표를 저장해 두고 리포트에서 자기 체크
  const prevWeekStart = await page.evaluate(() => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff - 7);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  });
  await page.evaluate((week) => {
    localStorage.setItem("english-diary-coach:v1:weeklyGoal", JSON.stringify({ [week]: "매일 3문장 쓰기" }));
  }, prevWeekStart);

  await page.goto("/#/report");
  const reflection = page.locator(".report-reflection");
  await expect(reflection).toContainText("지난주 목표 “매일 3문장 쓰기”를 지켜서 썼어요");
  const goalCheck = page.locator("#goal-check");
  await expect(goalCheck).not.toBeChecked();
  await goalCheck.check();
  await page.reload();
  await expect(page.locator("#goal-check")).toBeChecked();
  await page.locator("#goal-check").uncheck();
  await page.reload();
  await expect(page.locator("#goal-check")).not.toBeChecked();

  // Web Share 스텁으로 공유 텍스트 확인
  const shareButton = page.locator("#share-report");
  await expect(shareButton).toBeVisible();
  await shareButton.click();
  await expect(page.locator(".share-status")).toContainText("공유 창을 열었어요");
  const shared = await page.evaluate(
    () => (window as unknown as { __shared: { title: string; text: string }[] }).__shared,
  );
  expect(shared).toHaveLength(1);
  expect(shared[0]!.title).toContain("AI 영어일기 주간 리포트");
  expect(shared[0]!.text).toContain("쓴 날 1/7일");
  expect(shared[0]!.text).toContain("시제");
  expect(shared[0]!.text).toContain("참고용이며 점수·평가가 아닙니다");
  expect(shared[0]!.text).not.toContain(TEST_KEY);

  // 인쇄에서는 지난주 목표 돌아보기와 공유 버튼이 빠진다
  await page.emulateMedia({ media: "print" });
  await expect(reflection).toBeHidden();
  await expect(shareButton).toBeHidden();
  await expect(page.locator(".report-sheet")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
});

/* ====================================================================== */
test("ZIP 백업 내보내기·복원과 익명 반 요약 합치기가 동작한다", async ({ page }) => {
  await mockGemini(page);
  await addApiKey(page);
  await startAiFeedbackFlow(page);

  await page.goto("/#/settings");
  const [zipDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export-zip").click(),
  ]);
  expect(zipDownload.suggestedFilename()).toMatch(/^english-diary-coach-backup-\d{4}-\d{2}-\d{2}\.zip$/);
  const zipBytes = fs.readFileSync((await zipDownload.path())!);
  expect(zipBytes[0]).toBe(0x50);
  expect(zipBytes[1]).toBe(0x4b);
  expect(zipBytes.length).toBeGreaterThan(500);
  await expect(page.locator("#data-message")).toContainText("ZIP 백업으로 내보냈어요");

  // 익명 요약 내보내기: 제목·본문·키가 없다
  const [summaryDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export-class-summary").click(),
  ]);
  expect(summaryDownload.suggestedFilename()).toMatch(/^english-diary-coach-summary-.*\.json$/);
  const summaryText = fs.readFileSync((await summaryDownload.path())!, "utf8");
  const summary = JSON.parse(summaryText);
  expect(summary).toMatchObject({
    format: "english-diary-coach-class-summary",
    version: 1,
    entriesCount: 1,
    daysWritten: 1,
    sentenceCount: 3,
    rewrites: 0,
  });
  expect(summary.tagCounts).toEqual(
    expect.arrayContaining([{ tag: "tense", count: 1 }, { tag: "punctuation", count: 1 }]),
  );
  expect(summaryText).not.toContain("시험 끝난 날");
  expect(summaryText).not.toContain("친구랑");
  expect(summaryText).not.toContain(TEST_KEY);

  // 전체 삭제 후 ZIP으로 복원
  await page.locator("#delete-all-data").click();
  await page.getByRole("dialog").getByRole("button", { name: "모두 삭제" }).click();
  await expect(page.locator("#data-message")).toContainText("모든 데이터를 삭제했어요");
  await expect(page.locator("#data-count")).toHaveText("저장된 일기 0개 / 1,000개");

  await page.locator("#import-file").setInputFiles({
    name: "backup.zip",
    mimeType: "application/zip",
    buffer: zipBytes,
  });
  await expect(page.locator("#data-message")).toContainText("일기 1개를 가져왔어요.");
  await expect(page.locator("#data-count")).toHaveText("저장된 일기 1개 / 1,000개");
  await page.goto("/#/home");
  await expect(page.locator(".recent-list")).toContainText("시험 끝난 날");

  // 망가진 ZIP 안내
  await page.goto("/#/settings");
  await page.locator("#import-file").setInputFiles({
    name: "broken.zip",
    mimeType: "application/zip",
    buffer: Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]),
  });
  await expect(page.locator("#data-message")).toContainText("ZIP 파일 형식이 아니에요");

  // 반 요약 합치기: 내보낸 요약 + 두 번째 학생 요약 + 잘못된 파일
  const secondSummary = {
    ...summary,
    generatedAt: new Date().toISOString(),
    entriesCount: 2,
    daysWritten: 2,
    sentenceCount: 4,
    rewrites: 1,
    tagCounts: [
      { tag: "tense", count: 3 },
      { tag: "article", count: 2 },
    ],
  };
  await page.locator("#open-class-summary").click();
  await expect(page).toHaveURL(/#\/class-summary$/);
  await expect(page.locator("h1[data-view-heading]")).toHaveText("반 요약 합치기");
  await page.locator("#class-summary-files").setInputFiles([
    {
      name: "student-a.json",
      mimeType: "application/json",
      buffer: Buffer.from(summaryText, "utf8"),
    },
    {
      name: "student-b.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(secondSummary), "utf8"),
    },
    {
      name: "broken.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ hello: "world" }), "utf8"),
    },
  ]);
  await expect(page.locator("#class-summary-message")).toContainText(
    "요약 2개를 합쳤어요. 잘못된 파일 1개는 건너뛰었어요.",
  );
  await expect(page.locator("#class-summary-line")).toContainText(
    "요약 2개 · 일기 3개 · 문장 7개 · 다시 쓰기 1편 · 작성한 날 합계 3일",
  );
  const barRows = page.locator(".class-summary-tags .bar-row");
  await expect(barRows).toHaveCount(4); // tense, article, punctuation, korean_mixed
  await expect(barRows.first()).toContainText("시제");
  await expect(barRows.first()).toContainText("4회");
});

/* ====================================================================== */
test("오프라인에서도 질문 팩·수준 모드·표현 노트·반 요약 화면이 로컬로 동작한다", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
        setTimeout(resolve, 3000);
      });
    }
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("h1[data-view-heading]")).toBeVisible();

  // 질문 팩 전환과 수준 모드
  await page.goto("/#/settings");
  await page.locator("#setting-question-pack").selectOption("vacation");
  await expect(page.locator("#pack-message")).toContainText("방학");
  await page.locator("#setting-level").selectOption("easy");
  await expect(page.locator("#level-hint")).toContainText("2문장");
  await page.goto("/#/home");
  await expect(page.locator("#study-guide")).toContainText("질문 팩 ‘방학’");
  await expect(page.locator("#study-guide")).toContainText("쓰기 수준 입문 · 2문장");

  // 오프라인 질문 카드·표현 노트·반 요약 화면
  await page.goto("/#/question-cards");
  await expect(page.locator(".question-card")).toHaveCount(30);
  await expect(page.locator(".question-card").first()).toContainText("방학");

  await page.goto("/#/notes");
  await expect(page.locator(".empty-note")).toContainText("아직 담은 표현이 없어요");
  await page.goto("/#/class-summary");
  await expect(page.locator("#class-summary-files")).toBeVisible();

  await context.setOffline(false);
});

/* ====================================================================== */
test("320px 좁은 화면에서 주요 화면(기본·아주 큰 글자)에 가로 넘침이 없다", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await mockGemini(page);
  await addApiKey(page);
  await startAiFeedbackFlow(page);

  const routes: [string, string][] = [
    ["home", "/#/home"],
    ["feedback", page.url()],
    ["history", "/#/history"],
    ["report", "/#/report"],
    ["settings", "/#/settings"],
    ["question-cards", "/#/question-cards"],
    ["notes", "/#/notes"],
    ["class-summary", "/#/class-summary"],
  ];
  for (const [label, url] of routes) {
    await page.goto(url);
    await page.locator("h1[data-view-heading]").waitFor();
    await expectNoHorizontalOverflow(page, `${label} (기본 글자)`);
  }

  // 작성 화면(질문·본문·자가 점검)
  await page.goto("/#/write");
  await page.locator("#entry-body").waitFor();
  await expectNoHorizontalOverflow(page, "writer (기본 글자)");
  await page.locator("#entry-body").fill(`${BODY}\ntoday I go home`);
  await expectNoHorizontalOverflow(page, "writer 로컬 규칙 (기본 글자)");

  // 히스토리 상세 열기
  await page.goto("/#/history");
  await page.locator(".cal-day.has-entry").first().click();
  await expect(page.locator(".detail-card")).toBeVisible();
  await expectNoHorizontalOverflow(page, "history 상세 (기본 글자)");

  // 아주 큰 글자로 바꿔 다시 확인
  await page.goto("/#/settings");
  await page.locator("#setting-font-size").selectOption("xl");
  await expect(page.locator("html")).toHaveAttribute("data-font-size", "xl");
  for (const [label, url] of routes) {
    await page.goto(url);
    await page.locator("h1[data-view-heading]").waitFor();
    await expectNoHorizontalOverflow(page, `${label} (아주 큰 글자)`);
  }
  await page.goto("/#/write");
  await page.locator("#entry-body").waitFor();
  await expectNoHorizontalOverflow(page, "writer (아주 큰 글자)");
});
