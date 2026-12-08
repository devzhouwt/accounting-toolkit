import { describe, expect, it } from 'vitest';
import {
  baseCalc,
  calcAsset,
  clampAsOf,
  defaultAsOf,
  fmtMoney,
  fullMonthsBetween,
  isFullyDepreciated,
  isVisible,
  monthlySchedule,
  parseYMD,
  round2,
  SEED_ASSETS,
  validateAssetInput,
  validateTypeName,
} from '../index';

const phone = {
  price: 4419.47,
  salvageRate: 0.05,
  lifeYears: 3,
  purchaseDate: '2023-10-12',
};

const fridge = {
  price: 3701.06,
  salvageRate: 0.05,
  lifeYears: 3,
  purchaseDate: '2024-05-05',
};

describe('rounding', () => {
  it('keeps money at 2 decimals with half-up', () => {
    expect(round2(25.2158)).toBe(25.22);
    expect(round2(116.625)).toBe(116.63);
    expect(round2(1.005)).toBe(1.01);
    expect(fmtMoney(214.3)).toBe('214.30');
    expect(fmtMoney(1234567.891)).toBe('1,234,567.89');
  });
});

describe('date helpers', () => {
  it('counts completed months', () => {
    const from = parseYMD('2024-05-05')!;
    expect(fullMonthsBetween(from, parseYMD('2026-12-08')!)).toBe(31);
    expect(fullMonthsBetween(from, parseYMD('2026-12-01')!)).toBe(30);
  });

  it('picks default as-of within table year', () => {
    expect(defaultAsOf(2026, '2026-12-08')).toBe('2026-12-08');
    expect(defaultAsOf(2025, '2026-12-08')).toBe('2025-12-31');
    expect(defaultAsOf(2027, '2026-12-08')).toBe('2027-01-01');
    expect(clampAsOf(2026, '2030-01-01')).toBe('2026-12-31');
    expect(clampAsOf(2026, 'bad')).toBe(defaultAsOf(2026));
  });
});

describe('depreciation engine', () => {
  it('matches seeded base values', () => {
    expect(baseCalc(phone)).toEqual({
      salvage: 220.97,
      depreciable: 4198.5,
      monthly: 116.63,
    });
    expect(baseCalc(fridge)).toEqual({
      salvage: 185.05,
      depreciable: 3516.01,
      monthly: 97.67,
    });
  });

  it('matches PRD 7.8 example at 2026-12-08', () => {
    const p = calcAsset(phone, '2026-12-08');
    expect(p.monthsElapsed).toBe(37);
    expect(p.accumulated).toBe(4198.5);
    expect(p.currentMonth).toBe(0);
    expect(p.netValue).toBe(220.97);

    const f = calcAsset(fridge, '2026-12-08');
    expect(f.monthsElapsed).toBe(31);
    expect(f.accumulated).toBe(3027.77);
    expect(f.currentMonth).toBe(97.67);
    expect(f.netValue).toBe(673.29);
  });

  it('does not depreciate in the purchase month', () => {
    const fresh = { price: 1200, salvageRate: 0, lifeYears: 1, purchaseDate: '2026-12-20' };
    const c = calcAsset(fresh, '2026-12-31');
    expect(c.currentMonth).toBe(0);
    expect(c.accumulated).toBe(0);
  });

  it('adjusts the final period so cumulative equals depreciable', () => {
    const c = calcAsset(phone, '2026-10-01');
    expect(c.monthsElapsed).toBe(35);
    expect(c.currentMonth).toBe(116.45);
    expect(c.accumulated).toBe(4082.05);
    expect(c.currentMonth + c.accumulated).toBe(4198.5);
  });

  it('builds 12-month schedule for the table year', () => {
    const p = monthlySchedule(phone, 2026);
    expect(p.amounts).toEqual([
      116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63,
      116.45, 0, 0,
    ]);
    const f = monthlySchedule(fridge, 2026);
    expect(f.amounts.every((v) => v === 97.67)).toBe(true);
    expect(monthlySchedule(phone, 2026).passedMonths[9]).toBe(35);
  });

  it('detects fully depreciated assets for inheritance', () => {
    expect(isFullyDepreciated(phone, '2026-12-08')).toBe(true);
    expect(isFullyDepreciated(fridge, '2026-12-08')).toBe(false);
    expect(isFullyDepreciated(SEED_ASSETS[0], '2026-12-08')).toBe(true);
  });

  it('joins as-of and type filters with AND', () => {
    const asset = { purchaseDate: '2024-05-05', assetType: '家用电器' };
    expect(isVisible(asset, '2026-12-08', '全部类型')).toBe(true);
    expect(isVisible(asset, '2026-12-08', '家用电器')).toBe(true);
    expect(isVisible(asset, '2026-12-08', '电子设备')).toBe(false);
    expect(isVisible(asset, '2024-05-04', '全部类型')).toBe(false);
    expect(isVisible({ ...asset, assetType: '' }, '2026-12-08', '未分类')).toBe(true);
  });
});

describe('validation', () => {
  it('accepts a valid asset', () => {
    const result = validateAssetInput({
      name: ' 打印机 ',
      assetType: '电子设备',
      lifeYears: 5,
      salvageRate: 0.05,
      price: 1999.999,
      purchaseDate: '2026-01-02',
      remark: ' 办公用 ',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('打印机');
      expect(result.value.remark).toBe('办公用');
      expect(result.value.price).toBe(2000);
    }
  });

  it('rejects invalid fields', () => {
    const result = validateAssetInput({
      name: '',
      assetType: '',
      lifeYears: 0,
      salvageRate: 1,
      price: 0,
      purchaseDate: '2026-13-01',
      remark: 'x'.repeat(201),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const codes = result.errors.map((e) => e.code);
      expect(codes).toContain('INVALID_NAME');
      expect(codes).toContain('ASSET_TYPE_REQUIRED');
      expect(codes).toContain('INVALID_LIFE_YEARS');
      expect(codes).toContain('INVALID_SALVAGE_RATE');
      expect(codes).toContain('INVALID_PRICE');
      expect(codes).toContain('INVALID_PURCHASE_DATE');
      expect(codes).toContain('INVALID_REMARK');
    }
  });

  it('validates asset type names', () => {
    expect(validateTypeName('  办公设备 ').ok).toBe(true);
    expect(validateTypeName('').ok).toBe(false);
    expect(validateTypeName('未分类').ok).toBe(false);
    expect(validateTypeName('a\nb').ok).toBe(false);
    expect(validateTypeName('x'.repeat(21)).ok).toBe(false);
  });
});
