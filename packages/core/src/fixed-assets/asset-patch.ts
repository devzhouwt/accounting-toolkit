import { isYM, isYMD } from './dates';
import { validateAssetInput, validateTypeName } from './validate';
import type { AssetPatch, AssetRecord, FieldError } from './types';

type RawPatch = Record<string, unknown>;

const PATCH_KEYS = [
  'assetType',
  'totalMonths',
  'salvageRate',
  'price',
  'purchaseDate',
  'startMonth',
  'remark',
] as const;

const PATCH_KEY_SET = new Set<string>(PATCH_KEYS);

export type AssetPatchValidation =
  | { ok: true; value: AssetPatch }
  | { ok: false; errors: FieldError[] };

export function validateAssetPatch(raw: RawPatch): AssetPatchValidation {
  const errors: FieldError[] = [];

  if ('name' in raw) {
    errors.push({
      code: 'BATCH_NAME_NOT_ALLOWED',
      message: '批量修改不支持修改资产名称',
    });
  }
  const unknown = Object.keys(raw).filter(
    (key) => key !== 'name' && !PATCH_KEY_SET.has(key),
  );
  if (unknown.length > 0) {
    errors.push({
      code: 'INVALID_FIELD',
      message: `批量修改不支持字段：${unknown.join('、')}`,
    });
  }
  if (!PATCH_KEYS.some((key) => key in raw)) {
    errors.push({ code: 'ASSET_PATCH_EMPTY', message: '请至少填写一个要修改的字段' });
  }

  const patch: AssetPatch = {};

  if ('assetType' in raw) {
    const value = typeof raw.assetType === 'string' ? raw.assetType.trim() : null;
    if (value === null) {
      errors.push({ code: 'ASSET_TYPE_INVALID', message: '资产类型格式不正确' });
    } else if (!value) {
      patch.assetType = '';
    } else {
      const validation = validateTypeName(value);
      if (validation.ok) patch.assetType = validation.value;
      else errors.push(...validation.errors);
    }
  }

  if ('totalMonths' in raw) {
    const value = raw.totalMonths;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 600) {
      errors.push({ code: 'INVALID_TOTAL_MONTHS', message: '总折旧月须为 1–600 的整数' });
    } else {
      patch.totalMonths = value;
    }
  }

  if ('salvageRate' in raw) {
    const value = raw.salvageRate;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value >= 1) {
      errors.push({ code: 'INVALID_SALVAGE_RATE', message: '残值率须在 0%–99.99% 之间' });
    } else {
      patch.salvageRate = Math.round(value * 1e6) / 1e6;
    }
  }

  if ('price' in raw) {
    const value = raw.price;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      errors.push({ code: 'INVALID_PRICE', message: '原价须大于 0' });
    } else {
      patch.price = Math.round(value * 100) / 100;
    }
  }

  if ('purchaseDate' in raw) {
    const value = typeof raw.purchaseDate === 'string' ? raw.purchaseDate.trim() : '';
    if (!isYMD(value)) {
      errors.push({ code: 'INVALID_PURCHASE_DATE', message: '购买日期格式应为 YYYY-MM-DD' });
    } else {
      patch.purchaseDate = value;
    }
  }

  if ('startMonth' in raw) {
    const value = typeof raw.startMonth === 'string' ? raw.startMonth.trim() : '';
    if (!isYM(value)) {
      errors.push({ code: 'INVALID_START_MONTH', message: '折旧起始月格式应为 YYYY-MM' });
    } else {
      patch.startMonth = value;
    }
  }

  if ('remark' in raw) {
    if (typeof raw.remark !== 'string') {
      errors.push({ code: 'INVALID_REMARK', message: '备注格式不正确' });
    } else {
      const value = raw.remark.trim();
      if (value.length > 200) {
        errors.push({ code: 'INVALID_REMARK', message: '备注不能超过 200 字' });
      } else {
        patch.remark = value;
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: patch };
}

/** 只覆盖补丁中出现的字段；undefined 表示保持原值。 */
export function applyAssetPatch(asset: AssetRecord, patch: AssetPatch): AssetRecord {
  return {
    ...asset,
    ...(patch.assetType !== undefined ? { assetType: patch.assetType } : {}),
    ...(patch.totalMonths !== undefined ? { totalMonths: patch.totalMonths } : {}),
    ...(patch.salvageRate !== undefined ? { salvageRate: patch.salvageRate } : {}),
    ...(patch.price !== undefined ? { price: patch.price } : {}),
    ...(patch.purchaseDate !== undefined ? { purchaseDate: patch.purchaseDate } : {}),
    ...(patch.startMonth !== undefined ? { startMonth: patch.startMonth } : {}),
    ...(patch.remark !== undefined ? { remark: patch.remark } : {}),
  };
}

export type PatchedAssetValidation =
  | { ok: true; value: AssetRecord }
  | { ok: false; errors: FieldError[] };

/** 逐条合并后按现有单条资产规则校验，重点覆盖起始月与购买日期的先后关系。 */
export function validatePatchedAsset(
  asset: AssetRecord,
  patch: AssetPatch,
): PatchedAssetValidation {
  const merged = applyAssetPatch(asset, patch);
  const validation = validateAssetInput(merged as unknown as Record<string, unknown>, {
    allowEmptyType: true,
  });
  if (!validation.ok) return validation;
  return { ok: true, value: { ...validation.value, serial: asset.serial } };
}

export function patchChangesAsset(asset: AssetRecord, patch: AssetPatch): boolean {
  return (
    (patch.assetType !== undefined && patch.assetType !== asset.assetType) ||
    (patch.totalMonths !== undefined && patch.totalMonths !== asset.totalMonths) ||
    (patch.salvageRate !== undefined && patch.salvageRate !== asset.salvageRate) ||
    (patch.price !== undefined && patch.price !== asset.price) ||
    (patch.purchaseDate !== undefined && patch.purchaseDate !== asset.purchaseDate) ||
    (patch.startMonth !== undefined && patch.startMonth !== asset.startMonth) ||
    (patch.remark !== undefined && patch.remark !== asset.remark)
  );
}
