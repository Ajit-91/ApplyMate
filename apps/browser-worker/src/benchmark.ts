import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createLogger } from '@applymate/logger';
import { parseWorkerEnv } from '@applymate/validation';
import { PlaywrightBrowserLauncher } from './browser/playwright-launcher.js';
import { BrowserSessionManager } from './browser/session-manager.js';

const SYNTHETIC_FIXTURE_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>ApplyMate Benchmark Fixture</title></head>
  <body>
    <h1>Synthetic Form Fixture</h1>
    <form>
      <label for="name">Full Name</label><input id="name" type="text" />
      <label for="email">Email</label><input id="email" type="email" />
      <button type="submit">Submit</button>
    </form>
  </body>
</html>`;

async function runBenchmark(): Promise<void> {
  const env = parseWorkerEnv(process.env);
  const logger = createLogger({ service: 'browser-benchmark', level: 'error' });

  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(SYNTHETIC_FIXTURE_HTML);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const fixtureUrl = `http://127.0.0.1:${port}/`;

  const manager = new BrowserSessionManager({
    launcher: new PlaywrightBrowserLauncher(),
    logger,
    defaultHeadless: true,
    sessionTimeoutMs: 60000,
    idleTimeoutMs: 30000,
    ...(env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: env.CHROMIUM_EXECUTABLE_PATH } : {}),
  });

  const baselineRssBytes = process.memoryUsage().rss;
  const startMs = Date.now();
  let navMs = 0;
  let title = '';
  let releaseMs = 0;

  try {
    const session = await manager.acquire({
      taskId: 'benchmark-synthetic',
      urlGuardOptions: { allowHttp: true, allowLocalhost: true },
    });
    const launchMs = Date.now() - startMs;

    const navStart = Date.now();
    const page = await session.context.newPage();
    await page.goto(fixtureUrl, { timeoutMs: 15000 });
    title = await page.title();
    navMs = Date.now() - navStart;
    await page.close();

    const releaseStart = Date.now();
    await session.release('benchmark_done');
    releaseMs = Date.now() - releaseStart;

    const metrics = manager.getMetrics();
    const result = {
      ok: true,
      fixtureTitle: title,
      launchMs,
      navMs,
      releaseMs,
      baselineRssMB: Number((baselineRssBytes / (1024 * 1024)).toFixed(2)),
      peakRssMB: Number((metrics.peakRssBytes / (1024 * 1024)).toFixed(2)),
      finalRssMB: Number((metrics.rssBytes / (1024 * 1024)).toFixed(2)),
      activeSessionsAfterCleanup: metrics.activeSessions,
      note: 'Measures Node worker process RSS only; check Chromium child RSS with ps/smem on the Oracle 1 GB VM.',
    };
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await manager.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

void runBenchmark();
