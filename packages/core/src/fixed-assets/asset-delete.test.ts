import { describe, expect, it } from 'vitest';
import { deleteAssetsBySerials } from './asset-delete';

function asset(serial: number, name: string) {
  return {
    serial,
    name,
    assetType: '电子设备',
    totalMonths: 36,
    salvageRate: 0.05,
    price: 1000,
    purchaseDate: '2024-01-01',
    startMonth: '2024-02',
    remark: '',
  };
}

describe('deleteAssetsBySerials', () => {
  it('删除多条后按顺序重排剩余资产序号', () => {
    const assets = [asset(1, '手机'), asset(2, '冰箱'), asset(3, '电脑'), asset(4, '空调')];

    const result = deleteAssetsBySerials(assets, [2, 4]);

    expect(result.missing).toEqual([]);
    expect(result.assets.map((item) => ({ serial: item.serial, name: item.name }))).toEqual([
      { serial: 1, name: '手机' },
      { serial: 2, name: '电脑' },
    ]);
  });

  it('不修改传入的原始数组', () => {
    const assets = [asset(1, '手机'), asset(2, '冰箱')];

    deleteAssetsBySerials(assets, [1]);

    expect(assets.map((item) => item.serial)).toEqual([1, 2]);
  });

  it('报告缺失序号，其余资产正常删除', () => {
    const assets = [asset(1, '手机'), asset(2, '冰箱')];

    const result = deleteAssetsBySerials(assets, [1, 9]);

    expect(result.missing).toEqual([9]);
    expect(result.assets.map((item) => ({ serial: item.serial, name: item.name }))).toEqual([
      { serial: 1, name: '冰箱' },
    ]);
  });

  it('删除全部资产时返回空列表', () => {
    const result = deleteAssetsBySerials([asset(1, '手机')], [1]);

    expect(result.missing).toEqual([]);
    expect(result.assets).toEqual([]);
  });
});
