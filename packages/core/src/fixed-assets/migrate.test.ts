import { describe, expect, it } from 'vitest';
import { normalizeStoredAsset } from './migrate';

const base = {
  serial: 1,
  name: '手机',
  assetType: '电子设备',
  salvageRate: 0.05,
  price: 4419.47,
  purchaseDate: '2023-10-12',
  startMonth: '2023-11',
  remark: '',
};

describe('normalizeStoredAsset', () => {
  it('把旧存档的折旧年限换算为总折旧月并丢弃旧字段', () => {
    const asset = normalizeStoredAsset({ ...base, lifeYears: 3 });

    expect(asset.totalMonths).toBe(36);
    expect('lifeYears' in asset).toBe(false);
  });

  it('保留已有的总折旧月，支持不足一年的期数', () => {
    expect(normalizeStoredAsset({ ...base, totalMonths: 18 }).totalMonths).toBe(18);
    expect(normalizeStoredAsset({ ...base, totalMonths: 6, lifeYears: 3 }).totalMonths).toBe(6);
  });

  it('补齐缺失的折旧起始月', () => {
    const asset = normalizeStoredAsset({ ...base, startMonth: '', lifeYears: 3 });
    expect(asset.startMonth).toBe('2023-11');
  });
});
