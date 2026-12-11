import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseAssetsWorkbook } from './import';

async function buildWorkbook(
  build: (workbook: ExcelJS.Workbook) => void,
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  build(workbook);
  return (await workbook.xlsx.writeBuffer()) as unknown as ArrayBuffer;
}

const HEADERS = [
  '固定资产',
  '资产类型',
  '总折旧月',
  '残值率',
  '原价',
  '购买日期',
  '折旧起始月',
  '备注',
];

describe('parseAssetsWorkbook', () => {
  it('解析首行表头的简版表格，空类型归入未分类', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.addRow(HEADERS);
      sheet.addRow(['手机', '电子设备', 36, 0.05, 5000, '2024-01-15', '2024-03', '测试']);
      sheet.addRow(['冰箱', '', 60, '3%', 3000, new Date(Date.UTC(2024, 5, 10)), '', '']);
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.issues).toEqual([]);
    expect(result.sheetName).toBe('Sheet1');
    expect(result.headerRow).toBe(1);
    expect(result.assets).toHaveLength(2);
    expect(result.assets[0]).toMatchObject({
      name: '手机',
      assetType: '电子设备',
      totalMonths: 36,
      salvageRate: 0.05,
      price: 5000,
      purchaseDate: '2024-01-15',
      startMonth: '2024-03',
      remark: '测试',
    });
    expect(result.assets[1]).toMatchObject({
      name: '冰箱',
      assetType: '',
      startMonth: '2024-07',
      purchaseDate: '2024-06-10',
    });
    expect(result.assets[1].salvageRate).toBeCloseTo(0.03);
  });

  it('兼容旧版「折旧年限」表头并按 ×12 换算', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.addRow(['固定资产', '折旧年限', '残值率', '原价', '购买日期']);
      sheet.addRow(['手机', 3, 0.05, 5000, '2024-01-15']);
      sheet.addRow(['平板', 1.5, 0.05, 3000, '2024-06-10']);
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.issues).toEqual([]);
    expect(result.assets.map((asset) => asset.totalMonths)).toEqual([36, 18]);
  });

  it('没有资产类型列时全部归入未分类', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.addRow(['固定资产', '总折旧月', '残值率', '原价', '购买日期']);
      sheet.addRow(['手机', 36, 0.05, 5000, '2024-01-15']);
      sheet.addRow(['冰箱', 60, 0.03, 3000, '2024-06-10']);
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.issues).toEqual([]);
    expect(result.assets).toHaveLength(2);
    expect(result.assets.map((asset) => asset.assetType)).toEqual(['', '']);
  });

  it('预编号模板：数据行之间夹有空行时继续扫描', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('折旧明细表');
      const header: Record<string, string> = {
        B: '序号',
        C: '固定资产',
        D: '总折旧月',
        E: '残值率',
        F: '原价',
        G: '残值',
        H: '购买日期',
        I: '月折旧额',
        J: '本月折旧额',
        K: '累计折旧额',
        L: '净值',
        M: '备注',
      };
      for (const [column, title] of Object.entries(header)) {
        sheet.getCell(`${column}9`).value = title;
      }
      // 模板预留序号；第 10–11、14–22 行只有序号，业务列为空
      for (let row = 10; row <= 26; row += 1) {
        sheet.getCell(`B${row}`).value = row - 9;
      }
      const put = (row: number, name: string, price: number, date: Date) => {
        sheet.getCell(`C${row}`).value = name;
        sheet.getCell(`D${row}`).value = 36;
        sheet.getCell(`E${row}`).value = 0.05;
        sheet.getCell(`F${row}`).value = price;
        sheet.getCell(`H${row}`).value = date;
      };
      put(12, '手机', 4419.47, new Date(Date.UTC(2023, 9, 12)));
      put(13, '冰箱', 3701.06, new Date(Date.UTC(2024, 4, 5)));
      put(23, '便携式五参数分析仪', 10176.99, new Date(Date.UTC(2023, 11, 1)));
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.issues).toEqual([]);
    expect(result.headerRow).toBe(9);
    expect(result.assets.map((asset) => asset.name)).toEqual([
      '手机',
      '冰箱',
      '便携式五参数分析仪',
    ]);
    expect(result.assets.map((asset) => asset.startMonth)).toEqual([
      '2023-11',
      '2024-06',
      '2024-01',
    ]);
    expect(result.assets.every((asset) => asset.assetType === '')).toBe(true);
  });

  it('派生列数值与关键字段不匹配也不影响导入', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.addRow([...HEADERS, '残值', '月折旧额', '本月折旧额', '累计折旧额', '净值']);
      sheet.addRow([
        '手机',
        '电子设备',
        36,
        0.05,
        5000,
        '2024-01-15',
        '2024-02',
        '',
        99,
        0.01,
        123456,
        999999,
        -1,
      ]);
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.issues).toEqual([]);
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0]).toMatchObject({
      name: '手机',
      assetType: '电子设备',
      totalMonths: 36,
      salvageRate: 0.05,
      price: 5000,
      purchaseDate: '2024-01-15',
      startMonth: '2024-02',
    });
  });

  it('解析系统导出布局：表头在第 9 行、列位偏移、预留空行结束', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('折旧明细表');
      sheet.getCell('C2').value = '固定资产折旧表';
      sheet.getCell('C4').value = '快照月份';
      const mapping: Record<string, string> = {
        C: '固定资产',
        D: '资产类型',
        E: '总折旧月',
        F: '残值率',
        G: '原价',
        I: '购买日期',
        J: '折旧起始月',
        O: '备注',
      };
      for (const [column, title] of Object.entries(mapping)) {
        sheet.getCell(`${column}9`).value = title;
      }
      sheet.getCell('C10').value = '电脑';
      sheet.getCell('D10').value = '电子设备';
      sheet.getCell('E10').value = 48;
      sheet.getCell('F10').value = 0.05;
      sheet.getCell('G10').value = 8000;
      sheet.getCell('I10').value = new Date(Date.UTC(2023, 9, 12));
      sheet.getCell('J10').value = new Date(Date.UTC(2023, 10, 1));
      sheet.getCell('O10').value = '办公室';
      // 预留行：名称与业务列均为空，仅计算列带公式
      sheet.getCell('K11').value = { formula: 'IF(C11="","",1)', result: '' };
      sheet.getCell('L11').value = { formula: 'IF(C11="","",1)', result: '' };
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.issues).toEqual([]);
    expect(result.headerRow).toBe(9);
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0]).toMatchObject({
      name: '电脑',
      assetType: '电子设备',
      totalMonths: 48,
      purchaseDate: '2023-10-12',
      startMonth: '2023-11',
      remark: '办公室',
    });
  });

  it('缺少必需列时整单报错并指明列名', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.addRow(['固定资产', '资产类型', '总折旧月', '残值率', '购买日期']);
      sheet.addRow(['手机', '电子设备', 36, 0.05, '2024-01-15']);
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.assets).toEqual([]);
    expect(result.issues[0].message).toContain('缺少必需列：原价');
  });

  it('校验失败的行带行号与原因', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.addRow(HEADERS);
      sheet.addRow(['手机', '电子设备', 36, 'abc', -5, '2024-13-40', '', '']);
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.assets).toEqual([]);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].row).toBe(2);
    expect(result.issues[0].message).toContain('残值率须为 0–1 的小数');
    expect(result.issues[0].message).toContain('原价须大于 0');
    expect(result.issues[0].message).toContain('购买日期格式应为 YYYY-MM-DD');
  });

  it('名称为空但有其他数据时提示而不是静默结束', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.addRow(HEADERS);
      sheet.addRow(['', '电子设备', 36, 0.05, 1000, '2024-01-15', '', '']);
      sheet.addRow(['手机', '电子设备', 36, 0.05, 1000, '2024-01-15', '', '']);
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.assets).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({ row: 2, message: '固定资产名称必填' });
  });

  it('没有表头或文件损坏时返回文件级错误', async () => {
    const noHeader = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.getCell('A1').value = '随便写点什么';
    });
    const noHeaderResult = await parseAssetsWorkbook(noHeader);
    expect(noHeaderResult.issues[0].row).toBe(0);
    expect(noHeaderResult.issues[0].message).toContain('未找到表头');

    const corruptResult = await parseAssetsWorkbook(new Uint8Array([1, 2, 3, 4]));
    expect(corruptResult.issues[0].row).toBe(0);
    expect(corruptResult.issues[0].message).toContain('无法解析');
  });

  it('只有表头没有数据时提示未读取到资产', async () => {
    const buffer = await buildWorkbook((workbook) => {
      const sheet = workbook.addWorksheet('Sheet1');
      sheet.addRow(HEADERS);
    });

    const result = await parseAssetsWorkbook(buffer);

    expect(result.assets).toEqual([]);
    expect(result.issues[0].message).toBe('未读取到资产数据');
  });
});
