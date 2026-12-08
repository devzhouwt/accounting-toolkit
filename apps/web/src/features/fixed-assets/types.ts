export interface FeatureCard {
  id: string;
  title: string;
  description: string;
  route: string;
  status: 'available' | 'coming-soon';
  icon?: string;
}

export interface TableMeta {
  id: string;
  name: string;
  year: number;
  sourceTableId: string | null;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
}

export interface AssetView {
  serial: number;
  name: string;
  assetType: string;
  lifeYears: number;
  salvageRate: number;
  price: number;
  salvage: number;
  depreciable: number;
  monthly: number;
  monthsElapsed: number;
  accumulated: number;
  currentMonth: number;
  netValue: number;
  purchaseDate: string;
  remark: string;
  visible: boolean;
}

export interface GridCell {
  t: string;
  raw?: string;
  align?: 'left' | 'center' | 'right';
  b?: boolean;
  muted?: boolean;
  aux?: boolean;
  colSpan?: number;
}

export interface GridRow {
  kind: 'title' | 'subtitle' | 'spacer' | 'summary' | 'header' | 'data';
  cells: GridCell[];
}

export interface SheetGrid {
  name: string;
  rows: GridRow[];
}

export interface ViewSummary {
  count: number;
  totalPrice: number;
  currentMonth: number;
  totalNetValue: number;
  months: number[];
}

export interface ViewResponse {
  table: TableMeta;
  asOf: string;
  activeType: string;
  availableTypes: string[];
  hasUncategorized: boolean;
  assets: AssetView[];
  summary: ViewSummary;
  chart: { months: string[]; values: number[] };
  sheets: SheetGrid[];
}

export interface AssetPayload {
  name: string;
  assetType: string;
  lifeYears: number;
  salvageRate: number;
  price: number;
  purchaseDate: string;
  remark: string;
}

export interface TablePayload {
  name: string;
  year: number;
  inheritFromTableId?: string | null;
}

export interface CreateTypeResult {
  name: string;
  types: string[];
}

export interface FixedAssetsApi {
  features(): Promise<{ features: FeatureCard[] }>;
  tables(): Promise<{ tables: TableMeta[] }>;
  createTable(body: TablePayload): Promise<{ table: TableMeta }>;
  renameTable(id: string, name: string): Promise<{ table: TableMeta }>;
  deleteTable(id: string): Promise<{ ok: boolean }>;
  openTable(id: string): Promise<{ table: TableMeta }>;
  view(id: string, asOf: string, assetType: string): Promise<ViewResponse>;
  addAsset(
    id: string,
    body: AssetPayload & { expectedUpdatedAt?: string },
    asOf: string,
    assetType: string,
  ): Promise<ViewResponse>;
  updateAsset(
    id: string,
    serial: number,
    body: AssetPayload & { expectedUpdatedAt?: string },
    asOf: string,
    assetType: string,
  ): Promise<ViewResponse>;
  deleteAsset(id: string, serial: number, asOf: string, assetType: string): Promise<ViewResponse>;
  createType(name: string): Promise<CreateTypeResult>;
  download(id: string, asOf: string): Promise<void>;
}
