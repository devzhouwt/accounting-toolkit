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
  Typography,
} from 'antd';
import { DownloadOutlined, DownOutlined, PlusOutlined, SettingOutlined, UpOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useSearchParams } from 'react-router-dom';
import { ALL_TYPES, UNCATEGORIZED, defaultAsOf } from '@kbc/core';
import { api, IS_STATIC } from '../api';
import type { AssetPayload, AssetView, TableMeta, ViewResponse } from '../types';
import { AssetFormModal } from '../components/AssetFormModal';
import { AssetPickerModal } from '../components/AssetPickerModal';
import { DepreciationChart } from '../components/DepreciationChart';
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

  const [createOpen, setCreateOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [assetModalMode, setAssetModalMode] = useState<'add' | 'edit'>('add');
  const [editingAsset, setEditingAsset] = useState<AssetView | null>(null);
  const [pickerMode, setPickerMode] = useState<'edit' | 'delete' | null>(null);

  const applyView = useCallback(
    (next: ViewResponse) => {
      setView(next);
      setTableId(next.table.id);
      setAsOf(next.asOf);
      setTypeFilter(next.activeType);
      setCellEdit(null);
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
          editing={cellEdit}
          onEdit={setCellEdit}
          renderEditor={renderCellEditor}
        />
      ),
    }));
    // renderCellEditor 依赖 asOf 与当前表格，随它们一起刷新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, cellEdit, asOf]);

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

  const openAdd = () => {
    setEditingAsset(null);
    setAssetModalMode('add');
    setAssetModalOpen(true);
  };

  const handlePickForEdit = async (asset: AssetView) => {
    setEditingAsset(asset);
    setAssetModalMode('edit');
    setAssetModalOpen(true);
  };

  const handleDeleteAsset = async (asset: AssetView) => {
    if (!view || !asOf) return;
    const next = await api.deleteAsset(view.table.id, asset.serial, asOf, typeFilter);
    applyView(next);
    message.success(`已删除：#${asset.serial} ${asset.name}`);
  };

  const handleSubmitAsset = async (payload: AssetPayload) => {
    if (!view || !asOf) return;
    const body = { ...payload, expectedUpdatedAt: view.table.updatedAt };
    if (assetModalMode === 'add') {
      const next = await api.addAsset(view.table.id, body, asOf, typeFilter);
      applyView(next);
      const added = next.assets[next.assets.length - 1];
      if (added && !added.purchased) {
        message.warning('资产已保存；尚未采购，已置于表格末尾灰色显示');
      } else if (added && !added.visible) {
        message.warning('资产已保存，但类型与当前筛选不匹配，暂不显示');
      } else {
        message.success('资产已添加');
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
            <Button icon={<SettingOutlined />} onClick={() => setManagerOpen(true)}>
              管理表格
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
                    <Button icon={<PlusOutlined />} onClick={openAdd}>
                      添加资产
                    </Button>
                    <Button onClick={() => setPickerMode('edit')}>修改资产</Button>
                    <Button danger onClick={() => setPickerMode('delete')}>
                      删除资产
                    </Button>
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

      <AssetPickerModal
        open={pickerMode !== null}
        mode={pickerMode ?? 'edit'}
        assets={view?.assets ?? []}
        onCancel={() => setPickerMode(null)}
        onConfirm={pickerMode === 'delete' ? handleDeleteAsset : handlePickForEdit}
      />

      <TableCreateModal
        open={createOpen}
        tables={tables}
        onClose={() => setCreateOpen(false)}
        onCreated={(table) => void handleOpenTable(table)}
        onChanged={refreshTables}
      />

      <TableManagerModal
        open={managerOpen}
        tables={tables}
        activeId={tableId}
        onClose={() => setManagerOpen(false)}
        onSelect={(table) => void handleOpenTable(table)}
        onChanged={handleManagerChanged}
      />
    </div>
  );
}
