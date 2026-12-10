import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  UNCATEGORIZED,
  buildView,
  normalizeAsOf,
  validateAssetInput,
  validateAssetPatch,
  validateTypeName,
} from '@kbc/core';
import { parseAssetsWorkbook } from '@kbc/core/import';
import { buildWorkbookBuffer } from '@kbc/core/workbook';
import { ApiError, badRequest, conflict, notFound } from '../../errors';
import type { TableMeta } from './model';
import {
  createAssetType,
  createTable,
  createTableFromAssets,
  deleteAssetsBatch,
  deleteAssetType,
  deleteTable,
  ensureTypeInLibrary,
  getTable,
  getTypeLibrary,
  getTypeSummary,
  listTableBackups,
  listTables,
  readAssets,
  renameAssetType,
  renameTable,
  restoreTableBackup,
  touchTable,
  typeExists,
  updateAssetsBatch,
  writeAssets,
} from './store';

type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;

function wrap(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function queryStr(req: Request, key: string): string | undefined {
  const value = (req.query as Record<string, unknown>)[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function checkVersion(table: TableMeta, body: Record<string, unknown>): void {
  const expected = typeof body.expectedUpdatedAt === 'string' ? body.expectedUpdatedAt : undefined;
  if (expected && expected !== table.updatedAt) {
    throw conflict('VERSION_CONFLICT', '表格已被其他窗口修改，请刷新后重试');
  }
}

async function buildViewFor(
  table: TableMeta,
  asOfParam?: string,
  typeParam?: string,
) {
  const assets = await readAssets(table.id);
  const libraryTypes = await getTypeLibrary();
  return buildView({ table, assets, libraryTypes, asOfParam, typeParam });
}

function parseTableInput(body: Record<string, unknown>): { name: string; year: number } {
  const name = str(body.name).trim();
  if (!name || name.length > 50) {
    throw badRequest('INVALID_TABLE_NAME', '表格名称须为 1–50 个字');
  }
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw badRequest('INVALID_YEAR', '默认年度须为 2000–2100 的整数');
  }
  return { name, year };
}

function assetPayload(body: Record<string, unknown>) {
  const validation = validateAssetInput(body);
  if (!validation.ok) {
    throw badRequest(
      validation.errors[0].code,
      validation.errors.map((e) => e.message).join('；'),
      validation.errors,
    );
  }
  return validation.value;
}

function parseSerials(raw: unknown, emptyMessage = '请选择要修改的资产'): number[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 3000) {
    throw badRequest('INVALID_SERIALS', emptyMessage);
  }
  const serials = raw.map((value) => Number(value));
  if (
    serials.some((value) => !Number.isInteger(value) || value <= 0) ||
    new Set(serials).size !== serials.length
  ) {
    throw badRequest('INVALID_SERIALS', '资产序号不合法');
  }
  return serials;
}

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\r\n\t]/g, '-').trim();
  return cleaned || '固定资产折旧表';
}

export const fixedAssetsRouter = Router();

fixedAssetsRouter.get(
  '/tables',
  wrap(async (_req, res) => {
    res.json({ tables: await listTables() });
  }),
);

fixedAssetsRouter.post(
  '/tables',
  wrap(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const { name, year } = parseTableInput(body);
    const inherit =
      typeof body.inheritFromTableId === 'string' && body.inheritFromTableId
        ? body.inheritFromTableId
        : null;
    const table = await createTable({ name, year, inheritFromTableId: inherit });
    res.status(201).json({ table });
  }),
);

fixedAssetsRouter.post(
  '/tables/import',
  wrap(async (req, res) => {
    const name = str(req.query.name).trim();
    const year = Number(req.query.year);
    if (!name || name.length > 50) {
      throw badRequest('INVALID_TABLE_NAME', '表格名称须为 1–50 个字');
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw badRequest('INVALID_YEAR', '默认年度须为 2000–2100 的整数');
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw badRequest('IMPORT_FILE_REQUIRED', '请选择要导入的 .xlsx 文件');
    }

    const parsed = await parseAssetsWorkbook(req.body);
    if (parsed.issues.length > 0) {
      throw new ApiError(
        400,
        'IMPORT_INVALID',
        `Excel 数据校验失败（${parsed.issues.length} 处问题）`,
        { issues: parsed.issues },
      );
    }

    const table = await createTableFromAssets({
      name,
      year,
      assets: parsed.assets,
    });
    res.status(201).json({ table, imported: parsed.assets.length });
  }),
);

fixedAssetsRouter.patch(
  '/tables/:id',
  wrap(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = str(body.name).trim();
    if (!name || name.length > 50) {
      throw badRequest('INVALID_TABLE_NAME', '表格名称须为 1–50 个字');
    }
    await getTable(req.params.id);
    res.json({ table: await renameTable(req.params.id, name) });
  }),
);

fixedAssetsRouter.delete(
  '/tables/:id',
  wrap(async (req, res) => {
    await getTable(req.params.id);
    await deleteTable(req.params.id);
    res.json({ ok: true });
  }),
);

fixedAssetsRouter.post(
  '/tables/:id/open',
  wrap(async (req, res) => {
    await getTable(req.params.id);
    res.json({ table: await touchTable(req.params.id) });
  }),
);

fixedAssetsRouter.get(
  '/tables/:id/backups',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    res.json({ backups: await listTableBackups(table.id) });
  }),
);

