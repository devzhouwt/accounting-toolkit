import ExcelJS from 'exceljs';
import { monthIndex, monthOf, parseYM, parseYMD, ymdToUtcDate } from './dates';
import { calcAsset, monthlySchedule, round2 } from './depreciation';
import { SHEET_DETAIL, SHEET_MONTHLY } from './sheets';
import type { AssetRecord } from './types';

// 本文件写入的 Excel 公式是 packages/core/src/fixed-assets/depreciation.ts
// 中 accumulatedAt / monthCharge 的第二份实现，由 Excel 引擎独立求值。
// 任何计算口径改动必须同时改两处，否则会静默分叉。
// 见 workbook.test.ts 的防漏改断言。

const FMT_MONEY = '#,##0.00';
const FMT_RATE = '0.00%';
const FMT_DATE = 'yyyy-mm-dd';
const FMT_MONTH = 'yyyy-mm';
const RESERVED_ROWS = 100;
const PENDING_ROW_FILL = {
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: 'FFF5F5F5' },
};
const PENDING_FONT = { color: { argb: 'FF8C8C8C' } };

// 折旧明细表列位：B..T，插入「折旧起始月」后原 J 之后整体右移一列
const COL = {
  serial: 'B',
  name: 'C',
  type: 'D',
  lifeYears: 'E',
  salvageRate: 'F',
  price: 'G',
  salvage: 'H',
  purchaseDate: 'I',
  startMonth: 'J',
  monthly: 'K',
  currentMonth: 'L',
  accumulated: 'M',
  netValue: 'N',
  remark: 'O',
  monthsCharged: 'P',
  depreciable: 'Q',
  monthLabel: 'S',
  monthAmount: 'T',
} as const;

// 每月折旧额列位：B..G 为固定列，之后每月占 2 列（辅助月数 + 金额）
const MCOL = {
  serial: 'B',
  name: 'C',
  depreciable: 'D',
  monthly: 'E',
  purchaseDate: 'F',
  startMonth: 'G',
} as const;
const MCOL_FIRST_AUX = 8;

type CachedResult = string | number | Date | null;

function formula(value: string, result: CachedResult): ExcelJS.CellFormulaValue {
  return { formula: value, result: result as ExcelJS.CellFormulaValue['result'] };
}

function border(cell: ExcelJS.Cell): void {
  const thin = { style: 'thin' as const };
  cell.border = { top: thin, left: thin, bottom: thin, right: thin };
}

function styleHeader(cell: ExcelJS.Cell): void {
  cell.font = { bold: true };
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
  border(cell);
}

