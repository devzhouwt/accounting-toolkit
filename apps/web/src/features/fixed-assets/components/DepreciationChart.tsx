import ReactECharts from 'echarts-for-react';
import type { ViewResponse } from '../types';

interface Props {
  chart: ViewResponse['chart'];
}

export function DepreciationChart({ chart }: Props) {
  const option = {
    grid: { left: 12, right: 20, top: 40, bottom: 12, containLabel: true },
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value: unknown) =>
        typeof value === 'number' ? value.toFixed(2) : String(value ?? ''),
    },
    xAxis: {
      type: 'category',
      data: chart.months,
      axisTick: { alignWithLabel: true },
    },
    yAxis: {
      type: 'value',
      name: '元',
      splitLine: { lineStyle: { color: '#eef1f5' } },
    },
    series: [
      {
        name: '月度折旧',
        type: 'bar',
        data: chart.values,
        barMaxWidth: 36,
        itemStyle: { color: '#1677ff', borderRadius: [4, 4, 0, 0] },
        emphasis: { itemStyle: { color: '#0958d9' } },
      },
    ],
  };

  return <ReactECharts option={option} style={{ height: 300 }} notMerge />;
}
