import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, DatePicker, Divider, Form, Input, InputNumber, Modal, Select, Typography } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { fmtMoney, round2 } from '@kbc/core';
import type { AssetPayload, AssetView, CreateTypeResult } from '../types';

interface FormValues {
  name: string;
  assetType?: string;
  lifeYears: number;
  salvageRate: number;
  price: number | null;
  purchaseDate: Dayjs;
  remark?: string;
}

interface Props {
  open: boolean;
  mode: 'add' | 'edit';
  asset?: AssetView | null;
  types: string[];
  onClose: () => void;
  onSubmit: (payload: AssetPayload) => Promise<void>;
  onCreateType: (name: string) => Promise<CreateTypeResult>;
}

export function AssetFormModal({
  open,
  mode,
  asset,
  types,
  onClose,
  onSubmit,
  onCreateType,
}: Props) {
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [typeOpen, setTypeOpen] = useState(false);
  const [typeName, setTypeName] = useState('');
  const [typeError, setTypeError] = useState<string>();
  const [typeSaving, setTypeSaving] = useState(false);

  const price = Form.useWatch('price', form);
  const rate = Form.useWatch('salvageRate', form);
  const salvage = useMemo(() => {
    if (typeof price !== 'number' || typeof rate !== 'number') return '—';
    return fmtMoney(round2(price * (rate / 100)));
  }, [price, rate]);

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    setTypeOpen(false);
    setTypeName('');
    setTypeError(undefined);
    form.setFieldsValue({
      name: asset?.name ?? '',
      assetType: asset?.assetType ? asset.assetType : undefined,
      lifeYears: asset?.lifeYears ?? 3,
      salvageRate: asset ? Math.round(asset.salvageRate * 10000) / 100 : 5,
      price: asset?.price ?? null,
      purchaseDate: asset ? dayjs(asset.purchaseDate) : dayjs(),
      remark: asset?.remark ?? '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, asset, mode]);

  const handleOk = async () => {
    setError(undefined);
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    const payload: AssetPayload = {
      name: values.name.trim(),
      assetType: values.assetType!,
      lifeYears: values.lifeYears,
      salvageRate: Math.round((values.salvageRate / 100) * 1e6) / 1e6,
      price: Math.round((values.price ?? 0) * 100) / 100,
      purchaseDate: values.purchaseDate.format('YYYY-MM-DD'),
      remark: (values.remark ?? '').trim(),
    };
    setSaving(true);
    try {
      await onSubmit(payload);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateType = async () => {
    const name = typeName.trim();
    if (!name) {
      setTypeError('请输入类型名称');
      return;
    }
    setTypeSaving(true);
    setTypeError(undefined);
    try {
      const result = await onCreateType(name);
      form.setFieldValue('assetType', result.name);
      setTypeOpen(false);
      setTypeName('');
    } catch (err) {
      setTypeError((err as Error).message);
    } finally {
      setTypeSaving(false);
    }
  };

  return (
    <>
      <Modal
        title={
          mode === 'add'
            ? '添加资产'
            : `修改资产${asset ? ` · #${asset.serial} ${asset.name}` : ''}`
        }
        open={open}
        onCancel={onClose}
        onOk={() => void handleOk()}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        destroyOnHidden
        width={560}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
        <Form form={form} layout="vertical" preserve={false} requiredMark="optional">
          <Form.Item
            name="name"
            label="固定资产名称"
            rules={[{ required: true, whitespace: true, message: '请输入固定资产名称' }]}
          >
            <Input placeholder="如：手机" maxLength={100} />
          </Form.Item>
          <Form.Item
            name="assetType"
            label="资产类型"
            rules={[{ required: true, message: '请选择资产类型' }]}
          >
            <Select
              showSearch
              placeholder="选择已有类型，或新建"
              optionFilterProp="label"
              options={types.map((type) => ({ value: type, label: type }))}
              dropdownRender={(menu) => (
                <>
                  {menu}
                  <Divider style={{ margin: '4px 0' }} />
                  <Button
                    type="text"
                    icon={<PlusOutlined />}
                    block
                    onClick={() => {
                      setTypeOpen(true);
                      setTypeError(undefined);
                    }}
                  >
                    新建资产类型
                  </Button>
                </>
              )}
            />
          </Form.Item>
          <div className="form-grid">
            <Form.Item
              name="lifeYears"
              label="折旧年限（年）"
              rules={[{ required: true, message: '请输入折旧年限' }]}
            >
              <InputNumber min={1} max={50} precision={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              name="salvageRate"
              label="残值率"
              rules={[{ required: true, message: '请输入残值率' }]}
            >
              <InputNumber min={0} max={99.99} step={0.01} precision={2} addonAfter="%" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              name="price"
              label="原价（元）"
              rules={[{ required: true, message: '请输入原价' }]}
            >
              <InputNumber min={0.01} precision={2} style={{ width: '100%' }} placeholder="0.00" />
            </Form.Item>
            <Form.Item label="残值（自动计算）">
              <Input value={salvage} disabled />
            </Form.Item>
          </div>
          <Form.Item
            name="purchaseDate"
            label="购买日期"
            rules={[{ required: true, message: '请选择购买日期' }]}
          >
            <DatePicker style={{ width: '100%' }} allowClear={false} />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} maxLength={200} showCount placeholder="可选，最多 200 字" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建资产类型"
        open={typeOpen}
        onCancel={() => setTypeOpen(false)}
        onOk={() => void handleCreateType()}
        okText="创建并选中"
        cancelText="取消"
        confirmLoading={typeSaving}
        width={400}
      >
        {typeError && <Alert type="error" showIcon message={typeError} style={{ marginBottom: 12 }} />}
        <Input
          value={typeName}
          onChange={(event) => setTypeName(event.target.value)}
          onPressEnter={() => void handleCreateType()}
          placeholder="1–20 字，如：办公设备"
          maxLength={20}
          autoFocus
        />
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
          “未分类”为系统保留类型，不可创建。
        </Typography.Text>
      </Modal>
    </>
  );
}
