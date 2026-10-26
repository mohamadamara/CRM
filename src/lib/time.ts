// Date/time helpers. All business dates are interpreted in the business's configured IANA timezone.
// Calendar dates (due dates, invoice dates) are plain "YYYY-MM-DD" strings and never shifted by timezones.

export type DateFormat = "dd/MM/yyyy" | "MM/dd/yyyy" | "yyyy-MM-dd";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isValidDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function isValidTime(value: string): boolean {
  return TIME_RE.test(value);
}

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number };

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string) {
  let f = partsFormatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    partsFormatterCache.set(tz, f);
  }
  return f;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function zonedParts(date: Date, tz: string): Parts {
  const out: Record<string, string> = {};
  for (const p of partsFormatter(tz).formatToParts(date)) out[p.type] = p.value;
  return {
    year: +out.year,
    month: +out.month,
    day: +out.day,
    hour: +out.hour,
    minute: +out.minute,
    second: +out.second,
    weekday: WEEKDAYS.indexOf(out.weekday),
  };
}

function offsetMs(date: Date, tz: string): number {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** "2026-03-01" + "09:30" in Asia/Jerusalem -> the exact UTC instant. */
export function zonedTimeToUtc(date: string, time: string, tz: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let result = guess - offsetMs(new Date(guess), tz);
  // Re-check once around DST transitions.
  const second = guess - offsetMs(new Date(result), tz);
  if (second !== result) result = second;
  return new Date(result);
}

export function toDateString(p: { year: number; month: number; day: number }): string {
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function todayIn(tz: string, now = new Date()): string {
  return toDateString(zonedParts(now, tz));
}

export function localDateOf(date: Date, tz: string): string {
  return toDateString(zonedParts(date, tz));
}

export function localTimeOf(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return toDateString({ year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() });
}

/** Same day n months later, clamped to the month's last day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return toDateString({ year: target.getUTCFullYear(), month: target.getUTCMonth() + 1, day: Math.min(d, last) });
}

export function dayOfWeek(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function startOfWeek(date: string, weekStartsOn: number): string {
  const diff = (dayOfWeek(date) - weekStartsOn + 7) % 7;
  return addDays(date, -diff);
}

export function startOfMonth(date: string): string {
  return date.slice(0, 8) + "01";
}

export function endOfMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${date.slice(0, 8)}${String(last).padStart(2, "0")}`;
}

export function daysBetween(from: string, to: string): number {
  const a = Date.parse(from + "T00:00:00Z");
  const b = Date.parse(to + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}

export function formatDate(date: string | null | undefined, format: DateFormat): string {
  if (!date) return "";
  const [y, m, d] = date.slice(0, 10).split("-");
  if (format === "MM/dd/yyyy") return `${m}/${d}/${y}`;
  if (format === "yyyy-MM-dd") return `${y}-${m}-${d}`;
  return `${d}/${m}/${y}`;
}

export function formatDateTime(date: Date | string, tz: string, format: DateFormat): string {
  const dt = typeof date === "string" ? new Date(date) : date;
  return `${formatDate(localDateOf(dt, tz), format)} ${localTimeOf(dt, tz)}`;
}

export function formatTime(date: Date | string, tz: string): string {
  return localTimeOf(typeof date === "string" ? new Date(date) : date, tz);
}

/** Friendly relative date for due dates: "Today", "Tomorrow", "3 days overdue". */
export function relativeDueLabel(due: string, today: string): { label: string; tone: "danger" | "warning" | "neutral" } {
  const diff = daysBetween(today, due);
  if (diff < 0) return { label: diff === -1 ? "1 day overdue" : `${-diff} days overdue`, tone: "danger" };
  if (diff === 0) return { label: "Today", tone: "warning" };
  if (diff === 1) return { label: "Tomorrow", tone: "neutral" };
  return { label: `In ${diff} days`, tone: "neutral" };
}

export function timeAgo(date: Date | string, now = new Date()): string {
  const dt = typeof date === "string" ? new Date(date) : date;
  const seconds = Math.round((now.getTime() - dt.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} mo ago`;
  return `${Math.round(months / 12)} y ago`;
}

export function monthLabel(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

export const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Jerusalem",
  "Asia/Hebron",
  "Asia/Amman",
  "Asia/Beirut",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Africa/Cairo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Istanbul",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "Australia/Sydney",
  "Asia/Kolkata",
  "Asia/Tokyo",
];
