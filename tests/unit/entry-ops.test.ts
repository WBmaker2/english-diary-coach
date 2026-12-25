import { describe, expect, it } from "vitest";
import {
  applyEntryEdit,
  applyFeedback,
  applyRewrite,
  clearRewrite,
  createEntry,
} from "../../src/domain/entry-ops";
import type { Feedback } from "../../src/domain/types";

const FEEDBACK: Feedback = {
  sentences: [
    {
      original: "I go to school.",
      corrected: "I went to school.",
      changed: true,
      reason: "과거 시제",
      alternatives: [],
      tags: ["tense"],
    },
  ],
  encouragement: "잘 썼어요!",
  topTags: ["tense"],
  model: "m",
  promptVersion: 1,
  createdAt: 1,
};

function newEntry() {
  return createEntry({
    id: "fixed-id",
    date: "2026-12-25",
    title: "  제목  ",
    body: "  I go to school.  ",
    question: " 질문 ",
    selfCheck: ["tense", "bogus"],
    now: 1000,
  });
}

describe("일기 항목 상태 전이", () => {
  it("새 일기는 saved 상태로 시작하고 입력을 정리한다", () => {
    const entry = newEntry();
    expect(entry).toMatchObject({
      id: "fixed-id",
      title: "제목",
      body: "I go to school.",
      question: "질문",
      selfCheck: ["tense"],
      status: "saved",
      feedback: null,
      feedbackStale: false,
      finalText: null,
      rewriteSource: null,
      rewriteCompletedAt: null,
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it("본문을 고치면 feedbackStale=true, 되돌리면 false", () => {
    const withFeedback = applyFeedback(newEntry(), FEEDBACK, 2000);
    expect(withFeedback.feedbackStale).toBe(false);
    expect(withFeedback.status).toBe("saved");
    expect(withFeedback.updatedAt).toBe(2000);

    const edited = applyEntryEdit(
      withFeedback,
      { date: "2026-12-25", title: "제목", body: "I go to school. I am happy.", question: "질문", selfCheck: ["tense"] },
      3000,
    );
    expect(edited.feedbackStale).toBe(true);
    expect(edited.feedback).not.toBeNull();
    expect(edited.updatedAt).toBe(3000);

    const reverted = applyEntryEdit(
      edited,
      { date: "2026-12-25", title: "제목", body: "I go to school.", question: "질문", selfCheck: ["tense"] },
      4000,
    );
    expect(reverted.feedbackStale).toBe(false);
    expect(reverted.status).toBe("saved");
  });

  it("다시 쓰기를 저장하면 rewritten, rewriteSource를 구분한다", () => {
    const rewritten = applyRewrite(newEntry(), "  I went to school.  ", "corrected-copied", 5000);
    expect(rewritten.status).toBe("rewritten");
    expect(rewritten.finalText).toBe("I went to school.");
    expect(rewritten.rewriteSource).toBe("corrected-copied");
    expect(rewritten.rewriteCompletedAt).toBe(5000);
    expect(rewritten.updatedAt).toBe(5000);

    const student = applyRewrite(rewritten, "I went to school by bus.", "student", 6000);
    expect(student.rewriteSource).toBe("student");
    expect(student.finalText).toBe("I went to school by bus.");

    // 다시 쓴 뒤 본문을 고쳐도 rewritten 상태와 finalText는 유지되고 stale만 바뀐다
    const afterEdit = applyEntryEdit(
      applyFeedback(rewritten, FEEDBACK, 5500),
      { date: "2026-12-25", title: "제목", body: "I go to school. New line.", question: "질문", selfCheck: [] },
      7000,
    );
    expect(afterEdit.status).toBe("rewritten");
    expect(afterEdit.finalText).toBe("I went to school.");
    expect(afterEdit.feedbackStale).toBe(true);

    const cleared = clearRewrite(afterEdit, 8000);
    expect(cleared.finalText).toBeNull();
    expect(cleared.rewriteSource).toBeNull();
    expect(cleared.rewriteCompletedAt).toBeNull();
    expect(cleared.status).toBe("saved");
    expect(cleared.feedbackStale).toBe(true);
  });

  it("다시 첨삭을 받으면 stale이 풀리고 다시 쓴 문장이 있으면 rewritten을 유지한다", () => {
    const rewritten = applyRewrite(newEntry(), "I went to school.", "student", 2000);
    const result = applyFeedback(rewritten, FEEDBACK, 3000);
    expect(result.feedbackStale).toBe(false);
    expect(result.status).toBe("rewritten");
    expect(result.finalText).toBe("I went to school.");
  });

  it("safety 응답은 첨삭을 저장하지 않고 기존 첨삭을 비운다", () => {
    const withFeedback = applyFeedback(newEntry(), FEEDBACK, 2000);
    const safety = applyFeedback(withFeedback, { ...FEEDBACK, safety: "concern", sentences: [] }, 3000);
    expect(safety.feedback).toBeNull();
    expect(safety.feedbackStale).toBe(false);
    expect(safety.status).toBe("saved");
  });
});
