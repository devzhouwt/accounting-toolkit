import { useEffect, useState } from 'react';
import {
  App as AntApp,
  Alert,
  Button,
  Divider,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Popconfirm,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import { DeleteOutlined, EditOutlined, FolderOpenOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api';
import type { TableMeta } from '../types';

interface Props {
  open: boolean;
  tables: TableMeta[];
  activeId?: string;
  onClose: () => void;
  onSelect: (table: TableMeta) => void;
  onChanged: () => Promise<void>;
}

interface CreateValues {
  name: string;
  year: number;
  inheritFromTableId?: string;
}

function formatTime(iso: string): string {
  return dayjs(iso).format('YYYY-MM-DD HH:mm');
}

export function TableManagerModal({ open, tables, activeId, onClose, onSelect, onChanged }: Props) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm<CreateValues>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const [renameTarget, setRenameTarget] = useState<TableMeta | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    setRenameTarget(null);
    const year = dayjs().year();
    form.setFieldsValue({
      name: `固定资产折旧表-${year}`,
      year,
      inheritFromTableId: undefined,
    });
  }, [open, form]);

  const handleYearChange = (value: number | string | null) => {
    const year = Number(value);
    if (!Number.isInteger(year)) return;
    const previous = form.getFieldValue('year');
    const name = String(form.getFieldValue('name') ?? '');
    if (!name.trim() || name === `固定资产折旧表-${previous}`) {
      form.setFieldValue('name', `固定资产折旧表-${year}`);
    }
    form.setFieldValue('year', year);
  };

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
      onSelect(table);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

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
        <Typography.Text strong>新建表格</Typography.Text>
        <div style={{ marginTop: 8 }}>
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
          <Form form={form} layout="vertical" requiredMark="optional">
            <div className="form-grid">
              <Form.Item
                name="name"
                label="表格名称"
                rules={[{ required: true, whitespace: true, message: '请输入表格名称' }]}
              >
                <Input maxLength={50} placeholder="固定资产折旧表-2026" />
              </Form.Item>
              <Form.Item
                name="year"
                label="默认年度"
                rules={[{ required: true, message: '请输入默认年度' }]}
                extra="仅作为打开表格时的默认视图年份，快照月份可切换到任意年月"
              >
                <InputNumber
                  min={2000}
                  max={2100}
                  precision={0}
                  style={{ width: '100%' }}
                  onChange={handleYearChange}
                />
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
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
              继承规则：仅复制截至今天仍未折旧完毕的资产，序号重新排列。
            </Typography.Text>
            <Button type="primary" loading={creating} onClick={() => void handleCreate()}>
              创建表格
            </Button>
          </Form>
        </div>

        <Divider />

        <Typography.Text strong>已有表格（{tables.length}）</Typography.Text>
        <List
          style={{ marginTop: 8 }}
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
                <Popconfirm
                  key="delete"
                  title={`删除「${table.name}」？`}
                  description="表格及其资产将被删除（本地模式会保留 Excel 备份），不可撤销。"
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
