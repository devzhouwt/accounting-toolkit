export const ALL_TYPES = '全部类型';
export const UNCATEGORIZED = '未分类';

export interface AssetInput {
  name: string;
  assetType: string;
  /** 总折旧月（如 3 年为 36） */
  totalMonths: number;
  salvageRate: number;
  price: number;
  purchaseDate: string;
  startMonth: string;
  remark: string;
}

export interface AssetRecord extends AssetInput {
  serial: number;
}

/** 批量修改时允许出现的字段；undefined 表示保持原值 */
export interface AssetPatch {
  assetType?: string;
  totalMonths?: number;
  salvageRate?: number;
  price?: number;
  purchaseDate?: string;
  startMonth?: string;
  remark?: string;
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
