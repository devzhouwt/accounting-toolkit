import ExcelJS from 'exceljs';
import { SHEET_DETAIL, dateToYMD, defaultStartMonth, type AssetInput } from '@kbc/core';
import { ApiError } from '../../errors';

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return dateToYMD(value);
  if (typeof value === 'object') {
    if ('result' in value) {
      return cellText((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    }
    if ('richText' in value) {
      return (value as ExcelJS.CellRichTextValue).richText
        .map((run) => run.text)
        .join('')
        .trim();
    }
    if ('text' in value) return String((value as { text: unknown }).text).trim();
  }
  return '';
}

function cellNumber(value: ExcelJS.CellValue): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'result' in value) {
    const result = (value as ExcelJS.CellFormulaValue).result;
    if (typeof result === 'number' && Number.isFinite(result)) return result;
    if (typeof result === 'string' && result.trim() !== '' && Number.isFinite(Number(result))) {
      return Number(result);
    }
  }
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function cellDate(value: ExcelJS.CellValue): string | null {
  if (value instanceof Date) return dateToYMD(value);
  const text = cellText(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Excel serial date (1900 system) fallback for hand-edited files.
    const ms = Math.round((value - 25569) * 86400 * 1000);
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) return dateToYMD(date);
  }
  return null;
}

/** 读取旧版（v3.2 及以前）以 Excel 为存储载体的表格文件。 */
export async function readLegacyAssets(file: string): Promise<AssetInput[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.readFile(file);
  } catch (err) {
    throw new ApiError(500, 'FILE_CORRUPT', `表格文件无法解析：${(err as Error).message}`);
  }

  const ws = wb.getWorksheet(SHEET_DETAIL);
  if (!ws) {
    throw new ApiError(500, 'FILE_CORRUPT', `表格文件缺少 Sheet：${SHEET_DETAIL}`);
  }

  const assets: AssetInput[] = [];
  const maxRow = Math.min(ws.actualRowCount || ws.rowCount, 100000);
  for (let r = 10; r <= maxRow; r += 1) {
    const row = ws.getRow(r);
    const name = cellText(row.getCell(3).value);
    if (!name) break;

    const lifeYears = cellNumber(row.getCell(5).value);
    const salvageRate = cellNumber(row.getCell(6).value);
    const price = cellNumber(row.getCell(7).value);
    const purchaseDate = cellDate(row.getCell(9).value);

    if (
      lifeYears === null ||
      salvageRate === null ||
      price === null ||
      purchaseDate === null
    ) {
      throw new ApiError(500, 'FILE_CORRUPT', `第 ${r} 行资产数据不完整，无法解析`);
    }

    assets.push({
      name,
      assetType: cellText(row.getCell(4).value),
      totalMonths: Math.round(lifeYears * 12),
      salvageRate,
      price,
      purchaseDate,
      startMonth: defaultStartMonth(purchaseDate),
      remark: cellText(row.getCell(14).value),
    });
  }

  return assets;
}
