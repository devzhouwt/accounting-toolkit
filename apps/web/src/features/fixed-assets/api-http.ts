import type {
  AssetPayload,
  AssetTypeSummary,
  BackupEntry,
  BatchAssetsPayload,
  CreateTypeResult,
  DeleteAssetsPayload,
  DeleteTypeResult,
  FeatureCard,
  FixedAssetsApi,
  ImportTablePayload,
  ImportTableResult,
  RenameTypeResult,
  TableMeta,
  TablePayload,
  ViewResponse,
} from './types';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    let code = 'HTTP_ERROR';
    let message = `请求失败（${res.status}）`;
    try {
      const payload = (await res.json()) as { code?: string; message?: string };
      if (payload.code) code = payload.code;
      if (payload.message) message = payload.message;
    } catch {
      // keep default message
    }
    throw new ApiRequestError(message, code, res.status);
  }
  return (await res.json()) as T;
}

function viewQuery(asOf: string, assetType: string): string {
  const params = new URLSearchParams({ asOf, assetType });
  return params.toString();
}

export const httpApi: FixedAssetsApi = {
  features: () => request<{ features: FeatureCard[] }>('/api/features'),

  tables: () => request<{ tables: TableMeta[] }>('/api/fixed-assets/tables'),

  createTable: (body: TablePayload) =>
    request<{ table: TableMeta }>('/api/fixed-assets/tables', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  importTable: (body: ImportTablePayload) => {
    const params = new URLSearchParams({
      name: body.name,
      year: String(body.year),
    });
    return request<ImportTableResult>(`/api/fixed-assets/tables/import?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': XLSX_MIME },
      body: body.file,
    });
  },

  renameTable: (id: string, name: string) =>
    request<{ table: TableMeta }>(`/api/fixed-assets/tables/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),

  deleteTable: (id: string) =>
    request<{ ok: boolean }>(`/api/fixed-assets/tables/${id}`, { method: 'DELETE' }),

  openTable: (id: string) =>
    request<{ table: TableMeta }>(`/api/fixed-assets/tables/${id}/open`, { method: 'POST' }),

  backups: (id: string) =>
    request<{ backups: BackupEntry[] }>(`/api/fixed-assets/tables/${id}/backups`),

  restoreBackup: (id: string, stamp: string) =>
    request<{ table: TableMeta }>(
      `/api/fixed-assets/tables/${id}/backups/${encodeURIComponent(stamp)}/restore`,
      { method: 'POST' },
    ),

  view: (id: string, asOf: string, assetType: string) =>
    request<ViewResponse>(`/api/fixed-assets/tables/${id}?${viewQuery(asOf, assetType)}`),

  addAsset: (
    id: string,
    body: AssetPayload & { expectedUpdatedAt?: string },
    asOf: string,
    assetType: string,
  ) =>
    request<ViewResponse>(`/api/fixed-assets/tables/${id}/assets?${viewQuery(asOf, assetType)}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateAsset: (
    id: string,
    serial: number,
    body: AssetPayload & { expectedUpdatedAt?: string },
    asOf: string,
    assetType: string,
  ) =>
    request<ViewResponse>(
      `/api/fixed-assets/tables/${id}/assets/${serial}?${viewQuery(asOf, assetType)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),

  deleteAssets: (id: string, body: DeleteAssetsPayload, asOf: string, assetType: string) => {
    const params = new URLSearchParams({
      asOf,
      assetType,
      serials: body.serials.join(','),
    });
    if (body.expectedUpdatedAt) params.set('expectedUpdatedAt', body.expectedUpdatedAt);
    return request<ViewResponse>(
      `/api/fixed-assets/tables/${id}/assets/batch?${params.toString()}`,
      { method: 'DELETE' },
    );
  },

  batchUpdateAssets: (
    id: string,
    body: BatchAssetsPayload,
    asOf: string,
    assetType: string,
  ) =>
    request<ViewResponse>(
      `/api/fixed-assets/tables/${id}/assets/batch?${viewQuery(asOf, assetType)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),

  createType: (name: string) =>
    request<CreateTypeResult>('/api/fixed-assets/asset-types', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  typeSummary: () =>
    request<AssetTypeSummary>('/api/fixed-assets/asset-types'),

  renameType: (name: string, next: string) =>
    request<RenameTypeResult>(
      `/api/fixed-assets/asset-types/${encodeURIComponent(name)}`,
      { method: 'PATCH', body: JSON.stringify({ name: next }) },
    ),

  deleteType: (name: string, replacement?: string) => {
    const params = replacement ? `?${new URLSearchParams({ replacement }).toString()}` : '';
    return request<DeleteTypeResult>(
      `/api/fixed-assets/asset-types/${encodeURIComponent(name)}${params}`,
      { method: 'DELETE' },
    );
  },

  download: async (id: string, asOf: string) => {
    const url = `/api/fixed-assets/tables/${id}/download?asOf=${encodeURIComponent(asOf)}`;
    const anchor = document.createElement('a');
    anchor.href = url;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  },
};
