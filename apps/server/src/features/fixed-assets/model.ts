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
