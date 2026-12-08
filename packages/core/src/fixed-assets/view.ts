import {
  ALL_TYPES,
  UNCATEGORIZED,
  type AssetRecord,
  type AssetView,
} from './types';
import { calcAsset, fmtMoney, fmtRate, isVisible, monthlySchedule, round2 } from './depreciation';
import { clampAsOf } from './dates';
import { typeKey } from './asset-types';
import { AppError } from './errors';
import { SHEET_DETAIL, SHEET_MONTHLY } from './sheets';

export interface FixedAssetsTableMeta {
  id: string;
  name: string;
  year: number;
  sourceTableId: string | null;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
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
  table: FixedAssetsTableMeta;
  asOf: string;
  activeType: string;
  availableTypes: string[];
  hasUncategorized: boolean;
  assets: AssetView[];
  summary: ViewSummary;
  chart: { months: string[]; values: number[] };
  sheets: SheetGrid[];
}

const MONTH_LABELS = Array.from({ length: 12 }, (_v, i) => `${i + 1}月`);

interface Entry {
  col: number;
  span?: number;
  cell: GridCell;
}

function makeRow(kind: GridRow['kind'], width: number, entries: Entry[]): GridRow {
  const cells: Array<GridCell | null> = new Array(width).fill(null);
  const covered = new Set<number>();
  for (const entry of entries) {
    const span = entry.span ?? 1;
    cells[entry.col] = span > 1 ? { ...entry.cell, colSpan: span } : { ...entry.cell };
    for (let i = 1; i < span; i += 1) covered.add(entry.col + i);
  }
  for (let i = 0; i < width; i += 1) {
    if (!cells[i] && !covered.has(i)) cells[i] = { t: '' };
  }
  return { kind, cells: cells.filter((c): c is GridCell => c !== null) };
}

function moneyCell(value: number): GridCell {
  return { t: fmtMoney(value), raw: value.toFixed(2), align: 'right' };
}

export interface BuildViewInput {
  table: FixedAssetsTableMeta;
  assets: AssetRecord[];
  libraryTypes: string[];
  asOfParam?: string;
  typeParam?: string;
}

export function buildView(input: BuildViewInput): ViewResponse {
  const { table, assets, libraryTypes } = input;
  const asOf = clampAsOf(table.year, input.asOfParam);

  const usedTypes: string[] = [];
  for (const asset of assets) {
    const type = asset.assetType.trim();
    if (type) usedTypes.push(type);
  }

  const availableTypes: string[] = [];
  for (const name of [...libraryTypes, ...usedTypes]) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    if (!availableTypes.some((n) => typeKey(n) === typeKey(trimmed))) {
      availableTypes.push(trimmed);
    }
  }

  const hasUncategorized = assets.some((asset) => !asset.assetType.trim());
  const activeType = (input.typeParam ?? '').trim() || ALL_TYPES;
  if (
    activeType !== ALL_TYPES &&
    activeType !== UNCATEGORIZED &&
    !availableTypes.some((n) => n === activeType)
  ) {
    throw new AppError(400, 'INVALID_ASSET_TYPE', `资产类型不存在：${activeType}`);
  }

  const views: AssetView[] = assets.map((asset) => ({
    ...asset,
    ...calcAsset(asset, asOf),
    visible: isVisible(asset, asOf, activeType),
  }));
  const visible = views.filter((v) => v.visible);

  const schedules = new Map<number, ReturnType<typeof monthlySchedule>>();
  for (const asset of visible) {
    schedules.set(asset.serial, monthlySchedule(asset, table.year));
  }

  const months = new Array<number>(12).fill(0);
  for (const schedule of schedules.values()) {
    schedule.amounts.forEach((value, idx) => {
      months[idx] += value;
    });
  }
  for (let i = 0; i < months.length; i += 1) months[i] = round2(months[i]);

  const summary: ViewSummary = {
    count: visible.length,
    totalPrice: round2(visible.reduce((sum, a) => sum + a.price, 0)),
    currentMonth: round2(visible.reduce((sum, a) => sum + a.currentMonth, 0)),
    totalNetValue: round2(visible.reduce((sum, a) => sum + a.netValue, 0)),
    months,
  };

  return {
    table,
    asOf,
    activeType,
    availableTypes,
    hasUncategorized,
    assets: views,
    summary,
    chart: { months: MONTH_LABELS, values: months },
    sheets: [
      buildDetailGrid(visible, months, asOf),
      buildMonthlyGrid(table, visible, schedules),
    ],
  };
}

