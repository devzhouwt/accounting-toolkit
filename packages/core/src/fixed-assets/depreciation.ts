import { compareYMD, fullMonthsBetween, parseYMD, type YMD } from './dates';
import type { AssetComputed } from './types';

export interface AssetCalculable {
  price: number;
  salvageRate: number;
  lifeYears: number;
  purchaseDate: string;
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
  const totalMonths = input.lifeYears * 12;
  const monthly = totalMonths > 0 ? round2(depreciable / totalMonths) : 0;
  return { salvage, depreciable, monthly };
}

export function calcAsset(input: AssetCalculable, asOf: string): AssetComputed {
  const { salvage, depreciable, monthly } = baseCalc(input);
  const purchase = parseYMD(input.purchaseDate);
  const as = parseYMD(asOf);
  if (!purchase || !as) {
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

  const totalMonths = input.lifeYears * 12;
  const rawMonths = fullMonthsBetween(purchase, as);
  const n = Math.max(0, rawMonths);
  const accumulated = Math.min(round2(n * monthly), depreciable);

  let currentMonth = 0;
  const monthStart: YMD = { y: as.y, m: as.m, d: 1 };
  if (compareYMD(purchase, monthStart) < 0 && n < totalMonths) {
    currentMonth =
      n + 1 >= totalMonths ? round2(depreciable - n * monthly) : monthly;
  }

  return {
    salvage,
    depreciable,
    monthly,
    monthsElapsed: n,
    accumulated,
    currentMonth,
    netValue: round2(input.price - accumulated),
  };
}

export interface MonthlySchedule {
  amounts: number[];
  passedMonths: Array<number | null>;
}

export function monthlySchedule(input: AssetCalculable, year: number): MonthlySchedule {
  const { depreciable, monthly } = baseCalc(input);
  const purchase = parseYMD(input.purchaseDate);
  const totalMonths = input.lifeYears * 12;
  const amounts: number[] = [];
  const passedMonths: Array<number | null> = [];

  for (let m = 1; m <= 12; m += 1) {
    const monthStart: YMD = { y: year, m, d: 1 };
    if (!purchase || compareYMD(purchase, monthStart) >= 0) {
      amounts.push(0);
      passedMonths.push(null);
      continue;
    }
    const g = fullMonthsBetween(purchase, monthStart);
    passedMonths.push(g);
    if (g >= totalMonths) {
      amounts.push(0);
    } else if (g + 1 >= totalMonths) {
      amounts.push(round2(depreciable - g * monthly));
    } else {
      amounts.push(monthly);
    }
  }

  return { amounts, passedMonths };
}

export function isFullyDepreciated(input: AssetCalculable, today: string): boolean {
  const computed = calcAsset(input, today);
  return computed.depreciable - computed.accumulated < 0.01;
}

export function isVisible(
  asset: { purchaseDate: string; assetType: string },
  asOf: string,
  activeType: string,
): boolean {
  if (asset.purchaseDate > asOf) return false;
  if (!activeType || activeType === '全部类型') return true;
  const type = (asset.assetType ?? '').trim();
  if (activeType === '未分类') return type === '';
  return type === activeType;
}

export function fmtMoney(value: number): string {
  const [intPart, frac] = round2(value).toFixed(2).split('.');
  return `${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

export function fmtRate(rate: number): string {
  return `${(rate * 100).toFixed(2)}%`;
}
