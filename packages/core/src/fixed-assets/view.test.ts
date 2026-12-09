import { describe, expect, it } from 'vitest';
import {
  SEED_ASSETS,
  buildView,
  defaultAsOf,
  monthlySchedule,
  round2,
} from '../index';

const table = {
  id: 't_2026',
  name: '固定资产折旧表-2026',
  year: 2026,
  sourceTableId: null,
  createdAt: '',
  updatedAt: '',
  lastOpenedAt: '',
};
const assets = SEED_ASSETS.map((asset, index) => ({ ...asset, serial: index + 1 }));

function build(asOfParam?: string, typeParam?: string) {
  return buildView({ table, assets, libraryTypes: [], asOfParam, typeParam });
}

describe('cross-year snapshot month', () => {
  it('keeps any valid year instead of clamping to the table year', () => {
    expect(build('2024-06').asOf).toBe('2024-06');
    expect(build('2028-01').asOf).toBe('2028-01');
    expect(build('bad').asOf).toBe(defaultAsOf(2026));
  });

  it('drives the monthly grid and chart from the snapshot year', () => {
    const view = build('2025-05');
    expect(view.table.year).toBe(2026);

    const yearRow = view.sheets[1].rows.find((row) =>
      row.cells.some((cell) => cell.t === '当前年份'),
    )!;
    expect(yearRow.cells.map((cell) => cell.t)).toContain('2025');

    const expected = new Array<number>(12).fill(0);
    for (const asset of assets) {
      monthlySchedule(asset, 2025).amounts.forEach((value, m) => {
        expected[m] += value;
      });
    }
    view.chart.values.forEach((value, m) => {
      expect(value, `${m + 1}月`).toBeCloseTo(round2(expected[m]), 2);
    });
  });

  it('makes only the value cells editable, not the labels', () => {
    const view = build('2025-05');
    const cells = (index: 0 | 1) => view.sheets[index].rows.flatMap((row) => row.cells);
    expect(cells(0).filter((cell) => cell.edit === 'asOf').map((cell) => cell.t)).toEqual(['2025-05']);
    expect(cells(1).filter((cell) => cell.edit === 'year').map((cell) => cell.t)).toEqual(['2025']);
  });

  it('recomputes amounts at a snapshot month in another year', () => {
    const view = build('2024-06');
    const phone = view.assets.find((asset) => asset.name === '手机')!;
    // 手机 2023-11 起提，2024-06 为第 8 个计提月
    expect(phone.monthsElapsed).toBe(8);
    expect(phone.currentMonth).toBe(116.63);
    expect(phone.accumulated).toBe(round2(8 * 116.63));
  });
});

describe('pending assets', () => {
  // 冰箱 2024-05 购买，快照 2024-04 时应未采购
  const dataRows = (view: ReturnType<typeof build>, sheet: 0 | 1) =>
    view.sheets[sheet].rows.filter((row) => row.kind === 'data' && row.serial !== undefined);

  it('keeps unpurchased assets at the end of both sheets, marked pending', () => {
    const view = build('2024-04');
    const detail = dataRows(view, 0);
    const monthly = dataRows(view, 1);

    expect(detail.map((row) => row.serial)).toEqual([1, 2]);
    expect(detail.map((row) => row.pending ?? false)).toEqual([false, true]);
    expect(monthly.map((row) => row.serial)).toEqual([1, 2]);
    expect(monthly.map((row) => row.pending ?? false)).toEqual([false, true]);
  });

  it('blanks calculated cells but keeps master data on the pending row', () => {
    const view = build('2024-04');
    const detail = dataRows(view, 0).find((row) => row.serial === 2)!;
    const t = detail.cells.map((cell) => cell.t);

    // 原价、残值、购买日期、起始月、月折旧额保留
    expect(t[5]).toBe('3,701.06');
    expect(t[6]).toBe('185.05');
    expect(t[7]).toBe('2024-05-05');
    expect(t[8]).toBe('2024-06');
    expect(t[9]).toBe('97.67');
    // 本月折旧、累计折旧、净值留空
    expect(t[10]).toBe('');
    expect(t[11]).toBe('');
    expect(t[12]).toBe('');

    const monthlyRow = dataRows(view, 1).find((row) => row.serial === 2)!;
    const m = monthlyRow.cells.map((cell) => cell.t);
    expect(m[2]).toBe('3,516.01');
    expect(m[3]).toBe('97.67');
    expect(m.slice(6).some((value) => value !== '')).toBe(false);
  });

  it('excludes pending assets from the summary and the chart', () => {
    const view = build('2024-04');
    const phone = assets[0];

    expect(view.summary.count).toBe(1);
    expect(view.summary.totalPrice).toBeCloseTo(phone.price, 2);
    expect(view.summary.months[0]).toBeCloseTo(monthlySchedule(phone, 2024).amounts[0], 2);
    expect(view.chart.values[0]).toBeCloseTo(monthlySchedule(phone, 2024).amounts[0], 2);
  });

  it('still lists pending assets when the type filter matches', () => {
    const view = build('2024-04', '家用电器');
    const detail = dataRows(view, 0);

    expect(detail.map((row) => row.serial)).toEqual([2]);
    expect(detail[0].pending).toBe(true);
    expect(view.summary.count).toBe(0);
    expect(view.sheets[0].rows.some((row) => row.cells.some((cell) => cell.t === '冰箱'))).toBe(true);
  });
});
