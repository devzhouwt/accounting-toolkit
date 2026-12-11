import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildWorkbookBuffer } from './workbook';
import { calcAsset, monthlySchedule, round2, SEED_ASSETS } from '../index';

const TABLE = { name: '固定资产折旧表-2026', year: 2026 };
const ASOF = '2026-12';

const assets = SEED_ASSETS.map((asset, index) => ({ ...asset, serial: index + 1 }));

async function load() {
  const buffer = await buildWorkbookBuffer(TABLE, assets, ASOF);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer.buffer.slice(0) as ArrayBuffer);
  return wb;
}

function text(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && 'formula' in value) return String((value as { result?: unknown }).result ?? '');
  return String(value);
}

function formulaOf(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value && typeof value === 'object' && 'formula' in value) {
    return String((value as { formula: string }).formula);
  }
  return '';
}

function allFormulas(ws: ExcelJS.Worksheet): string[] {
  const found: string[] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      const f = formulaOf(cell);
      if (f) found.push(f);
    });
  });
  return found;
}

describe('exported sheet layout', () => {
  it('places 折旧起始月 right after 购买日期 on both sheets', async () => {
    const wb = await load();
    const detail = wb.getWorksheet('折旧明细表')!;
    const monthly = wb.getWorksheet('每月折旧额')!;

    expect(text(detail.getCell('E9'))).toBe('总折旧月');
    expect(Number(text(detail.getCell('E10')))).toBe(36);
    expect(text(detail.getCell('I9'))).toBe('购买日期');
    expect(text(detail.getCell('J9'))).toBe('折旧起始月');
    expect(text(detail.getCell('K9'))).toBe('月折旧额');
    expect(text(detail.getCell('L9'))).toBe('本月折旧额');
    expect(text(detail.getCell('M9'))).toBe('累计折旧额');
    expect(text(detail.getCell('N9'))).toBe('净值');

    expect(text(monthly.getCell('F6'))).toBe('购买日期');
    expect(text(monthly.getCell('G6'))).toBe('折旧起始月');
  });

  it('keeps month header and month data in the same column', async () => {
    const wb = await load();
    const detail = wb.getWorksheet('折旧明细表')!;
    expect(text(detail.getCell('S9'))).toBe('月份');
    expect(text(detail.getCell('T9'))).toBe('月度折旧');
    expect(text(detail.getCell('S10'))).toBe('1月');
  });

  it('writes the start month as the first day of that month', async () => {
    const wb = await load();
    const detail = wb.getWorksheet('折旧明细表')!;
    const value = detail.getCell('J10').value;
    expect(value).toBeInstanceOf(Date);
    expect((value as Date).toISOString().slice(0, 7)).toBe('2023-11');
  });
});