function colLetter(index: number): string {
  let n = index;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** 快照月之后（不含）的日期序列，用于「未购买」判定。 */
function snapshotCutoff(asOfCell: string): string {
  return `DATE(YEAR(${asOfCell}),MONTH(${asOfCell})+1,1)`;
}

/** 从起始月单元格到目标月单元格、含目标月的已计提月数。 */
function chargedExpr(startCell: string, targetCell: string): string {
  return `(YEAR(${targetCell})-YEAR(${startCell}))*12+(MONTH(${targetCell})-MONTH(${startCell}))+1`;
}

/** accumulatedAt 的公式镜像：上限截到可折旧金额，末期取全部可折旧金额。 */
function accumulatedExpr(kExpr: string, totalExpr: string, monthlyCell: string, depreciableCell: string): string {
  const k = `(${kExpr})`;
  return (
    `IF(${k}<=0,0,IF(${k}>=${totalExpr},${depreciableCell},` +
    `MIN(ROUND(${k}*${monthlyCell},2),${depreciableCell})))`
  );
}

function monthOfValue(ym: string) {
  const parsed = parseYM(ym);
  return parsed ? ymdToUtcDate({ ...parsed, d: 1 }) : null;
}

export interface WorkbookTable {
  name: string;
  year: number;
}

export async function buildWorkbookBuffer(
  table: WorkbookTable,
  assets: AssetRecord[],
  asOf: string,
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = '快帮我算';
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;

  const n = assets.length;
  const detailLast = Math.max(10, 9 + n);
  const monthlyLast = Math.max(7, 6 + n);
  const asOfMonth = parseYM(asOf);
  const asOfSerial = asOfMonth ? new Date(Date.UTC(asOfMonth.y, asOfMonth.m - 1, 1)) : null;
  // 快照跨年时两个 sheet 的年度轴都跟随快照年；table.year 只在无快照时兜底
  const asOfYear = asOfMonth ? asOfMonth.y : table.year;

  const schedules = assets.map((asset) => monthlySchedule(asset, asOfYear));
  const computed = assets.map((asset) => calcAsset(asset, asOf));
  const snapshotIdx = asOfMonth ? monthIndex(asOfMonth) : -Infinity;
  // 购买月 <= 快照月 才纳入统计；已购买但起始月未到的资产仍按 0 计提
  const purchased = assets.map((asset) => {
    const purchase = parseYMD(asset.purchaseDate);
    return purchase ? monthIndex(monthOf(purchase)) <= snapshotIdx : false;
  });
  // 未采购资产不隐藏，统一排在已采购资产之后（两张 Sheet 顺序一致，保持跨表行引用）
  const order = [
    ...assets.map((_asset, index) => index).filter((index) => purchased[index]),
    ...assets.map((_asset, index) => index).filter((index) => !purchased[index]),
  ];

  // ---------------- Sheet 1: 折旧明细表 ----------------
  const ws = wb.addWorksheet(SHEET_DETAIL, {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 9 }],
  });

  const widths: Record<number, number> = {
    2: 7.25, 3: 18, 4: 14, 5: 11, 6: 11, 7: 13, 8: 12, 9: 12, 10: 12, 11: 12,
    12: 13, 13: 13, 14: 13, 15: 16, 16: 12, 17: 13, 18: 3, 19: 8, 20: 13,
  };
  for (const [col, width] of Object.entries(widths)) {
    ws.getColumn(Number(col)).width = width;
  }
  ws.getColumn(COL.monthsCharged).hidden = true;
  ws.getColumn(COL.depreciable).hidden = true;

  ws.mergeCells('B2:O2');
  const title = ws.getCell('B2');
  title.value = '固定资产折旧表';
  title.font = { bold: true, size: 16 };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 26;

  ws.mergeCells('B3:O3');
  const subtitle = ws.getCell('B3');
  subtitle.value = 'Depreciation table of fixed assets';
  subtitle.font = { size: 10, italic: true };
  subtitle.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getCell('C4').value = '快照月份';
  ws.getCell('C4').font = { bold: true };
  const asOfCell = ws.getCell('D4');
  if (asOfSerial) {
    asOfCell.value = asOfSerial;
    asOfCell.numFmt = FMT_MONTH;
  }
  asOfCell.alignment = { horizontal: 'center' };

  const visibleCriteria = `"<"&${snapshotCutoff('$D$4')}`;
  const purchasedRange = `$${COL.purchaseDate}$10:$${COL.purchaseDate}$${detailLast}`;
  const nameRange = `$${COL.name}$10:$${COL.name}$${detailLast}`;

  ws.getCell('C5').value = '资产数量';
  ws.getCell('C5').font = { bold: true };
  ws.getCell('D5').value = formula(
    `COUNTIFS(${nameRange},"<>",${purchasedRange},${visibleCriteria})`,
    purchased.filter(Boolean).length,
  );
  ws.getCell('E5').value = '购买原价';
  ws.getCell('E5').font = { bold: true };
  ws.getCell('F5').value = formula(
    `SUMIFS($${COL.price}$10:$${COL.price}$${detailLast},${nameRange},"<>",${purchasedRange},${visibleCriteria})`,
    round2(assets.reduce((sum, a, i) => (purchased[i] ? sum + a.price : sum), 0)),
  );
  ws.getCell('C7').value = '本月折旧';
  ws.getCell('C7').font = { bold: true };
  ws.getCell('D7').value = formula(
    `SUMIFS($${COL.currentMonth}$10:$${COL.currentMonth}$${detailLast},${nameRange},"<>",${purchasedRange},${visibleCriteria})`,
    round2(assets.reduce((sum, _a, i) => (purchased[i] ? sum + computed[i].currentMonth : sum), 0)),
  );
  ws.getCell('E7').value = '当前净值';
  ws.getCell('E7').font = { bold: true };
  ws.getCell('F7').value = formula(
    `SUMIFS($${COL.netValue}$10:$${COL.netValue}$${detailLast},${nameRange},"<>",${purchasedRange},${visibleCriteria})`,
    round2(assets.reduce((sum, _a, i) => (purchased[i] ? sum + computed[i].netValue : sum), 0)),
  );
  for (const addr of ['D5', 'F5', 'D7', 'F7']) {
    ws.getCell(addr).numFmt = FMT_MONEY;
  }

  const detailHeaders = [
    '序号', '固定资产', '资产类型', '折旧年限', '残值率', '原价', '残值', '购买日期',
    '折旧起始月', '月折旧额', '本月折旧额', '累计折旧额', '净值', '备注',
    '已计提月数', '可折旧金额', '', '月份', '月度折旧',
  ];
  detailHeaders.forEach((label, idx) => {
    const cell = ws.getCell(9, idx + 2);
    cell.value = label;
    styleHeader(cell);
  });

  const { monthly: M, depreciable: Q, monthsCharged: P } = COL;

  for (let i = 0; i < n + RESERVED_ROWS; i += 1) {
    const r = 10 + i;
    const src = order[i];
    const asset = src === undefined ? undefined : assets[src];
    const bought = src !== undefined && purchased[src];
    const hasAsset = Boolean(asset);
    const c = src === undefined ? null : computed[src];

    if (asset) {
      ws.getCell(`${COL.serial}${r}`).value = i + 1;
      ws.getCell(`${COL.name}${r}`).value = asset.name;
      ws.getCell(`${COL.type}${r}`).value = asset.assetType || '未分类';
      ws.getCell(`${COL.lifeYears}${r}`).value = asset.lifeYears;
      ws.getCell(`${COL.salvageRate}${r}`).value = asset.salvageRate;
      ws.getCell(`${COL.price}${r}`).value = asset.price;
      ws.getCell(`${COL.purchaseDate}${r}`).value = ymdToUtcDate(parseYMD(asset.purchaseDate)!);
      ws.getCell(`${COL.startMonth}${r}`).value = monthOfValue(asset.startMonth);
      ws.getCell(`${COL.remark}${r}`).value = asset.remark || '';
    }

    const isPending = hasAsset && !bought;

    ws.getCell(`${COL.salvage}${r}`).value = formula(
      `ROUND(G${r}*F${r},2)`,
      hasAsset ? c!.salvage : 0,
    );
    ws.getCell(`${M}${r}`).value = formula(
      `IF(C${r}="","",ROUND((G${r}-H${r})/(12*E${r}),2))`,
      hasAsset ? c!.monthly : '',
    );
    // 已计提月数：未购买 → 空；已购买未到起始月 → 0
    ws.getCell(`${P}${r}`).value = formula(
      `IF(C${r}="","",IF(I${r}>=${snapshotCutoff('$D$4')},"",` +
        `MAX(0,${chargedExpr(`J${r}`, '$D$4')})))`,
      hasAsset ? (bought ? c!.monthsElapsed : '') : '',
    );
    ws.getCell(`${Q}${r}`).value = formula(
      `IF(C${r}="","",ROUND(G${r}-H${r},2))`,
      hasAsset ? c!.depreciable : '',
    );
    // 未采购资产的折旧结果留空，与网页灰色行一致
    ws.getCell(`${COL.accumulated}${r}`).value = formula(
      `IF(OR(C${r}="",P${r}=""),"",${accumulatedExpr(`P${r}`, `12*E${r}`, `${M}${r}`, `${Q}${r}`)})`,
      hasAsset ? (bought ? c!.accumulated : '') : '',
    );
    // 本月折旧 = 本期累计 − 上期累计，末期尾差与提满归零都由该差值自然得出
    ws.getCell(`${COL.currentMonth}${r}`).value = formula(
      `IF(OR(C${r}="",P${r}=""),"",ROUND(M${r}-` +
        `${accumulatedExpr(`P${r}-1`, `12*E${r}`, `${M}${r}`, `${Q}${r}`)},2))`,
      hasAsset ? (bought ? c!.currentMonth : '') : '',
    );
    ws.getCell(`${COL.netValue}${r}`).value = formula(
      `IF(OR(C${r}="",P${r}=""),"",ROUND(G${r}-M${r},2))`,
      hasAsset ? (bought ? c!.netValue : '') : '',
    );

    const formats: Array<[string, string]> = [
      [COL.serial, '0'], [COL.lifeYears, '0'], [COL.salvageRate, FMT_RATE],
      [COL.price, FMT_MONEY], [COL.salvage, FMT_MONEY], [COL.purchaseDate, FMT_DATE],
      [COL.startMonth, FMT_MONTH], [M, FMT_MONEY], [COL.currentMonth, FMT_MONEY],
      [COL.accumulated, FMT_MONEY], [COL.netValue, FMT_MONEY], [P, '0'], [Q, FMT_MONEY],
    ];
    for (const [col, fmt] of formats) {
      ws.getCell(`${col}${r}`).numFmt = fmt;
    }
    for (const col of Object.values(COL).filter(
      (letter) => letter !== COL.monthLabel && letter !== COL.monthAmount,
    )) {
      border(ws.getCell(`${col}${r}`));
    }
    for (const col of [COL.serial, COL.type, COL.lifeYears, COL.salvageRate,
      COL.purchaseDate, COL.startMonth, P]) {
      ws.getCell(`${col}${r}`).alignment = { horizontal: 'center' };
    }

    if (isPending) {
      for (let col = 2; col <= 20; col += 1) {
        const cell = ws.getCell(r, col);
        cell.fill = PENDING_ROW_FILL;
        cell.font = PENDING_FONT;
      }
    }
  }

  const amountCols = Array.from({ length: 12 }, (_v, m) =>
    colLetter(MCOL_FIRST_AUX + m * 2 + 1),
  );
  for (let m = 0; m < 12; m += 1) {
    const r = 10 + m;
    const labelCell = ws.getCell(`${COL.monthLabel}${r}`);
    labelCell.value = `${m + 1}月`;
    labelCell.alignment = { horizontal: 'center' };
    border(labelCell);

    const amountCol = amountCols[m];
    const sum = round2(
      assets.reduce((acc, _a, i) => (purchased[i] ? acc + schedules[i].amounts[m] : acc), 0),
    );
    const sCell = ws.getCell(`${COL.monthAmount}${r}`);
    sCell.value = formula(
      `SUMIFS(${SHEET_MONTHLY}!$${amountCol}$7:$${amountCol}$${monthlyLast},` +
        `${SHEET_MONTHLY}!$${MCOL.purchaseDate}$7:$${MCOL.purchaseDate}$${monthlyLast},${visibleCriteria},` +
        `${SHEET_MONTHLY}!$${MCOL.name}$7:$${MCOL.name}$${monthlyLast},"<>")`,
      sum,
    );
    sCell.numFmt = FMT_MONEY;
    border(sCell);
  }

  // ---------------- Sheet 2: 每月折旧额 ----------------
  const ws2 = wb.addWorksheet(SHEET_MONTHLY, {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 6 }],
  });
  const monthlyWidths: Record<number, number> = { 2: 7.25, 3: 18, 4: 13, 5: 11, 6: 12, 7: 12 };
  for (const [col, width] of Object.entries(monthlyWidths)) {
    ws2.getColumn(Number(col)).width = width;
  }
  for (let m = 0; m < 12; m += 1) {
    ws2.getColumn(MCOL_FIRST_AUX + m * 2).width = 5;
    ws2.getColumn(MCOL_FIRST_AUX + m * 2 + 1).width = 10;
  }

  ws2.mergeCells(2, 2, 2, 31);
  const title2 = ws2.getCell('B2');
  title2.value = '每月折旧额';
  title2.font = { bold: true, size: 16 };
  title2.alignment = { horizontal: 'center', vertical: 'middle' };
  ws2.getRow(2).height = 26;

  ws2.getCell('C4').value = '当前年份';
  ws2.getCell('C4').font = { bold: true };
  // 与明细表快照单元格保持同一权威来源，避免两个 sheet 的年份轴分叉
  ws2.getCell('D4').value = asOfMonth
    ? formula(`YEAR(${SHEET_DETAIL}!$D$4)`, asOfYear)
    : asOfYear;
  ws2.getCell('D4').alignment = { horizontal: 'center' };

  for (let m = 0; m < 12; m += 1) {
    const auxLetter = colLetter(MCOL_FIRST_AUX + m * 2);
    const amountLetter = colLetter(MCOL_FIRST_AUX + m * 2 + 1);
    ws2.mergeCells(`${auxLetter}5:${amountLetter}5`);
    const monthCell = ws2.getCell(`${auxLetter}5`);
    monthCell.value = `${m + 1}月`;
    monthCell.alignment = { horizontal: 'center' };
    monthCell.font = { bold: true };
    border(monthCell);

    ws2.mergeCells(`${auxLetter}6:${amountLetter}6`);
    const dateCell = ws2.getCell(`${auxLetter}6`);
    dateCell.value = formula(
      `DATE($D$4,${m + 1},1)`,
      new Date(Date.UTC(asOfYear, m, 1)),
    );
    dateCell.numFmt = FMT_DATE;
    dateCell.alignment = { horizontal: 'center' };
    styleHeader(dateCell);
  }

  const monthlyHeaders = ['序号', '固定资产', '可折旧金额', '月折旧额', '购买日期', '折旧起始月'];
  monthlyHeaders.forEach((label, idx) => {
    const cell = ws2.getCell(6, idx + 2);
    cell.value = label;
    styleHeader(cell);
  });

  for (let i = 0; i < n + RESERVED_ROWS; i += 1) {
    const r = 7 + i;
    const src = order[i];
    const asset = src === undefined ? undefined : assets[src];
    const bought = src !== undefined && purchased[src];
    const hasAsset = Boolean(asset);
    const detailRow = r + 3;
    const schedule = src === undefined ? null : schedules[src];
    const totalExpr = `${SHEET_DETAIL}!$${COL.lifeYears}${detailRow}*12`;
    const isPending = hasAsset && !bought;

    ws2.getCell(`${MCOL.serial}${r}`).value = hasAsset ? i + 1 : '';
    ws2.getCell(`${MCOL.name}${r}`).value = formula(
      `IF(${SHEET_DETAIL}!$${COL.name}${detailRow}="","",${SHEET_DETAIL}!$${COL.name}${detailRow})`,
      hasAsset ? asset!.name : '',
    );
    ws2.getCell(`${MCOL.depreciable}${r}`).value = formula(
      `IF(C${r}="","",${SHEET_DETAIL}!$${Q}${detailRow})`,
      hasAsset ? computed[src!].depreciable : '',
    );
    ws2.getCell(`${MCOL.monthly}${r}`).value = formula(
      `IF(C${r}="","",${SHEET_DETAIL}!$${M}${detailRow})`,
      hasAsset ? computed[src!].monthly : '',
    );
    ws2.getCell(`${MCOL.purchaseDate}${r}`).value = formula(
      `IF(C${r}="","",${SHEET_DETAIL}!$${COL.purchaseDate}${detailRow})`,
      hasAsset ? ymdToUtcDate(parseYMD(asset!.purchaseDate)!) : '',
    );
    ws2.getCell(`${MCOL.startMonth}${r}`).value = formula(
      `IF(C${r}="","",${SHEET_DETAIL}!$${COL.startMonth}${detailRow})`,
      hasAsset ? monthOfValue(asset!.startMonth) : '',
    );

    for (let m = 0; m < 12; m += 1) {
      const auxLetter = colLetter(MCOL_FIRST_AUX + m * 2);
      const amountLetter = colLetter(MCOL_FIRST_AUX + m * 2 + 1);
      const passed = schedule ? schedule.passedMonths[m] : null;
      const amountValue = schedule ? schedule.amounts[m] : 0;
      const charged = chargedExpr(`$${MCOL.startMonth}${r}`, `${auxLetter}$6`);
      const notBoughtExpr = `$${MCOL.purchaseDate}${r}>=${snapshotCutoff('$D$4')}`;

      // 未采购资产：已计提月数与月度计划留空
      ws2.getCell(`${auxLetter}${r}`).value = formula(
        `IF(OR($${MCOL.startMonth}${r}="",${notBoughtExpr}),"",` +
          `IF(${charged}<=0,"",${charged}))`,
        bought && passed !== null ? String(passed) : '',
      );
      // 与明细表同构：本期累计 − 上期累计，起止判定都回到本月 1 号单元格
      ws2.getCell(`${amountLetter}${r}`).value = formula(
        `IF(${notBoughtExpr},"",IF(OR($${MCOL.name}${r}="",${auxLetter}${r}=""),0,ROUND(` +
          `${accumulatedExpr(`${auxLetter}${r}`, totalExpr, `$${MCOL.monthly}${r}`, `$${MCOL.depreciable}${r}`)}-` +
          `${accumulatedExpr(`${auxLetter}${r}-1`, totalExpr, `$${MCOL.monthly}${r}`, `$${MCOL.depreciable}${r}`)},2)))`,
        bought ? amountValue : '',
      );
      ws2.getCell(`${auxLetter}${r}`).numFmt = '0';
      ws2.getCell(`${auxLetter}${r}`).alignment = { horizontal: 'center' };
      ws2.getCell(`${amountLetter}${r}`).numFmt = FMT_MONEY;
      border(ws2.getCell(`${auxLetter}${r}`));
      border(ws2.getCell(`${amountLetter}${r}`));
    }

    for (const col of [MCOL.serial, MCOL.name, MCOL.depreciable, MCOL.monthly,
      MCOL.purchaseDate, MCOL.startMonth]) {
      border(ws2.getCell(`${col}${r}`));
    }
    ws2.getCell(`${MCOL.serial}${r}`).alignment = { horizontal: 'center' };
    ws2.getCell(`${MCOL.purchaseDate}${r}`).numFmt = FMT_DATE;
    ws2.getCell(`${MCOL.purchaseDate}${r}`).alignment = { horizontal: 'center' };
    ws2.getCell(`${MCOL.startMonth}${r}`).numFmt = FMT_MONTH;
    ws2.getCell(`${MCOL.startMonth}${r}`).alignment = { horizontal: 'center' };
    ws2.getCell(`${MCOL.depreciable}${r}`).numFmt = FMT_MONEY;
    ws2.getCell(`${MCOL.monthly}${r}`).numFmt = FMT_MONEY;

    if (isPending) {
      for (let col = 2; col <= 31; col += 1) {
        const cell = ws2.getCell(r, col);
        cell.fill = PENDING_ROW_FILL;
        cell.font = PENDING_FONT;
      }
    }
  }

  const buffer = (await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer;
  return new Uint8Array(buffer);
}
