import { CalculatorOutlined, HomeOutlined } from '@ant-design/icons';
import { Layout, Menu } from 'antd';
import { Link, Outlet, useLocation } from 'react-router-dom';

const { Header, Content, Footer } = Layout;

export function AppShell() {
  const { pathname } = useLocation();
  const selected = pathname.startsWith('/fixed-assets') ? ['/fixed-assets'] : ['/'];

  return (
    <Layout className="app-layout">
      <Header className="app-header">
        <Link to="/" className="app-brand">
          快帮我算
        </Link>
        <Menu
          mode="horizontal"
          selectedKeys={selected}
          className="app-nav"
          items={[
            { key: '/', icon: <HomeOutlined />, label: <Link to="/">门户首页</Link> },
            {
              key: '/fixed-assets',
              icon: <CalculatorOutlined />,
              label: <Link to="/fixed-assets">固定资产折旧</Link>,
            },
          ]}
        />
        <span className="app-tagline">本地只读计算工作台</span>
      </Header>
      <Content className="app-content">
        <Outlet />
      </Content>
      <Footer className="app-footer">数据仅保存在本机 · 不会上传服务器</Footer>
    </Layout>
  );
}
