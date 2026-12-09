import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { message } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import type { GridCell, SheetGrid } from '../types';

type CellEdit = NonNullable<GridCell['edit']>;

interface Props {
  sheet: SheetGrid;
  editing?: CellEdit | null;
  onEdit?: (kind: CellEdit) => void;
  renderEditor?: (kind: CellEdit) => ReactNode;
}

const DETAIL_WIDTHS = [44, 120, 96, 64, 64, 96, 88, 92, 88, 88, 92, 96, 96, 120, 20, 56, 92];
const MONTHLY_WIDTHS = [
  44, 120, 96, 88, 92, 88,
  ...Array.from({ length: 12 }, () => [36, 76]).flat(),
];

const FROZEN_EDGE_SHADOW = '4px 0 6px -4px rgba(0, 0, 0, 0.12)';

export function ReadOnlyGrid({ sheet, editing, onEdit, renderEditor }: Props) {
  const [messageApi, contextHolder] = message.useMessage();
  const [selectedSerials, setSelectedSerials] = useState<number[]>([]);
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

  // 点击序号以外的地方取消整行高亮
  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target;
      const insideSerial =
        target instanceof Element && target.closest('[data-row-select="true"]');
      if (insideSerial) return;
      setSelectedSerials((prev) => (prev.length ? [] : prev));
    };
    document.addEventListener('click', onDocumentClick);
    return () => document.removeEventListener('click', onDocumentClick);
  }, []);

  const toggleRow = (serial: number, withCtrl: boolean) => {
    setSelectedSerials((prev) => {
      if (!withCtrl) return [serial];
      return prev.includes(serial)
        ? prev.filter((value) => value !== serial)
        : [...prev, serial];
    });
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
        用鼠标选择单元格文本后按 Ctrl+C 复制；整行整列选择后粘贴到 Excel 会自动分列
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
                    const isSerialPicker = row.kind === 'data' && row.serial !== undefined && c === 0;
                    const classes = [
                      cell.b ? 'cell-strong' : '',
                      cell.accent ? 'cell-accent' : '',
                      cell.edit ? 'cell-editable' : '',
                      cell.muted ? 'cell-muted' : '',
                      cell.aux ? 'cell-aux' : '',
                      isSerialPicker ? 'cell-row-select' : '',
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
                        data-row-select={isSerialPicker ? 'true' : undefined}
                        role={editable ? 'button' : isSerialPicker ? 'button' : undefined}
                        tabIndex={editable || isSerialPicker ? 0 : undefined}
                        title={
                          editable
                            ? editable === 'asOf'
                              ? '点击选择快照月份'
                              : '点击选择年份'
                            : isSerialPicker
                              ? '点击选中整行（按住 Ctrl 可多选）'
                              : undefined
                        }
                        onClick={
                          isSerialPicker
                            ? (event) => toggleRow(row.serial!, event.ctrlKey)
                            : editable && !isEditing
                              ? () => onEdit?.(editable)
                              : undefined
                        }
                        onKeyDown={
                          editable
                            ? (event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  onEdit?.(editable);
                                }
                              }
                            : isSerialPicker
                              ? (event) => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    toggleRow(row.serial!, event.ctrlKey);
                                  }
                                }
                              : undefined
                        }
                      >
                        {isEditing && renderEditor ? (
                          renderEditor(editable!)
                        ) : (
                          <>
                            {cell.t}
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
