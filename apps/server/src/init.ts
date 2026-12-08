import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { SEED_ASSETS, SEED_ASSET_TYPES, defaultAsOf } from '@kbc/core';
import {
  INDEX_FILE,
  MIGRATION_FILE,
  PROJECT_ROOT,
  TABLES_DIR,
  atomicWrite,
  exists,
  nowIso,
  tableFile,
} from './data-paths';
import { saveIndex, saveTypesFile, type TableMeta } from './features/fixed-assets/model';
import { buildWorkbookBuffer } from '@kbc/core/workbook';
import { ensureTypeFile, newTableId } from './features/fixed-assets/store';

const SOURCE_TEMPLATES = ['固定资产折旧表-修复版.xlsx', '固定资产折旧表-资产类型模板.xlsx'];

async function recordMigration(): Promise<void> {
  const sources: Array<{ file: string; sha256: string }> = [];
  for (const name of SOURCE_TEMPLATES) {
    const file = path.join(PROJECT_ROOT, name);
    if (!(await exists(file))) continue;
    const buffer = await fs.readFile(file);
    sources.push({ file: name, sha256: createHash('sha256').update(buffer).digest('hex') });
  }
  await atomicWrite(
    MIGRATION_FILE,
    JSON.stringify(
      {
        initializedAt: nowIso(),
        note: '源模板仅只读校验，从未写入；初始化资产按 PRD 第 16 章映射导入。',
        sourceTemplates: sources,
      },
      null,
      2,
    ),
  );
}

export async function ensureInitialized(): Promise<void> {
  if (!(await exists(INDEX_FILE))) {
    const now = nowIso();
    const year = new Date().getFullYear();
    const table: TableMeta = {
      id: newTableId([]),
      name: `固定资产折旧表-${year}`,
      year,
      sourceTableId: null,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    };

    const assets = SEED_ASSETS.map((asset, index) => ({ ...asset, serial: index + 1 }));
    const buffer = await buildWorkbookBuffer(
      { name: table.name, year },
      assets,
      defaultAsOf(year),
    );
    await fs.mkdir(TABLES_DIR, { recursive: true });
    await atomicWrite(tableFile(table.id), buffer);

    await saveTypesFile({
      version: 1,
      types: SEED_ASSET_TYPES.map((name) => ({ name, createdAt: now })),
    });
    await saveIndex({ version: 1, tables: [table] });
    await recordMigration();
    console.log(`[init] 已初始化表格「${table.name}」与种子资产（手机 / 冰箱）`);
    return;
  }

  await ensureTypeFile();
}
