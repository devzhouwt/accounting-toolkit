import { useEffect, useMemo, useState } from 'react';
import { App as AntApp, Alert, Button, Form, Input, InputNumber, Modal, Typography, Upload } from 'antd';
import { InboxOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { UNCATEGORIZED } from '@kbc/core';
import type { ImportParseResult } from '@kbc/core/import';
import { api } from '../api';
import type { TableMeta } from '../types';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const XLSX_NAME = /\.xlsx$/i;

interface Props {
  open: boolean;
  tables: TableMeta[];
  onClose: () => void;
  onImported: (table: TableMeta) => void;
  onChanged: () => Promise<void>;
}

interface ImportValues {
  name: string;
  year: number;
}

function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim().slice(0, 50);
}

export function ImportTableModal({ open, tables, onClose, onImported, onChanged }: Props) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm<ImportValues>();
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportParseResult | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setFileName('');
    setResult(null);
    setError(undefined);
    setParsing(false);
    setImporting(false);
    form.resetFields();
    form.setFieldsValue({ name: '', year: dayjs().year() });
  }, [open, form]);

  const summary = useMemo(() => {
    if (!result || result.assets.length === 0) return null;
    const types = new Set<string>();
    let min = '';
    let max = '';
    for (const asset of result.assets) {
      types.add(asset.assetType || UNCATEGORIZED);
      if (!min || asset.purchaseDate < min) min = asset.purchaseDate;
      if (!max || asset.purchaseDate > max) max = asset.purchaseDate;
    }
    return { count: result.assets.length, types: [...types].slice(0, 8), min, max };
  }, [result]);

  const handleFile = async (selected: File) => {
    setError(undefined);
    setResult(null);
    setFile(null);
    setFileName(selected.name);

    if (!XLSX_NAME.test(selected.name)) {
      setError('仅支持 .xlsx 文件');
      return;
    }
    if (selected.size > MAX_FILE_SIZE) {
      setError('Excel 文件不能超过 10MB');
      return;
    }

    setFile(selected);
    if (!String(form.getFieldValue('name') ?? '').trim()) {
      form.setFieldsValue({ name: baseName(selected.name) });
    }

    setParsing(true);
    try {
      const { parseAssetsWorkbook } = await import('@kbc/core/import');
      const parsed = await parseAssetsWorkbook(await selected.arrayBuffer());
      setResult(parsed);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setParsing(false);
    }
  };

  const handleImport = async () => {
    if (!file || !result || result.issues.length > 0 || result.assets.length === 0) return;
    let values: ImportValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setImporting(true);
    setError(undefined);
    try {
      const imported = await api.importTable({
        name: values.name.trim(),
        year: values.year,
        file,
      });
      message.success(`已导入 ${imported.imported} 条资产：${imported.table.name}`);
      await onChanged();
      onImported(imported.table);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const ready = Boolean(file && result && result.issues.length === 0 && result.assets.length > 0);

  return (
    <Modal
      title="导入 Excel"
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button
          key="import"
          type="primary"
          loading={importing}
          disabled={!ready || parsing}
          onClick={() => void handleImport()}
        >
          导入并新建表格
        </Button>,
      ]}
      width={680}
      forceRender
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}

      <Alert
        type="info"
        showIcon
        message="Excel 格式要求"
        description={
          <div className="import-format">
            <div>
              <strong>必需列</strong>：固定资产、总折旧月、残值率、原价、购买日期
            </div>
            <div>
              <strong>可选列</strong>：资产类型、折旧起始月、备注
            </div>
            <div>
              表头须在前 20 行内，列顺序不限；数据行之间的空行会自动跳过；没有资产类型列或单元格为空时，全部归入“未分类”。
              残值率填小数（5% 填 0.05），日期如 2024-05-20；旧模板的「折旧年限」列仍可识别，按 ×12 换算为总折旧月。
            </div>
          </div>
        }
      />

      <Upload.Dragger
        accept=".xlsx"
        maxCount={1}
        showUploadList={false}
        disabled={parsing || importing}
        beforeUpload={(selected) => {
          void handleFile(selected as File);
          return Upload.LIST_IGNORE;
        }}
        className="import-upload"
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p className="ant-upload-text">点击或拖拽 .xlsx 文件到此处</p>
        <p className="ant-upload-hint">文件只在本机解析，不会上传</p>
      </Upload.Dragger>

      {fileName && (
        <Typography.Paragraph className="import-file" type={error ? 'danger' : undefined}>
          {parsing ? '正在解析：' : '已选择：'}
          {fileName}
        </Typography.Paragraph>
      )}

      {result && result.issues.length > 0 && (
        <Alert
          type="error"
          showIcon
          message={`发现 ${result.issues.length} 处问题，修正 Excel 后重新选择文件`}
          description={
            <ul className="import-issues">
              {result.issues.map((issue, index) => (
                <li key={index}>
                  {issue.row > 0 ? `第 ${issue.row} 行：${issue.message}` : issue.message}
                </li>
              ))}
            </ul>
          }
          style={{ marginBottom: 12 }}
        />
      )}

      {summary && result && result.issues.length === 0 && (
        <Alert
          type="success"
          showIcon
          message={`解析成功：${summary.count} 条资产`}
          description={
            <span>
              工作表「{result.sheetName}」，表头第 {result.headerRow} 行；类型：
              {summary.types.join('、')}
              {summary.types.length === 8 ? ' 等' : ''}；购买日期 {summary.min} ~ {summary.max}
            </span>
          }
          style={{ marginBottom: 12 }}
        />
      )}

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
            <Input maxLength={50} placeholder="默认使用文件名，可修改" disabled={importing} />
          </Form.Item>
          <Form.Item
            name="year"
            label="默认年度"
            rules={[{ required: true, message: '请输入默认年度' }]}
          >
            <InputNumber min={2000} max={2100} precision={0} style={{ width: '100%' }} disabled={importing} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
}