describe('formula drift guards', () => {
  it('no longer anchors depreciation on the purchase date via DATEDIF', async () => {
    const wb = await load();
    for (const name of ['折旧明细表', '每月折旧额']) {
      const offenders = allFormulas(wb.getWorksheet(name)!).filter((f) => /DATEDIF/i.test(f));
      expect(offenders, `${name} 仍含 DATEDIF`).toEqual([]);
    }
  });

  it('derives every charge from the start month column', async () => {
    const wb = await load();
    const detail = wb.getWorksheet('折旧明细表')!;
    const monthly = wb.getWorksheet('每月折旧额')!;

    // 已计提月数必须由 J 列（起始月）与 $D$4（快照月）推得
    expect(formulaOf(detail.getCell('P10'))).toContain('YEAR(J10)');
    expect(formulaOf(detail.getCell('P10'))).toContain('MONTH(J10)');
    expect(formulaOf(detail.getCell('P10'))).toContain('$D$4');

    // 月折旧额直接除以总折旧月，不能再乘 12
    expect(formulaOf(detail.getCell('K10'))).toBe('IF(C10="","",ROUND((G10-H10)/E10,2))');
    expect(formulaOf(detail.getCell('M10'))).not.toContain('12*E10');
    expect(formulaOf(detail.getCell('M10'))).toContain('E10');

    // 本月折旧取相邻两期累计之差
    expect(formulaOf(detail.getCell('L10'))).toContain('M10');
    expect(formulaOf(detail.getCell('L10'))).toContain('P10-1');

    // 每月折旧额：辅助列 G 列起始月推得月数，金额列再引用该辅助列
    const firstAux = formulaOf(monthly.getCell('H7'));
    expect(firstAux).toContain('YEAR($G7)');
    expect(firstAux).toContain('MONTH($G7)');
    const firstAmount = formulaOf(monthly.getCell('I7'));
    expect(firstAmount).toContain('H7');
    expect(firstAmount).toContain('$E7');
    expect(firstAmount).toContain('$D7');
  });

  it('never lets a subtracted month index bind looser than multiplication', async () => {
    // `(k-1)*monthly` 若漏掉括号会被 Excel 解析成 `k - 1*monthly`
    const wb = await load();
    for (const name of ['折旧明细表', '每月折旧额']) {
      for (const f of allFormulas(wb.getWorksheet(name)!)) {
        expect(f, `${name}: ${f}`).not.toMatch(/-1\*/);
      }
    }
  });

  it('sums monthly amounts from the shifted amount columns', async () => {
    const wb = await load();
    const detail = wb.getWorksheet('折旧明细表')!;
    const first = formulaOf(detail.getCell('T10'));
    expect(first).toContain('每月折旧额!$I$7:$I$8');
    expect(first).toContain('每月折旧额!$F$7');
  });
});

describe('acceptance case: start month equals purchase month', () => {
  const phoneFromPurchase = { ...assets[0], startMonth: '2023-10' };

  async function loadAt(asOf: string) {
    const buffer = await buildWorkbookBuffer(
      { name: '固定资产折旧表-2023', year: 2023 },
      [phoneFromPurchase],
      asOf,
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer.buffer.slice(0) as ArrayBuffer);
    return wb.getWorksheet('折旧明细表')!;
  }

  it('charges the snapshot month itself', async () => {
    const detail = await loadAt('2023-10');
    const expected = calcAsset(phoneFromPurchase, '2023-10');
    expect(text(detail.getCell('P10'))).toBe('1');
    expect(Number(text(detail.getCell('L10')))).toBeCloseTo(expected.currentMonth, 2);
    expect(Number(text(detail.getCell('L10')))).toBeCloseTo(116.63, 2);
    expect(Number(text(detail.getCell('M10')))).toBeCloseTo(116.63, 2);
    expect(Number(text(detail.getCell('N10')))).toBeCloseTo(4302.84, 2);
  });

  it('keeps a not-yet-purchased asset visible with blank results', async () => {
    const detail = await loadAt('2023-09');
    // 快照月早于购买月 → 未采购：行不隐藏，主数据保留，计算结果留空
    expect(detail.getRow(10).hidden).toBe(false);
    expect(text(detail.getCell('P10'))).toBe('');
    expect(text(detail.getCell('L10'))).toBe('');
    expect(text(detail.getCell('M10'))).toBe('');
    expect(text(detail.getCell('N10'))).toBe('');
    expect(text(detail.getCell('C10'))).toBe('手机');
    expect(Number(text(detail.getCell('K10')))).toBeCloseTo(116.63, 2);
  });

  it('shows a purchased asset whose start month has not arrived', async () => {
    const deferred = { ...phoneFromPurchase, startMonth: '2023-12' };
    const buffer = await buildWorkbookBuffer(
      { name: '固定资产折旧表-2023', year: 2023 },
      [{ ...deferred, serial: 1 }],
      '2023-11',
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer.buffer.slice(0) as ArrayBuffer);
    const detail = wb.getWorksheet('折旧明细表')!;

    expect(detail.getRow(10).hidden).toBe(false);
    // 已计提月数缓存在 XML 里是 0，但 ExcelJS 读回时会丢掉 0 值结果，故只断言金额
    expect(Number(text(detail.getCell('L10')))).toBe(0);
    expect(Number(text(detail.getCell('M10')))).toBe(0);
    expect(Number(text(detail.getCell('N10')))).toBeCloseTo(4419.47, 2);
  });
});

