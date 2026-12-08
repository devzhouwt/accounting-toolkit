export const ALL_TYPES = '全部类型';
export const UNCATEGORIZED = '未分类';

export interface AssetInput {
  name: string;
  assetType: string;
  lifeYears: number;
  salvageRate: number;
  price: number;
  purchaseDate: string;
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
  visible: boolean;
}

export interface FieldError {
  code: string;
  message: string;
}
