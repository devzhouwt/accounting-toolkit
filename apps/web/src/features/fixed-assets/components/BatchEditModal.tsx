import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { UNCATEGORIZED, type AssetPatch } from '@kbc/core';

interface FormValues {
  assetType?: string;
  totalMonths?: number | null;
  salvageRate?: number | null;
  price?: number | null;
  purchaseDate?: Dayjs | null;
  startMonth?: Dayjs | null;
  remark?: string;
}

interface Props {
  open: boolean;
  count: number;
  types: string[];
  onClose: () => void;
  onConfirm: (patch: AssetPatch) => Promise<void>;
}

export function BatchEditModal({ open, count, types, onClose, onConfirm }: Props) {
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    setSaving(false);
    setError(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const typeOptions = useMemo(() => {
    const values = [...types];
    if (!values.includes(UNCATEGORIZED)) values.push(UNCATEGORIZED);
    return values.map((value) => ({
      value,
      label: value === UNCATEGORIZED ? '未分类' : value,
    }));
  }, [types]);

  const handleOk = async () => {
    setError(undefined);
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }

    const patch: AssetPatch = {};
    if (values.assetType !== undefined) {
      patch.assetType = values.assetType === UNCATEGORIZED ? '' : values.assetType;
    }
    if (typeof values.totalMonths === 'number') patch.totalMonths = values.totalMonths;
    if (typeof values.salvageRate === 'number') {
      patch.salvageRate = Math.round((values.salvageRate / 100) * 1e6) / 1e6;
    }
    if (typeof values.price === 'number') {
      patch.price = Math.round(values.price * 100) / 100;
    }
    if (values.purchaseDate) patch.purchaseDate = values.purchaseDate.format('YYYY-MM-DD');
    if (values.startMonth) patch.startMonth = values.startMonth.format('YYYY-MM');
    if (values.remark !== undefined) patch.remark = values.remark.trim();

    if (Object.keys(patch).length === 0) {
      setError('请至少填写一个要修改的字段');
      return;
    }

    setSaving(true);
    try {
      await onConfirm(patch);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`修改资产 · 已选择 ${count} 条`}
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button key="save" type="primary" loading={saving} onClick={() => void handleOk()}>
          保存
        </Button>,
      ]}
      width={560}
      forceRender
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      <Alert
        type="info"
        showIcon
        message="未填写的字段保持各资产原值"
        description="资产名称不支持批量修改；资产类型只能从已有类型中选择。"
        style={{ marginBottom: 12 }}
      />
      <Form form={form} layout="vertical" preserve={false} requiredMark="optional">
        <Form.Item name="assetType" label="资产类型">
          <Select
            allowClear
            showSearch
            placeholder="保持原值"
            optionFilterProp="label"
            options={typeOptions}
          />
        </Form.Item>
        <div className="form-grid">
          <Form.Item
            name="totalMonths"
            label="总折旧月"
            rules={[
              { type: 'number', min: 1, max: 600, message: '总折旧月须为 1–600 的整数' },
            ]}
          >
            <InputNumber
              min={1}
              max={600}
              precision={0}
              style={{ width: '100%' }}
              placeholder="保持原值"
            />
          </Form.Item>
          <Form.Item
            name="salvageRate"
            label="残值率"
            rules={[
              { type: 'number', min: 0, max: 99.99, message: '残值率须在 0%–99.99% 之间' },
            ]}
          >
            <InputNumber
              min={0}
              max={99.99}
              step={0.01}
              precision={2}
              addonAfter="%"
              style={{ width: '100%' }}
              placeholder="保持原值"
            />
          </Form.Item>
          <Form.Item
            name="price"
            label="原价（元）"
            rules={[{ type: 'number', min: 0.01, message: '原价须大于 0' }]}
          >
            <InputNumber
              min={0.01}
              precision={2}
              style={{ width: '100%' }}
              placeholder="保持原值"
            />
          </Form.Item>
        </div>
        <div className="form-grid">
          <Form.Item name="purchaseDate" label="购买日期">
            <DatePicker style={{ width: '100%' }} allowClear placeholder="保持原值" />
          </Form.Item>
          <Form.Item
            name="startMonth"
            label="折旧起始月"
            tooltip="未填写则保留各资产原值；若某资产原起始月早于新的购买月份，保存时会提示冲突。"
            rules={[
              {
                validator: (_rule, value: Dayjs | undefined) => {
                  const purchase = form.getFieldValue('purchaseDate') as Dayjs | undefined;
                  if (value && purchase && value.isBefore(purchase, 'month')) {
                    return Promise.reject(
                      new Error(
                        `折旧起始月不能早于购买日期所在月份（${purchase.format('YYYY-MM')}）`,
                      ),
                    );
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <DatePicker
              picker="month"
              style={{ width: '100%' }}
              allowClear
              placeholder="保持原值"
            />
          </Form.Item>
        </div>
        <Form.Item name="remark" label="备注">
          <Input.TextArea rows={2} maxLength={200} showCount placeholder="留空保持原值" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
