import {
  AppError,
  SEED_ASSET_TYPES,
  SEED_ASSETS,
  buildView,
  normalizeAsOf,
  defaultStartMonth,
  isFullyDepreciated,
  pad2,
  todayYM,
  typeKey,
  validateAssetInput,
  validateTypeName,
  type AssetInput,
  type AssetRecord,
  type ViewResponse,
} from '@kbc/core';
import type { FeatureCard, FixedAssetsApi, TableMeta } from './types';

const STORAGE_KEY = 'kbc:fixed-assets:v1';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const FEATURE_CARDS: FeatureCard[] = [
  {
    id: 'fixed-assets',
    title: '固定资产折旧',
    description: '只读查看折旧明细与月度折旧，表单维护资产。',
    route: '/fixed-assets',
    status: 'available',
    icon: 'calculator',
  },
  {
    id: 'inventory-cost',
    title: '库存成本',
    description: '库龄、跌价准备与成本倒算。',
    route: '/inventory-cost',
    status: 'coming-soon',
    icon: 'appstore',
  },
  {
    id: 'loan-calc',
    title: '贷款还款测算',
    description: '等额本息、等额本金与提前还款对比。',
    route: '/loan-calc',
    status: 'coming-soon',
    icon: 'line-chart',
  },
];

interface StoredTable extends TableMeta {
  assets: AssetRecord[];
}

interface TypeEntry {
  name: string;
  createdAt: string;
}

interface StoredState {
  version: 1;
  tables: StoredTable[];
  types: TypeEntry[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function storage(): Storage {
  try {
    return window.localStorage;
  } catch {
    throw new AppError(500, 'STORAGE_UNAVAILABLE', '当前浏览器不支持本地存储');
  }
}

function seedState(): StoredState {
  const d = new Date();
  const year = d.getFullYear();
  const id = `t_${year}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${Math.random()
    .toString(16)
    .slice(2, 8)
    .padEnd(6, '0')}`;
  const now = nowIso();
  return {
    version: 1,
    tables: [
      {
        id,
        name: `固定资产折旧表-${year}`,
        year,
        sourceTableId: null,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        assets: SEED_ASSETS.map((asset, index) => ({ ...asset, serial: index + 1 })),
      },
    ],
    types: SEED_ASSET_TYPES.map((name) => ({ name, createdAt: now })),
  };
}

function loadState(): StoredState {
  const store = storage();
  const raw = store.getItem(STORAGE_KEY);
  if (raw === null) {
    const seeded = seedState();
    saveState(seeded);
    return seeded;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError(500, 'STORAGE_CORRUPT', '浏览器本地数据无法解析，请清理站点数据后重试');
  }
  const state = parsed as StoredState;
  if (
    !state ||
    state.version !== 1 ||
    !Array.isArray(state.tables) ||
    !Array.isArray(state.types)
  ) {
    throw new AppError(500, 'STORAGE_CORRUPT', '浏览器本地数据格式不正确');
  }
  // 旧存档没有 startMonth，按「购买次月」补齐后落盘，避免每次加载重复扫描
  let backfilled = false;
  for (const table of state.tables) {
    for (let i = 0; i < table.assets.length; i += 1) {
      const asset = table.assets[i];
      if (!asset.startMonth) {
        table.assets[i] = { ...asset, startMonth: defaultStartMonth(asset.purchaseDate) };
        backfilled = true;
      }
    }
  }
  if (backfilled) saveState(state);
  return state;
}

function saveState(state: StoredState): void {
  try {
    storage().setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    throw new AppError(500, 'STORAGE_FULL', '浏览器本地存储写入失败（可能空间不足）');
  }
}

function metaOf(table: StoredTable): TableMeta {
  const { assets: _assets, ...meta } = table;
  return meta;
}

function findTable(state: StoredState, id: string): StoredTable {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new AppError(404, 'TABLE_NOT_FOUND', '表格不存在');
  }
  const table = state.tables.find((t) => t.id === id);
  if (!table) throw new AppError(404, 'TABLE_NOT_FOUND', '表格不存在');
  return table;
}

function newTableId(tables: StoredTable[]): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `t_${stamp}_${Math.random().toString(16).slice(2, 8).padEnd(6, '0')}`;
    if (!tables.some((t) => t.id === id)) return id;
  }
  throw new AppError(500, 'ID_GENERATION_FAILED', '无法生成表格 ID');
}

