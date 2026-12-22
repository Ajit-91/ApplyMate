import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createLogger } from '@applymate/logger';
import { parseWorkerEnv } from '@applymate/validation';
import { PlaywrightBrowserLauncher } from './browser/playwright-launcher.js';
import { BrowserSessionManager } from './browser/session-manager.js';

const LOCAL_SMOKE_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>ApplyMate Local Chromium Smoke</title></head>
  <body style="font-family: sans-serif; padding: 2rem; background: #0f172a; color: #f1f5f9;">
    <h1>ApplyMate — Local Windows Chromium Smoke Test</h1>
    <p>Browser session launched cleanly with no public DevTools/VNC ports.</p>
    <form>
      <label for="name">Full Name</label><br />
      <input id="name" type="text" placeholder="Synthetic User" style="margin: 0.5rem 0; padding: 0.4rem;" />
    </form>
  </body>
</html>`;

async function runLocalSmoke(): Promise<void> {
  const env = parseWorkerEnv(process.env);
  if (env.NODE_ENV === 'production') {
    throw new Error('smoke:local is strictly for local development (NODE_ENV !== production).');
  }

  const headedFlag = process.argv.includes('--headed');
  const useHeadless = headedFlag ? false : env.BROWSER_HEADLESS;
  const holdMs = useHeadless ? 0 : 3000;

  const logger = createLogger({ service: 'browser-local-smoke', level: 'info' });
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(LOCAL_SMOKE_HTML);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const fixtureUrl = `http://127.0.0.1:${port}/`;

  const manager = new BrowserSessionManager({
    launcher: new PlaywrightBrowserLauncher(),
    logger,
    defaultHeadless: useHeadless,
    sessionTimeoutMs: 60000,
    idleTimeoutMs: 30000,
    remoteViewEnabled: process.platform === 'win32',
    ...(env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: env.CHROMIUM_EXECUTABLE_PATH } : {}),
  });

  const startMs = Date.now();
  try {
    const session = await manager.acquire({
      taskId: 'local-smoke',
      requireVisibleDisplay: !useHeadless,
      urlGuardOptions: { allowHttp: true, allowLocalhost: true },
    });
    const launchMs = Date.now() - startMs;

    const navStart = Date.now();
    const page = await session.context.newPage();
    await page.goto(fixtureUrl, { timeoutMs: 15000 });
    const title = await page.title();
    const navMs = Date.now() - navStart;

    if (holdMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, holdMs));
    }

    await page.close();
    await session.release('local_smoke_done');

    const metrics = manager.getMetrics();
    console.log(
      JSON.stringify(
        {
          ok: true,
          platform: process.platform,
          headless: session.headless,
          title,
          launchMs,
          navMs,
          peakRssMB: Number((metrics.peakRssBytes / (1024 * 1024)).toFixed(2)),
          activeSessionsAfterCleanup: metrics.activeSessions,
        },
        null,
        2,
      ),
    );
  } finally {
    await manager.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

void runLocalSmoke();
