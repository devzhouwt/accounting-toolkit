import ExcelJS from 'exceljs';
import { defaultStartMonth, formatYM, pad2, parseYMD } from './dates';
import { SHEET_DETAIL } from './sheets';
import { UNCATEGORIZED, type AssetInput } from './types';
import { validateAssetInput } from './validate';

export interface ImportIssue {
  row: number;
  message: string;
}

export interface ImportParseResult {
  sheetName: string | null;
  headerRow: number | null;
  assets: AssetInput[];
  issues: ImportIssue[];
}

const MAX_IMPORT_ROWS = 3000;
const HEADER_SCAN_ROWS = 20;
const MAX_SCAN_COLUMNS = 128;

const COLUMN_HEADERS = {
  name: '固定资产',
  assetType: '资产类型',
  totalMonths: '总折旧月',
  salvageRate: '残值率',
  price: '原价',
  purchaseDate: '购买日期',
  startMonth: '折旧起始月',
  remark: '备注',
} as const;

type ImportField = keyof typeof COLUMN_HEADERS;

const REQUIRED_FIELDS: ImportField[] = [
  'name',
  'totalMonths',
  'salvageRate',
  'price',
  'purchaseDate',
];

/** 兼容 v3.9 及更早导出的表头，按年 ×12 换算为总折旧月。 */
const LEGACY_TOTAL_MONTHS_HEADER = '折旧年限';

function cellValue(cell: ExcelJS.Cell): ExcelJS.CellValue {
  return cell.isMerged && cell.master ? cell.master.value : cell.value;
}

