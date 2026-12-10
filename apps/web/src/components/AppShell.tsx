import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AppstoreOutlined,
  CalculatorOutlined,
  HomeOutlined,
  LineChartOutlined,
} from '@ant-design/icons';
import { Layout, Menu, type MenuProps } from 'antd';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { api } from '../features/fixed-assets/api';
import type { FeatureCard } from '../features/fixed-assets/types';
import { TrialNotice } from './TrialNotice';

const { Header, Content, Footer } = Layout;

const USAGE_KEY = 'kbc:feature-usage:v1';
const MAX_RECENT = 3;

const ICONS: Record<string, ReactNode> = {
  calculator: <CalculatorOutlined />,
  appstore: <AppstoreOutlined />,
  'line-chart': <LineChartOutlined />,
};

interface UsageEntry {
  count: number;
  lastAt: number;
}

type UsageMap = Record<string, UsageEntry>;

function loadUsage(): UsageMap {
  try {
    const raw = window.localStorage.getItem(USAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const usage: UsageMap = {};
    for (const [route, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue;
      const { count, lastAt } = value as { count?: unknown; lastAt?: unknown };
      if (
        typeof count === 'number' &&
        Number.isFinite(count) &&
        typeof lastAt === 'number' &&
        Number.isFinite(lastAt)
      ) {
        usage[route] = { count, lastAt };
      }
    }
    return usage;
  } catch {
    return {};
  }
}

function recordUsage(route: string): UsageMap {
  const usage = loadUsage();
  usage[route] = { count: (usage[route]?.count ?? 0) + 1, lastAt: Date.now() };
  try {
    window.localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
  } catch {
    // 本地存储不可用时仅保留当前会话内的统计
  }
  return usage;
}

function matchesRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export function AppShell() {
  const { pathname } = useLocation();
  const [features, setFeatures] = useState<FeatureCard[]>([]);
  const [usage, setUsage] = useState<UsageMap>(() => loadUsage());
  const recordedPath = useRef<string>();

  useEffect(() => {
    let alive = true;
    api
      .features()
      .then((res) => {
        if (alive) setFeatures(res.features);
      })
      .catch(() => {
        // 功能列表加载失败时仅保留门户入口
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const feature = features.find(
      (item) => item.status === 'available' && matchesRoute(pathname, item.route),
    );
    if (!feature) {
      recordedPath.current = undefined;
      return;
    }
    if (recordedPath.current === pathname) return;
    recordedPath.current = pathname;
    setUsage(recordUsage(pathname));
  }, [pathname, features]);

  const recentFeatures = useMemo(
    () =>
      features
        .filter((feature) => feature.status === 'available' && usage[feature.route])
        .sort((a, b) => {
          const left = usage[a.route];
          const right = usage[b.route];
          return right.count - left.count || right.lastAt - left.lastAt;
        })
        .slice(0, MAX_RECENT),
    [features, usage],
  );

  const activeKey =
    features.find((feature) => matchesRoute(pathname, feature.route))?.route ?? '/';

  const items: MenuProps['items'] = [
    { key: '/', icon: <HomeOutlined />, label: <Link to="/">门户首页</Link> },
    ...(recentFeatures.length > 0
      ? [
          {
            key: 'recent-label',
            label: '最近常用',
            disabled: true,
            className: 'app-recent-label',
          },
        ]
      : []),
    ...recentFeatures.map((feature) => ({
      key: feature.route,
      icon: ICONS[feature.icon ?? ''] ?? <AppstoreOutlined />,
      label: <Link to={feature.route}>{feature.title}</Link>,
    })),
  ];

  return (
    <Layout className="app-layout">
      <Header className="app-header">
        <Link to="/" className="app-brand">
          <img
            className="app-logo"
            src={`${import.meta.env.BASE_URL}calculator.svg`}
            alt=""
          />
          快帮我算
        </Link>
        <Menu
          mode="horizontal"
          selectedKeys={[activeKey]}
          className="app-nav"
          items={items}
        />
        <span className="app-tagline">本地只读计算工作台</span>
      </Header>
      <Content className="app-content">
        <Outlet />
      </Content>
      <Footer className="app-footer">数据仅保存在本机 · 不会上传服务器</Footer>
      <TrialNotice />
    </Layout>
  );
}
