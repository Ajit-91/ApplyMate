import { createLogger } from '@applymate/logger';
import { parseWorkerEnv } from '@applymate/validation';
import { bootWorker, createWorkerSessionManager } from './worker.js';

function main(): void {
  const env = parseWorkerEnv(process.env);
  const logger = createLogger({
    service: 'browser-worker',
    level: env.LOG_LEVEL,
  });

  const sessionManager = createWorkerSessionManager(env, logger);
  bootWorker(env, logger);

  // Keep process alive under PM2 while idle until queue integration lands in Phase 8.
  const heartbeat = setInterval(() => {
    logger.debug(
      { metrics: sessionManager.getMetrics(), event: 'worker.metrics' },
      'Worker metrics',
    );
  }, 60000);
  heartbeat.unref();

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(heartbeat);
    logger.info({ signal }, 'Shutting down ApplyMate browser worker');
    void sessionManager.shutdown().finally(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  // Maintain active event loop cleanly under PM2 until Phase 8 queue consumer attaches.
  const keepAlive = setInterval(() => {}, 1 << 30);
  process.once('beforeExit', () => clearInterval(keepAlive));
}

main();