describe('pending assets stay visible at the end', () => {
  // 冰箱 2024-05 购买，快照 2024-04 时应未采购
  async function loadAtAsOf(asOf: string, input = assets) {
    const buffer = await buildWorkbookBuffer(TABLE, input, asOf);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer.buffer.slice(0) as ArrayBuffer);
    return wb;
  }

  it('orders purchased assets first and grays the pending row', async () => {
    const wb = await loadAtAsOf('2024-04');
    const detail = wb.getWorksheet('折旧明细表')!;
    const monthly = wb.getWorksheet('每月折旧额')!;

    expect(text(detail.getCell('C10'))).toBe('手机');
    expect(text(detail.getCell('C11'))).toBe('冰箱');
    expect(detail.getRow(11).hidden).toBe(false);
    expect(detail.getCell('B11').fill).toMatchObject({
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF5F5F5' },
    });
    expect(detail.getCell('B10').fill).not.toMatchObject({ fgColor: { argb: 'FFF5F5F5' } });

    expect(text(monthly.getCell('C7'))).toBe('手机');
    expect(text(monthly.getCell('C8'))).toBe('冰箱');
    expect(monthly.getRow(8).hidden).toBe(false);
    expect(monthly.getCell('B8').fill).toMatchObject({
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF5F5F5' },
    });
  });

  it('reorders pending input to the end on both sheets', async () => {
    const wb = await loadAtAsOf('2024-04', [assets[1], assets[0]]);
    const detail = wb.getWorksheet('折旧明细表')!;
    const monthly = wb.getWorksheet('每月折旧额')!;

    expect(text(detail.getCell('C10'))).toBe('手机');
    expect(text(detail.getCell('C11'))).toBe('冰箱');
    expect(text(monthly.getCell('C7'))).toBe('手机');
    expect(text(monthly.getCell('C8'))).toBe('冰箱');
  });

  it('keeps master data but blanks calculated cells on the pending row', async () => {
    const wb = await loadAtAsOf('2024-04');
    const detail = wb.getWorksheet('折旧明细表')!;
    const monthly = wb.getWorksheet('每月折旧额')!;

    // 明细表：主数据保留，本月/累计/净值留空
    expect(text(detail.getCell('C11'))).toBe('冰箱');
    expect(Number(text(detail.getCell('G11')))).toBeCloseTo(3701.06, 2);
    expect(Number(text(detail.getCell('K11')))).toBeCloseTo(97.67, 2);
    expect(text(detail.getCell('L11'))).toBe('');
    expect(text(detail.getCell('M11'))).toBe('');
    expect(text(detail.getCell('N11'))).toBe('');

    // 每月折旧额：可折旧金额/月折旧额保留，月度计划留空
    expect(Number(text(monthly.getCell('D8')))).toBeCloseTo(3516.01, 2);
    expect(Number(text(monthly.getCell('E8')))).toBeCloseTo(97.67, 2);
    expect(text(monthly.getCell('H8'))).toBe('');
    expect(text(monthly.getCell('I8'))).toBe('');

    // 公式按购买日期判定未采购，不依赖隐藏行
    expect(formulaOf(monthly.getCell('H8'))).toContain('$F8>=');
    expect(formulaOf(monthly.getCell('I8'))).toMatch(/^IF\(\$F8>=/);
  });

  it('excludes pending assets from the summary and monthly totals', async () => {
    const wb = await loadAtAsOf('2024-04');
    const detail = wb.getWorksheet('折旧明细表')!;

    expect(text(detail.getCell('D5'))).toBe('1');
    expect(Number(text(detail.getCell('F5')))).toBeCloseTo(4419.47, 2);
    expect(Number(text(detail.getCell('D7')))).toBeCloseTo(
      calcAsset(assets[0], '2024-04').currentMonth,
      2,
    );
    const jan = monthlySchedule(assets[0], 2024).amounts[0];
    expect(Number(text(detail.getCell('T10')))).toBeCloseTo(jan, 2);
  });
});

