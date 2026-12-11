import { describe, expect, it } from 'vitest';
import {
  accumulatedAt,
  baseCalc,
  calcAsset,
  defaultAsOf,
  defaultStartMonth,
  fmtMoney,
  isFullyDepreciated,
  isVisible,
  monthCharge,
  monthlySchedule,
  monthsChargedThrough,
  normalizeAsOf,
  parseYM,
  round2,
  SEED_ASSETS,
  validateAssetInput,
  validateTypeName,
} from '../index';

const phone = {
  price: 4419.47,
  salvageRate: 0.05,
  totalMonths: 36,
  purchaseDate: '2023-10-12',
  startMonth: '2023-11',
};

const fridge = {
  price: 3701.06,
  salvageRate: 0.05,
  totalMonths: 36,
  purchaseDate: '2024-05-05',
  startMonth: '2024-06',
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

describe('month helpers', () => {
  it('parses YYYY-MM and rejects other formats', () => {
    expect(parseYM('2023-10')).toEqual({ y: 2023, m: 10 });
    expect(parseYM('2023-10-12')).toBeNull();
    expect(parseYM('2023-13')).toBeNull();
    expect(parseYM('bad')).toBeNull();
  });

  it('defaults the start month to the month after purchase', () => {
    expect(defaultStartMonth('2023-10-12')).toBe('2023-11');
    expect(defaultStartMonth('2023-12-31')).toBe('2024-01');
    expect(defaultStartMonth('bad')).toBe('');
  });

  it('counts inclusive months from the start month', () => {
    expect(monthsChargedThrough('2023-10', '2023-10')).toBe(1);
    expect(monthsChargedThrough('2023-10', '2023-11')).toBe(2);
    expect(monthsChargedThrough('2023-10', '2023-09')).toBe(0);
    expect(monthsChargedThrough('2023-10', '2024-10')).toBe(13);
    expect(monthsChargedThrough('bad', '2023-10')).toBeNull();
  });

  it('picks a default snapshot month and accepts any valid year', () => {
    expect(defaultAsOf(2026, '2026-12')).toBe('2026-12');
    expect(defaultAsOf(2025, '2026-12')).toBe('2025-12');
    expect(defaultAsOf(2027, '2026-12')).toBe('2027-01');
    expect(normalizeAsOf(2026, '2030-01')).toBe('2030-01');
    expect(normalizeAsOf(2026, '2020-05')).toBe('2020-05');
    expect(normalizeAsOf(2026, '2026-12-31')).toBe(defaultAsOf(2026));
    expect(normalizeAsOf(2026, 'bad')).toBe(defaultAsOf(2026));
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

  it('charges depreciation in the start month itself', () => {
    // 需求验收用例：起始月 = 2023-10 时，快照 2023-10 即为首个计提月
    const c = calcAsset({ ...phone, startMonth: '2023-10' }, '2023-10');
    expect(c.monthsElapsed).toBe(1);
    expect(c.currentMonth).toBe(116.63);
    expect(c.accumulated).toBe(116.63);
    expect(c.netValue).toBe(4302.84);
  });

  it('keeps every amount at zero before the start month', () => {
    const c = calcAsset({ ...phone, startMonth: '2023-10' }, '2023-09');
    expect(c.monthsElapsed).toBe(0);
    expect(c.currentMonth).toBe(0);
    expect(c.accumulated).toBe(0);
    expect(c.netValue).toBe(4419.47);
  });

  it('includes the snapshot month in accumulated so it never lags currentMonth', () => {
    // 旧口径在快照日 < 购买日时会算出「本月 116.63 / 累计 0 / 净值 = 原价」的矛盾
    const c = calcAsset(phone, '2023-11');
    expect(c.currentMonth).toBe(116.63);
    expect(c.accumulated).toBe(116.63);
    expect(c.netValue).toBe(round2(4419.47 - 116.63));
  });

  it('matches PRD numbers for the seed assets at 2026-12', () => {
    const p = calcAsset(phone, '2026-12');
    expect(p.monthsElapsed).toBe(38);
    expect(p.accumulated).toBe(4198.5);
    expect(p.currentMonth).toBe(0);
    expect(p.netValue).toBe(220.97);

    const f = calcAsset(fridge, '2026-12');
    expect(f.monthsElapsed).toBe(31);
    expect(f.accumulated).toBe(3027.77);
    expect(f.currentMonth).toBe(97.67);
    expect(f.netValue).toBe(673.29);
  });

  it('fills the final-period remainder and settles on the depreciable amount', () => {
    // 起始月 2023-11 + 36 期 → 末期落在 2026-10
    expect(monthsChargedThrough(phone.startMonth, '2026-10')).toBe(36);
    const c = calcAsset(phone, '2026-10');
    expect(c.currentMonth).toBe(116.45);
    expect(c.accumulated).toBe(4198.5);
    expect(c.netValue).toBe(220.97);
    expect(calcAsset(phone, '2026-09').accumulated + c.currentMonth).toBe(4198.5);
  });

  it('stops charging after the last period', () => {
    const c = calcAsset(phone, '2026-11');
    expect(c.monthsElapsed).toBe(37);
    expect(c.currentMonth).toBe(0);
    expect(c.accumulated).toBe(4198.5);
  });

  it('shifts the whole period when the start month is delayed', () => {
    // 购买 2023-10、年限 3 年、起始月手动改为 2024-06 → 期间 2024-06 至 2027-05
    const delayed = { ...phone, startMonth: '2024-06' };
    expect(monthsChargedThrough(delayed.startMonth, '2024-05')).toBe(0);
    expect(calcAsset(delayed, '2024-05').currentMonth).toBe(0);
    expect(calcAsset(delayed, '2024-06').currentMonth).toBe(116.63);
    expect(monthsChargedThrough(delayed.startMonth, '2027-05')).toBe(36);
    expect(calcAsset(delayed, '2027-05').accumulated).toBe(4198.5);
    // 月折旧额不受起始月影响（整体平移，非期内摊完）
    expect(baseCalc(delayed).monthly).toBe(116.63);
  });

  it('sums all 36 charges exactly to the depreciable amount', () => {
    const total = Array.from({ length: 36 }, (_v, i) =>
      monthCharge(i + 1, 36, 116.63, 4198.5),
    ).reduce((sum, v) => round2(sum + v), 0);
    expect(total).toBe(4198.5);
  });

  it('builds a 12-month schedule for the table year', () => {
    const p = monthlySchedule(phone, 2026);
    expect(p.amounts).toEqual([
      116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63,
      116.45, 0, 0,
    ]);
    expect(p.passedMonths).toEqual([27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38]);

    const f = monthlySchedule(fridge, 2026);
    expect(f.amounts.every((v) => v === 97.67)).toBe(true);
  });

  it('leaves schedule cells blank before the start month', () => {
    const s = monthlySchedule({ ...phone, startMonth: '2026-04' }, 2026);
    expect(s.amounts).toEqual([
      0, 0, 0, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63, 116.63,
    ]);
    expect(s.passedMonths).toEqual([null, null, null, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('detects fully depreciated assets for inheritance', () => {
    expect(isFullyDepreciated(phone, '2026-09')).toBe(false);
    expect(isFullyDepreciated(phone, '2026-10')).toBe(true);
    expect(isFullyDepreciated(phone, '2026-12')).toBe(true);
    expect(isFullyDepreciated(fridge, '2026-12')).toBe(false);
    expect(isFullyDepreciated(SEED_ASSETS[0], '2026-12')).toBe(true);
  });

  it('joins as-of and type filters with AND', () => {
    const asset = { purchaseDate: '2024-05-05', assetType: '家用电器' };
    expect(isVisible(asset, '2026-12', '全部类型')).toBe(true);
    expect(isVisible(asset, '2026-12', '家用电器')).toBe(true);
    expect(isVisible(asset, '2026-12', '电子设备')).toBe(false);
    expect(isVisible(asset, '2024-04', '全部类型')).toBe(false);
    expect(isVisible({ ...asset, assetType: '' }, '2026-12', '未分类')).toBe(true);
  });

  it('shows a purchased asset whose depreciation has not started yet', () => {
    const asset = { purchaseDate: '2026-03-10', assetType: '电子设备' };
    expect(isVisible(asset, '2026-03', '全部类型')).toBe(true);
    const c = calcAsset(
      { price: 1200, salvageRate: 0, totalMonths: 12, purchaseDate: '2026-03-10', startMonth: '2026-04' },
      '2026-03',
    );
    expect(c.currentMonth).toBe(0);
    expect(c.accumulated).toBe(0);
  });
});

describe('charge helpers', () => {
  it('mirrors the excel formula branches', () => {
    expect(monthCharge(0, 36, 100, 3600)).toBe(0);
    expect(monthCharge(-3, 36, 100, 3600)).toBe(0);
    expect(monthCharge(37, 36, 100, 3600)).toBe(0);
    expect(monthCharge(1, 36, 100, 3600)).toBe(100);
    expect(monthCharge(36, 36, 100, 3600)).toBe(100);
    expect(accumulatedAt(0, 36, 100, 3600)).toBe(0);
    expect(accumulatedAt(5, 36, 100, 3600)).toBe(500);
    expect(accumulatedAt(36, 36, 100, 3600)).toBe(3600);
    expect(accumulatedAt(99, 36, 100, 3600)).toBe(3600);
  });

  it('applies the remainder to the last period only', () => {
    expect(monthCharge(36, 36, 116.63, 4198.5)).toBe(116.45);
    expect(monthCharge(35, 36, 116.63, 4198.5)).toBe(116.63);
  });
});

describe('validation', () => {
  const base = {
    name: '打印机',
    assetType: '电子设备',
    totalMonths: 60,
    salvageRate: 0.05,
    price: 2000,
    purchaseDate: '2026-01-02',
  };

  it('accepts a valid asset', () => {
    const result = validateAssetInput({
      ...base,
      name: ' 打印机 ',
      price: 1999.999,
      remark: ' 办公用 ',
      startMonth: '2026-02',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('打印机');
      expect(result.value.remark).toBe('办公用');
      expect(result.value.price).toBe(2000);
      expect(result.value.startMonth).toBe('2026-02');
    }
  });

  it('falls back to the month after purchase when startMonth is omitted', () => {
    const result = validateAssetInput(base);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.startMonth).toBe('2026-02');
  });

  it('allows the start month to equal the purchase month', () => {
    const result = validateAssetInput({ ...base, startMonth: '2026-01' });
    expect(result.ok).toBe(true);
  });

  it('rejects a start month earlier than the purchase month', () => {
    const result = validateAssetInput({ ...base, startMonth: '2025-12' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => e.code)).toContain('START_MONTH_TOO_EARLY');
    }
  });

  it('rejects a malformed start month', () => {
    const result = validateAssetInput({ ...base, startMonth: '2026-01-02' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => e.code)).toContain('INVALID_START_MONTH');
    }
  });

  it('rejects invalid fields', () => {
    const result = validateAssetInput({
      name: '',
      assetType: '',
      totalMonths: 0,
      salvageRate: 1,
      price: 0,
      purchaseDate: '2026-13-01',
      startMonth: '2026-13',
      remark: 'x'.repeat(201),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const codes = result.errors.map((e) => e.code);
      expect(codes).toContain('INVALID_NAME');
      expect(codes).toContain('ASSET_TYPE_REQUIRED');
      expect(codes).toContain('INVALID_TOTAL_MONTHS');
      expect(codes).toContain('INVALID_SALVAGE_RATE');
      expect(codes).toContain('INVALID_PRICE');
      expect(codes).toContain('INVALID_PURCHASE_DATE');
      expect(codes).toContain('INVALID_START_MONTH');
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
