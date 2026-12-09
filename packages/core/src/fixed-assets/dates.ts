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

export function defaultAsOf(year: number, today = todayYM()): string {
  const todayYear = Number(today.slice(0, 4));
  if (year < todayYear) return `${year}-12`;
  if (year > todayYear) return `${year}-01`;
  return today;
}

/** 快照月份允许跨年：只校验格式，非法或缺失时回落到该表的默认月。 */
export function normalizeAsOf(year: number, value: string | null | undefined): string {
  if (!value || !isYM(value)) return defaultAsOf(year);
  return value;
}

export function dateToYMD(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export interface YM {
  y: number;
  m: number;
}

const MONTH_RE = /^(\d{4})-(\d{2})$/;

export function parseYM(s: string): YM | null {
  const match = MONTH_RE.exec(s);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (m < 1 || m > 12) return null;
  return { y, m };
}

export function isYM(s: string): boolean {
  return parseYM(s) !== null;
}

export function formatYM(v: YM): string {
  return `${v.y}-${pad2(v.m)}`;
}

/** 以 12 为步长的连续月序号，便于做差值比较。 */
export function monthIndex(v: YM): number {
  return v.y * 12 + (v.m - 1);
}

export function monthOf(v: YMD): YM {
  return { y: v.y, m: v.m };
}

export function compareYM(a: YM, b: YM): number {
  return monthIndex(a) - monthIndex(b);
}

export function addMonths(v: YM, n: number): YM {
  const idx = monthIndex(v) + n;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

/** 折旧起始月默认取购买日期所在月的下一个月。 */
export function defaultStartMonth(purchaseDate: string): string {
  const purchase = parseYMD(purchaseDate);
  if (!purchase) return '';
  return formatYM(addMonths(monthOf(purchase), 1));
}

export function todayYM(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}
