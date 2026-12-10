import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  SEED_ASSET_TYPES,
  UNCATEGORIZED,
  defaultStartMonth,
  deleteAssetsBySerials,
  isFullyDepreciated,
  pad2,
  patchChangesAsset,
  retypeAssets,
  summarizeAssetTypes,
  todayYM,
  typeKey,
  validatePatchedAsset,
  type AssetInput,
  type AssetPatch,
  type AssetRecord,
  type AssetTypeSummary,
} from '@kbc/core';
import {
  TYPES_FILE,
  TABLES_DIR,
  tableBackupDir,
  tableFile,
  exists,
  fileStamp,
  nowIso,
} from '../../data-paths';
import { ApiError, notFound } from '../../errors';
import {
  loadAssetFile,
  loadIndex,
  loadTypesFile,
  saveAssetFile,
  saveIndex,
  saveTypesFile,
  type TableMeta,
} from './model';
import { readLegacyAssets } from './legacy';

const BACKUP_KEEP = 20;
const BACKUP_STAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

export function newTableId(existing: TableMeta[]): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `t_${stamp}_${randomBytes(3).toString('hex')}`;
    if (!existing.some((t) => t.id === id)) return id;
  }
  throw new ApiError(500, 'ID_GENERATION_FAILED', '无法生成表格 ID');
}

export async function listTables(): Promise<TableMeta[]> {
  const index = await loadIndex();
  return [...index.tables].sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt));
}

export async function getTable(id: string): Promise<TableMeta> {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw notFound('表格不存在');
  const index = await loadIndex();
  const table = index.tables.find((t) => t.id === id);
  if (!table) throw notFound('表格不存在');
  return table;
}

export async function readAssets(id: string): Promise<AssetRecord[]> {
  const file = tableFile(id);
  const hasJson = await exists(file);
  const data = hasJson ? await loadAssetFile(file) : null;
  if (!data) {
    if (hasJson) throw new ApiError(500, 'FILE_CORRUPT', `表格数据无法解析：${id}`);
    const legacy = path.join(TABLES_DIR, `${id}.xlsx`);
    if (!(await exists(legacy))) {
      throw new ApiError(500, 'FILE_CORRUPT', '表格数据缺失，请从备份恢复');
    }
    const inputs = await readLegacyAssets(legacy);
    const migrated: AssetRecord[] = inputs.map((asset, index) => ({
      ...asset,
      serial: index + 1,
    }));
    await saveAssetFile(file, migrated);
    console.log(`[fixed-assets] 已将旧版表格 ${id}.xlsx 迁移为 ${id}.json`);
    return migrated;
  }
  return data.assets.map((asset) =>
    asset.startMonth ? asset : { ...asset, startMonth: defaultStartMonth(asset.purchaseDate) },
  );
}

export async function backupTableFile(id: string): Promise<void> {
  const file = tableFile(id);
  if (!(await exists(file))) return;
  const dir = tableBackupDir(id);
  await fs.mkdir(dir, { recursive: true });
  const dest = path.join(dir, `${fileStamp()}.json`);
  await fs.copyFile(file, dest);
  const entries = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  const overflow = entries.length - BACKUP_KEEP;
  for (let i = 0; i < overflow; i += 1) {
    await fs.unlink(path.join(dir, entries[i]));
  }
}

async function updateTableInIndex(
  id: string,
  patch: (table: TableMeta) => TableMeta,
): Promise<TableMeta> {
  const index = await loadIndex();
  const idx = index.tables.findIndex((t) => t.id === id);
  if (idx < 0) throw notFound('表格不存在');
  index.tables[idx] = patch(index.tables[idx]);
  await saveIndex(index);
  return index.tables[idx];
}

export interface BackupEntry {
  stamp: string;
  createdAt: string;
  assets: number;
}

