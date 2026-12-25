import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MODEL,
  buildRequestBody,
  describeFeedbackError,
  requestFeedback,
  testApiKey,
} from "../../src/ai/gemini";
import { SYSTEM_PROMPT } from "../../src/ai/prompt";
import { FeedbackError } from "../../src/domain/feedback";

const TEXT = "Today I go to school. 친구랑 점심을 먹었다.";
const ORIGINALS = ["Today I go to school.", "친구랑 점심을 먹었다."];

const FEEDBACK_OBJECT = {
  sentences: [
    {
      original: ORIGINALS[0],
      corrected: "Today I went to school.",
      changed: true,
      reason: "과거 시제로 써요.",
      alternatives: ["I went to school today."],
      tags: ["tense"],
    },
    {
      original: ORIGINALS[1],
      corrected: "I had lunch with my friend.",
      changed: true,
      reason: "한국어를 영어로 표현했어요.",
      alternatives: [],
      tags: ["korean_mixed", "tense"],
    },
  ],
  encouragement: "끝까지 잘 썼어요!",
  topTags: ["tense", "korean_mixed"],
};

function geminiResponse(text: string, status = 200): Response {
  return new Response(
    JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}

function baseInput(overrides: Partial<Parameters<typeof requestFeedback>[0]> = {}) {
  const controller = new AbortController();
  return {
    text: TEXT,
    date: "2026-12-25",
    question: "오늘 가장 기억에 남는 일은?",
    apiKey: "test-key-1234567890",
    model: DEFAULT_MODEL,
    signal: controller.signal,
    controller,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("buildRequestBody", () => {
  it("고정 시스템 프롬프트와 현재 일기·날짜·질문만 넣는다", () => {
    const body = buildRequestBody({ date: "2026-12-25", question: "Q?", text: "Hello." });
    expect(body.systemInstruction.parts).toEqual([{ text: SYSTEM_PROMPT }]);
    expect(body.contents).toEqual([
      { role: "user", parts: [{ text: "Date: 2026-12-25\nQuestion: Q?\nDiary:\nHello." }] },
    ]);
    expect(body.generationConfig).toEqual({
      responseMimeType: "application/json",
      temperature: 0.2,
      maxOutputTokens: 2048,
    });
  });

  it("재요청 지시는 시스템 지시에 덧붙인다", () => {
    const body = buildRequestBody({ date: "d", question: "q", text: "t", retryNote: "fix it" });
    expect(body.systemInstruction.parts).toEqual([{ text: SYSTEM_PROMPT }, { text: "fix it" }]);
  });

  it("수준 모드에 따라 추가 시스템 지시를 넣고, 보통 모드는 넣지 않는다", () => {
    const easy = buildRequestBody({ date: "d", question: "q", text: "t", level: "easy" });
    expect(easy.systemInstruction.parts).toHaveLength(2);
    expect(easy.systemInstruction.parts[1]?.text).toContain("Level mode: beginner");

    const challenge = buildRequestBody({ date: "d", question: "q", text: "t", level: "challenge" });
    expect(challenge.systemInstruction.parts).toHaveLength(2);
    expect(challenge.systemInstruction.parts[1]?.text).toContain("Level mode: challenge");

    const normal = buildRequestBody({ date: "d", question: "q", text: "t", level: "normal" });
    expect(normal.systemInstruction.parts).toHaveLength(1);

    const easyRetry = buildRequestBody({
      date: "d",
      question: "q",
      text: "t",
      level: "easy",
      retryNote: "fix it",
    });
    expect(easyRetry.systemInstruction.parts.map((p) => p.text.slice(0, 12))).toEqual([
      SYSTEM_PROMPT.slice(0, 12),
      "Level mode: ",
      "fix it",
    ]);
  });
});

describe("requestFeedback", () => {
  it("정상 응답을 파싱하고 키를 헤더로만 보낸다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(geminiResponse(JSON.stringify(FEEDBACK_OBJECT)));
    vi.stubGlobal("fetch", fetchMock);
    const input = baseInput();

    const feedback = await requestFeedback(input);

    expect(feedback.sentences).toHaveLength(2);
    expect(feedback.sentences[1]?.corrected).toBe("I had lunch with my friend.");
    expect(feedback.topTags).toEqual(["tense", "korean_mixed"]);
    expect(feedback.model).toBe(DEFAULT_MODEL);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODEL}:generateContent`,
    );
    expect(url).not.toContain(input.apiKey);
    const headers = init.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe(input.apiKey);
    expect(headers["Content-Type"]).toBe("application/json");
    expect(init.method).toBe("POST");
    const sent = JSON.parse(String(init.body)) as ReturnType<typeof buildRequestBody>;
    expect(sent.systemInstruction.parts[0]?.text).toBe(SYSTEM_PROMPT);
    expect(sent.contents[0]?.parts[0]?.text).toContain(TEXT);
    expect(JSON.stringify(sent)).not.toContain(input.apiKey);
  });

  it("API 키가 없거나 본문이 비었거나 30문장을 넘으면 요청하지 않고 실패한다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestFeedback(baseInput({ apiKey: "  " }))).rejects.toMatchObject({ code: "missing-key" });
    await expect(requestFeedback(baseInput({ text: "   " }))).rejects.toMatchObject({ code: "empty" });
    const many = Array.from({ length: 31 }, (_, i) => `Sentence ${i + 1}.`).join(" ");
    await expect(requestFeedback(baseInput({ text: many }))).rejects.toMatchObject({ code: "too-many-sentences" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [400, "auth"],
    [401, "auth"],
    [403, "auth"],
    [429, "rate-limit"],
    [500, "server"],
    [503, "server"],
  ] as const)("HTTP %i를 %s 오류로 매핑하고 재요청하지 않는다", async (status, code) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestFeedback(baseInput())).rejects.toMatchObject({ code });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("네트워크 오류를 network로 매핑한다", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestFeedback(baseInput())).rejects.toMatchObject({ code: "network" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("20초 타임아웃이면 자동 취소하고 timeout으로 실패한다", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const promise = requestFeedback(baseInput());
    const assertion = expect(promise).rejects.toMatchObject({ code: "timeout" });
    await vi.advanceTimersByTimeAsync(20_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("사용자가 취소하면 aborted로 실패한다", async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const input = baseInput();
    const promise = requestFeedback(input);
    const assertion = expect(promise).rejects.toMatchObject({ code: "aborted" });
    input.controller.abort();
    await assertion;
  });

  it("모델이 JSON을 코드 펜스로 감싼 경우는 벗겨서 파싱한다", async () => {
    const fenced = "```json\n" + JSON.stringify(FEEDBACK_OBJECT) + "\n```";
    const fetchMock = vi.fn().mockResolvedValue(geminiResponse(fenced));
    vi.stubGlobal("fetch", fetchMock);
    const feedback = await requestFeedback(baseInput());
    expect(feedback.sentences).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("수준 모드 easy·challenge를 요청 시스템 지시에 실어 보낸다", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(geminiResponse(JSON.stringify(FEEDBACK_OBJECT))),
    );
    vi.stubGlobal("fetch", fetchMock);
    await requestFeedback(baseInput({ level: "challenge" }));
    const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)) as ReturnType<
      typeof buildRequestBody
    >;
    expect(body.systemInstruction.parts).toHaveLength(2);
    expect(body.systemInstruction.parts[1]?.text).toContain("Level mode: challenge");
  });

  it("JSON 파싱에 실패하면 1회 재요청하고 성공하면 결과를 돌려준다", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse("이건 JSON이 아니에요"))
      .mockResolvedValueOnce(geminiResponse(JSON.stringify(FEEDBACK_OBJECT)));
    vi.stubGlobal("fetch", fetchMock);

    const feedback = await requestFeedback(baseInput());
    expect(feedback.sentences).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body)) as ReturnType<
      typeof buildRequestBody
    >;
    expect(secondBody.systemInstruction.parts).toHaveLength(2);
    expect(secondBody.systemInstruction.parts[1]?.text).toContain("not valid JSON");
    // 첫 요청은 재요청 지시 없이 고정 프롬프트만
    const firstBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)) as ReturnType<
      typeof buildRequestBody
    >;
    expect(firstBody.systemInstruction.parts).toHaveLength(1);
  });

  it("JSON 파싱 실패가 두 번이면 invalid-json으로 실패한다", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse("not json"))
      .mockResolvedValueOnce(geminiResponse("still not json"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestFeedback(baseInput())).rejects.toMatchObject({ code: "invalid-json" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("문장 수가 다르면 문장 수를 명시해 1회 재요청한다", async () => {
    const wrongCount = {
      ...FEEDBACK_OBJECT,
      sentences: [FEEDBACK_OBJECT.sentences[0]],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse(JSON.stringify(wrongCount)))
      .mockResolvedValueOnce(geminiResponse(JSON.stringify(FEEDBACK_OBJECT)));
    vi.stubGlobal("fetch", fetchMock);

    const feedback = await requestFeedback(baseInput());
    expect(feedback.sentences).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body)) as ReturnType<
      typeof buildRequestBody
    >;
    expect(secondBody.systemInstruction.parts[1]?.text).toContain("exactly 2 sentence(s)");
  });

  it("두 번째 응답도 문장 수가 다르면 sentence-count-mismatch로 실패한다", async () => {
    const wrongCount = { ...FEEDBACK_OBJECT, sentences: [FEEDBACK_OBJECT.sentences[0]] };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse(JSON.stringify(wrongCount)))
      .mockResolvedValueOnce(geminiResponse(JSON.stringify(wrongCount)));
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestFeedback(baseInput())).rejects.toMatchObject({ code: "sentence-count-mismatch" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("응답 텍스트가 30KB를 넘으면 실패한다", async () => {
    const hugeText = "x".repeat(30_001);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse(hugeText))
      .mockResolvedValueOnce(geminiResponse(hugeText));
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestFeedback(baseInput())).rejects.toMatchObject({ code: "invalid-response" });
  });

  it("candidates가 비어 있으면 invalid-response로 실패한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ candidates: [] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestFeedback(baseInput())).rejects.toMatchObject({ code: "invalid-response" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("testApiKey", () => {
  it("모델 정보를 짧게 조회하고 키를 헤더로 보낸다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await testApiKey({ apiKey: "my-key-1234567890", model: "gemini-test" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test");
    expect(url).not.toContain("my-key");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("my-key-1234567890");
    expect(init.method).toBe("GET");
  });

  it("잘못된 키는 auth 오류로 알린다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 403 })));
    await expect(testApiKey({ apiKey: "bad-key", model: "gemini-test" })).rejects.toMatchObject({
      code: "auth",
    });
  });
});

describe("describeFeedbackError", () => {
  it("코드별로 원인과 해결 방법이 담긴 한국어 안내를 돌려준다", () => {
    expect(describeFeedbackError(new FeedbackError("auth")).message).toContain("설정에서 키와 모델을 확인");
    expect(describeFeedbackError(new FeedbackError("auth")).needsSettings).toBe(true);
    expect(describeFeedbackError(new FeedbackError("rate-limit")).message).toContain("잠시 후 다시 시도");
    expect(describeFeedbackError(new FeedbackError("rate-limit")).retryable).toBe(true);
    expect(describeFeedbackError(new FeedbackError("timeout")).message).toContain("자가 점검으로 계속");
    expect(describeFeedbackError(new FeedbackError("invalid-json")).message).toContain("첨삭을 정리하지 못했어요");
    expect(describeFeedbackError(new FeedbackError("missing-key")).needsSettings).toBe(true);
    expect(describeFeedbackError(new Error("boom")).code).toBe("unknown");
    expect(describeFeedbackError(new Error("boom")).message).not.toContain("boom");
  });
});
