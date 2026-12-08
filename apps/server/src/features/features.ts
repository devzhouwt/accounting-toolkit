import { Router } from 'express';

export interface FeatureCard {
  id: string;
  title: string;
  description: string;
  route: string;
  status: 'available' | 'coming-soon';
  icon?: string;
}

export const FEATURE_CARDS: FeatureCard[] = [
  {
    id: 'fixed-assets',
    title: '固定资产折旧',
    description: '只读查看折旧明细与月度折旧，表单维护资产。',
    route: '/fixed-assets',
    status: 'available',
    icon: 'calculator',
  },
  {
    id: 'inventory-cost',
    title: '库存成本',
    description: '库龄、跌价准备与成本倒算。',
    route: '/inventory-cost',
    status: 'coming-soon',
    icon: 'appstore',
  },
  {
    id: 'loan-calc',
    title: '贷款还款测算',
    description: '等额本息、等额本金与提前还款对比。',
    route: '/loan-calc',
    status: 'coming-soon',
    icon: 'line-chart',
  },
];

export const featuresRouter = Router();

featuresRouter.get('/', (_req, res) => {
  res.json({ features: FEATURE_CARDS });
});
