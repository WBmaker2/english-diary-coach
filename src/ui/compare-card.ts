import { tagMeta } from "../data/tags";
import { formatKoDateFull } from "../domain/dates";
import { computeTopTags, isSafetyConcern } from "../domain/feedback";
import { splitSentences } from "../domain/sentences";
import type { Entry, ErrorTag } from "../domain/types";

export type ComparePair = { before: string; after: string };

/**
 * 비교 카드에 넣을 "첨삭 전 → 내가 다시 쓴 문장" 쌍 (최대 2쌍).
 * 다시 쓴 문장이 없으면 첨삭의 고친 문장을 쓴다.
 */
export function buildComparePairs(entry: Entry): ComparePair[] {
  const feedback = entry.feedback;
  if (!feedback || entry.feedbackStale || isSafetyConcern(feedback)) return [];

  const finalText = entry.finalText?.trim() ?? "";
  const finalSentences = finalText ? splitSentences(finalText) : null;
  const aligned = finalSentences !== null && finalSentences.length === feedback.sentences.length;
  const pairs: ComparePair[] = [];

  for (let index = 0; index < feedback.sentences.length; index++) {
    if (pairs.length >= 2) break;
    const sentence = feedback.sentences[index]!;
    if (!sentence.changed) continue;
    let after: string;
    if (finalText && aligned && finalSentences) after = finalSentences[index] ?? finalText;
    else if (finalText) after = finalText;
    else after = sentence.corrected;
    after = after.trim();
    if (!after || after === sentence.original) continue;
    pairs.push({ before: sentence.original, after });
    if (finalText && !aligned) break;
  }
  return pairs.slice(0, 2);
}

export function buildCompareCardData(entry: Entry): {
  pairs: ComparePair[];
  tags: ErrorTag[];
  encouragement: string;
  date: string;
  title: string;
} | null {
  const feedback = entry.feedback;
  if (!feedback || entry.feedbackStale || isSafetyConcern(feedback)) return null;
  const pairs = buildComparePairs(entry);
  if (pairs.length === 0) return null;
  const tags = (feedback.topTags.length > 0 ? feedback.topTags : computeTopTags(feedback.sentences)).slice(0, 4);
  return {
    pairs,
    tags,
    encouragement: feedback.encouragement,
    date: entry.date,
    title: entry.title.trim(),
  };
}

const CARD_W = 1080;
const CARD_H = 1350;

const COLOR = {
  paper: "#ede4cf",
  surface: "#f7f1e2",
  white: "#fbf6e9",
  ink: "#1f2430",
  soft: "#4d4a43",
  line: "#c6b99f",
  red: "#b52b22",
  teal: "#1a5a70",
  yellow: "#f0c24a",
  yellowSoft: "#f8e6ae",
};

