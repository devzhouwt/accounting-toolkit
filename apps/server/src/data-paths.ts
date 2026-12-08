import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_DATA_ROOT = fileURLToPath(new URL('../../../data', import.meta.url));

export const DATA_ROOT = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : DEFAULT_DATA_ROOT;
export const PROJECT_ROOT = path.resolve(DATA_ROOT, '..');
export const FA_ROOT = path.join(DATA_ROOT, 'fixed-assets');
export const TABLES_DIR = path.join(FA_ROOT, 'tables');
export const BACKUP_DIR = path.join(FA_ROOT, 'backups');
export const INDEX_FILE = path.join(FA_ROOT, 'index.json');
export const TYPES_FILE = path.join(FA_ROOT, 'asset-types.json');
export const MIGRATION_FILE = path.join(FA_ROOT, 'migration.json');

export function tableFile(tableId: string): string {
  return path.join(TABLES_DIR, `${tableId}.xlsx`);
}

export function tableBackupDir(tableId: string): string {
  return path.join(BACKUP_DIR, tableId);
}

export async function ensureDirs(): Promise<void> {
  await fs.mkdir(TABLES_DIR, { recursive: true });
  await fs.mkdir(BACKUP_DIR, { recursive: true });
}

export async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

export async function atomicWrite(file: string, data: string | Uint8Array): Promise<void> {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return JSON.parse(raw) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function fileStamp(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-');
}
