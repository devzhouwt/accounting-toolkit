import { useEffect, useState } from 'react';
import {
  App as AntApp,
  Alert,
  Button,
  Input,
  List,
  Modal,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { UNCATEGORIZED, typeKey } from '@kbc/core';
import { api } from '../api';
import type { AssetTypeSummary } from '../types';

export interface TypeChange {
  kind: 'create' | 'rename' | 'delete';
  from?: string;
  to?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onChanged: (change: TypeChange) => Promise<void>;
}

export function AssetTypeManagerModal({ open, onClose, onChanged }: Props) {
  const { message, modal } = AntApp.useApp();
  const [summary, setSummary] = useState<AssetTypeSummary>();
  const [loading, setLoading] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string>();
  const [renaming, setRenaming] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [replacement, setReplacement] = useState<string>();
  const [deleteError, setDeleteError] = useState<string>();
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setSummary(await api.typeSummary());
    } catch (err) {
      message.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setNewName('');
    setCreateError(undefined);
    setRenameTarget(null);
    setDeleteTarget(null);
    setDeleteError(undefined);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const usageOf = (name: string) => summary?.usage[name] ?? { assets: 0, tables: 0 };

  const duplicateOf = (name: string, except?: string) =>
    Boolean(
      summary?.types.some(
        (type) => typeKey(type) === typeKey(name) && (!except || typeKey(type) !== typeKey(except)),
      ),
    );

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) {
      setCreateError('请输入类型名称');
      return;
    }
    if (name.length > 20) {
      setCreateError('类型名称须为 1–20 个字');
      return;
    }
    if (name === UNCATEGORIZED) {
      setCreateError('“未分类”为系统保留类型');
      return;
    }
    if (duplicateOf(name)) {
      setCreateError(`已存在类型「${name}」`);
      return;
    }
    setCreating(true);
    setCreateError(undefined);
    try {
      await api.createType(name);
      message.success(`已新建类型：${name}`);
      setNewName('');
      await load();
      await onChanged({ kind: 'create' });
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const openRename = (name: string) => {
    setRenameTarget(name);
    setRenameValue(name);
    setRenameError(undefined);
  };

  const handleRename = async () => {
    if (!renameTarget) return;
    const name = renameValue.trim();
    if (!name) {
      setRenameError('请输入类型名称');
      return;
    }
    if (name.length > 20) {
      setRenameError('类型名称须为 1–20 个字');
      return;
    }
    if (name !== renameTarget && duplicateOf(name, renameTarget)) {
      setRenameError(`已存在类型「${name}」`);
      return;
    }
    setRenaming(true);
    setRenameError(undefined);
    try {
      const result = await api.renameType(renameTarget, name);
      message.success(
        result.assets > 0
          ? `已重命名，${result.assets} 条资产同步更新`
          : '已重命名',
      );
      setRenameTarget(null);
      await load();
      await onChanged({ kind: 'rename', from: renameTarget, to: result.name });
    } catch (err) {
      setRenameError((err as Error).message);
    } finally {
      setRenaming(false);
    }
  };

  const doDelete = async (name: string, target?: string) => {
    const result = await api.deleteType(name, target);
    const label = result.replacement || UNCATEGORIZED;
    message.success(
      result.assets > 0
        ? `已删除「${name}」，${result.assets} 条资产已改为「${label}」`
        : `已删除「${name}」`,
    );
    await load();
    await onChanged({ kind: 'delete', from: name, to: result.replacement });
  };

  const openDelete = (name: string) => {
    if (usageOf(name).assets === 0) {
      modal.confirm({
        title: `删除「${name}」？`,
        content: '该类型未被使用，删除后不可恢复。',
        okText: '确认删除',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: async () => {
          try {
            await doDelete(name);
          } catch (err) {
            message.error((err as Error).message);
            throw err;
          }
        },
      });
      return;
    }
    setDeleteTarget(name);
    setReplacement(undefined);
    setDeleteError(undefined);
  };

  const handleDelete = async () => {
    if (!deleteTarget || !replacement) return;
    setDeleting(true);
    setDeleteError(undefined);
    try {
      await doDelete(deleteTarget, replacement);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError((err as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const replacementOptions = [
    ...(summary?.types ?? [])
      .filter(
        (type) =>
          !deleteTarget || typeKey(type) !== typeKey(deleteTarget),
      )
      .map((type) => ({ value: type, label: type })),
    { value: UNCATEGORIZED, label: '未分类' },
  ];

  return (
    <>
      <Modal
        title="管理资产类型"
        open={open}
        onCancel={onClose}
        footer={<Button onClick={onClose}>关闭</Button>}
        width={640}
        forceRender
      >
        <Alert
          type="info"
          showIcon
          message="资产类型库全局共用"
          description="新建、重命名、删除会影响所有表格，不仅限当前表格。"
          style={{ marginBottom: 12 }}
        />

        <Space.Compact style={{ width: '100%', marginBottom: 8 }}>
          <Input
            value={newName}
            maxLength={20}
            placeholder="新类型名称，1–20 字"
            disabled={creating}
            onChange={(event) => {
              setNewName(event.target.value);
              setCreateError(undefined);
            }}
            onPressEnter={() => void handleCreate()}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            loading={creating}
            onClick={() => void handleCreate()}
          >
            新建
          </Button>
        </Space.Compact>
        {createError && (
          <Alert type="error" showIcon message={createError} style={{ marginBottom: 8 }} />
        )}

        <List
          loading={loading}
          dataSource={summary?.types ?? []}
          locale={{ emptyText: '暂无资产类型' }}
          style={{ maxHeight: 300, overflow: 'auto' }}
          renderItem={(name) => {
            const usage = usageOf(name);
            return (
              <List.Item
                actions={[
                  <Button
                    key="rename"
                    type="link"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => openRename(name)}
                  >
                    重命名
                  </Button>,
                  <Button
                    key="delete"
                    type="link"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => openDelete(name)}
                  >
                    删除
                  </Button>,
                ]}
              >
                <List.Item.Meta
                  title={
                    <Space>
                      <span>{name}</span>
                      {usage.assets === 0 && <Tag>未使用</Tag>}
                    </Space>
                  }
                  description={`${usage.assets} 条资产 · ${usage.tables} 张表`}
                />
              </List.Item>
            );
          }}
        />

        {summary && (
          <div className="type-uncategorized">
            <Space>
              <span>{UNCATEGORIZED}</span>
              <Tag>系统保留</Tag>
            </Space>
            <Typography.Text type="secondary">
              {summary.uncategorized.assets} 条资产 · {summary.uncategorized.tables}{' '}
              张表（不可重命名或删除）
            </Typography.Text>
          </div>
        )}
      </Modal>

      <Modal
        title="重命名资产类型"
        open={renameTarget !== null}
        onCancel={() => setRenameTarget(null)}
        onOk={() => void handleRename()}
        okText="保存"
        cancelText="取消"
        confirmLoading={renaming}
        width={420}
      >
        {renameError && (
          <Alert type="error" showIcon message={renameError} style={{ marginBottom: 12 }} />
        )}
        <Input
          value={renameValue}
          maxLength={20}
          autoFocus
          onChange={(event) => {
            setRenameValue(event.target.value);
            setRenameError(undefined);
          }}
          onPressEnter={() => void handleRename()}
        />
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
          重命名后，所有表格中使用该类型的资产会同步更新。
        </Typography.Text>
      </Modal>

      <Modal
        title={`删除「${deleteTarget ?? ''}」`}
        open={deleteTarget !== null}
        onCancel={() => setDeleteTarget(null)}
        onOk={() => void handleDelete()}
        okText="确认删除"
        okButtonProps={{ danger: true, disabled: !replacement }}
        cancelText="取消"
        confirmLoading={deleting}
        width={460}
      >
        {deleteError && (
          <Alert type="error" showIcon message={deleteError} style={{ marginBottom: 12 }} />
        )}
        {deleteTarget && (
          <Alert
            type="warning"
            showIcon
            message={`该类型正被 ${usageOf(deleteTarget).assets} 条资产使用（跨 ${
              usageOf(deleteTarget).tables
            } 张表）`}
            description="删除前必须选择一个替换类型，相关资产会一次性迁移。"
            style={{ marginBottom: 12 }}
          />
        )}
        <Select
          style={{ width: '100%' }}
          placeholder="选择替换类型"
          value={replacement}
          options={replacementOptions}
          onChange={setReplacement}
        />
      </Modal>
    </>
  );
}
