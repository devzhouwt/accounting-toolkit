import { describe, expect, it } from 'vitest';
import {
  applyAssetPatch,
  patchChangesAsset,
  validateAssetPatch,
  validatePatchedAsset,
} from './asset-patch';
import type { AssetRecord } from './types';

const asset: AssetRecord = {
  serial: 3,
  name: '笔记本',
  assetType: '电子设备',
  totalMonths: 36,
  salvageRate: 0.05,
  price: 6000,
  purchaseDate: '2025-01-15',
  startMonth: '2025-02',
  remark: '旧备注',
};

describe('validateAssetPatch', () => {
  it('只接受出现的字段，并做归一化', () => {
    const result = validateAssetPatch({
      assetType: '  办公设备  ',
      price: 12.345,
      remark: '',
    });

    expect(result).toEqual({
      ok: true,
      value: { assetType: '办公设备', price: 12.35, remark: '' },
    });
  });

  it('空字符串类型表示未分类', () => {
    const result = validateAssetPatch({ assetType: '' });
    expect(result).toEqual({ ok: true, value: { assetType: '' } });
  });

  it('拒绝资产名称和未知字段', () => {
    const result = validateAssetPatch({ name: '新名称', foo: 1 });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((error) => error.code)).toEqual([
        'BATCH_NAME_NOT_ALLOWED',
        'INVALID_FIELD',
        'ASSET_PATCH_EMPTY',
      ]);
    }
  });

  it('拒绝空补丁和非法数值', () => {
    expect(validateAssetPatch({})).toEqual({
      ok: false,
      errors: [{ code: 'ASSET_PATCH_EMPTY', message: '请至少填写一个要修改的字段' }],
    });

    const result = validateAssetPatch({
      totalMonths: 0,
      salvageRate: 1,
      price: -1,
      purchaseDate: '2025/01/01',
      startMonth: '2025-13',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((error) => error.code)).toEqual([
        'INVALID_TOTAL_MONTHS',
        'INVALID_SALVAGE_RATE',
        'INVALID_PRICE',
        'INVALID_PURCHASE_DATE',
        'INVALID_START_MONTH',
      ]);
    }
  });

  it('未提供数值时使用 number 类型校验，避免空字符串被当作 0', () => {
    const result = validateAssetPatch({ totalMonths: '36' });
    expect(result.ok).toBe(false);
  });
});

describe('applyAssetPatch', () => {
  it('未出现在补丁中的字段保持原值', () => {
    const next = applyAssetPatch(asset, { price: 8000, remark: '' });

    expect(next).toEqual({ ...asset, price: 8000, remark: '' });
    expect(asset.price).toBe(6000);
    expect(asset.remark).toBe('旧备注');
  });
});

describe('validatePatchedAsset', () => {
  it('允许购买日期与起始月一起前移', () => {
    const result = validatePatchedAsset(asset, {
      purchaseDate: '2025-03-20',
      startMonth: '2025-03',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.purchaseDate).toBe('2025-03-20');
      expect(result.value.startMonth).toBe('2025-03');
      expect(result.value.serial).toBe(3);
    }
  });

  it('仅改购买日期导致原起始月过早时拒绝', () => {
    const result = validatePatchedAsset(asset, { purchaseDate: '2025-03-20' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe('START_MONTH_TOO_EARLY');
    }
  });

  it('拒绝早于原购买日期的起始月', () => {
    const result = validatePatchedAsset(asset, { startMonth: '2024-12' });
    expect(result.ok).toBe(false);
  });
});

describe('patchChangesAsset', () => {
  it('数值和备注按归一化后的值判断是否变化', () => {
    expect(patchChangesAsset(asset, { price: 6000 })).toBe(false);
    expect(patchChangesAsset(asset, { price: 6001 })).toBe(true);
    expect(patchChangesAsset(asset, { remark: '旧备注' })).toBe(false);
    expect(patchChangesAsset(asset, { remark: '' })).toBe(true);
  });
});
