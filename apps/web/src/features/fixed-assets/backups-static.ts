import { AppError, normalizeStoredAsset, type AssetRecord } from '@kbc/core';
import type { BackupEntry } from './types';

const DB_NAME = 'kbc:fixed-assets:backups';
const DB_VERSION = 1;
const STORE = 'snapshots';
const BACKUP_KEEP = 20;
const BACKUP_STAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

interface BackupRecordEntry {
  stamp: string;
  createdAt: string;
  assets: AssetRecord[];
}

interface BackupRecord {
  tableId: string;
  entries: BackupRecordEntry[];
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'tableId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 打开失败'));
  });
  dbPromise = dbPromise.catch((err: unknown) => {
    dbPromise = null;
    throw new AppError(
      500,
      'BACKUP_UNAVAILABLE',
      `浏览器备份存储不可用：${(err as Error).message}`,
    );
  });
  return dbPromise;
}

function readRecord(db: IDBDatabase, tableId: string): Promise<BackupRecord | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(tableId);
    request.onsuccess = () => resolve((request.result as BackupRecord | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error('读取备份失败'));
  });
}

function writeRecord(db: IDBDatabase, record: BackupRecord): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('写入备份失败'));
    tx.onabort = () => reject(tx.error ?? new Error('写入备份失败'));
  });
}

export async function snapshotAssets(tableId: string, assets: AssetRecord[]): Promise<void> {
  const db = await openDb();
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const record = (await readRecord(db, tableId)) ?? { tableId, entries: [] };
  record.entries = record.entries.filter((entry) => entry.stamp !== stamp);
  record.entries.push({
    stamp,
    createdAt: now.toISOString(),
    assets: assets.map((asset) => ({ ...asset })),
  });
  record.entries.sort((a, b) => a.stamp.localeCompare(b.stamp));
  while (record.entries.length > BACKUP_KEEP) record.entries.shift();
  await writeRecord(db, record);
}

export async function listBackups(tableId: string): Promise<BackupEntry[]> {
  const db = await openDb();
  const record = await readRecord(db, tableId);
  return (record?.entries ?? [])
    .map((entry) => ({
      stamp: entry.stamp,
      createdAt: entry.createdAt,
      assets: entry.assets.length,
    }))
    .sort((a, b) => b.stamp.localeCompare(a.stamp));
}

export async function readBackupAssets(
  tableId: string,
  stamp: string,
): Promise<AssetRecord[] | null> {
  if (!BACKUP_STAMP_RE.test(stamp)) return null;
  const db = await openDb();
  const record = await readRecord(db, tableId);
  const assets = record?.entries.find((entry) => entry.stamp === stamp)?.assets;
  return assets ? assets.map((asset) => normalizeStoredAsset(asset)) : null;
}
