import { createApp } from './app';
import { ensureDirs } from './data-paths';
import { ensureInitialized } from './init';

const port = Number(process.env.PORT ?? 3100);
const host = process.env.HOST ?? '127.0.0.1';

await ensureDirs();
await ensureInitialized();

createApp().listen(port, host, () => {
  console.log(`[server] 快帮我算已启动：http://${host}:${port}`);
});
