import { useEffect, useState } from 'react';
import { App as AntApp, Alert, Button, List, Modal, Popconfirm, Space, Spin, Tag } from 'antd';
import { HistoryOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, IS_STATIC } from '../api';
import type { BackupEntry, TableMeta } from '../types';

interface Props {
  open: boolean;
  table: TableMeta | null;
  onClose: () => void;
  onRestored: (table: TableMeta) => Promise<void>;
}

function formatTime(iso: string): string {
  return dayjs(iso).format('YYYY-MM-DD HH:mm:ss');
}

export function BackupRestoreModal({ open, table, onClose, onRestored }: Props) {
  const { message } = AntApp.useApp();
  const [entries, setEntries] = useState<BackupEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!open || !table) return;
    let alive = true;
    setLoading(true);
    setError(undefined);
    api
      .backups(table.id)
      .then((data) => {
        if (alive) setEntries(data.backups);
      })
      .catch((err) => {
        if (alive) {
          setEntries([]);
          setError((err as Error).message);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, table]);

  const handleRestore = async (entry: BackupEntry) => {
    if (!table) return;
    setRestoring(entry.stamp);
    setError(undefined);
    try {
      const { table: restored } = await api.restoreBackup(table.id, entry.stamp);
      await onRestored(restored);
      message.success(`已恢复到 ${formatTime(entry.createdAt)} 的备份`);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRestoring(undefined);
    }
  };

  return (
    <Modal
      title={table ? `备份恢复 · ${table.name}` : '备份恢复'}
      open={open}
      onCancel={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
      width={640}
      forceRender
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message={
          IS_STATIC
            ? '每次保存前系统会自动备份，最多保留最近 20 份；备份保存在当前浏览器，清理站点数据会一并删除。恢复会用所选备份覆盖当前表格数据，恢复前会自动把当前状态再备份一次。'
            : '每次保存前系统会自动备份，最多保留最近 20 份。恢复会用所选备份覆盖当前表格数据，恢复前会自动把当前状态再备份一次。'
        }
      />
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      <Spin spinning={loading}>
        <List
          dataSource={entries}
          locale={{ emptyText: '暂无备份' }}
          renderItem={(entry) => (
            <List.Item
              actions={[
                <Popconfirm
                  key="restore"
                  title={`恢复到 ${formatTime(entry.createdAt)} 的备份？`}
                  description="当前表格数据将被该备份覆盖（恢复前会自动备份当前状态）。"
                  okText="确认恢复"
                  cancelText="取消"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => void handleRestore(entry)}
                >
                  <Button
                    type="link"
                    size="small"
                    danger
                    icon={<HistoryOutlined />}
                    loading={restoring === entry.stamp}
                  >
                    恢复
                  </Button>
                </Popconfirm>,
              ]}
            >
              <List.Item.Meta
                title={
                  <Space>
                    <span>{formatTime(entry.createdAt)}</span>
                    <Tag>{entry.assets} 条资产</Tag>
                  </Space>
                }
              />
            </List.Item>
          )}
        />
      </Spin>
    </Modal>
  );
}
