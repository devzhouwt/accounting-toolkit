import {
  compareYM,
  defaultStartMonth,
  formatYM,
  isYM,
  monthOf,
  parseYM,
  parseYMD,
  isYMD,
} from './dates';
import { UNCATEGORIZED, type AssetInput, type FieldError } from './types';

type RawInput = Record<string, unknown>;

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export interface AssetValidationOptions {
  /** 导入历史数据时允许资产类型为空，归入“未分类” */
  allowEmptyType?: boolean;
}

export type AssetValidation =
  | { ok: true; value: AssetInput }
  | { ok: false; errors: FieldError[] };

export function validateAssetInput(
  raw: RawInput,
  options: AssetValidationOptions = {},
): AssetValidation {
  const errors: FieldError[] = [];

  const name = asString(raw.name);
  if (!name) errors.push({ code: 'INVALID_NAME', message: '固定资产名称必填' });

  const assetType = asString(raw.assetType);
  if (!assetType && !options.allowEmptyType) {
    errors.push({ code: 'ASSET_TYPE_REQUIRED', message: '请选择资产类型' });
  }

  const totalMonths = Number(raw.totalMonths);
  if (!Number.isInteger(totalMonths) || totalMonths < 1 || totalMonths > 600) {
    errors.push({ code: 'INVALID_TOTAL_MONTHS', message: '总折旧月须为 1–600 的整数' });
  }

  const salvageRate = Number(raw.salvageRate);
  if (!Number.isFinite(salvageRate) || salvageRate < 0 || salvageRate >= 1) {
    errors.push({ code: 'INVALID_SALVAGE_RATE', message: '残值率须在 0%–99.99% 之间' });
  }

  const price = Number(raw.price);
  if (!Number.isFinite(price) || price <= 0) {
    errors.push({ code: 'INVALID_PRICE', message: '原价须大于 0' });
  }

  const purchaseDate = asString(raw.purchaseDate);
  if (!isYMD(purchaseDate)) {
    errors.push({ code: 'INVALID_PURCHASE_DATE', message: '购买日期格式应为 YYYY-MM-DD' });
  }

  const startMonth = asString(raw.startMonth) || defaultStartMonth(purchaseDate);
  const purchase = parseYMD(purchaseDate);
  const start = parseYM(startMonth);
  if (!startMonth || !start) {
    errors.push({ code: 'INVALID_START_MONTH', message: '折旧起始月格式应为 YYYY-MM' });
  } else if (purchase && compareYM(start, monthOf(purchase)) < 0) {
    errors.push({
      code: 'START_MONTH_TOO_EARLY',
      message: `折旧起始月不能早于购买日期所在月份（${formatYM(monthOf(purchase))}）`,
    });
  }

  const remark = typeof raw.remark === 'string' ? raw.remark.trim() : '';
  if (remark.length > 200) {
    errors.push({ code: 'INVALID_REMARK', message: '备注不能超过 200 字' });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      name,
      assetType,
      totalMonths,
      salvageRate,
      price: Math.round(price * 100) / 100,
      purchaseDate,
      startMonth,
      remark,
    },
  };
}

export type TypeValidation =
  | { ok: true; value: string }
  | { ok: false; errors: FieldError[] };

export function validateTypeName(raw: unknown): TypeValidation {
  const name = asString(raw);
  if (!name || name.length > 20) {
    return {
      ok: false,
      errors: [{ code: 'ASSET_TYPE_INVALID', message: '类型名称须为 1–20 个字' }],
    };
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    return {
      ok: false,
      errors: [{ code: 'ASSET_TYPE_INVALID', message: '类型名称不能包含换行或控制字符' }],
    };
  }
  if (name === UNCATEGORIZED) {
    return {
      ok: false,
      errors: [{ code: 'ASSET_TYPE_RESERVED', message: '“未分类”为系统保留类型' }],
    };
  }
  return { ok: true, value: name };
}
