export interface YMD {
  y: number;
  m: number;
  d: number;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseYMD(s: string): YMD | null {
  const match = DATE_RE.exec(s);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return { y, m, d };
}

export function isYMD(s: string): boolean {
  return parseYMD(s) !== null;
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function formatYMD(v: YMD): string {
  return `${v.y}-${pad2(v.m)}-${pad2(v.d)}`;
}

export function compareYMD(a: YMD, b: YMD): number {
  if (a.y !== b.y) return a.y - b.y;
  if (a.m !== b.m) return a.m - b.m;
  return a.d - b.d;
}

export function ymdToUtcDate(v: YMD): Date {
  return new Date(Date.UTC(v.y, v.m - 1, v.d));
}

export function todayYMD(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function fullMonthsBetween(from: YMD, to: YMD): number {
  let months = (to.y - from.y) * 12 + (to.m - from.m);
  if (to.d < from.d) months -= 1;
  return months;
}

export function defaultAsOf(year: number, today = todayYMD()): string {
  const todayYear = Number(today.slice(0, 4));
  if (year < todayYear) return `${year}-12-31`;
  if (year > todayYear) return `${year}-01-01`;
  return today;
}

export function clampAsOf(year: number, value: string | null | undefined): string {
  if (!value || !isYMD(value)) return defaultAsOf(year);
  const min = `${year}-01-01`;
  const max = `${year}-12-31`;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function dateToYMD(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}
