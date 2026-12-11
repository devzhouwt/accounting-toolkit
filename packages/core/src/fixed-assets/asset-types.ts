import type { AssetInput } from './types';

export const SEED_ASSET_TYPES = ['电子设备', '家用电器'] as const;

export const SEED_ASSETS: AssetInput[] = [
  {
    name: '手机',
    assetType: '电子设备',
    totalMonths: 36,
    salvageRate: 0.05,
    price: 4419.47,
    purchaseDate: '2023-10-12',
    startMonth: '2023-11',
    remark: '',
  },
  {
    name: '冰箱',
    assetType: '家用电器',
    totalMonths: 36,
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

export interface TypeUsage {
  assets: number;
  tables: number;
}

export interface AssetTypeSummary {
  /** 类型库 + 各表实际使用的类型，按首次出现顺序去重 */
  types: string[];
  usage: Record<string, TypeUsage>;
  uncategorized: TypeUsage;
}

export function summarizeAssetTypes(
  library: string[],
  tables: { assets: { assetType: string }[] }[],
): AssetTypeSummary {
  const types: string[] = [];
  const canonical = new Map<string, string>();
  const usage = new Map<string, TypeUsage>();

  const ensureName = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const key = typeKey(trimmed);
    const existing = canonical.get(key);
    if (existing) return existing;
    canonical.set(key, trimmed);
    types.push(trimmed);
    usage.set(trimmed, { assets: 0, tables: 0 });
    return trimmed;
  };

  for (const name of library) ensureName(name);

  const uncategorized: TypeUsage = { assets: 0, tables: 0 };
  for (const table of tables) {
    const seen = new Set<string>();
    let hasUncategorized = false;
    for (const asset of table.assets) {
      const name = ensureName(asset.assetType);
      if (!name) {
        uncategorized.assets += 1;
        hasUncategorized = true;
        continue;
      }
      const stat = usage.get(name)!;
      stat.assets += 1;
      if (!seen.has(name)) {
        seen.add(name);
        stat.tables += 1;
      }
    }
    if (hasUncategorized) uncategorized.tables += 1;
  }

  return {
    types,
    usage: Object.fromEntries(usage),
    uncategorized,
  };
}

/** 把匹配 from 的资产类型改为 to（忽略大小写），返回新数组与实际修改条数 */
export function retypeAssets<T extends { assetType: string }>(
  assets: T[],
  from: string,
  to: string,
): { assets: T[]; changed: number } {
  if (!from.trim()) return { assets, changed: 0 };
  const key = typeKey(from);
  let changed = 0;
  const next = assets.map((asset) => {
    if (typeKey(asset.assetType) !== key) return asset;
    changed += 1;
    return { ...asset, assetType: to };
  });
  return { assets: changed > 0 ? next : assets, changed };
}
