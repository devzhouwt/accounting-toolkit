import { compareYM, monthIndex, monthOf, parseYM, parseYMD } from './dates';
import type { AssetComputed } from './types';

export interface AssetCalculable {
  price: number;
  salvageRate: number;
  /** 总折旧月，如 3 年为 36 */
  totalMonths: number;
  purchaseDate: string;
  /** 折旧起始月（YYYY-MM），首个计提月份。 */
  startMonth: string;
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const negative = value < 0;
  const cents = Math.abs(value) * 100;
  const rounded = Math.round(cents * (1 + Number.EPSILON));
  return (negative ? -rounded : rounded) / 100;
}

export interface BaseResult {
  salvage: number;
  depreciable: number;
  monthly: number;
}

export function baseCalc(input: AssetCalculable): BaseResult {
  const salvage = round2(input.price * input.salvageRate);
  const depreciable = round2(input.price - salvage);
  const totalMonths = input.totalMonths;
  const monthly = totalMonths > 0 ? round2(depreciable / totalMonths) : 0;
  return { salvage, depreciable, monthly };
}

/**
 * 截至快照月（含当月）累计已计提金额。
 * k 为从折旧起始月起算的第 k 个月，k <= 0 表示尚未开始折旧。
 * 该式与 workbook.ts 的 accumulatedExpr 逐分支对应，改动必须同步。
 */
export function accumulatedAt(
  k: number,
  totalMonths: number,
  monthly: number,
  depreciable: number,
): number {
  if (k <= 0) return 0;
  if (k >= totalMonths) return depreciable;
  return Math.min(round2(k * monthly), depreciable);
}

/**
 * 快照当月的计提额，取相邻两期累计之差。
 * k 超过末期时差值自然归零，最后一期的尾差由 k = totalMonths 分支产生。
 */
export function monthCharge(
  k: number,
  totalMonths: number,
  monthly: number,
  depreciable: number,
): number {
  if (k <= 0) return 0;
  return round2(
    accumulatedAt(k, totalMonths, monthly, depreciable) -
      accumulatedAt(k - 1, totalMonths, monthly, depreciable),
  );
}

/** 快照月与折旧起始月之间的月差 + 1，即含当月的已计提月数。 */
export function monthsChargedThrough(startMonth: string, asOf: string): number | null {
  const start = parseYM(startMonth);
  const as = parseYM(asOf);
  if (!start || !as) return null;
  return monthIndex(as) - monthIndex(start) + 1;
}

export function calcAsset(input: AssetCalculable, asOf: string): AssetComputed {
  const { salvage, depreciable, monthly } = baseCalc(input);
  const totalMonths = input.totalMonths;
  const k = monthsChargedThrough(input.startMonth, asOf);
  if (k === null) {
    return {
      salvage,
      depreciable,
      monthly,
      monthsElapsed: 0,
      accumulated: 0,
      currentMonth: 0,
      netValue: round2(input.price),
    };
  }

  const accumulated = accumulatedAt(k, totalMonths, monthly, depreciable);
  return {
    salvage,
    depreciable,
    monthly,
    monthsElapsed: Math.max(0, k),
    accumulated,
    currentMonth: monthCharge(k, totalMonths, monthly, depreciable),
    netValue: round2(input.price - accumulated),
  };
}

export interface MonthlySchedule {
  amounts: number[];
  passedMonths: Array<number | null>;
}

export function monthlySchedule(input: AssetCalculable, year: number): MonthlySchedule {
  const { depreciable, monthly } = baseCalc(input);
  const start = parseYM(input.startMonth);
  const totalMonths = input.totalMonths;
  const amounts: number[] = [];
  const passedMonths: Array<number | null> = [];

  for (let m = 1; m <= 12; m += 1) {
    const k = start ? year * 12 + (m - 1) - monthIndex(start) + 1 : null;
    passedMonths.push(k === null || k <= 0 ? null : k);
    amounts.push(k === null ? 0 : monthCharge(k, totalMonths, monthly, depreciable));
  }

  return { amounts, passedMonths };
}

export function isFullyDepreciated(input: AssetCalculable, today: string): boolean {
  const k = monthsChargedThrough(input.startMonth, today);
  if (k === null) return false;
  return k >= input.totalMonths;
}

export function isPurchased(purchaseDate: string, asOf: string): boolean {
  const purchase = parseYMD(purchaseDate);
  const as = parseYM(asOf);
  if (!purchase || !as) return false;
  return compareYM(monthOf(purchase), as) <= 0;
}

export function matchesType(assetType: string, activeType: string): boolean {
  if (!activeType || activeType === '全部类型') return true;
  const type = (assetType ?? '').trim();
  if (activeType === '未分类') return type === '';
  return type === activeType;
}

export function isVisible(
  asset: { purchaseDate: string; assetType: string },
  asOf: string,
  activeType: string,
): boolean {
  return isPurchased(asset.purchaseDate, asOf) && matchesType(asset.assetType, activeType);
}

export function fmtMoney(value: number): string {
  const [intPart, frac] = round2(value).toFixed(2).split('.');
  return `${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

export function fmtRate(rate: number): string {
  return `${(rate * 100).toFixed(2)}%`;
}
