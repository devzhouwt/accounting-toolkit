import type { AssetInput } from './types';

export const SEED_ASSET_TYPES = ['电子设备', '家用电器'] as const;

export const SEED_ASSETS: AssetInput[] = [
  {
    name: '手机',
    assetType: '电子设备',
    lifeYears: 3,
    salvageRate: 0.05,
    price: 4419.47,
    purchaseDate: '2023-10-12',
    startMonth: '2023-11',
    remark: '',
  },
  {
    name: '冰箱',
    assetType: '家用电器',
    lifeYears: 3,
    salvageRate: 0.05,
    price: 3701.06,
    purchaseDate: '2024-05-05',
    startMonth: '2024-06',
    remark: '',
  },
];

export function typeKey(name: string): string {
  return name.trim().toLocaleLowerCase('zh-CN');
}