function libraryNames(state: StoredState): string[] {
  return state.types.map((t) => t.name);
}

function usedNames(state: StoredState): string[] {
  const names: string[] = [];
  for (const table of state.tables) {
    for (const asset of table.assets) {
      if (asset.assetType.trim()) names.push(asset.assetType);
    }
  }
  return names;
}

function unionTypeNames(library: string[], used: string[]): string[] {
  const result: string[] = [];
  for (const name of [...library, ...used]) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    if (!result.some((n) => typeKey(n) === typeKey(trimmed))) result.push(trimmed);
  }
  return result;
}

function typeExistsIn(state: StoredState, name: string): boolean {
  return unionTypeNames(libraryNames(state), usedNames(state)).some(
    (t) => typeKey(t) === typeKey(name),
  );
}

function ensureTypeInLibraryIn(state: StoredState, name: string): void {
  if (state.types.some((t) => typeKey(t.name) === typeKey(name))) return;
  state.types.push({ name, createdAt: nowIso() });
}

function assetPayload(raw: Record<string, unknown>): AssetInput {
  const validation = validateAssetInput(raw);
  if (!validation.ok) {
    throw new AppError(
      400,
      validation.errors[0].code,
      validation.errors.map((e) => e.message).join('；'),
    );
  }
  return validation.value;
}

function checkVersion(table: StoredTable, expected: unknown): void {
  if (typeof expected === 'string' && expected && expected !== table.updatedAt) {
    throw new AppError(409, 'VERSION_CONFLICT', '表格已被其他窗口修改，请刷新后重试');
  }
}

function buildViewFor(
  state: StoredState,
  table: StoredTable,
  asOf?: string,
  assetType?: string,
): ViewResponse {
  return buildView({
    table: metaOf(table),
    assets: table.assets,
    libraryTypes: libraryNames(state),
    asOfParam: asOf,
    typeParam: assetType,
  });
}

function parseTableInput(body: { name?: string; year?: number }): { name: string; year: number } {
  const name = String(body.name ?? '').trim();
  if (!name || name.length > 50) {
    throw new AppError(400, 'INVALID_TABLE_NAME', '表格名称须为 1–50 个字');
  }
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new AppError(400, 'INVALID_YEAR', '默认年度须为 2000–2100 的整数');
  }
  return { name, year };
}

