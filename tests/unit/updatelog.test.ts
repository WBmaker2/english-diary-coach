import { describe, expect, it } from "vitest";
import { parseUpdateLog } from "../../src/ui/updatelog";

describe("parseUpdateLog", () => {
  const sample = `# 업데이트 내역

## 2026-12-25

- 기능을 만들었습니다.
  - 세부 내용 \`code\`와 **굵게**를 정리했습니다.
- 버그를 고쳤습니다.

## 2026-12-20

- 첫 버전을 만들었습니다.
`;

  it("날짜별 섹션을 오래된 순서로 정렬한다", () => {
    const sections = parseUpdateLog(sample);
    expect(sections.map((s) => s.date)).toEqual(["2026-12-20", "2026-12-25"]);
    expect(sections[0]?.items).toEqual([{ text: "첫 버전을 만들었습니다.", depth: 0 }]);
  });

  it("들여쓴 하위 항목과 마크다운 기호를 정리한다", () => {
    const sections = parseUpdateLog(sample);
    const latest = sections[1]!;
    expect(latest.items).toEqual([
      { text: "기능을 만들었습니다.", depth: 0 },
      { text: "세부 내용 code와 굵게를 정리했습니다.", depth: 1 },
      { text: "버그를 고쳤습니다.", depth: 0 },
    ]);
  });

  it("제목·빈 줄을 무시하고 항목만 읽는다", () => {
    const sections = parseUpdateLog("# 제목\n\n## 2026-12-25\n\n- 항목\n\n설명이 이어집니다.\n");
    expect(sections).toHaveLength(1);
    expect(sections[0]?.items).toEqual([{ text: "항목 설명이 이어집니다.", depth: 0 }]);
  });

  it("섹션이 없으면 빈 배열을 돌려준다", () => {
    expect(parseUpdateLog("# 제목만 있음\n- 무시")).toEqual([]);
  });
});
