export const EXPRESSION_NOTES_KEY = "english-diary-coach:v1:expressionNotes";
const MAX_NOTES = 300;

export type ExpressionNote = {
  id: string;
  text: string;
  /** 이 표현이 나온 원래 문장 */
  original: string;
  /** 일기 날짜 YYYY-MM-DD */
  date: string;
  createdAt: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readNotes(): ExpressionNote[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(EXPRESSION_NOTES_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const notes: ExpressionNote[] = [];
  for (const item of parsed) {
    if (!isRecord(item)) continue;
    if (
      typeof item.id !== "string" ||
      typeof item.text !== "string" ||
      typeof item.original !== "string" ||
      typeof item.date !== "string" ||
      typeof item.createdAt !== "number"
    ) {
      continue;
    }
    const text = item.text.trim().slice(0, 300);
    if (!text) continue;
    notes.push({
      id: item.id,
      text,
      original: item.original.trim().slice(0, 500),
      date: item.date,
      createdAt: item.createdAt,
    });
  }
  return notes.slice(0, MAX_NOTES);
}

function writeNotes(notes: readonly ExpressionNote[]): void {
  try {
    window.localStorage.setItem(EXPRESSION_NOTES_KEY, JSON.stringify(notes.slice(0, MAX_NOTES)));
  } catch {
    throw new Error("표현 노트를 브라우저 저장소에 저장하지 못했어요.");
  }
}

export type AddNoteResult = {
  notes: ExpressionNote[];
  added: boolean;
  note: ExpressionNote;
};

/** 표현 노트에 담기. 같은 문장이 이미 있으면 추가하지 않는다. */
export function addNote(
  input: { text: string; original: string; date: string },
  now: number = Date.now(),
): AddNoteResult {
  const text = input.text.trim().slice(0, 300);
  const existing = readNotes();
  const duplicate = existing.find((note) => note.text === text);
  if (duplicate) return { notes: existing, added: false, note: duplicate };
  const note: ExpressionNote = {
    id: `note-${now}-${Math.random().toString(36).slice(2, 8)}`,
    text,
    original: input.original.trim().slice(0, 500),
    date: input.date,
    createdAt: now,
  };
  const notes = [note, ...existing].slice(0, MAX_NOTES);
  writeNotes(notes);
  return { notes, added: true, note };
}

export function removeNote(id: string): ExpressionNote[] {
  const notes = readNotes().filter((note) => note.id !== id);
  writeNotes(notes);
  return notes;
}

export function clearNotes(): void {
  try {
    window.localStorage.removeItem(EXPRESSION_NOTES_KEY);
  } catch {
    // ignore
  }
}
