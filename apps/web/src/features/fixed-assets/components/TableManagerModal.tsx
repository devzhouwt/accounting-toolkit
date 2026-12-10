import { useEffect, useState } from 'react';
import { App as AntApp, Alert, Button, Input, List, Modal, Popconfirm, Space, Tag } from 'antd';
import { DeleteOutlined, EditOutlined, FolderOpenOutlined, HistoryOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api';
import type { TableMeta } from '../types';

interface Props {
  open: boolean;
  tables: TableMeta[];
  activeId?: string;
  onClose: () => void;
  onSelect: (table: TableMeta) => void;
  onOpenBackups: (table: TableMeta) => void;
  onChanged: () => Promise<void>;
}

function formatTime(iso: string): string {
  return dayjs(iso).format('YYYY-MM-DD HH:mm');
}

export function TableManagerModal({
  open,
  tables,
  activeId,
  onClose,
  onSelect,
  onOpenBackups,
  onChanged,
}: Props) {
  const { message } = AntApp.useApp();
  const [renameTarget, setRenameTarget] = useState<TableMeta | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setRenameTarget(null);
  }, [open]);

  const handleDelete = async (table: TableMeta) => {
    try {
      await api.deleteTable(table.id);
      message.success(`已删除：${table.name}`);
      await onChanged();
    } catch (err) {
      message.error((err as Error).message);
    }
  };

  const openRename = (table: TableMeta) => {
    setRenameTarget(table);
    setRenameName(table.name);
    setRenameError(undefined);
  };

  const handleRename = async () => {
    if (!renameTarget) return;
    const name = renameName.trim();
    if (!name) {
      setRenameError('请输入表格名称');
      return;
    }
    if (tables.some((table) => table.id !== renameTarget.id && table.name.trim() === name)) {
      setRenameError(`已存在同名表格「${name}」`);
      return;
    }
    setRenaming(true);
    setRenameError(undefined);
    try {
      await api.renameTable(renameTarget.id, name);
      message.success('已重命名');
      setRenameTarget(null);
      await onChanged();
    } catch (err) {
      setRenameError((err as Error).message);
    } finally {
      setRenaming(false);
    }
  };

  return (
    <>
      <Modal
        title="管理表格"
        open={open}
        onCancel={onClose}
        footer={<Button onClick={onClose}>关闭</Button>}
        width={680}
        forceRender
      >
        <List
          dataSource={tables}
          locale={{ emptyText: '暂无表格' }}
          renderItem={(table) => (
            <List.Item
              actions={[
                <Button
                  key="open"
                  type="link"
                  size="small"
                  icon={<FolderOpenOutlined />}
                  onClick={() => onSelect(table)}
                >
                  打开
                </Button>,
                <Button
                  key="rename"
                  type="link"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() => openRename(table)}
                >
                  重命名
                </Button>,
                <Button
                  key="backups"
                  type="link"
                  size="small"
                  icon={<HistoryOutlined />}
                  onClick={() => onOpenBackups(table)}
                >
                  备份
                </Button>,
                <Popconfirm
                  key="delete"
                  title={`删除「${table.name}」？`}
                  description="表格及其资产将被删除，删除前会自动备份当前数据，不可撤销。"
                  okText="确认删除"
                  cancelText="取消"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => void handleDelete(table)}
                >
                  <Button type="link" size="small" danger icon={<DeleteOutlined />}>
                    删除
                  </Button>
                </Popconfirm>,
              ]}
            >
              <List.Item.Meta
                title={
                  <Space>
                    <span>{table.name}</span>
                    <Tag>默认年度 {table.year}</Tag>
                    {table.id === activeId && <Tag color="blue">当前</Tag>}
                  </Space>
                }
                description={`最后打开 ${formatTime(table.lastOpenedAt)} · 最后更新 ${formatTime(
                  table.updatedAt,
                )}`}
              />
            </List.Item>
          )}
        />
      </Modal>

      <Modal
        title="重命名表格"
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
          value={renameName}
          maxLength={50}
          autoFocus
          onChange={(event) => setRenameName(event.target.value)}
          onPressEnter={() => void handleRename()}
        />
      </Modal>
    </>
  );
}
