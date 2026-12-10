import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { errorHandler } from './errors';
import { FEATURE_CARDS, featuresRouter } from './features/features';
import { fixedAssetsRouter } from './features/fixed-assets/routes';

const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    '/api/fixed-assets/tables/import',
    express.raw({
      type: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/octet-stream',
      ],
      limit: '10mb',
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, features: FEATURE_CARDS.length });
  });
  app.use('/api/features', featuresRouter);
  app.use('/api/fixed-assets', fixedAssetsRouter);

  if (existsSync(WEB_DIST)) {
    app.use(express.static(WEB_DIST));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(WEB_DIST, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ code: 'NOT_FOUND', message: '接口不存在' });
  });
  app.use(errorHandler);
  return app;
}
