import ExcelJS from 'exceljs';
import { calcAsset, monthlySchedule, round2 } from './depreciation';
import { parseYMD, ymdToUtcDate } from './dates';
import { SHEET_DETAIL, SHEET_MONTHLY } from './sheets';
import type { AssetRecord } from './types';

const FMT_MONEY = '#,##0.00';
const FMT_RATE = '0.00%';
const FMT_DATE = 'yyyy-mm-dd';
const RESERVED_ROWS = 100;

const MONTH_COLUMNS: Array<{ aux: number; amount: number }> = [];
for (let m = 0; m < 12; m += 1) {
  MONTH_COLUMNS.push({ aux: 7 + m * 2, amount: 8 + m * 2 });
}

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
  const asOfParsed = parseYMD(asOf) ?? { y: table.year, m: 1, d: 1 };
  const asOfSerial = ymdToUtcDate(asOfParsed);

  const schedules = assets.map((asset) => monthlySchedule(asset, table.year));
  const computed = assets.map((asset) => calcAsset(asset, asOf));
  const dateVisible = assets.map((asset) => asset.purchaseDate <= asOf);

  // ---------------- Sheet 1: 折旧明细表 ----------------
  const ws = wb.addWorksheet(SHEET_DETAIL, {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 9 }],
  });

  const widths: Record<number, number> = {
    2: 7.25, 3: 18, 4: 14, 5: 11, 6: 11, 7: 13, 8: 12, 9: 12, 10: 12,
    11: 13, 12: 13, 13: 13, 14: 16, 15: 10, 16: 12, 17: 3, 18: 8, 19: 13,
  };
  for (const [col, width] of Object.entries(widths)) {
    ws.getColumn(Number(col)).width = width;
  }
  ws.getColumn('O').hidden = true;
  ws.getColumn('P').hidden = true;

  ws.mergeCells('B2:N2');
  const title = ws.getCell('B2');
  title.value = '固定资产折旧表';
  title.font = { bold: true, size: 16 };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 26;

  ws.mergeCells('B3:N3');
  const subtitle = ws.getCell('B3');
  subtitle.value = 'Depreciation table of fixed assets';
  subtitle.font = { size: 10, italic: true };
  subtitle.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getCell('C4').value = '查看日期';
  ws.getCell('C4').font = { bold: true };
  const asOfCell = ws.getCell('D4');
  asOfCell.value = asOfSerial;
  asOfCell.numFmt = FMT_DATE;
  asOfCell.alignment = { horizontal: 'center' };

  ws.getCell('C5').value = '资产数量';
  ws.getCell('C5').font = { bold: true };
  ws.getCell('D5').value = formula(
    `COUNTIFS($C$10:$C$${detailLast},"<>",$I$10:$I$${detailLast},"<="&$D$4)`,
    dateVisible.filter(Boolean).length,
  );
  ws.getCell('E5').value = '购买原价';
  ws.getCell('E5').font = { bold: true };
  ws.getCell('F5').value = formula(
    `SUMIFS($G$10:$G$${detailLast},$C$10:$C$${detailLast},"<>",$I$10:$I$${detailLast},"<="&$D$4)`,
    round2(assets.reduce((sum, a, i) => (dateVisible[i] ? sum + a.price : sum), 0)),
  );
  ws.getCell('C7').value = '本月折旧';
  ws.getCell('C7').font = { bold: true };
  ws.getCell('D7').value = formula(
    `SUMIFS($K$10:$K$${detailLast},$C$10:$C$${detailLast},"<>",$I$10:$I$${detailLast},"<="&$D$4)`,
    round2(assets.reduce((sum, _a, i) => (dateVisible[i] ? sum + computed[i].currentMonth : sum), 0)),
  );
  ws.getCell('E7').value = '当前净值';
  ws.getCell('E7').font = { bold: true };
  ws.getCell('F7').value = formula(
    `SUMIFS($M$10:$M$${detailLast},$C$10:$C$${detailLast},"<>",$I$10:$I$${detailLast},"<="&$D$4)`,
    round2(assets.reduce((sum, _a, i) => (dateVisible[i] ? sum + computed[i].netValue : sum), 0)),
  );
  for (const addr of ['D5', 'F5', 'D7', 'F7']) {
    ws.getCell(addr).numFmt = FMT_MONEY;
  }

  const detailHeaders = [
    '序号', '固定资产', '资产类型', '折旧年限', '残值率', '原价', '残值', '购买日期',
    '月折旧额', '本月折旧额', '累计折旧额', '净值', '备注', '已折旧月数', '可折旧金额',
    '月份', '月度折旧',
  ];
  detailHeaders.forEach((label, idx) => {
    const cell = ws.getCell(9, idx + 2);
    cell.value = label;
    styleHeader(cell);
  });

  for (let i = 0; i < n + RESERVED_ROWS; i += 1) {
    const r = 10 + i;
    const asset = assets[i];
    const hasAsset = Boolean(asset);
    const c = hasAsset ? computed[i] : null;

    if (hasAsset) {
      ws.getCell(`B${r}`).value = i + 1;
      ws.getCell(`C${r}`).value = asset.name;
      ws.getCell(`D${r}`).value = asset.assetType || '未分类';
      ws.getCell(`E${r}`).value = asset.lifeYears;
      ws.getCell(`F${r}`).value = asset.salvageRate;
      ws.getCell(`G${r}`).value = asset.price;
      ws.getCell(`I${r}`).value = ymdToUtcDate(parseYMD(asset.purchaseDate)!);
      ws.getCell(`N${r}`).value = asset.remark || '';
    }

    const hidden = hasAsset && asset.purchaseDate > asOf;
    ws.getRow(r).hidden = hidden;

    ws.getCell(`H${r}`).value = formula(`ROUND(G${r}*F${r},2)`, hasAsset ? c!.salvage : 0);
    ws.getCell(`J${r}`).value = formula(
      `IF(C${r}="","",ROUND((G${r}-H${r})/(12*E${r}),2))`,
      hasAsset ? c!.monthly : '',
    );
    ws.getCell(`O${r}`).value = formula(
      `IF(C${r}="","",IF(I${r}>$D$4,"",TEXT(DATEDIF(I${r},$D$4,"m"),"0")))`,
      hasAsset ? (hidden ? '' : String(c!.monthsElapsed)) : '',
    );
    ws.getCell(`P${r}`).value = formula(
      `IF(C${r}="","",ROUND(G${r}-H${r},2))`,
      hasAsset ? c!.depreciable : '',
    );
    ws.getCell(`K${r}`).value = formula(
      `IF(C${r}="",0,IF(I${r}>$D$4,0,IF(I${r}>=DATE(YEAR($D$4),MONTH($D$4),1),0,` +
        `IF(O${r}*J${r}>=P${r},0,IF(O${r}+1>=12*E${r},ROUND(P${r}-O${r}*J${r},2),J${r})))))`,
      hasAsset ? (hidden ? 0 : c!.currentMonth) : 0,
    );
    ws.getCell(`L${r}`).value = formula(
      `IF(C${r}="",0,MIN(ROUND(O${r}*J${r},2),P${r}))`,
      hasAsset ? c!.accumulated : 0,
    );
    ws.getCell(`M${r}`).value = formula(
      `IF(C${r}="",0,ROUND(G${r}-L${r},2))`,
      hasAsset ? c!.netValue : 0,
    );

    const formats: Array<[string, string]> = [
      ['B', '0'], ['E', '0'], ['F', FMT_RATE], ['G', FMT_MONEY], ['H', FMT_MONEY],
      ['I', FMT_DATE], ['J', FMT_MONEY], ['K', FMT_MONEY], ['L', FMT_MONEY],
      ['M', FMT_MONEY], ['O', '0'], ['P', FMT_MONEY],
    ];
    for (const [col, fmt] of formats) {
      ws.getCell(`${col}${r}`).numFmt = fmt;
    }
    for (const col of ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P']) {
      border(ws.getCell(`${col}${r}`));
    }
    ws.getCell(`B${r}`).alignment = { horizontal: 'center' };
    ws.getCell(`D${r}`).alignment = { horizontal: 'center' };
    ws.getCell(`E${r}`).alignment = { horizontal: 'center' };
    ws.getCell(`F${r}`).alignment = { horizontal: 'center' };
    ws.getCell(`I${r}`).alignment = { horizontal: 'center' };
  }

  const amountCols = ['H', 'J', 'L', 'N', 'P', 'R', 'T', 'V', 'X', 'Z', 'AB', 'AD'];
  for (let m = 0; m < 12; m += 1) {
    const r = 10 + m;
    const labelCell = ws.getCell(`R${r}`);
    labelCell.value = `${m + 1}月`;
    labelCell.alignment = { horizontal: 'center' };
    border(labelCell);

    const sum = round2(
      assets.reduce((acc, _a, i) => (dateVisible[i] ? acc + schedules[i].amounts[m] : acc), 0),
    );
    const sCell = ws.getCell(`S${r}`);
    sCell.value = formula(
      `SUMIFS(${SHEET_MONTHLY}!$${amountCols[m]}$7:$${amountCols[m]}$${monthlyLast},` +
        `${SHEET_MONTHLY}!$F$7:$F$${monthlyLast},"<="&$D$4,` +
        `${SHEET_MONTHLY}!$C$7:$C$${monthlyLast},"<>")`,
      sum,
    );
    sCell.numFmt = FMT_MONEY;
    border(sCell);
  }

  // ---------------- Sheet 2: 每月折旧额 ----------------
  const ws2 = wb.addWorksheet(SHEET_MONTHLY, {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 6 }],
  });
  ws2.getColumn(2).width = 7.25;
  ws2.getColumn(3).width = 18;
  ws2.getColumn(4).width = 13;
  ws2.getColumn(5).width = 11;
  ws2.getColumn(6).width = 12;
  for (const { aux, amount } of MONTH_COLUMNS) {
    ws2.getColumn(aux).width = 5;
    ws2.getColumn(amount).width = 10;
  }

  ws2.mergeCells(2, 2, 2, 30);
  const title2 = ws2.getCell('B2');
  title2.value = '每月折旧额';
  title2.font = { bold: true, size: 16 };
  title2.alignment = { horizontal: 'center', vertical: 'middle' };
  ws2.getRow(2).height = 26;

  ws2.getCell('C4').value = '当前年份';
  ws2.getCell('C4').font = { bold: true };
  ws2.getCell('D4').value = table.year;
  ws2.getCell('D4').alignment = { horizontal: 'center' };

  MONTH_COLUMNS.forEach(({ aux, amount }, idx) => {
    const auxLetter = ws2.getColumn(aux).letter;
    const amountLetter = ws2.getColumn(amount).letter;
    ws2.mergeCells(`${auxLetter}5:${amountLetter}5`);
    const monthCell = ws2.getCell(`${auxLetter}5`);
    monthCell.value = `${idx + 1}月`;
    monthCell.alignment = { horizontal: 'center' };
    monthCell.font = { bold: true };
    border(monthCell);

    ws2.mergeCells(`${auxLetter}6:${amountLetter}6`);
    const dateCell = ws2.getCell(`${auxLetter}6`);
    dateCell.value = formula(`DATE($D$4,${idx + 1},1)`, new Date(Date.UTC(table.year, idx, 1)));
    dateCell.numFmt = FMT_DATE;
    dateCell.alignment = { horizontal: 'center' };
    styleHeader(dateCell);
  });

  const monthlyHeaders = ['序号', '固定资产', '可折旧金额', '月折旧额', '购买日期'];
  monthlyHeaders.forEach((label, idx) => {
    const cell = ws2.getCell(6, idx + 2);
    cell.value = label;
    styleHeader(cell);
  });

  for (let i = 0; i < n + RESERVED_ROWS; i += 1) {
    const r = 7 + i;
    const asset = assets[i];
    const hasAsset = Boolean(asset);
    const detailRow = r + 3;
    const schedule = hasAsset ? schedules[i] : null;

    ws2.getCell(`B${r}`).value = hasAsset ? i + 1 : '';
    ws2.getCell(`C${r}`).value = formula(
      `IF(${SHEET_DETAIL}!$C${detailRow}="","",${SHEET_DETAIL}!$C${detailRow})`,
      hasAsset ? asset.name : '',
    );
    ws2.getCell(`D${r}`).value = formula(
      `IF(C${r}="","",${SHEET_DETAIL}!$P${detailRow})`,
      hasAsset ? computed[i].depreciable : '',
    );
    ws2.getCell(`E${r}`).value = formula(
      `IF(C${r}="","",${SHEET_DETAIL}!$J${detailRow})`,
      hasAsset ? computed[i].monthly : '',
    );
    ws2.getCell(`F${r}`).value = formula(
      `IF(C${r}="","",${SHEET_DETAIL}!$I${detailRow})`,
      hasAsset ? ymdToUtcDate(parseYMD(asset.purchaseDate)!) : '',
    );

    ws2.getRow(r).hidden = Boolean(hasAsset && asset.purchaseDate > asOf);

    MONTH_COLUMNS.forEach(({ aux, amount }, m) => {
      const auxLetter = ws2.getColumn(aux).letter;
      const amountLetter = ws2.getColumn(amount).letter;
      const passed = schedule ? schedule.passedMonths[m] : null;
      const amountValue = schedule ? schedule.amounts[m] : 0;

      ws2.getCell(`${auxLetter}${r}`).value = formula(
        `IF(F${r}="","",IF(F${r}>=${auxLetter}$6,"",TEXT(DATEDIF(F${r},${auxLetter}$6,"m"),"0")))`,
        passed === null ? '' : String(passed),
      );
      ws2.getCell(`${amountLetter}${r}`).value = formula(
        `IF(C${r}="","",IF(F${r}>=${auxLetter}$6,0,IF(${auxLetter}${r}*E${r}>=D${r},0,` +
          `IF(${auxLetter}${r}+1>=12*${SHEET_DETAIL}!$E${detailRow},` +
          `ROUND(D${r}-${auxLetter}${r}*E${r},2),E${r}))))`,
        hasAsset ? amountValue : '',
      );
      ws2.getCell(`${auxLetter}${r}`).numFmt = '0';
      ws2.getCell(`${auxLetter}${r}`).alignment = { horizontal: 'center' };
      ws2.getCell(`${amountLetter}${r}`).numFmt = FMT_MONEY;
      border(ws2.getCell(`${auxLetter}${r}`));
      border(ws2.getCell(`${amountLetter}${r}`));
    });

    for (const col of ['B', 'C', 'D', 'E', 'F']) {
      border(ws2.getCell(`${col}${r}`));
    }
    ws2.getCell(`B${r}`).alignment = { horizontal: 'center' };
    ws2.getCell(`F${r}`).numFmt = FMT_DATE;
    ws2.getCell(`F${r}`).alignment = { horizontal: 'center' };
    ws2.getCell(`D${r}`).numFmt = FMT_MONEY;
    ws2.getCell(`E${r}`).numFmt = FMT_MONEY;
  }

  const buffer = (await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer;
  return new Uint8Array(buffer);
}