export async function listTableBackups(tableId: string): Promise<BackupEntry[]> {
  const dir = tableBackupDir(tableId);
  let names: string[];
  try {
    names = (await fs.readdir(dir)).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  const entries: BackupEntry[] = [];
  for (const name of names) {
    const stamp = name.slice(0, -'.json'.length);
    if (!BACKUP_STAMP_RE.test(stamp)) continue;
    const file = path.join(dir, name);
    try {
      const data = await loadAssetFile(file);
      if (!data) continue;
      const stat = await fs.stat(file);
      entries.push({ stamp, createdAt: stat.mtime.toISOString(), assets: data.assets.length });
    } catch (err) {
      console.warn(`[fixed-assets] 跳过无法解析的备份 ${name}:`, (err as Error).message);
    }
  }
  return entries.sort((a, b) => b.stamp.localeCompare(a.stamp));
}

export async function restoreTableBackup(table: TableMeta, stamp: string): Promise<TableMeta> {
  if (!BACKUP_STAMP_RE.test(stamp)) throw notFound('备份不存在');
  const file = path.join(tableBackupDir(table.id), `${stamp}.json`);
  if (!(await exists(file))) throw notFound('备份不存在');
  const data = await loadAssetFile(file);
  if (!data) throw new ApiError(500, 'BACKUP_CORRUPT', '备份文件无法解析，无法恢复');
  return writeAssets(table, data.assets);
}

export async function writeAssets(
  table: TableMeta,
  assets: AssetInput[],
): Promise<TableMeta> {
  await backupTableFile(table.id);
  const normalized: AssetRecord[] = assets.map((a, i) => ({ ...a, serial: i + 1 }));
  await saveAssetFile(tableFile(table.id), normalized);
  return updateTableInIndex(table.id, (t) => ({ ...t, updatedAt: nowIso() }));
}

export async function ensureTypeFile(): Promise<void> {
  if (await exists(TYPES_FILE)) return;
  const now = nowIso();
  const names: string[] = [...SEED_ASSET_TYPES];
  const index = await loadIndex();
  for (const table of index.tables) {
    try {
      const assets = await readAssets(table.id);
      for (const asset of assets) {
        if (asset.assetType) names.push(asset.assetType);
      }
    } catch (err) {
      console.warn(`[fixed-assets] 跳过无法解析的表格 ${table.id}:`, (err as Error).message);
    }
  }
  const unique: string[] = [];
  for (const name of names) {
    if (!unique.some((n) => typeKey(n) === typeKey(name))) unique.push(name);
  }
  await saveTypesFile({
    version: 1,
    types: unique.map((name) => ({ name, createdAt: now })),
  });
}

export async function getTypeLibrary(): Promise<string[]> {
  await ensureTypeFile();
  const file = await loadTypesFile();
  return file.types.map((t) => t.name);
}

export async function usedTypesAcrossTables(): Promise<string[]> {
  const index = await loadIndex();
  const names: string[] = [];
  for (const table of index.tables) {
    try {
      const assets = await readAssets(table.id);
      for (const asset of assets) {
        if (asset.assetType) names.push(asset.assetType);
      }
    } catch (err) {
      console.warn(`[fixed-assets] 跳过无法解析的表格 ${table.id}:`, (err as Error).message);
    }
  }
  return names;
}

export async function hasUncategorizedAssets(): Promise<boolean> {
  const index = await loadIndex();
  for (const table of index.tables) {
    try {
      const assets = await readAssets(table.id);
      if (assets.some((asset) => !asset.assetType.trim())) return true;
    } catch (err) {
      console.warn(`[fixed-assets] 跳过无法解析的表格 ${table.id}:`, (err as Error).message);
    }
  }
  return false;
}

export function unionTypeNames(library: string[], used: string[]): string[] {
  const result: string[] = [];
  for (const name of [...library, ...used]) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    if (!result.some((n) => typeKey(n) === typeKey(trimmed))) result.push(trimmed);
  }
  return result;
}

export async function typeExists(name: string): Promise<boolean> {
  const library = await getTypeLibrary();
  const used = await usedTypesAcrossTables();
  return [...library, ...used].some((t) => typeKey(t) === typeKey(name));
}

export async function ensureTypeInLibrary(name: string): Promise<void> {
  const file = await loadTypesFile();
  if (file.types.some((t) => typeKey(t.name) === typeKey(name))) return;
  file.types.push({ name, createdAt: nowIso() });
  await saveTypesFile(file);
}

export async function createAssetType(name: string): Promise<string[]> {
  const library = await getTypeLibrary();
  const used = await usedTypesAcrossTables();
  if ([...library, ...used].some((t) => typeKey(t) === typeKey(name))) {
    throw new ApiError(409, 'ASSET_TYPE_DUPLICATE', '该资产类型已存在');
  }
  const file = await loadTypesFile();
  file.types.push({ name, createdAt: nowIso() });
  await saveTypesFile(file);
  return unionTypeNames(
    file.types.map((t) => t.name),
    used,
  );
}

export async function getTypeSummary(): Promise<AssetTypeSummary> {
  const library = await getTypeLibrary();
  const index = await loadIndex();
  const tables: { assets: AssetRecord[] }[] = [];
  for (const table of index.tables) {
    try {
      tables.push({ assets: await readAssets(table.id) });
    } catch (err) {
      console.warn(`[fixed-assets] 跳过无法解析的表格 ${table.id}:`, (err as Error).message);
    }
  }
  return summarizeAssetTypes(library, tables);
}

