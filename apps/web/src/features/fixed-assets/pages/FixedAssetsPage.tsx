import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App as AntApp,
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Empty,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  CopyOutlined,
  DownloadOutlined,
  DownOutlined,
  EditOutlined,
  PlusOutlined,
  SettingOutlined,
  TagsOutlined,
  UpOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useSearchParams } from 'react-router-dom';
import {
  ALL_TYPES,
  UNCATEGORIZED,
  defaultAsOf,
  typeKey,
  type AssetPatch,
} from '@kbc/core';
import { api, IS_STATIC } from '../api';
import type { AssetPayload, AssetView, TableMeta, ViewResponse } from '../types';
import { AssetFormModal } from '../components/AssetFormModal';
import { AssetTypeManagerModal, type TypeChange } from '../components/AssetTypeManagerModal';
import { BackupRestoreModal } from '../components/BackupRestoreModal';
import { BatchEditModal } from '../components/BatchEditModal';
import { DepreciationChart } from '../components/DepreciationChart';
import { ImportTableModal } from '../components/ImportTableModal';
import { ReadOnlyGrid } from '../components/ReadOnlyGrid';
import { TableCreateModal } from '../components/TableCreateModal';
import { TableManagerModal } from '../components/TableManagerModal';

export function FixedAssetsPage() {
  const { message, modal } = AntApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSearch = useRef(searchParams);

  const [tables, setTables] = useState<TableMeta[]>([]);
  const [tableId, setTableId] = useState<string>();
  const [view, setView] = useState<ViewResponse>();
  const [asOf, setAsOf] = useState<string>();
  const [typeFilter, setTypeFilter] = useState<string>(ALL_TYPES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [downloading, setDownloading] = useState(false);
  const [tabKey, setTabKey] = useState('detail');
  const [chartOpen, setChartOpen] = useState(false);
  const [cellEdit, setCellEdit] = useState<'asOf' | 'year' | null>(null);
  const [selectedSerials, setSelectedSerials] = useState<number[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [backupTarget, setBackupTarget] = useState<TableMeta | null>(null);
  const [typeManagerOpen, setTypeManagerOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [assetModalMode, setAssetModalMode] = useState<'add' | 'edit' | 'copy'>('add');
  const [editingAsset, setEditingAsset] = useState<AssetView | null>(null);

  const applyView = useCallback(
    (next: ViewResponse) => {
      setView(next);
      setTableId(next.table.id);
      setAsOf(next.asOf);
      setTypeFilter(next.activeType);
      setCellEdit(null);
      setSelectedSerials([]);
      setTables((prev) => {
        const exists = prev.some((t) => t.id === next.table.id);
        const merged = exists
          ? prev.map((t) => (t.id === next.table.id ? next.table : t))
          : [...prev, next.table];
        return merged.sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt));
      });
      setSearchParams(
        { table: next.table.id, asOf: next.asOf, assetType: next.activeType },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const loadView = useCallback(
    async (id: string, asOfValue: string, typeValue: string, touch = false) => {
      setLoading(true);
      setError(undefined);
      try {
        if (touch) await api.openTable(id);
        const next = await api.view(id, asOfValue, typeValue);
        applyView(next);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [applyView],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { tables: list } = await api.tables();
        if (!alive) return;
        setTables(list);
        const params = initialSearch.current;
        const chosen =
          list.find((t) => t.id === params.get('table')) ?? list[0];
        if (!chosen) {
          setLoading(false);
          return;
        }
        const asOfParam = params.get('asOf') ?? defaultAsOf(chosen.year);
        const typeParam = params.get('assetType') ?? ALL_TYPES;
        const next = await api.view(chosen.id, asOfParam, typeParam);
        if (!alive) return;
        applyView(next);
      } catch (err) {
        if (alive) setError((err as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // 仅首次挂载执行：applyView 会更新 URL，而 setSearchParams 的身份会随 searchParams 变化，
    // 若把 applyView 列为依赖会导致初始化反复执行并把快照时间重置为默认值
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const typeOptions = useMemo(() => {
    if (!view) return [];
    const values = [ALL_TYPES, ...view.availableTypes];
    if (view.hasUncategorized) values.push(UNCATEGORIZED);
    return values.map((value) => ({
      value,
      label: value === UNCATEGORIZED ? '未分类' : value,
    }));
  }, [view]);

  const applyAsOf = useCallback(
    (next: string) => {
      if (!tableId || next === asOf) return;
      setAsOf(next);
      void loadView(tableId, next, typeFilter);
    },
    [tableId, asOf, typeFilter, loadView],
  );

  const confirmYear = (year: number) => {
    const target = `${year}-12`;
    if (asOf === target) return;
    modal.confirm({
      title: `切换到 ${year} 年`,
      content: `折旧明细表的快照月份将同步修改为 ${target}。`,
      okText: '确认切换',
      cancelText: '取消',
      onOk: () => applyAsOf(target),
    });
  };

  const renderCellEditor = (kind: 'asOf' | 'year') => (
    <DatePicker
      open
      autoFocus
      size="small"
      suffixIcon={null}
      picker={kind === 'asOf' ? 'month' : 'year'}
      style={{ width: '100%' }}
      allowClear={false}
      value={asOf ? dayjs(`${asOf}-01`) : undefined}
      onOpenChange={(open) => {
        if (!open) setCellEdit(null);
      }}
      onChange={(value) => {
        setCellEdit(null);
        if (!value) return;
        if (kind === 'asOf') {
          applyAsOf(value.format('YYYY-MM'));
        } else {
          confirmYear(value.year());
        }
      }}
    />
  );

  const tabItems = useMemo(() => {
    if (!view) return [];
    return view.sheets.map((sheet, index) => ({
      key: index === 0 ? 'detail' : 'monthly',
      label: sheet.name,
      children: (
        <ReadOnlyGrid
          sheet={sheet}
          selectedSerials={selectedSerials}
          onSelectionChange={setSelectedSerials}
          editing={cellEdit}
          onEdit={setCellEdit}
          renderEditor={renderCellEditor}
        />
      ),
    }));
    // renderCellEditor 依赖 asOf 与当前表格，随它们一起刷新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, cellEdit, asOf, selectedSerials]);

  const handleTableChange = (id: string) => {
    const table = tables.find((t) => t.id === id);
    if (!table) return;
    setCellEdit(null);
    void loadView(id, defaultAsOf(table.year), ALL_TYPES, true);
  };

  const handleTypeChange = (value: string) => {
    if (!tableId || !asOf) return;
    setTypeFilter(value);
    void loadView(tableId, asOf, value);
  };

  const singleSelected =
    selectedSerials.length === 1 && view
      ? view.assets.find((asset) => asset.serial === selectedSerials[0]) ?? null
      : null;

  const openAdd = () => {
    setEditingAsset(null);
    setAssetModalMode('add');
    setAssetModalOpen(true);
  };

  const handleAddClick = () => {
    if (singleSelected) {
      setEditingAsset(singleSelected);
      setAssetModalMode('copy');
      setAssetModalOpen(true);
      return;
    }
    openAdd();
  };

  const handleEditSelected = () => {
    if (selectedSerials.length === 1) {
      if (singleSelected) {
        setEditingAsset(singleSelected);
        setAssetModalMode('edit');
        setAssetModalOpen(true);
      }
      return;
    }
    setBatchOpen(true);
  };

  const handleDeleteSelected = () => {
    if (!view || !asOf || selectedSerials.length === 0) return;
    const targets = selectedSerials
      .map((serial) => view.assets.find((asset) => asset.serial === serial))
      .filter((asset): asset is AssetView => Boolean(asset));
    if (targets.length === 0) return;
    const summary = targets
      .slice(0, 5)
      .map((asset) => `#${asset.serial} ${asset.name}`)
      .join('、');
    modal.confirm({
      title: `删除 ${targets.length} 条资产`,
      content: (
        <div>
          <p style={{ marginBottom: 8 }}>
            {summary}
            {targets.length > 5 ? ` 等 ${targets.length} 条` : ''}
          </p>
          <Typography.Text type="secondary">
            删除后不可撤销；序号会重新排列，删除前会自动备份；资产类型不会被删除。
          </Typography.Text>
        </div>
      ),
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          const next = await api.deleteAssets(
            view.table.id,
            {
              serials: targets.map((asset) => asset.serial),
              expectedUpdatedAt: view.table.updatedAt,
            },
            asOf,
            typeFilter,
          );
          applyView(next);
          message.success(`已删除 ${targets.length} 条资产`);
        } catch (err) {
          message.error((err as Error).message);
        }
      },
    });
  };

  const handleSubmitAsset = async (payload: AssetPayload) => {
    if (!view || !asOf) return;
    const body = { ...payload, expectedUpdatedAt: view.table.updatedAt };
    if (assetModalMode !== 'edit') {
      const next = await api.addAsset(view.table.id, body, asOf, typeFilter);
      applyView(next);
      const added = next.assets[next.assets.length - 1];
      if (added && !added.purchased) {
        message.warning('资产已保存；尚未采购，已置于表格末尾灰色显示');
      } else if (added && !added.visible) {
        message.warning('资产已保存，但类型与当前筛选不匹配，暂不显示');
      } else {
        message.success(assetModalMode === 'copy' ? '已复制并添加资产' : '资产已添加');
      }
      return;
    }
    const target = editingAsset;
    if (!target) return;
    const next = await api.updateAsset(view.table.id, target.serial, body, asOf, typeFilter);
    applyView(next);
    const updated = next.assets.find((asset) => asset.serial === target.serial);
    if (updated && !updated.purchased) {
      message.warning('已保存；尚未采购，已置于表格末尾灰色显示');
    } else if (updated && !updated.visible) {
      message.warning('已保存，但类型与当前筛选不匹配，暂不显示');
    } else {
      message.success('资产已更新');
    }
  };

  const handleCreateType = async (name: string) => {
    const result = await api.createType(name);
    if (view && asOf) {
      try {
        const refreshed = await api.view(view.table.id, asOf, typeFilter);
        setView(refreshed);
      } catch {
        // keep the current view; the type appears after the next asset save
      }
    }
    return result;
  };

  const handleBatchEdit = async (patch: AssetPatch) => {
    if (!view || !asOf) return;
    const serials = [...selectedSerials];
    const next = await api.batchUpdateAssets(
      view.table.id,
      { serials, patch, expectedUpdatedAt: view.table.updatedAt },
      asOf,
      typeFilter,
    );
    applyView(next);
    setBatchOpen(false);
    const updated = serials
      .map((serial) => next.assets.find((asset) => asset.serial === serial))
      .filter((asset): asset is AssetView => Boolean(asset));
    const pending = updated.filter((asset) => !asset.purchased).length;
    const hidden = updated.filter((asset) => asset.purchased && !asset.visible).length;
    if (pending > 0) {
      message.warning(
        `已修改 ${serials.length} 条资产；其中 ${pending} 条尚未采购，已置于表格末尾灰色显示`,
      );
    } else if (hidden > 0) {
      message.warning(
        `已修改 ${serials.length} 条资产；其中 ${hidden} 条与当前类型筛选不匹配，暂不显示`,
      );
    } else {
      message.success(`已修改 ${serials.length} 条资产`);
    }
  };

  const handleTypeManagerChanged = async (change: TypeChange) => {
    if (!view || !asOf) return;
    let nextFilter = typeFilter;
    if (
      change.kind === 'rename' &&
      change.from &&
      typeFilter !== ALL_TYPES &&
      typeFilter !== UNCATEGORIZED &&
      typeKey(typeFilter) === typeKey(change.from)
    ) {
      nextFilter = change.to ?? typeFilter;
    } else if (
      change.kind === 'delete' &&
      change.from &&
      typeFilter !== ALL_TYPES &&
      typeFilter !== UNCATEGORIZED &&
      typeKey(typeFilter) === typeKey(change.from)
    ) {
      nextFilter = ALL_TYPES;
    }
    try {
      const next = await api.view(view.table.id, asOf, nextFilter);
      if (change.kind === 'create') {
        // 新建类型不影响资产，保留当前勾选
        setView(next);
        setTypeFilter(next.activeType);
      } else {
        applyView(next);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDownload = async () => {
    if (!view || !asOf) return;
    setDownloading(true);
    try {
      await api.download(view.table.id, asOf);
      message.success(IS_STATIC ? '已生成 Excel，开始下载' : '已开始下载');
    } catch (err) {
      message.error((err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  const handleOpenTable = async (table: TableMeta) => {
    setManagerOpen(false);
    setCreateOpen(false);
    setImportOpen(false);
    await loadView(table.id, defaultAsOf(table.year), ALL_TYPES, true);
  };

  const refreshTables = async () => {
    try {
      const { tables: list } = await api.tables();
      setTables(list);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleManagerChanged = async () => {
    try {
      const { tables: list } = await api.tables();
      setTables(list);
      if (!view) return;
      if (list.some((t) => t.id === view.table.id)) {
        const refreshed = await api.view(view.table.id, asOf ?? '', typeFilter);
        applyView(refreshed);
      } else if (list[0]) {
        await loadView(list[0].id, defaultAsOf(list[0].year), ALL_TYPES, true);
      } else {
        setView(undefined);
        setTableId(undefined);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBackupRestored = async (restored: TableMeta) => {
    await refreshTables();
    if (view && restored.id === view.table.id) {
      const refreshed = await api.view(restored.id, asOf ?? '', typeFilter);
      applyView(refreshed);
    }
  };

  return (
    <div className="fa-page">
      <Card size="small" className="fa-toolbar">
        <div className="fa-toolbar-row">
          <Space wrap>
            <Select
              style={{ width: 280 }}
              value={tableId}
              placeholder="选择表格"
              options={tables.map((table) => ({
                value: table.id,
                label: `${table.name}（${table.year}）`,
              }))}
              onChange={handleTableChange}
            />
            <Button icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              新建表格
            </Button>
            <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
              导入 Excel
            </Button>
            <Button icon={<SettingOutlined />} onClick={() => setManagerOpen(true)}>
              管理表格
            </Button>
            <Button icon={<TagsOutlined />} onClick={() => setTypeManagerOpen(true)}>
              管理资产类型
            </Button>
            {IS_STATIC && <Tag color="green">浏览器本地存储</Tag>}
          </Space>
        </div>
      </Card>

      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          closable
          onClose={() => setError(undefined)}
        />
      )}

      {view && (
        <>
          <Row gutter={[16, 16]} className="fa-stats">
            <Col xs={12} md={6}>
              <Card size="small">
                <Statistic title="资产数量" value={view.summary.count} suffix="项" />
              </Card>
            </Col>
            <Col xs={12} md={6}>
              <Card size="small">
                <Statistic
                  title="购买原价"
                  value={view.summary.totalPrice}
                  precision={2}
                  prefix="¥"
                />
              </Card>
            </Col>
            <Col xs={12} md={6}>
              <Card size="small">
                <Statistic
                  title="本月折旧"
                  value={view.summary.currentMonth}
                  precision={2}
                  prefix="¥"
                />
              </Card>
            </Col>
            <Col xs={12} md={6}>
              <Card size="small">
                <Statistic
                  title="当前净值"
                  value={view.summary.totalNetValue}
                  precision={2}
                  prefix="¥"
                />
              </Card>
            </Col>
          </Row>

          <Card
            size="small"
            className="fa-chart-card"
            title={
              <button
                type="button"
                className="fa-chart-toggle"
                aria-expanded={chartOpen}
                onClick={() => setChartOpen((open) => !open)}
              >
                {chartOpen ? <UpOutlined /> : <DownOutlined />}
                <span className="fa-chart-toggle-text">
                  {view.asOf.slice(0, 4)} 年每月折旧额柱状图
                </span>
                <span className="fa-chart-toggle-hint">
                  {chartOpen ? '收起图表' : '展开查看 1–12 月折旧额'}
                </span>
              </button>
            }
            extra={
              chartOpen ? (
                <Typography.Text type="secondary">随查看日期与类型筛选联动</Typography.Text>
              ) : undefined
            }
            styles={{ body: { display: chartOpen ? 'block' : 'none' } }}
          >
            {chartOpen && <DepreciationChart chart={view.chart} />}
          </Card>

          <Card size="small" className="fa-sheet-card">
            <Spin spinning={loading}>
              <Tabs
                activeKey={tabKey}
                onChange={setTabKey}
                items={tabItems}
                tabBarExtraContent={
                  <Space wrap>
                    <Select
                      style={{ width: 170 }}
                      value={typeFilter}
                      options={typeOptions}
                      onChange={handleTypeChange}
                    />
                    <Button
                      icon={singleSelected ? <CopyOutlined /> : <PlusOutlined />}
                      onClick={handleAddClick}
                    >
                      {singleSelected ? '复制并添加' : '添加资产'}
                    </Button>
                    <Tooltip
                      title={
                        selectedSerials.length ? undefined : '请先在表格首列勾选资产'
                      }
                    >
                      <Button
                        icon={<EditOutlined />}
                        disabled={selectedSerials.length === 0}
                        onClick={handleEditSelected}
                      >
                        修改资产
                        {selectedSerials.length > 1 ? `（${selectedSerials.length}）` : ''}
                      </Button>
                    </Tooltip>
                    <Tooltip
                      title={
                        selectedSerials.length ? undefined : '请先在表格首列勾选资产'
                      }
                    >
                      <Button
                        danger
                        disabled={selectedSerials.length === 0}
                        onClick={handleDeleteSelected}
                      >
                        删除资产
                        {selectedSerials.length > 1 ? `（${selectedSerials.length}）` : ''}
                      </Button>
                    </Tooltip>
                    <Button
                      type="primary"
                      icon={<DownloadOutlined />}
                      loading={downloading}
                      onClick={() => void handleDownload()}
                    >
                      下载 Excel
                    </Button>
                  </Space>
                }
              />
            </Spin>
          </Card>
        </>
      )}

      {!view && !error && (
        <Card>
          <div className="fa-empty">
            {loading ? (
              <Spin />
            ) : (
              <Empty description="还没有固定资产折旧表">
                <Button type="primary" onClick={() => setCreateOpen(true)}>
                  新建表格
                </Button>
              </Empty>
            )}
          </div>
        </Card>
      )}

      <AssetFormModal
        open={assetModalOpen}
        mode={assetModalMode}
        asset={editingAsset}
        types={view?.availableTypes ?? []}
        onClose={() => setAssetModalOpen(false)}
        onSubmit={handleSubmitAsset}
        onCreateType={handleCreateType}
      />

      <TableCreateModal
        open={createOpen}
        tables={tables}
        onClose={() => setCreateOpen(false)}
        onCreated={(table) => void handleOpenTable(table)}
        onChanged={refreshTables}
      />

      <ImportTableModal
        open={importOpen}
        tables={tables}
        onClose={() => setImportOpen(false)}
        onImported={(table) => void handleOpenTable(table)}
        onChanged={refreshTables}
      />

      <TableManagerModal
        open={managerOpen}
        tables={tables}
        activeId={tableId}
        onClose={() => setManagerOpen(false)}
        onSelect={(table) => void handleOpenTable(table)}
        onOpenBackups={(table) => setBackupTarget(table)}
        onChanged={handleManagerChanged}
      />

      <BackupRestoreModal
        open={backupTarget !== null}
        table={backupTarget}
        onClose={() => setBackupTarget(null)}
        onRestored={handleBackupRestored}
      />

      <AssetTypeManagerModal
        open={typeManagerOpen}
        onClose={() => setTypeManagerOpen(false)}
        onChanged={handleTypeManagerChanged}
      />

      <BatchEditModal
        open={batchOpen}
        count={selectedSerials.length}
        types={view?.availableTypes ?? []}
        onClose={() => setBatchOpen(false)}
        onConfirm={handleBatchEdit}
      />
    </div>
  );
}
