import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, DatePicker, Divider, Form, Input, InputNumber, Modal, Select, Typography } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { defaultStartMonth, fmtMoney, round2 } from '@kbc/core';
import type { AssetPayload, AssetView, CreateTypeResult } from '../types';

interface FormValues {
  name: string;
  assetType?: string;
  totalMonths: number;
  salvageRate: number;
  price: number | null;
  purchaseDate: Dayjs;
  startMonth: Dayjs;
  remark?: string;
}

interface Props {
  open: boolean;
  mode: 'add' | 'edit' | 'copy';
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
  // 购买月存成字符串：watch Dayjs 会让 rc-field-form 的深比较撞上循环引用告警
  const [purchaseMonth, setPurchaseMonth] = useState('');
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
    const purchase = asset ? dayjs(asset.purchaseDate) : dayjs();
    setPurchaseMonth(purchase.format('YYYY-MM'));
    const name =
      mode === 'copy' && asset ? `${asset.name.slice(0, 96)}（副本）` : asset?.name ?? '';
    form.setFieldsValue({
      name,
      assetType: asset?.assetType ? asset.assetType : undefined,
      totalMonths: asset?.totalMonths ?? 36,
      salvageRate: asset ? Math.round(asset.salvageRate * 10000) / 100 : 5,
      price: asset?.price ?? null,
      purchaseDate: purchase,
      startMonth: dayjs(`${asset?.startMonth || defaultStartMonth(purchase.format('YYYY-MM-DD'))}-01`),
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
      totalMonths: values.totalMonths,
      salvageRate: Math.round((values.salvageRate / 100) * 1e6) / 1e6,
      price: Math.round((values.price ?? 0) * 100) / 100,
      purchaseDate: values.purchaseDate.format('YYYY-MM-DD'),
      startMonth: values.startMonth.format('YYYY-MM'),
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

  /** 购买日期一变，起始月回到「购买次月」这个默认值，避免残留与新月不匹配的旧值。 */
  const handlePurchaseChange = (value: Dayjs | null) => {
    if (!value) return;
    setPurchaseMonth(value.format('YYYY-MM'));
    form.setFieldValue(
      'startMonth',
      dayjs(`${defaultStartMonth(value.format('YYYY-MM-DD'))}-01`),
    );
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
          mode === 'copy'
            ? '复制并添加资产'
            : mode === 'add'
              ? '添加资产'
              : `修改资产${asset ? ` · #${asset.serial} ${asset.name}` : ''}`
        }
        open={open}
        onCancel={onClose}
        onOk={() => void handleOk()}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        forceRender
        width={560}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
        {mode === 'copy' && (
          <Alert
            type="info"
            showIcon
            message="已复制所选资产，保存后生成新资产；原资产不受影响。"
            style={{ marginBottom: 12 }}
          />
        )}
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
              name="totalMonths"
              label="总折旧月"
              tooltip="折旧总月数，如 3 年填 36；不足一年可填 6、18 等。"
              rules={[{ required: true, message: '请输入总折旧月' }]}
            >
              <InputNumber min={1} max={600} precision={0} style={{ width: '100%' }} />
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
          <div className="form-grid">
            <Form.Item
              name="purchaseDate"
              label="购买日期"
              rules={[{ required: true, message: '请选择购买日期' }]}
            >
              <DatePicker
                style={{ width: '100%' }}
                allowClear={false}
                onChange={handlePurchaseChange}
              />
            </Form.Item>
            <Form.Item
              name="startMonth"
              label="折旧起始月"
              tooltip="首个计提折旧的月份。默认购买日期的下个月，可手动改为购买当月或更晚的月份。"
              rules={[
                { required: true, message: '请选择折旧起始月' },
                {
                  validator: (_rule, value: Dayjs | undefined) => {
                    if (!value || !purchaseMonth) return Promise.resolve();
                    if (value.isBefore(dayjs(`${purchaseMonth}-01`), 'month')) {
                      return Promise.reject(
                        new Error(`折旧起始月不能早于购买日期所在月份（${purchaseMonth}）`),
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
                allowClear={false}
                disabled={!purchaseMonth}
                disabledDate={(current) =>
                  purchaseMonth ? current.isBefore(dayjs(`${purchaseMonth}-01`), 'month') : false
                }
              />
            </Form.Item>
          </div>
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