function textOf(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) {
    return `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}-${pad2(
      value.getUTCDate(),
    )}`;
  }
  if (typeof value === 'object') {
    if ('result' in value) {
      return textOf((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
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

function numberFrom(value: ExcelJS.CellValue): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'result' in value) {
    return numberFrom((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[,，\s¥￥]/g, '');
    if (cleaned !== '' && Number.isFinite(Number(cleaned))) return Number(cleaned);
  }
  return null;
}

function rateFrom(value: ExcelJS.CellValue): number | null {
  if (typeof value === 'string' && value.trim().endsWith('%')) {
    const number = numberFrom(value.trim().slice(0, -1));
    return number === null ? null : number / 100;
  }
  return numberFrom(value);
}

function serialToYMD(serial: number): string | null {
  if (!Number.isFinite(serial) || serial <= 0) return null;
  const date = new Date(Math.round((serial - 25569) * 86400 * 1000));
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
    date.getUTCDate(),
  )}`;
}

function dateFrom(value: ExcelJS.CellValue): string | null {
  if (value instanceof Date) return textOf(value);
  if (value && typeof value === 'object' && 'result' in value) {
    return dateFrom((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
  }
  if (typeof value === 'number') return serialToYMD(value);
  if (typeof value === 'string') {
    const normalized = value.trim().replace(/[/.]/g, '-');
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalized);
    if (!match) return null;
    const ymd = `${match[1]}-${pad2(Number(match[2]))}-${pad2(Number(match[3]))}`;
    return parseYMD(ymd) ? ymd : null;
  }
  return null;
}

function monthFrom(value: ExcelJS.CellValue): string | null {
  if (value instanceof Date) {
    return formatYM({ y: value.getUTCFullYear(), m: value.getUTCMonth() + 1 });
  }
  if (value && typeof value === 'object' && 'result' in value) {
    return monthFrom((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
  }
  if (typeof value === 'number') {
    const ymd = serialToYMD(value);
    return ymd ? ymd.slice(0, 7) : null;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().replace(/[/.]/g, '-');
    const month = /^(\d{4})-(\d{1,2})$/.exec(normalized);
    if (month) {
      const m = Number(month[2]);
      return m >= 1 && m <= 12 ? `${month[1]}-${pad2(m)}` : null;
    }
    const ymd = dateFrom(normalized);
    return ymd ? ymd.slice(0, 7) : null;
  }
  return null;
}

interface HeaderCandidate {
  sheet: ExcelJS.Worksheet;
  headerRow: number;
  columns: Partial<Record<ImportField, number>>;
  matched: number;
  totalMonthsInYears: boolean;
}

function findHeaderInSheet(sheet: ExcelJS.Worksheet): HeaderCandidate | null {
  const lastRow = Math.min(sheet.rowCount || 0, HEADER_SCAN_ROWS);
  let best: HeaderCandidate | null = null;
  for (let rowNumber = 1; rowNumber <= lastRow; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const columns: Partial<Record<ImportField, number>> = {};
    let matched = 0;
    let totalMonthsInYears = false;
    const lastColumn = Math.min(row.cellCount || 0, MAX_SCAN_COLUMNS);
    for (let column = 1; column <= lastColumn; column += 1) {
      const text = textOf(cellValue(row.getCell(column)));
      if (!text) continue;
      for (const field of Object.keys(COLUMN_HEADERS) as ImportField[]) {
        if (columns[field] === undefined && text === COLUMN_HEADERS[field]) {
          columns[field] = column;
          if (REQUIRED_FIELDS.includes(field)) matched += 1;
        }
      }
    }
    if (columns.totalMonths === undefined) {
      for (let column = 1; column <= lastColumn; column += 1) {
        if (textOf(cellValue(row.getCell(column))) === LEGACY_TOTAL_MONTHS_HEADER) {
          columns.totalMonths = column;
          totalMonthsInYears = true;
          matched += 1;
          break;
        }
      }
    }
    if (!best || matched > best.matched) {
      best = { sheet, headerRow: rowNumber, columns, matched, totalMonthsInYears };
    }
    if (matched === REQUIRED_FIELDS.length) return best;
  }
  return best && best.matched >= 2 ? best : null;
}

function findHeader(workbook: ExcelJS.Workbook): HeaderCandidate | null {
  const preferred = workbook.getWorksheet(SHEET_DETAIL);
  const sheets = preferred
    ? [preferred, ...workbook.worksheets.filter((sheet) => sheet.id !== preferred.id)]
    : workbook.worksheets;
  let best: HeaderCandidate | null = null;
  for (const sheet of sheets) {
    const candidate = findHeaderInSheet(sheet);
    if (!candidate) continue;
    if (candidate.matched === REQUIRED_FIELDS.length) return candidate;
    if (!best || candidate.matched > best.matched) best = candidate;
  }
  return best;
}

function emptyRow(values: (string | number | null)[]): boolean {
  return values.every((value) => value === null || value === '');
}

export async function parseAssetsWorkbook(
  data: ArrayBuffer | Uint8Array,
): Promise<ImportParseResult> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(data as Parameters<typeof workbook.xlsx.load>[0]);
  } catch {
    return {
      sheetName: null,
      headerRow: null,
      assets: [],
      issues: [{ row: 0, message: 'Excel 文件无法解析，请确认是有效的 .xlsx 文件' }],
    };
  }

  const header = findHeader(workbook);
  if (!header) {
    return {
      sheetName: null,
      headerRow: null,
      assets: [],
      issues: [
        {
          row: 0,
          message: `未找到表头：前 ${HEADER_SCAN_ROWS} 行内需包含 ${REQUIRED_FIELDS.map(
            (field) => COLUMN_HEADERS[field],
          ).join('、')}`,
        },
      ],
    };
  }

  const missing = REQUIRED_FIELDS.filter((field) => header.columns[field] === undefined);
  if (missing.length > 0) {
    return {
      sheetName: header.sheet.name,
      headerRow: header.headerRow,
      assets: [],
      issues: [
        {
          row: header.headerRow,
          message: `缺少必需列：${missing.map((field) => COLUMN_HEADERS[field]).join('、')}`,
        },
      ],
    };
  }

  const column = (field: ImportField): number => header.columns[field] as number;
  const assets: AssetInput[] = [];
  const issues: ImportIssue[] = [];
  // actualRowCount 只统计含值的行（稀疏表会偏小）；预编号模板的数据行之间还夹空行，
  // 因此按 rowCount 扫描到表末，空行跳过
  const lastRow = (header.sheet.rowCount || 0) || header.headerRow;

  for (let rowNumber = header.headerRow + 1; rowNumber <= lastRow; rowNumber += 1) {
    const row = header.sheet.getRow(rowNumber);
    const name = textOf(cellValue(row.getCell(column('name'))));
    const typeText = header.columns.assetType
      ? textOf(cellValue(row.getCell(column('assetType'))))
      : '';
    const rawTotalMonths = numberFrom(cellValue(row.getCell(column('totalMonths'))));
    const totalMonths =
      rawTotalMonths !== null && header.totalMonthsInYears
        ? rawTotalMonths * 12
        : rawTotalMonths;
    const salvageRate = rateFrom(cellValue(row.getCell(column('salvageRate'))));
    const price = numberFrom(cellValue(row.getCell(column('price'))));
    const purchaseDate = dateFrom(cellValue(row.getCell(column('purchaseDate'))));
    const startMonthCell = header.columns.startMonth
      ? cellValue(row.getCell(column('startMonth')))
      : null;
    const startMonthText = header.columns.startMonth
      ? textOf(cellValue(row.getCell(column('startMonth'))))
      : '';
    const startMonth = startMonthText ? monthFrom(startMonthCell) : '';
    const remark = header.columns.remark
      ? textOf(cellValue(row.getCell(column('remark'))))
      : '';

    if (
      emptyRow([
        name,
        typeText,
        totalMonths,
        salvageRate,
        price,
        purchaseDate,
        startMonthText,
        remark,
      ])
    ) {
      continue;
    }

    if (assets.length >= MAX_IMPORT_ROWS) {
      issues.push({ row: rowNumber, message: `单次最多导入 ${MAX_IMPORT_ROWS} 条资产` });
      break;
    }

    if (!name) {
      issues.push({ row: rowNumber, message: '固定资产名称必填' });
      continue;
    }

    const fieldErrors: string[] = [];
    if (totalMonths === null) {
      fieldErrors.push('总折旧月须为 1–600 的整数');
    } else if (!Number.isInteger(totalMonths) || totalMonths < 1 || totalMonths > 600) {
      fieldErrors.push('总折旧月须为 1–600 的整数');
    }
    if (salvageRate === null) {
      fieldErrors.push('残值率须为 0–1 的小数（如 5% 填 0.05）');
    } else if (!(salvageRate >= 0 && salvageRate < 1)) {
      fieldErrors.push('残值率须为 0–1 的小数（如 5% 填 0.05）');
    }
    if (price === null) {
      fieldErrors.push('原价须大于 0');
    } else if (!(price > 0)) {
      fieldErrors.push('原价须大于 0');
    }
    if (!purchaseDate) fieldErrors.push('购买日期格式应为 YYYY-MM-DD');
    if (startMonthText && !startMonth) fieldErrors.push('折旧起始月格式应为 YYYY-MM');

    if (fieldErrors.length > 0) {
      issues.push({ row: rowNumber, message: fieldErrors.join('；') });
      continue;
    }

    const assetType =
      !typeText || typeText === UNCATEGORIZED ? '' : typeText;
    const validation = validateAssetInput(
      {
        name,
        assetType,
        totalMonths,
        salvageRate,
        price,
        purchaseDate,
        startMonth: startMonth || (purchaseDate ? defaultStartMonth(purchaseDate) : ''),
        remark,
      },
      { allowEmptyType: true },
    );
    if (!validation.ok) {
      issues.push({
        row: rowNumber,
        message: validation.errors.map((error) => error.message).join('；'),
      });
      continue;
    }
    assets.push(validation.value);
  }

  if (assets.length === 0 && issues.length === 0) {
    issues.push({ row: header.headerRow, message: '未读取到资产数据' });
  }

  return {
    sheetName: header.sheet.name,
    headerRow: header.headerRow,
    assets,
    issues,
  };
}