export interface RenameTypeResult {
  oldName: string;
  name: string;
  assets: number;
  tables: number;
  summary: AssetTypeSummary;
}

export async function renameAssetType(
  oldName: string,
  newName: string,
): Promise<RenameTypeResult> {
  const before = await getTypeSummary();
  const canonicalOld = before.types.find((name) => typeKey(name) === typeKey(oldName));
  if (!canonicalOld) throw new ApiError(404, 'ASSET_TYPE_NOT_FOUND', '资产类型不存在');
  if (
    before.types.some(
      (name) =>
        typeKey(name) === typeKey(newName) && typeKey(name) !== typeKey(canonicalOld),
    )
  ) {
    throw new ApiError(409, 'ASSET_TYPE_DUPLICATE', '该资产类型已存在');
  }

  const index = await loadIndex();
  let assetsChanged = 0;
  let tablesChanged = 0;
  for (const table of index.tables) {
    const assets = await readAssets(table.id);
    const { assets: next, changed } = retypeAssets(assets, canonicalOld, newName);
    if (changed > 0) {
      await writeAssets(table, next);
      assetsChanged += changed;
      tablesChanged += 1;
    }
  }

  const file = await loadTypesFile();
  let found = false;
  for (const entry of file.types) {
    if (typeKey(entry.name) === typeKey(canonicalOld)) {
      entry.name = newName;
      found = true;
    }
  }
  const deduped: typeof file.types = [];
  for (const entry of file.types) {
    if (!deduped.some((item) => typeKey(item.name) === typeKey(entry.name))) {
      deduped.push(entry);
    }
  }
  if (!found) deduped.push({ name: newName, createdAt: nowIso() });
  await saveTypesFile({ ...file, types: deduped });

  return {
    oldName: canonicalOld,
    name: newName,
    assets: assetsChanged,
    tables: tablesChanged,
    summary: await getTypeSummary(),
  };
}

export interface DeleteTypeResult {
  removed: string;
  /** 替换后的类型名；空字符串表示未分类 */
  replacement: string;
  assets: number;
  tables: number;
  summary: AssetTypeSummary;
}

export async function deleteAssetType(
  oldName: string,
  replacement: string,
): Promise<DeleteTypeResult> {
  const before = await getTypeSummary();
  const canonicalOld = before.types.find((name) => typeKey(name) === typeKey(oldName));
  if (!canonicalOld) throw new ApiError(404, 'ASSET_TYPE_NOT_FOUND', '资产类型不存在');

  const usage = before.usage[canonicalOld]?.assets ?? 0;
  if (usage > 0 && !replacement) {
    throw new ApiError(
      409,
      'ASSET_TYPE_IN_USE',
      `该类型正被 ${usage} 条资产使用，请选择替换类型`,
    );
  }

  let target = '';
  if (usage > 0) {
    if (replacement === UNCATEGORIZED) {
      target = '';
    } else {
      const canonicalReplacement = before.types.find(
        (name) =>
          typeKey(name) === typeKey(replacement) && typeKey(name) !== typeKey(canonicalOld),
      );
      if (!canonicalReplacement) {
        throw new ApiError(400, 'INVALID_REPLACEMENT', '替换类型不存在');
      }
      target = canonicalReplacement;
    }
  }

  const index = await loadIndex();
  let assetsChanged = 0;
  let tablesChanged = 0;
  for (const table of index.tables) {
    const assets = await readAssets(table.id);
    const { assets: next, changed } = retypeAssets(assets, canonicalOld, target);
    if (changed > 0) {
      await writeAssets(table, next);
      assetsChanged += changed;
      tablesChanged += 1;
    }
  }

  const file = await loadTypesFile();
  await saveTypesFile({
    ...file,
    types: file.types.filter((entry) => typeKey(entry.name) !== typeKey(canonicalOld)),
  });

  return {
    removed: canonicalOld,
    replacement: target,
    assets: assetsChanged,
    tables: tablesChanged,
    summary: await getTypeSummary(),
  };
}

export async function updateAssetsBatch(
  table: TableMeta,
  serials: number[],
  patch: AssetPatch,
): Promise<TableMeta> {
  const assets = await readAssets(table.id);
  const serialSet = new Set(serials);
  const missing = serials.filter((serial) => !assets.some((asset) => asset.serial === serial));
  if (missing.length > 0) {
    throw new ApiError(404, 'ASSET_NOT_FOUND', `资产不存在：${missing.join('、')}`);
  }

  let changed = false;
  const errors: string[] = [];
  const next = assets.map((asset) => {
    if (!serialSet.has(asset.serial)) return asset;
    const validation = validatePatchedAsset(asset, patch);
    if (!validation.ok) {
      errors.push(`#${asset.serial}：${validation.errors[0].message}`);
      return asset;
    }
    if (patchChangesAsset(asset, patch)) changed = true;
    return validation.value;
  });

  if (errors.length > 0) {
    throw new ApiError(400, 'BATCH_UPDATE_INVALID', `批量修改校验失败：${errors.join('；')}`);
  }
  if (!changed) return table;
  return writeAssets(table, next);
}

