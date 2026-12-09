export const ALL_TYPES = '全部类型';
export const UNCATEGORIZED = '未分类';

export interface AssetInput {
  name: string;
  assetType: string;
  lifeYears: number;
  salvageRate: number;
  price: number;
  purchaseDate: string;
  startMonth: string;
  remark: string;
}

export interface AssetRecord extends AssetInput {
  serial: number;
}

export interface AssetComputed {
  salvage: number;
  depreciable: number;
  monthly: number;
  monthsElapsed: number;
  accumulated: number;
  currentMonth: number;
  netValue: number;
}

export interface AssetView extends AssetRecord, AssetComputed {
  /** 购买月份 ≤ 快照月份 */
  purchased: boolean;
  /** 计入统计与图表：已采购且类型匹配筛选 */
  visible: boolean;
}

export interface FieldError {
  code: string;
  message: string;
}
