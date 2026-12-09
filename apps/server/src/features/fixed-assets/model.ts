import { type AssetRecord } from '@kbc/core';
import { INDEX_FILE, TYPES_FILE, readJson, atomicWrite } from '../../data-paths';

export interface TableMeta {
  id: string;
  name: string;
  year: number;
  sourceTableId: string | null;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
}

export interface IndexFile {
  version: number;
  tables: TableMeta[];
}

export interface AssetTypeEntry {
  name: string;
  createdAt: string;
}

export interface TypesFile {
  version: number;
  types: AssetTypeEntry[];
}

export interface AssetFile {
  version: number;
  assets: AssetRecord[];
}

export async function loadAssetFile(file: string): Promise<AssetFile | null> {
  const data = await readJson<AssetFile>(file);
  if (!data || !Array.isArray(data.assets)) return null;
  return data;
}

export async function saveAssetFile(file: string, assets: AssetRecord[]): Promise<void> {
  const payload: AssetFile = { version: 1, assets };
  await atomicWrite(file, JSON.stringify(payload, null, 2));
}

export async function loadIndex(): Promise<IndexFile> {
  const index = await readJson<IndexFile>(INDEX_FILE);
  if (!index || !Array.isArray(index.tables)) {
    return { version: 1, tables: [] };
  }
  return index;
}

export async function saveIndex(index: IndexFile): Promise<void> {
  await atomicWrite(INDEX_FILE, JSON.stringify(index, null, 2));
}

export async function loadTypesFile(): Promise<TypesFile> {
  const file = await readJson<TypesFile>(TYPES_FILE);
  if (!file || !Array.isArray(file.types)) {
    return { version: 1, types: [] };
  }
  return file;
}

export async function saveTypesFile(file: TypesFile): Promise<void> {
  await atomicWrite(TYPES_FILE, JSON.stringify(file, null, 2));
}