export async function deleteAssetsBatch(
  table: TableMeta,
  serials: number[],
): Promise<TableMeta> {
  const assets = await readAssets(table.id);
  const { assets: next, missing } = deleteAssetsBySerials(assets, serials);
  if (missing.length > 0) {
    throw new ApiError(404, 'ASSET_NOT_FOUND', `资产不存在：${missing.join('、')}`);
  }
  return writeAssets(table, next);
}

export interface CreateTableInput {
  name: string;
  year: number;
  inheritFromTableId?: string | null;
}

export async function createTable(input: CreateTableInput): Promise<TableMeta> {
  const index = await loadIndex();
  const name = input.name.trim();
  if (index.tables.some((table) => table.name.trim() === name)) {
    throw new ApiError(409, 'TABLE_NAME_DUPLICATE', `已存在同名表格「${name}」`);
  }
  const now = nowIso();
  const id = newTableId(index.tables);

  let inherited: AssetInput[] = [];
  if (input.inheritFromTableId) {
    const source = index.tables.find((t) => t.id === input.inheritFromTableId);
    if (!source) throw notFound('继承来源表格不存在');
    const sourceAssets = await readAssets(source.id);
    const today = todayYM();
    inherited = sourceAssets
      .filter((asset) => !isFullyDepreciated(asset, today))
      .map(({ serial: _serial, ...rest }) => rest);
    for (const asset of inherited) {
      if (asset.assetType) await ensureTypeInLibrary(asset.assetType);
    }
  }

  const table: TableMeta = {
    id,
    name,
    year: input.year,
    sourceTableId: input.inheritFromTableId ?? null,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
  };

  await fs.mkdir(TABLES_DIR, { recursive: true });
  await saveAssetFile(
    tableFile(id),
    inherited.map((a, i) => ({ ...a, serial: i + 1 })),
  );

  index.tables.push(table);
  await saveIndex(index);
  return table;
}

export interface CreateTableFromAssetsInput {
  name: string;
  year: number;
  assets: AssetInput[];
}

export async function createTableFromAssets(
  input: CreateTableFromAssetsInput,
): Promise<TableMeta> {
  const index = await loadIndex();
  const name = input.name.trim();
  if (index.tables.some((table) => table.name.trim() === name)) {
    throw new ApiError(409, 'TABLE_NAME_DUPLICATE', `已存在同名表格「${name}」`);
  }
  for (const asset of input.assets) {
    if (asset.assetType) await ensureTypeInLibrary(asset.assetType);
  }
  const now = nowIso();
  const table: TableMeta = {
    id: newTableId(index.tables),
    name,
    year: input.year,
    sourceTableId: null,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
  };

  await fs.mkdir(TABLES_DIR, { recursive: true });
  await saveAssetFile(
    tableFile(table.id),
    input.assets.map((asset, i) => ({ ...asset, serial: i + 1 })),
  );

  index.tables.push(table);
  await saveIndex(index);
  return table;
}

export async function renameTable(id: string, name: string): Promise<TableMeta> {
  const index = await loadIndex();
  const idx = index.tables.findIndex((t) => t.id === id);
  if (idx < 0) throw notFound('表格不存在');
  const trimmed = name.trim();
  if (index.tables.some((t) => t.id !== id && t.name.trim() === trimmed)) {
    throw new ApiError(409, 'TABLE_NAME_DUPLICATE', `已存在同名表格「${trimmed}」`);
  }
  index.tables[idx] = { ...index.tables[idx], name: trimmed, updatedAt: nowIso() };
  await saveIndex(index);
  return index.tables[idx];
}

export async function touchTable(id: string): Promise<TableMeta> {
  return updateTableInIndex(id, (t) => ({ ...t, lastOpenedAt: nowIso() }));
}

export async function deleteTable(id: string): Promise<void> {
  const index = await loadIndex();
  const idx = index.tables.findIndex((t) => t.id === id);
  if (idx < 0) throw notFound('表格不存在');
  await backupTableFile(id);
  const file = tableFile(id);
  if (await exists(file)) await fs.unlink(file);
  index.tables.splice(idx, 1);
  await saveIndex(index);
}
