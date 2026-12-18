// Calendar helpers. Dates are ISO strings "YYYY-MM-DD", months are "YYYY-MM".
// Everything uses UTC arithmetic so results never depend on the device timezone.

export type ISODate = string;
export type YearMonth = string;

const pad = (n: number) => String(n).padStart(2, "0");

export function toISO(y: number, m: number, d: number): ISODate {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function parseISO(iso: ISODate) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

export function addDays(iso: ISODate, n: number): ISODate {
  const { y, m, d } = parseISO(iso);
  return toISO(y, m, d + n);
}

export function diffDays(a: ISODate, b: ISODate): number {
  const pa = parseISO(a);
  const pb = parseISO(b);
  return Math.round((Date.UTC(pa.y, pa.m - 1, pa.d) - Date.UTC(pb.y, pb.m - 1, pb.d)) / 86_400_000);
}

export function weekday(iso: ISODate): number {
  const { y, m, d } = parseISO(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}

export function daysInMonth(ym: YearMonth): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthOf(iso: ISODate): YearMonth {
  return iso.slice(0, 7);
}

export function addMonths(ym: YearMonth, n: number): YearMonth {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}`;
}

/** Day of a month; day <= 0 counts back from the end (0 = last day). Clamped to the month. */
export function dateIn(ym: YearMonth, day: number): ISODate {
  const dim = daysInMonth(ym);
  const dd = day <= 0 ? dim + day : Math.min(day, dim);
  const [y, m] = ym.split("-").map(Number);
  return toISO(y, m, dd);
}

export const firstDay = (ym: YearMonth) => dateIn(ym, 1);
export const lastDay = (ym: YearMonth) => dateIn(ym, 0);

export function eachDay(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function monthsBetween(start: ISODate, end: ISODate): YearMonth[] {
  const out: YearMonth[] = [];
  for (let ym = monthOf(start); ym <= monthOf(end); ym = addMonths(ym, 1)) out.push(ym);
  return out;
}

/** First date on/after `iso` that falls on `wd` (0 = Sunday). */
export function nextWeekday(iso: ISODate, wd: number): ISODate {
  return addDays(iso, (wd - weekday(iso) + 7) % 7);
}

/** Last date on/before `iso` that falls on `wd`. */
export function prevWeekday(iso: ISODate, wd: number): ISODate {
  return addDays(iso, -((weekday(iso) - wd + 7) % 7));
}

/** The current calendar month in India (IST), e.g. "2026-12". */
export function currentMonthIST(now: Date = new Date()): YearMonth {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}`;
}

export function todayIST(now: Date = new Date()): ISODate {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return toISO(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate());
}

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
