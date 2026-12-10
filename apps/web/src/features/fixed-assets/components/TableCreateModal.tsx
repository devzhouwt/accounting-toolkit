import { useEffect, useState } from 'react';
import { App as AntApp, Alert, Button, Form, Input, InputNumber, Modal, Select, Typography } from 'antd';
import dayjs from 'dayjs';
import { api } from '../api';
import type { TableMeta } from '../types';

interface Props {
  open: boolean;
  tables: TableMeta[];
  onClose: () => void;
  onCreated: (table: TableMeta) => void;
  onChanged: () => Promise<void>;
}

interface CreateValues {
  name: string;
  year: number;
  inheritFromTableId?: string;
}

export function TableCreateModal({ open, tables, onClose, onCreated, onChanged }: Props) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm<CreateValues>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    form.resetFields();
    form.setFieldsValue({
      name: '',
      year: dayjs().year(),
      inheritFromTableId: undefined,
    });
  }, [open, form]);

  const handleCreate = async () => {
    let values: CreateValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setCreating(true);
    setError(undefined);
    try {
      const { table } = await api.createTable({
        name: values.name.trim(),
        year: values.year,
        inheritFromTableId: values.inheritFromTableId ?? null,
      });
      message.success(`已创建：${table.name}`);
      await onChanged();
      onCreated(table);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      title="新建表格"
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button key="create" type="primary" loading={creating} onClick={() => void handleCreate()}>
          创建表格
        </Button>,
      ]}
      width={560}
      forceRender
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      <Form form={form} layout="vertical" requiredMark="optional">
        <div className="form-grid">
          <Form.Item
            name="name"
            label="表格名称"
            rules={[
              { required: true, whitespace: true, message: '请输入表格名称' },
              {
                validator: (_rule, value: string) => {
                  const trimmed = String(value ?? '').trim();
                  if (trimmed && tables.some((table) => table.name.trim() === trimmed)) {
                    return Promise.reject(new Error(`已存在同名表格「${trimmed}」`));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input maxLength={50} placeholder="例如：固定资产折旧表-2026" />
          </Form.Item>
          <Form.Item
            name="year"
            label="默认年度"
            rules={[{ required: true, message: '请输入默认年度' }]}
            extra="仅作为打开表格时的默认视图年份，快照月份可切换到任意年月"
          >
            <InputNumber min={2000} max={2100} precision={0} style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item name="inheritFromTableId" label="继承资产（可选）">
          <Select
            allowClear
            placeholder="不继承，创建空表"
            options={tables.map((table) => ({
              value: table.id,
              label: `${table.name}（${table.year}）`,
            }))}
          />
        </Form.Item>
        <Typography.Text type="secondary">
          继承规则：仅复制截至今天仍未折旧完毕的资产，序号重新排列。
        </Typography.Text>
      </Form>
    </Modal>
  );
}
