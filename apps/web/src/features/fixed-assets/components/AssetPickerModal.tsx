import { useEffect, useState } from 'react';
import { Alert, Modal, Select, Typography } from 'antd';
import type { AssetView } from '../types';

interface Props {
  open: boolean;
  mode: 'edit' | 'delete';
  assets: AssetView[];
  onCancel: () => void;
  onConfirm: (asset: AssetView) => Promise<void>;
}

export function AssetPickerModal({ open, mode, assets, onCancel, onConfirm }: Props) {
  const [serial, setSerial] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (open) {
      setSerial(null);
      setError(undefined);
    }
  }, [open]);

  const selected = assets.find((asset) => asset.serial === serial) ?? null;

  const handleOk = async () => {
    if (!selected) return;
    setLoading(true);
    setError(undefined);
    try {
      await onConfirm(selected);
      onCancel();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title={mode === 'edit' ? '选择要修改的资产' : '选择要删除的资产'}
      open={open}
      onCancel={onCancel}
      onOk={() => void handleOk()}
      okText={mode === 'edit' ? '下一步' : '确认删除'}
      okButtonProps={{ danger: mode === 'delete', disabled: !selected }}
      cancelText="取消"
      confirmLoading={loading}
      width={480}
      destroyOnHidden
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      <Select
        style={{ width: '100%' }}
        placeholder="按序号或名称搜索"
        showSearch
        optionFilterProp="label"
        value={serial ?? undefined}
        onChange={(value: number) => setSerial(value)}
        options={assets.map((asset) => ({
          value: asset.serial,
          label: `#${asset.serial} ${asset.name}（${asset.assetType || '未分类'}）`,
        }))}
      />
      {mode === 'delete' && selected && (
        <Alert
          style={{ marginTop: 16 }}
          type="warning"
          showIcon
          message={`删除后不可撤销：#${selected.serial} ${selected.name}`}
          description="删除后序号会重新排列，删除前会自动备份表格文件；资产类型不会被删除。"
        />
      )}
      {mode === 'edit' && (
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 12 }}>
          修改/删除列表展示全部资产，不受当前查看日期与类型筛选影响。
        </Typography.Text>
      )}
    </Modal>
  );
}
