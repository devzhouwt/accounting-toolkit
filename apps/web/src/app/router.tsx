import { createBrowserRouter, createHashRouter } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { Home } from '../pages/Home';
import { FixedAssetsPage } from '../features/fixed-assets/pages/FixedAssetsPage';

const routes = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Home /> },
      { path: 'fixed-assets', element: <FixedAssetsPage /> },
    ],
  },
];

// GitHub Pages 等静态托管没有服务端回退，用 Hash 路由避免刷新 404
export const router =
  import.meta.env.VITE_STATIC === '1' ? createHashRouter(routes) : createBrowserRouter(routes);