fixedAssetsRouter.post(
  '/tables/:id/backups/:stamp/restore',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    const restored = await restoreTableBackup(table, req.params.stamp);
    res.json({ table: restored });
  }),
);

fixedAssetsRouter.get(
  '/tables/:id',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    const view = await buildViewFor(table, queryStr(req, 'asOf'), queryStr(req, 'assetType'));
    res.json(view);
  }),
);

fixedAssetsRouter.post(
  '/tables/:id/assets',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    checkVersion(table, body);
    const asset = assetPayload(body);
    if (!(await typeExists(asset.assetType))) {
      throw badRequest('ASSET_TYPE_NOT_FOUND', '资产类型不存在，请先新建该类型');
    }
    await ensureTypeInLibrary(asset.assetType);

    const assets = await readAssets(table.id);
    assets.push({ ...asset, serial: assets.length + 1 });
    const updated = await writeAssets(table, assets);
    res.status(201).json(
      await buildViewFor(updated, queryStr(req, 'asOf'), queryStr(req, 'assetType')),
    );
  }),
);

fixedAssetsRouter.put(
  '/tables/:id/assets/batch',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    checkVersion(table, body);
    const serials = parseSerials(body.serials);

    const rawPatch = body.patch;
    if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) {
      throw badRequest('ASSET_PATCH_EMPTY', '请至少填写一个要修改的字段');
    }
    const validation = validateAssetPatch(rawPatch as Record<string, unknown>);
    if (!validation.ok) {
      throw badRequest(
        validation.errors[0].code,
        validation.errors.map((error) => error.message).join('；'),
        validation.errors,
      );
    }
    const patch = validation.value;
    if (patch.assetType) {
      if (!(await typeExists(patch.assetType))) {
        throw badRequest('ASSET_TYPE_NOT_FOUND', '资产类型不存在');
      }
      await ensureTypeInLibrary(patch.assetType);
    }

    const updated = await updateAssetsBatch(table, serials, patch);
    res.json(await buildViewFor(updated, queryStr(req, 'asOf'), queryStr(req, 'assetType')));
  }),
);

fixedAssetsRouter.put(
  '/tables/:id/assets/:serial',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    checkVersion(table, body);
    const asset = assetPayload(body);
    if (!(await typeExists(asset.assetType))) {
      throw badRequest('ASSET_TYPE_NOT_FOUND', '资产类型不存在，请先新建该类型');
    }
    await ensureTypeInLibrary(asset.assetType);

    const serial = Number(req.params.serial);
    const assets = await readAssets(table.id);
    const idx = assets.findIndex((item) => item.serial === serial);
    if (idx < 0) throw notFound('资产不存在');
    assets[idx] = { ...asset, serial };

    const updated = await writeAssets(table, assets);
    res.json(await buildViewFor(updated, queryStr(req, 'asOf'), queryStr(req, 'assetType')));
  }),
);

fixedAssetsRouter.delete(
  '/tables/:id/assets/batch',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    checkVersion(table, req.query as Record<string, unknown>);
    const raw = queryStr(req, 'serials');
    const serials = parseSerials(
      raw ? raw.split(',').map((value) => value.trim()).filter(Boolean) : raw,
      '请选择要删除的资产',
    );
    const updated = await deleteAssetsBatch(table, serials);
    res.json(await buildViewFor(updated, queryStr(req, 'asOf'), queryStr(req, 'assetType')));
  }),
);

fixedAssetsRouter.get(
  '/tables/:id/download',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    const assets = await readAssets(table.id);
    const asOf = normalizeAsOf(table.year, queryStr(req, 'asOf'));
    const buffer = await buildWorkbookBuffer(
      { name: table.name, year: table.year },
      assets,
      asOf,
    );

    const index = await listTables();
    const duplicate = index.some((t) => t.id !== table.id && t.name === table.name);
    const base = sanitizeFilename(table.name) + (duplicate ? `-${table.year}` : '');
    const filename = `${base}.xlsx`;

    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.send(Buffer.from(buffer));
  }),
);

fixedAssetsRouter.get(
  '/asset-types',
  wrap(async (_req, res) => {
    const summary = await getTypeSummary();
    res.json({
      ...summary,
      hasUncategorized: summary.uncategorized.assets > 0,
    });
  }),
);

fixedAssetsRouter.patch(
  '/asset-types/:name',
  wrap(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const validation = validateTypeName(body.name);
    if (!validation.ok) {
      throw badRequest(
        validation.errors[0].code,
        validation.errors[0].message,
        validation.errors,
      );
    }
    res.json(await renameAssetType(req.params.name, validation.value));
  }),
);

fixedAssetsRouter.delete(
  '/asset-types/:name',
  wrap(async (req, res) => {
    const replacement = queryStr(req, 'replacement');
    if (replacement && replacement !== UNCATEGORIZED) {
      const validation = validateTypeName(replacement);
      if (!validation.ok) {
        throw badRequest(
          validation.errors[0].code,
          validation.errors[0].message,
          validation.errors,
        );
      }
    }
    res.json(await deleteAssetType(req.params.name, replacement ?? ''));
  }),
);

fixedAssetsRouter.post(
  '/asset-types',
  wrap(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const validation = validateTypeName(body.name);
    if (!validation.ok) {
      throw badRequest(
        validation.errors[0].code,
        validation.errors[0].message,
        validation.errors,
      );
    }
    const types = await createAssetType(validation.value);
    res.status(201).json({ name: validation.value, types });
  }),
);
