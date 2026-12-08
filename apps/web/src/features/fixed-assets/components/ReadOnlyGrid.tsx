import { useEffect, useRef } from 'react';
import { message } from 'antd';
import type { SheetGrid } from '../types';

interface Props {
  sheet: SheetGrid;
}

const DETAIL_WIDTHS = [44, 120, 96, 64, 64, 96, 88, 92, 88, 92, 96, 96, 120, 20, 56, 92];
const MONTHLY_WIDTHS = [
  44, 120, 96, 88, 92,
  ...Array.from({ length: 12 }, () => [36, 76]).flat(),
];

export function ReadOnlyGrid({ sheet }: Props) {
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

  const tableClass = sheet.name === '每月折旧额' ? 'sheet-grid sheet-monthly' : 'sheet-grid sheet-detail';
  const widths = sheet.name === '每月折旧额' ? MONTHLY_WIDTHS : DETAIL_WIDTHS;

  return (
    <div>
      {contextHolder}
      <div className="grid-hint">
        用鼠标选择单元格文本后按 Ctrl+C 复制；整行整列选择后粘贴到 Excel 会自动分列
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
              return (
                <tr key={r} className={`grid-row-${row.kind}`}>
                  {row.cells.map((cell, index) => {
                    const c = col;
                    const span = cell.colSpan ?? 1;
                    col += span;
                    const sticky =
                      span === 1 &&
                      c < 3 &&
                      (row.kind === 'data' || row.kind === 'header' || row.kind === 'summary');
                    const classes = [
                      cell.b ? 'cell-strong' : '',
                      cell.muted ? 'cell-muted' : '',
                      cell.aux ? 'cell-aux' : '',
                      sticky ? `cell-sticky cell-sticky-${c}` : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <td
                        key={index}
                        colSpan={span}
                        className={classes}
                        style={cell.align ? { textAlign: cell.align } : undefined}
                      >
                        {cell.t}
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
