import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Checkbox, message } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import type { GridCell, SheetGrid } from '../types';

type CellEdit = NonNullable<GridCell['edit']>;

interface Props {
  sheet: SheetGrid;
  selectedSerials: number[];
  onSelectionChange: (serials: number[]) => void;
  editing?: CellEdit | null;
  onEdit?: (kind: CellEdit) => void;
  renderEditor?: (kind: CellEdit) => ReactNode;
}

const DETAIL_WIDTHS = [72, 120, 96, 64, 64, 96, 88, 92, 88, 88, 92, 96, 96, 120, 20, 56, 92];
const MONTHLY_WIDTHS = [
  72, 120, 96, 88, 92, 88,
  ...Array.from({ length: 12 }, () => [36, 76]).flat(),
];

const FROZEN_EDGE_SHADOW = '4px 0 6px -4px rgba(0, 0, 0, 0.12)';

export function ReadOnlyGrid({
  sheet,
  selectedSerials,
  onSelectionChange,
  editing,
  onEdit,
  renderEditor,
}: Props) {
  const [messageApi, contextHolder] = message.useMessage();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onCopy = () => {
      const selection = window.getSelection();
      const text = selection?.toString().trim();
      if (!text) return;
      const node = selection?.anchorNode;
      const element = node instanceof Element ? node : (node?.parentElement ?? null);
      if (!element || !scrollRef.current?.contains(element)) return;
      messageApi.success('复制成功');
    };
    document.addEventListener('copy', onCopy);
    return () => document.removeEventListener('copy', onCopy);
  }, [messageApi]);

  const sheetSerials = sheet.rows
    .map((row) => row.serial)
    .filter((serial): serial is number => serial !== undefined);
  const selectedInSheet = sheetSerials.filter((serial) => selectedSerials.includes(serial));
  const allSelected = sheetSerials.length > 0 && selectedInSheet.length === sheetSerials.length;
  const partiallySelected = selectedInSheet.length > 0 && !allSelected;

  const toggleRow = (serial: number) => {
    onSelectionChange(
      selectedSerials.includes(serial)
        ? selectedSerials.filter((value) => value !== serial)
        : [...selectedSerials, serial],
    );
  };

  const toggleAll = () => {
    if (allSelected) {
      onSelectionChange(selectedSerials.filter((serial) => !sheetSerials.includes(serial)));
    } else {
      onSelectionChange([
        ...selectedSerials,
        ...sheetSerials.filter((serial) => !selectedSerials.includes(serial)),
      ]);
    }
  };

  const tableClass = sheet.name === '每月折旧额' ? 'sheet-grid sheet-monthly' : 'sheet-grid sheet-detail';
  const widths = sheet.name === '每月折旧额' ? MONTHLY_WIDTHS : DETAIL_WIDTHS;
  const hasInlineEditor = sheet.rows.some((row) => row.cells.some((cell) => cell.edit));

  const leftOffsets: number[] = [];
  let offset = 0;
  for (const width of widths) {
    leftOffsets.push(offset);
    offset += width;
  }

  // 汇总行横向冻结：找每行有内容的最后一列，整段在横向滚动时保持吸附
  const summaryEnds = sheet.rows.map((row) => {
    if (row.kind !== 'summary') return 0;
    let col = 0;
    let end = 0;
    for (const cell of row.cells) {
      const span = cell.colSpan ?? 1;
      if (cell.t !== '') end = Math.max(end, col + span);
      col += span;
    }
    return end;
  });

  return (
    <div>
      {contextHolder}
      <div className="grid-hint">
        用鼠标选择单元格文本后按 Ctrl+C 复制；整行整列选择后粘贴到 Excel 会自动分列；勾选首列复选框后点击「修改资产」或「删除资产」可批量操作，选中单条时可复制并添加
        {hasInlineEditor && '；点击蓝底带铅笔图标的时间单元格可切换期间'}
      </div>
      <div className="grid-scroll" ref={scrollRef}>
        <table className={tableClass}>
          <colgroup>
            {widths.map((width, index) => (
              <col key={index} style={{ width }} />
            ))}
          </colgroup>
          <tbody>
            {sheet.rows.map((row, r) => {
              let col = 0;
              const summaryEnd = summaryEnds[r];
              const selected = row.serial !== undefined && selectedSerials.includes(row.serial);
              const rowClasses = [
                `grid-row-${row.kind}`,
                row.pending ? 'grid-row-pending' : '',
                selected ? 'grid-row-selected' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <tr
                  key={r}
                  className={rowClasses}
                  title={row.pending ? '当前资产尚未采购' : undefined}
                >
                  {row.cells.map((cell, index) => {
                    const c = col;
                    const span = cell.colSpan ?? 1;
                    col += span;
                    const sticky =
                      span === 1 &&
                      c < 3 &&
                      (row.kind === 'data' || row.kind === 'header' || row.kind === 'summary');
                    const frozenSummary = summaryEnd > 0 && c < summaryEnd;
                    const frozenEnd = frozenSummary && c + span === summaryEnd;
                    const isSerialCell = row.kind === 'data' && row.serial !== undefined && c === 0;
                    const isHeaderPicker = row.kind === 'header' && c === 0 && sheetSerials.length > 0;
                    const classes = [
                      cell.b ? 'cell-strong' : '',
                      cell.accent ? 'cell-accent' : '',
                      cell.edit ? 'cell-editable' : '',
                      cell.muted ? 'cell-muted' : '',
                      cell.aux ? 'cell-aux' : '',
                      sticky ? `cell-sticky cell-sticky-${c}` : '',
                    ]
                      .filter(Boolean)
                      .join(' ');

                    const style: CSSProperties = {};
                    if (cell.align) style.textAlign = cell.align;
                    if (frozenSummary) {
                      style.position = 'sticky';
                      style.left = leftOffsets[c];
                      style.zIndex = 2;
                      // 冻结带内部不重复描边，只在最右侧画一次分隔阴影
                      style.boxShadow = frozenEnd ? FROZEN_EDGE_SHADOW : 'none';
                    }

                    const editable = cell.edit;
                    const isEditing = Boolean(editable) && editing === editable;
                    return (
                      <td
                        key={index}
                        colSpan={span}
                        className={classes}
                        style={style}
                        role={editable ? 'button' : undefined}
                        tabIndex={editable ? 0 : undefined}
                        title={
                          editable
                            ? editable === 'asOf'
                              ? '点击选择快照月份'
                              : '点击选择年份'
                            : undefined
                        }
                        onClick={
                          editable && !isEditing ? () => onEdit?.(editable) : undefined
                        }
                        onKeyDown={
                          editable
                            ? (event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  onEdit?.(editable);
                                }
                              }
                            : undefined
                        }
                      >
                        {isEditing && renderEditor ? (
                          renderEditor(editable!)
                        ) : (
                          <>
                            {isHeaderPicker && (
                              <span className="cell-check">
                                <Checkbox
                                  checked={allSelected}
                                  indeterminate={partiallySelected}
                                  onChange={toggleAll}
                                  title="全选 / 取消全选当前表"
                                />
                                <span>{cell.t}</span>
                              </span>
                            )}
                            {isSerialCell && (
                              <span className="cell-check">
                                <Checkbox
                                  checked={selected}
                                  onChange={() => toggleRow(row.serial!)}
                                  title="勾选后可批量修改资产类型"
                                />
                                <span>{cell.t}</span>
                              </span>
                            )}
                            {!isHeaderPicker && !isSerialCell && cell.t}
                            {editable ? (
                              <EditOutlined className="cell-edit-icon" aria-hidden />
                            ) : null}
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