describe('formula results match the TypeScript engine', () => {
  it('agrees on 本月折旧额, 累计折旧额 and 净值 for each asset', async () => {
    const wb = await load();
    const detail = wb.getWorksheet('折旧明细表')!;

    assets.forEach((asset, i) => {
      const r = 10 + i;
      const expected = calcAsset(asset, ASOF);
      expect(Number(text(detail.getCell(`L${r}`))), `row ${r} 本月`).toBeCloseTo(expected.currentMonth, 2);
      expect(Number(text(detail.getCell(`M${r}`))), `row ${r} 累计`).toBeCloseTo(expected.accumulated, 2);
      expect(Number(text(detail.getCell(`N${r}`))), `row ${r} 净值`).toBeCloseTo(expected.netValue, 2);
      expect(Number(text(detail.getCell(`P${r}`))), `row ${r} 已计提月数`).toBe(expected.monthsElapsed);
    });
  });

  it('agrees on every month of the yearly schedule', async () => {
    const wb = await load();
    const monthly = wb.getWorksheet('每月折旧额')!;

    assets.forEach((asset, i) => {
      const r = 7 + i;
      const schedule = monthlySchedule(asset, TABLE.year);
      for (let m = 0; m < 12; m += 1) {
        const amountCell = monthly.getCell(`${colAt(m)}${r}`);
        expect(
          Number(text(amountCell)),
          `asset ${i + 1} ${m + 1}月`,
        ).toBeCloseTo(schedule.amounts[m], 2);
      }
    });
  });
});

describe('cross-year snapshot', () => {
  async function loadAt(asOf: string) {
    const buffer = await buildWorkbookBuffer(TABLE, assets, asOf);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer.buffer.slice(0) as ArrayBuffer);
    return wb;
  }

  it('drives the schedule and the year cell from the snapshot year', async () => {
    const wb = await loadAt('2025-06');
    const detail = wb.getWorksheet('折旧明细表')!;
    const monthly = wb.getWorksheet('每月折旧额')!;

    expect(text(monthly.getCell('D4'))).toBe('2025');
    expect(formulaOf(monthly.getCell('D4'))).toContain('YEAR(折旧明细表!$D$4)');

    const jan = (monthly.getCell('H6').value as { result: Date }).result;
    expect(jan).toBeInstanceOf(Date);
    expect(jan.toISOString().slice(0, 7)).toBe('2025-01');

    expect((detail.getCell('D4').value as Date).toISOString().slice(0, 7)).toBe('2025-06');
  });

  it('keeps the sheet-1 monthly totals and charge amounts on the snapshot year', async () => {
    const wb = await loadAt('2025-06');
    const detail = wb.getWorksheet('折旧明细表')!;

    for (let m = 0; m < 12; m += 1) {
      const expected = round2(
        assets.reduce((sum, asset) => sum + monthlySchedule(asset, 2025).amounts[m], 0),
      );
      expect(Number(text(detail.getCell(`T${10 + m}`))), `${m + 1}月汇总`).toBeCloseTo(expected, 2);
    }

    assets.forEach((asset, i) => {
      const expected = calcAsset(asset, '2025-06');
      expect(Number(text(detail.getCell(`L${10 + i}`))), `第 ${i + 1} 行本月`).toBeCloseTo(
        expected.currentMonth,
        2,
      );
      expect(Number(text(detail.getCell(`N${10 + i}`))), `第 ${i + 1} 行净值`).toBeCloseTo(
        expected.netValue,
        2,
      );
    });
  });
});

function colAt(monthIndex: number): string {
  const index = 8 + monthIndex * 2 + 1;
  if (index <= 26) return String.fromCharCode(64 + index);
  return `A${String.fromCharCode(64 + index - 26)}`;
}
