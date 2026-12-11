import { defaultStartMonth } from './dates';
import type { AssetRecord } from './types';

type StoredAsset = Omit<AssetRecord, 'totalMonths' | 'startMonth'> & {
  totalMonths?: number;
  /** v3.10 之前的折旧年限（年），读取时换算为总折旧月 */
  lifeYears?: number;
  startMonth?: string;
};

/** 读取旧存档：lifeYears × 12 换算为总折旧月，并补齐缺失的折旧起始月。 */
export function normalizeStoredAsset(asset: StoredAsset): AssetRecord {
  const totalMonths =
    typeof asset.totalMonths === 'number' && Number.isFinite(asset.totalMonths)
      ? asset.totalMonths
      : typeof asset.lifeYears === 'number' && Number.isFinite(asset.lifeYears)
        ? Math.round(asset.lifeYears * 12)
        : 0;
  return {
    serial: asset.serial,
    name: asset.name,
    assetType: asset.assetType,
    totalMonths,
    salvageRate: asset.salvageRate,
    price: asset.price,
    purchaseDate: asset.purchaseDate,
    startMonth: asset.startMonth || defaultStartMonth(asset.purchaseDate),
    remark: asset.remark,
  };
}