const FONT_DISPLAY = '"Iowan Old Style", "Palatino Linotype", Palatino, "AppleMyungjo", Batang, Georgia, serif';
const FONT_BODY = '"Avenir Next", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", Helvetica, Arial, sans-serif';
const FONT_MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Courier New", monospace';

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
  lineWidth = 2,
): void {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/** 한국어는 글자 단위, 영어는 단어 단위로 줄바꿈 토큰을 만든다. */
function wrapTokens(text: string): string[] {
  return text.match(/\s+|[A-Za-z0-9'’]+(?:[.,!?;:%)]+)?|[^\sA-Za-z0-9]/g) ?? [];
}

export function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const tokens = wrapTokens(text.trim());
  const lines: string[] = [];
  let line = "";

  const pushLine = () => {
    const trimmed = line.trimEnd();
    if (trimmed) lines.push(trimmed);
    line = "";
  };

  for (const token of tokens) {
    const isSpace = token.trim().length === 0;
    if (!line && isSpace) continue;
    const candidate = line + token;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      pushLine();
      if (isSpace) continue;
      line = token;
      // 한 단어가 너무 길면 글자 단위로 쪼갠다.
      if (ctx.measureText(line).width > maxWidth) {
        let piece = "";
        for (const ch of line) {
          if (piece && ctx.measureText(piece + ch).width > maxWidth) {
            lines.push(piece);
            piece = ch;
          } else {
            piece += ch;
          }
        }
        line = piece;
      }
    } else {
      line = candidate;
    }
  }
  pushLine();

  if (lines.length === 0) return [""];
  if (lines.length <= maxLines) return lines;

  const kept = lines.slice(0, maxLines);
  let last = `${kept[maxLines - 1]}…`;
  while (last.length > 1 && ctx.measureText(last).width > maxWidth) {
    last = `${last.slice(0, -2)}…`;
  }
  kept[maxLines - 1] = last;
  return kept;
}

function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: string,
  family: string,
  size: number,
  maxWidth: number,
): string {
  let current = size;
  while (current > 16) {
    ctx.font = `${weight} ${current}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    current -= 2;
  }
  return ctx.font;
}

/**
 * 첨삭 전/후 비교 카드를 1080×1350 PNG Blob으로 그린다.
 * 모든 그리기는 브라우저 Canvas에서만 일어나며 외부로 아무것도 보내지 않는다.
 */
export function renderCompareCardBlob(entry: Entry): Promise<Blob> {
  const data = buildCompareCardData(entry);
  if (!data) return Promise.reject(new Error("비교 카드에 넣을 수정 문장이 없어요."));

  const canvas = document.createElement("canvas");
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("이 브라우저에서는 이미지를 만들 수 없어요."));

  // 배경: 모눈종이 느낌의 점 패턴
  ctx.fillStyle = COLOR.paper;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = "rgba(31, 36, 48, 0.07)";
  for (let y = 16; y < CARD_H; y += 34) {
    for (let x = 16; x < CARD_W; x += 34) {
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 종이 카드 + 그림자
  fillRoundRect(ctx, 58, 58, CARD_W - 96, CARD_H - 96, 30, "rgba(31,36,48,0.2)");
  fillRoundRect(ctx, 48, 48, CARD_W - 96, CARD_H - 96, 30, COLOR.surface, COLOR.ink, 4);

  const left = 100;
  const contentWidth = CARD_W - 200;

  // 헤더
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = COLOR.red;
  ctx.font = `bold 24px ${FONT_MONO}`;
  ctx.fillText("ENGLISH DIARY COACH", left, 132);

  ctx.fillStyle = COLOR.ink;
  fitFont(ctx, "첨삭 전 → 내가 다시 쓴 문장", "bold", FONT_DISPLAY, 54, contentWidth);
  ctx.fillText("첨삭 전 → 내가 다시 쓴 문장", left, 202);

  const dateTitle = `${formatKoDateFull(data.date)}${data.title ? ` · ${data.title}` : ""}`;
  ctx.fillStyle = COLOR.soft;
  ctx.font = `24px ${FONT_BODY}`;
  let metaText = dateTitle;
  while (ctx.measureText(metaText).width > contentWidth && metaText.length > 4) {
    metaText = `${metaText.slice(0, -2)}…`;
  }
  ctx.fillText(metaText, left, 248);

  ctx.strokeStyle = COLOR.ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(left, 280);
  ctx.lineTo(CARD_W - left, 280);
  ctx.stroke();

  // 문장 쌍 카드
  let y = 318;
  for (const pair of data.pairs) {
    const cardX = 92;
    const cardW = CARD_W - 184;
    const innerX = cardX + 32;
    const textX = innerX + 46;
    const textMaxWidth = cardX + cardW - 32 - textX;

    ctx.font = `30px ${FONT_BODY}`;
    const beforeLines = wrapCanvasText(ctx, pair.before, textMaxWidth, 2);
    ctx.font = `bold 34px ${FONT_DISPLAY}`;
    const afterLines = wrapCanvasText(ctx, pair.after, textMaxWidth, 3);

    const beforeLineH = 42;
    const afterLineH = 46;
    const cardH = 22 + beforeLines.length * beforeLineH + 14 + afterLines.length * afterLineH + 22;

    fillRoundRect(ctx, cardX, y, cardW, cardH, 18, COLOR.white, COLOR.ink, 2.5);
    // 왼쪽 빨간 펜 여백선
    ctx.fillStyle = COLOR.red;
    ctx.fillRect(cardX, y + 14, 8, cardH - 28);

    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillStyle = COLOR.red;
    ctx.font = `bold 22px ${FONT_MONO}`;
    ctx.fillText("전", innerX, y + 27);
    ctx.fillStyle = COLOR.soft;
    ctx.font = `30px ${FONT_BODY}`;
    beforeLines.forEach((line, i) => {
      ctx.fillText(line, textX, y + 20 + i * beforeLineH);
    });

    const afterTop = y + 22 + beforeLines.length * beforeLineH + 14;
    ctx.fillStyle = COLOR.teal;
    ctx.font = `bold 22px ${FONT_MONO}`;
    ctx.fillText("후", innerX, afterTop + 9);
    ctx.fillStyle = COLOR.ink;
    ctx.font = `bold 34px ${FONT_DISPLAY}`;
    afterLines.forEach((line, i) => {
      const lineY = afterTop + i * afterLineH;
      ctx.fillText(line, textX, lineY);
      const w = ctx.measureText(line).width;
      ctx.strokeStyle = COLOR.red;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(textX, lineY + 39);
      ctx.lineTo(textX + w, lineY + 39);
      ctx.stroke();
    });

    y += cardH + 20;
  }

  // 코치 한마디 (공간이 있으면)
  if (data.encouragement && y + 90 < 1130) {
    ctx.font = `24px ${FONT_BODY}`;
    const lines = wrapCanvasText(ctx, data.encouragement, contentWidth - 56, 2);
    const noteH = 24 + 22 + lines.length * 34 + 14;
    fillRoundRect(ctx, left, y, contentWidth, noteH, 14, COLOR.yellowSoft, COLOR.ink, 2);
    ctx.fillStyle = COLOR.red;
    ctx.font = `bold 18px ${FONT_MONO}`;
    ctx.fillText("코치의 한마디", left + 26, y + 18);
    ctx.fillStyle = COLOR.ink;
    ctx.font = `bold 27px ${FONT_DISPLAY}`;
    lines.forEach((line, i) => ctx.fillText(line, left + 26, y + 46 + i * 34));
    y += noteH + 20;
  }

  // 태그 칩
  if (data.tags.length > 0) {
    const tagY = Math.max(y + 10, 1074);
    ctx.fillStyle = COLOR.soft;
    ctx.font = `bold 20px ${FONT_MONO}`;
    ctx.fillText("이번 글의 태그", left, tagY);
    let chipX = left;
    const chipY = tagY + 30;
    for (const tag of data.tags) {
      const label = tagMeta(tag).label;
      ctx.font = `bold 24px ${FONT_BODY}`;
      const textW = ctx.measureText(label).width;
      const chipW = textW + 34;
      if (chipX + chipW > CARD_W - left) break;
      fillRoundRect(ctx, chipX, chipY, chipW, 46, 12, COLOR.yellowSoft, COLOR.ink, 2);
      ctx.fillStyle = COLOR.ink;
      ctx.textBaseline = "middle";
      ctx.fillText(label, chipX + 17, chipY + 24);
      ctx.textBaseline = "top";
      chipX += chipW + 12;
    }
  }

  // 푸터
  ctx.strokeStyle = COLOR.ink;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(left, CARD_H - 154);
  ctx.lineTo(CARD_W - left, CARD_H - 154);
  ctx.stroke();

  ctx.fillStyle = COLOR.red;
  ctx.font = `bold 30px ${FONT_DISPLAY}`;
  ctx.fillText("Aa", left, CARD_H - 128);
  ctx.fillStyle = COLOR.ink;
  ctx.font = `bold 27px ${FONT_DISPLAY}`;
  ctx.fillText("AI 영어일기 첨삭 노트", left + 56, CARD_H - 126);
  ctx.fillStyle = COLOR.soft;
  ctx.font = `21px ${FONT_BODY}`;
  ctx.fillText("※ AI 첨삭은 참고용이며 점수·평가가 아닙니다.", left, CARD_H - 86);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("이미지를 만들지 못했어요."));
    }, "image/png");
  });
}
