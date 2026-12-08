import { useEffect, useState, type ReactNode } from 'react';
import {
  AppstoreOutlined,
  CalculatorOutlined,
  LineChartOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { Alert, Card, Col, Row, Spin, Tag, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import { api } from '../features/fixed-assets/api';
import type { FeatureCard } from '../features/fixed-assets/types';

const ICONS: Record<string, ReactNode> = {
  calculator: <CalculatorOutlined />,
  appstore: <AppstoreOutlined />,
  'line-chart': <LineChartOutlined />,
};

export function Home() {
  const navigate = useNavigate();
  const [features, setFeatures] = useState<FeatureCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let alive = true;
    api
      .features()
      .then((res) => {
        if (alive) setFeatures(res.features);
      })
      .catch((err: Error) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="home">
      <div className="home-hero">
        <Typography.Title level={2} className="home-title">
          快帮我算
        </Typography.Title>
        <Typography.Paragraph className="home-subtitle">
          只维护业务字段，公式、汇总与格式自动生成，告别误触改坏表格。
        </Typography.Paragraph>
      </div>

      {error && <Alert type="error" showIcon message={error} className="home-error" />}

      <Spin spinning={loading}>
        <Row gutter={[20, 20]}>
          {features.map((feature) => {
            const available = feature.status === 'available';
            return (
              <Col xs={24} sm={12} lg={8} key={feature.id}>
                <Card
                  hoverable={available}
                  className={`feature-card ${available ? '' : 'feature-card-disabled'}`}
                  onClick={() => {
                    if (available) navigate(feature.route);
                  }}
                >
                  <div className="feature-card-head">
                    <span className="feature-icon">{ICONS[feature.icon ?? ''] ?? <AppstoreOutlined />}</span>
                    <Tag color={available ? 'blue' : 'default'}>
                      {available ? '可用' : '即将上线'}
                    </Tag>
                  </div>
                  <Typography.Title level={4} className="feature-title">
                    {feature.title}
                  </Typography.Title>
                  <Typography.Paragraph type="secondary" className="feature-desc">
                    {feature.description}
                  </Typography.Paragraph>
                  {available && (
                    <span className="feature-enter">
                      进入功能 <RightOutlined />
                    </span>
                  )}
                </Card>
              </Col>
            );
          })}
        </Row>
      </Spin>
    </div>
  );
}
