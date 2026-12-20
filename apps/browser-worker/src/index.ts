import { createLogger } from '@applymate/logger';
import { parseWorkerEnv } from '@applymate/validation';
import { bootWorker } from './worker.js';

function main(): void {
  const env = parseWorkerEnv(process.env);
  const logger = createLogger({
    service: 'browser-worker',
    level: env.LOG_LEVEL,
  });

  bootWorker(env, logger);

  const shutdown = (signal: NodeJS.Signals) => {
    logger.info({ signal }, 'Shutting down ApplyMate browser worker scaffold');
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
