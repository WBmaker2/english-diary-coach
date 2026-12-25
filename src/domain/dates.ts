const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 로컬 시간대 기준 "YYYY-MM-DD" */
export function toISODate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function isValidISODate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const parsed = new Date(y, mo - 1, d);
  return (
    parsed.getFullYear() === y &&
    parsed.getMonth() === mo - 1 &&
    parsed.getDate() === d
  );
}

/** 로컬 자정 기준 Date */
export function fromISODate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function todayISO(now: Date = new Date()): string {
  return toISODate(now);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

export function addDaysISO(iso: string, days: number): string {
  return toISODate(addDays(fromISODate(iso), days));
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function startOfDayMs(ms: number): number {
  return startOfDay(new Date(ms)).getTime();
}

/** 로컬 기준 그 주 월요일 00:00 */
export function startOfWeekMonday(date: Date): Date {
  const day = date.getDay(); // 0=일, 1=월 ...
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(startOfDay(date), diff);
}

/** 월요일 ~ 일요일 (6일 뒤) ISO 범위 */
export function weekRange(weekStart: Date): { startISO: string; endISO: string } {
  const monday = startOfWeekMonday(weekStart);
  return {
    startISO: toISODate(monday),
    endISO: toISODate(addDays(monday, 6)),
  };
}

export function formatShortDate(iso: string): string {
  if (!isValidISODate(iso)) return iso;
  const [, m, d] = iso.split("-");
  return `${m}/${d}`;
}

export function formatKoDate(iso: string): string {
  if (!isValidISODate(iso)) return iso;
  const [, m, d] = iso.split("-").map(Number);
  return `${m}월 ${d}일`;
}

export function weekdayKo(iso: string): string {
  if (!isValidISODate(iso)) return "";
  return WEEKDAY_KO[fromISODate(iso).getDay()] ?? "";
}

export function formatKoDateFull(iso: string): string {
  if (!isValidISODate(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일 (${weekdayKo(iso)})`;
}

export function parseMonthParam(value: string | null | undefined): { year: number; month: number } | null {
  if (!value) return null;
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) - 1 };
}

export function formatMonthParam(year: number, monthIndex: number): string {
  return `${year}-${pad2(monthIndex + 1)}`;
}

export function shiftMonth(year: number, monthIndex: number, delta: number): { year: number; month: number } {
  const shifted = new Date(year, monthIndex + delta, 1);
  return { year: shifted.getFullYear(), month: shifted.getMonth() };
}

export type CalendarCell = {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
  weekdayIndex: number; // 0=월 ... 6=일
};

/** 월요일 시작 6주(42칸) 달력 */
export function monthMatrix(year: number, monthIndex: number): CalendarCell[] {
  const first = new Date(year, monthIndex, 1);
  const firstWeekday = (first.getDay() + 6) % 7; // 월=0
  const start = addDays(first, -firstWeekday);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i);
    cells.push({
      iso: toISODate(d),
      day: d.getDate(),
      inCurrentMonth: d.getMonth() === monthIndex && d.getFullYear() === year,
      weekdayIndex: i % 7,
    });
  }
  return cells;
}

export const WEEKDAYS_KO_MON_FIRST = ["월", "화", "수", "목", "금", "토", "일"] as const;
