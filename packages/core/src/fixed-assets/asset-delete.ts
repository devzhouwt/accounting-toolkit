import type { AssetRecord } from './types';

export interface DeletedAssetsResult {
  /** 删除后按 1..n 重排序号的剩余资产 */
  assets: AssetRecord[];
  /** 在表中找不到的序号，由调用方决定是否拒绝整个操作 */
  missing: number[];
}

export function deleteAssetsBySerials(
  assets: AssetRecord[],
  serials: number[],
): DeletedAssetsResult {
  const targets = new Set(serials);
  const missing = serials.filter((serial) => !assets.some((asset) => asset.serial === serial));
  const kept = assets.filter((asset) => !targets.has(asset.serial));
  return {
    assets: kept.map((asset, index) => ({ ...asset, serial: index + 1 })),
    missing,
  };
}