export const staticApi: FixedAssetsApi = {
  features: async () => ({ features: FEATURE_CARDS }),

  tables: async () => {
    const state = loadState();
    const tables = state.tables
      .map(metaOf)
      .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt));
    return { tables };
  },

  createTable: async (body) => {
    const { name, year } = parseTableInput(body);
    const state = loadState();
    if (state.tables.some((table) => table.name.trim() === name)) {
      throw new AppError(409, 'TABLE_NAME_DUPLICATE', `已存在同名表格「${name}」`);
    }
    const inherit = body.inheritFromTableId || null;
    let inherited: AssetInput[] = [];
    if (inherit) {
      const source = findTable(state, inherit);
      const today = todayYM();
      inherited = source.assets
        .filter((asset) => !isFullyDepreciated(asset, today))
        .map(({ serial: _serial, ...rest }) => rest);
      for (const asset of inherited) {
        if (asset.assetType) ensureTypeInLibraryIn(state, asset.assetType);
      }
    }
    const now = nowIso();
    const table: StoredTable = {
      id: newTableId(state.tables),
      name,
      year,
      sourceTableId: inherit,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      assets: inherited.map((asset, index) => ({ ...asset, serial: index + 1 })),
    };
    state.tables.push(table);
    saveState(state);
    return { table: metaOf(table) };
  },

  renameTable: async (id, name) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 50) {
      throw new AppError(400, 'INVALID_TABLE_NAME', '表格名称须为 1–50 个字');
    }
    const state = loadState();
    const table = findTable(state, id);
    if (state.tables.some((item) => item.id !== id && item.name.trim() === trimmed)) {
      throw new AppError(409, 'TABLE_NAME_DUPLICATE', `已存在同名表格「${trimmed}」`);
    }
    table.name = trimmed;
    table.updatedAt = nowIso();
    saveState(state);
    return { table: metaOf(table) };
  },

  deleteTable: async (id) => {
    const state = loadState();
    findTable(state, id);
    state.tables = state.tables.filter((t) => t.id !== id);
    saveState(state);
    return { ok: true };
  },

  openTable: async (id) => {
    const state = loadState();
    const table = findTable(state, id);
    table.lastOpenedAt = nowIso();
    saveState(state);
    return { table: metaOf(table) };
  },

  view: async (id, asOf, assetType) => {
    const state = loadState();
    const table = findTable(state, id);
    return buildViewFor(state, table, asOf, assetType);
  },

  addAsset: async (id, body, asOf, assetType) => {
    const state = loadState();
    const table = findTable(state, id);
    checkVersion(table, body.expectedUpdatedAt);
    const asset = assetPayload(body as unknown as Record<string, unknown>);
    if (!typeExistsIn(state, asset.assetType)) {
      throw new AppError(400, 'ASSET_TYPE_NOT_FOUND', '资产类型不存在，请先新建该类型');
    }
    ensureTypeInLibraryIn(state, asset.assetType);
    table.assets.push({ ...asset, serial: table.assets.length + 1 });
    table.updatedAt = nowIso();
    saveState(state);
    return buildViewFor(state, table, asOf, assetType);
  },

  updateAsset: async (id, serial, body, asOf, assetType) => {
    const state = loadState();
    const table = findTable(state, id);
    checkVersion(table, body.expectedUpdatedAt);
    const asset = assetPayload(body as unknown as Record<string, unknown>);
    if (!typeExistsIn(state, asset.assetType)) {
      throw new AppError(400, 'ASSET_TYPE_NOT_FOUND', '资产类型不存在，请先新建该类型');
    }
    ensureTypeInLibraryIn(state, asset.assetType);
    const index = table.assets.findIndex((item) => item.serial === serial);
    if (index < 0) throw new AppError(404, 'ASSET_NOT_FOUND', '资产不存在');
    table.assets[index] = { ...asset, serial };
    table.updatedAt = nowIso();
    saveState(state);
    return buildViewFor(state, table, asOf, assetType);
  },

  deleteAsset: async (id, serial, asOf, assetType) => {
    const state = loadState();
    const table = findTable(state, id);
    const next = table.assets.filter((item) => item.serial !== serial);
    if (next.length === table.assets.length) {
      throw new AppError(404, 'ASSET_NOT_FOUND', '资产不存在');
    }
    table.assets = next.map((asset, index) => ({ ...asset, serial: index + 1 }));
    table.updatedAt = nowIso();
    saveState(state);
    return buildViewFor(state, table, asOf, assetType);
  },

  createType: async (name) => {
    const validation = validateTypeName(name);
    if (!validation.ok) {
      throw new AppError(400, validation.errors[0].code, validation.errors[0].message);
    }
    const state = loadState();
    const value = validation.value;
    if (typeExistsIn(state, value)) {
      throw new AppError(409, 'ASSET_TYPE_DUPLICATE', '该资产类型已存在');
    }
    state.types.push({ name: value, createdAt: nowIso() });
    saveState(state);
    return { name: value, types: unionTypeNames(libraryNames(state), usedNames(state)) };
  },

  download: async (id, asOf) => {
    const state = loadState();
    const table = findTable(state, id);
    const { buildWorkbookBuffer } = await import('@kbc/core/workbook');
    const buffer = await buildWorkbookBuffer(
      { name: table.name, year: table.year },
      table.assets,
      normalizeAsOf(table.year, asOf),
    );
    const bytes = new Uint8Array(buffer.length);
    bytes.set(buffer);
    const blob = new Blob([bytes], { type: XLSX_MIME });
    const url = URL.createObjectURL(blob);
    const duplicate = state.tables.some((t) => t.id !== table.id && t.name === table.name);
    const safeName =
      table.name.replace(/[\\/:*?"<>|\r\n\t]/g, '-').trim() || '固定资产折旧表';
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeName}${duplicate ? `-${table.year}` : ''}.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