function buildDetailGrid(
  visible: AssetView[],
  months: number[],
  asOf: string,
): SheetGrid {
  const W = 16;
  const rows: GridRow[] = [];

  rows.push(
    makeRow('title', W, [
      { col: 0, span: W, cell: { t: '固定资产折旧表', b: true, align: 'center' } },
    ]),
  );
  rows.push(
    makeRow('subtitle', W, [
      { col: 0, span: W, cell: { t: 'Depreciation table of fixed assets', align: 'center' } },
    ]),
  );
  rows.push(makeRow('spacer', W, []));
  rows.push(
    makeRow('summary', W, [
      { col: 1, cell: { t: '查看日期', b: true } },
      { col: 2, span: 4, cell: { t: asOf, align: 'center' } },
    ]),
  );
  rows.push(
    makeRow('summary', W, [
      { col: 1, cell: { t: '资产数量', b: true } },
      { col: 2, cell: { t: String(visible.length), align: 'center' } },
      { col: 3, cell: { t: '购买原价', b: true } },
      { col: 4, cell: moneyCell(visible.reduce((sum, a) => sum + a.price, 0)) },
    ]),
  );
  rows.push(makeRow('spacer', W, []));
  rows.push(
    makeRow('summary', W, [
      { col: 1, cell: { t: '本月折旧', b: true } },
      { col: 2, cell: moneyCell(visible.reduce((sum, a) => sum + a.currentMonth, 0)) },
      { col: 3, cell: { t: '当前净值', b: true } },
      { col: 4, cell: moneyCell(visible.reduce((sum, a) => sum + a.netValue, 0)) },
    ]),
  );
  rows.push(makeRow('spacer', W, []));

  const headers = [
    '序号', '固定资产', '资产类型', '折旧年限', '残值率', '原价', '残值', '购买日期',
    '月折旧额', '本月折旧额', '累计折旧额', '净值', '备注', '', '月份', '月度折旧',
  ];
  rows.push(
    makeRow('header', W, headers.map((label, col) => ({
      col,
      cell: { t: label, b: true, align: 'center' },
    }))),
  );

  const rowCount = Math.max(visible.length, 12);
  for (let i = 0; i < rowCount; i += 1) {
    const asset = visible[i];
    const monthLabel = i < 12 ? MONTH_LABELS[i] : '';
    const monthValue = i < 12 ? months[i] : 0;
    const entries: Entry[] = [];

    if (asset) {
      entries.push(
        { col: 0, cell: { t: String(asset.serial), raw: String(asset.serial), align: 'center' } },
        { col: 1, cell: { t: asset.name, align: 'left' } },
        {
          col: 2,
          cell: {
            t: asset.assetType || UNCATEGORIZED,
            align: 'center',
            muted: !asset.assetType,
          },
        },
        { col: 3, cell: { t: String(asset.lifeYears), raw: String(asset.lifeYears), align: 'center' } },
        { col: 4, cell: { t: fmtRate(asset.salvageRate), align: 'center' } },
        { col: 5, cell: moneyCell(asset.price) },
        { col: 6, cell: moneyCell(asset.salvage) },
        { col: 7, cell: { t: asset.purchaseDate, align: 'center' } },
        { col: 8, cell: moneyCell(asset.monthly) },
        { col: 9, cell: moneyCell(asset.currentMonth) },
        { col: 10, cell: moneyCell(asset.accumulated) },
        { col: 11, cell: moneyCell(asset.netValue) },
        { col: 12, cell: { t: asset.remark || '', align: 'left' } },
      );
    }

    entries.push(
      { col: 13, cell: { t: '' } },
      { col: 14, cell: { t: monthLabel, align: 'center' } },
      { col: 15, cell: moneyCell(monthValue) },
    );
    rows.push(makeRow('data', W, entries));
  }

  return { name: SHEET_DETAIL, rows };
}

function buildMonthlyGrid(
  table: FixedAssetsTableMeta,
  visible: AssetView[],
  schedules: Map<number, ReturnType<typeof monthlySchedule>>,
): SheetGrid {
  const W = 5 + 24;
  const rows: GridRow[] = [];

  rows.push(
    makeRow('title', W, [
      { col: 0, span: W, cell: { t: '每月折旧额', b: true, align: 'center' } },
    ]),
  );
  rows.push(
    makeRow('summary', W, [
      { col: 1, cell: { t: '当前年份', b: true } },
      { col: 2, cell: { t: String(table.year), align: 'center' } },
    ]),
  );

  const headerEntries: Entry[] = ['序号', '固定资产', '可折旧金额', '月折旧额', '购买日期'].map(
    (label, col) => ({ col, cell: { t: label, b: true, align: 'center' } }),
  );
  MONTH_LABELS.forEach((label, m) => {
    headerEntries.push({
      col: 5 + m * 2,
      span: 2,
      cell: { t: label, b: true, align: 'center' },
    });
  });
  rows.push(makeRow('header', W, headerEntries));

  for (const asset of visible) {
    const schedule = schedules.get(asset.serial)!;
    const entries: Entry[] = [
      { col: 0, cell: { t: String(asset.serial), raw: String(asset.serial), align: 'center' } },
      { col: 1, cell: { t: asset.name, align: 'left' } },
      { col: 2, cell: moneyCell(asset.depreciable) },
      { col: 3, cell: moneyCell(asset.monthly) },
      { col: 4, cell: { t: asset.purchaseDate, align: 'center' } },
    ];
    MONTH_LABELS.forEach((_label, m) => {
      const passed = schedule.passedMonths[m];
      entries.push(
        {
          col: 5 + m * 2,
          cell: {
            t: passed === null ? '' : String(passed),
            raw: passed === null ? '' : String(passed),
            align: 'center',
            aux: true,
          },
        },
        { col: 6 + m * 2, cell: moneyCell(schedule.amounts[m]) },
      );
    });
    rows.push(makeRow('data', W, entries));
  }

  return { name: SHEET_MONTHLY, rows };
}
