import { describe, expect, it } from "vitest";
import { createEntry } from "../../src/domain/entry-ops";
import type { Entry, Settings } from "../../src/domain/types";
import {
  buildExportPayload,
  buildZipBackup,
  extractImportJsonFromZip,
  validateExportPayload,
  ZIP_JSON_NAME,
  ZIP_README_NAME,
  ZIP_TEXT_NAME,
} from "../../src/storage/transfer";
import { crc32, createZip, isZipBytes, readZip } from "../../src/storage/zip";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const SETTINGS: Settings = {
  showQuestion: true,
  fontSize: "xl",
  theme: "light",
  reducedMotion: false,
  model: "gemini-3.8-flash",
  storeKeyOnDevice: false,
  level: "normal",
  questionPack: "default",
};

function makeEntry(): Entry {
  return createEntry({
    id: "entry-zip-1",
    date: "2026-12-25",
    title: "ZIP 백업 일기",
    body: "Today I went to school. It was fun.",
    question: "오늘의 질문",
    selfCheck: ["cap-start"],
    now: 1700000000000,
  });
}

describe("ZIP 생성·읽기", () => {
  it("CRC32 표준 검증값을 계산한다", () => {
    expect(crc32(encoder.encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it("여러 파일을 압축 없이 ZIP으로 만들고 다시 읽는다", () => {
    const bytes = createZip(
      [
        { name: "hello.txt", data: "안녕하세요 ZIP" },
        { name: "folder/data.json", data: '{"ok":true}' },
        { name: "binary.bin", data: new Uint8Array([0, 1, 2, 255]) },
      ],
      new Date(2026, 11, 25, 10, 30, 0),
    );
    expect(isZipBytes(bytes)).toBe(true);
    // 로컬 헤더 시그니처 PK\x03\x04
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);

    const entries = readZip(bytes);
    expect(entries.map((e) => e.name)).toEqual(["hello.txt", "folder/data.json", "binary.bin"]);
    expect(decoder.decode(entries[0]!.data)).toBe("안녕하세요 ZIP");
    expect(decoder.decode(entries[1]!.data)).toBe('{"ok":true}');
    expect(Array.from(entries[2]!.data)).toEqual([0, 1, 2, 255]);
  });

  it("압축된 항목·암호화된 ZIP·망가진 데이터를 거부한다", () => {
    const bytes = createZip([{ name: "a.txt", data: "hello" }]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    const compressed = bytes.slice();
    const cv = new DataView(compressed.buffer);
    cv.setUint16(8, 8, true); // 로컬 헤더 method
    const eocd = bytes.length - 22;
    const centralOffset = view.getUint32(eocd + 16, true);
    cv.setUint16(centralOffset + 10, 8, true); // 중앙 헤더 method
    expect(() => readZip(compressed)).toThrow(/압축된 ZIP/);

    const encrypted = bytes.slice();
    new DataView(encrypted.buffer).setUint16(centralOffset + 8, 0x0801, true);
    expect(() => readZip(encrypted)).toThrow(/암호화/);

    expect(() => readZip(new Uint8Array([1, 2, 3]))).toThrow(/너무 작/);
    expect(() => readZip(new Uint8Array(30))).toThrow(/ZIP 파일 형식/);
  });

  it("내보내기 페이로드와 ZIP 백업에는 키·초안이 없고 복원할 수 있다", () => {
    const entries = [makeEntry()];
    const settingsWithLeak = { ...SETTINGS, apiKey: "AIzaSECRET123456" } as Settings;
    const bytes = buildZipBackup(entries, settingsWithLeak, new Date("2026-12-25T12:00:00.000Z"));
    const files = readZip(bytes);
    expect(files.map((file) => file.name)).toEqual([ZIP_JSON_NAME, ZIP_TEXT_NAME, ZIP_README_NAME]);
    const textAll = files.map((file) => decoder.decode(file.data)).join("\n");
    expect(textAll).not.toContain("AIzaSECRET123456");
    expect(textAll).not.toContain("apiKey");

    const jsonText = extractImportJsonFromZip(bytes);
    expect(jsonText).not.toContain("AIzaSECRET123456");
    const parsed = JSON.parse(jsonText);
    expect(parsed).toEqual(
      JSON.parse(JSON.stringify(buildExportPayload(entries, SETTINGS, new Date("2026-12-25T12:00:00.000Z")))),
    );
    const validation = validateExportPayload(parsed);
    expect(validation.ok).toBe(true);
    if (validation.ok) {
      expect(validation.entries).toHaveLength(1);
      expect(validation.entries[0]?.title).toBe("ZIP 백업 일기");
      expect(validation.settings).toEqual(SETTINGS);
    }
  });

  it("JSON 파일 이름이 다르면 ZIP 안의 다른 .json을 찾고, 없으면 안내한다", () => {
    const fallback = createZip([{ name: "diary-backup.json", data: '{"format":"english-diary-coach"}' }]);
    expect(extractImportJsonFromZip(fallback)).toBe('{"format":"english-diary-coach"}');
    const noJson = createZip([{ name: "readme.txt", data: "no json" }]);
    expect(() => extractImportJsonFromZip(noJson)).toThrow(/JSON 파일이 없어요/);
  });
});
