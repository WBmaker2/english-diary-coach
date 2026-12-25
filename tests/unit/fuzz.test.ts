import { describe, expect, it } from "vitest";
import { diffWords } from "../../src/domain/diff";
import { splitSentences } from "../../src/domain/sentences";
import { localChecks } from "../../src/domain/self-check";
import { validateExportPayload } from "../../src/storage/transfer";

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const PIECES = [
  "Today",
  "I",
  "go",
  "school",
  "Mr.",
  "Dr.",
  "e.g.",
  "3.14",
  "안녕",
  "친구랑",
  "점심을",
  "먹었다",
  ".",
  "!",
  "?",
  "...",
  ", ",
  " ",
  "  ",
  "\n",
  "\r\n",
  '"Hi."',
  "like",
  "i",
  "😊",
  "<b>",
  "!",
  "\t",
];

function randomText(rng: () => number, maxPieces = 30): string {
  const count = Math.floor(rng() * maxPieces);
  let out = "";
  for (let i = 0; i < count; i++) {
    out += PIECES[Math.floor(rng() * PIECES.length)] ?? "";
  }
  return out;
}

describe("퍼징: 문장 분리·diff·로컬 규칙", () => {
  it("무작위 문자열에서 문장 분리 불변성이 유지된다", () => {
    const rng = createRng(20261225);
    for (let round = 0; round < 300; round++) {
      const text = randomText(rng, 40);
      const sentences = splitSentences(text);
      for (const sentence of sentences) {
        expect(sentence.length).toBeGreaterThan(0);
        expect(sentence).toBe(sentence.trim());
      }
      // 공백을 제외한 모든 글자는 순서 그대로 보존된다.
      const strip = (value: string) => value.replace(/\s+/g, "");
      expect(strip(sentences.join(""))).toBe(strip(text));
    }
  });

  it("무작위 문자열에서 diff 재구성이 항상 원문·수정문과 같다", () => {
    const rng = createRng(777);
    for (let round = 0; round < 200; round++) {
      const before = randomText(rng, 12);
      const after = randomText(rng, 12);
      const parts = diffWords(before, after);
      expect(parts.filter((p) => p.op !== "ins").map((p) => p.text).join("")).toBe(before);
      expect(parts.filter((p) => p.op !== "del").map((p) => p.text).join("")).toBe(after);
      for (let i = 1; i < parts.length; i++) {
        expect(parts[i]!.op).not.toBe(parts[i - 1]!.op);
      }
      expect(() => localChecks(before)).not.toThrow();
    }
  });
});

describe("퍼징: 가져오기 검증은 어떤 입력에도 예외를 던지지 않는다", () => {
  function randomValue(rng: () => number, depth = 0): unknown {
    const pick = rng();
    if (depth > 3 || pick < 0.2) {
      const primitives = [null, true, false, 0, -1, 3.14, "", "text", "2026-12-25", "x".repeat(40)];
      return primitives[Math.floor(rng() * primitives.length)];
    }
    if (pick < 0.5) return Array.from({ length: Math.floor(rng() * 4) }, () => randomValue(rng, depth + 1));
    const obj: Record<string, unknown> = {};
    const keys = ["format", "version", "entries", "settings", "id", "date", "body", "title", "feedback", "sentences"];
    const count = Math.floor(rng() * 5);
    for (let i = 0; i < count; i++) {
      obj[keys[Math.floor(rng() * keys.length)]!] = randomValue(rng, depth + 1);
    }
    return obj;
  }

  it("무작위 JSON 값에서도 결과 객체를 돌려준다", () => {
    const rng = createRng(42);
    for (let round = 0; round < 400; round++) {
      const value = randomValue(rng);
      const result = validateExportPayload(value);
      expect(typeof result.ok).toBe("boolean");
      if (!result.ok) expect(typeof result.error).toBe("string");
    }
  });

  it("형식은 맞지만 항목이 망가진 파일은 잘못된 항목으로 센다", () => {
    const rng = createRng(99);
    for (let round = 0; round < 100; round++) {
      const payload = {
        format: "english-diary-coach",
        version: 1,
        entries: Array.from({ length: 1 + Math.floor(rng() * 5) }, () => randomValue(rng, 1)),
      };
      const result = validateExportPayload(payload);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.entries.length + result.invalidCount).toBe(payload.entries.length);
      }
    }
  });
});
