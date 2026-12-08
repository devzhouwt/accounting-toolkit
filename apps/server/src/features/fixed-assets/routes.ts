import { Router, type NextFunction, type Request, type Response } from 'express';
import { buildView, clampAsOf, validateAssetInput, validateTypeName } from '@kbc/core';
import { buildWorkbookBuffer } from '@kbc/core/workbook';
import { badRequest, conflict, notFound } from '../../errors';
import type { TableMeta } from './model';
import {
  createAssetType,
  createTable,
  deleteTable,
  ensureTypeInLibrary,
  getTable,
  getTypeLibrary,
  hasUncategorizedAssets,
  listTables,
  readAssets,
  renameTable,
  touchTable,
  typeExists,
  unionTypeNames,
  usedTypesAcrossTables,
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
    throw badRequest('INVALID_YEAR', '统计年度须为 2000–2100 的整数');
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
    const updated = await writeAssets(table, assets, clampAsOf(table.year, queryStr(req, 'asOf')));
    res.status(201).json(
      await buildViewFor(updated, queryStr(req, 'asOf'), queryStr(req, 'assetType')),
    );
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

    const updated = await writeAssets(table, assets, clampAsOf(table.year, queryStr(req, 'asOf')));
    res.json(await buildViewFor(updated, queryStr(req, 'asOf'), queryStr(req, 'assetType')));
  }),
);

fixedAssetsRouter.delete(
  '/tables/:id/assets/:serial',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    const serial = Number(req.params.serial);
    const assets = await readAssets(table.id);
    const next = assets.filter((item) => item.serial !== serial);
    if (next.length === assets.length) throw notFound('资产不存在');

    const updated = await writeAssets(table, next, clampAsOf(table.year, queryStr(req, 'asOf')));
    res.json(await buildViewFor(updated, queryStr(req, 'asOf'), queryStr(req, 'assetType')));
  }),
);

fixedAssetsRouter.get(
  '/tables/:id/download',
  wrap(async (req, res) => {
    const table = await getTable(req.params.id);
    const assets = await readAssets(table.id);
    const asOf = clampAsOf(table.year, queryStr(req, 'asOf'));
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
    const library = await getTypeLibrary();
    const used = await usedTypesAcrossTables();
    res.json({
      types: unionTypeNames(library, used),
      hasUncategorized: await hasUncategorizedAssets(),
    });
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
