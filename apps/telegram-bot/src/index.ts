import { createLogger } from '@applymate/logger';
import { parseTelegramBotEnv } from '@applymate/validation';
import { HttpApplyMateApiClient } from './api-client.js';
import { createTelegramBot } from './bot.js';

async function main(): Promise<void> {
  const env = parseTelegramBotEnv(process.env);
  const logger = createLogger({
    service: 'telegram-bot',
    level: env.LOG_LEVEL,
  });

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_SERVICE_TOKEN) {
    logger.error(
      {
        hasBotToken: Boolean(env.TELEGRAM_BOT_TOKEN),
        hasServiceToken: Boolean(env.TELEGRAM_SERVICE_TOKEN),
      },
      'Missing TELEGRAM_BOT_TOKEN or TELEGRAM_SERVICE_TOKEN; refusing to start Telegram bot',
    );
    process.exitCode = 1;
    return;
  }

  const apiClient = new HttpApplyMateApiClient({
    apiBaseUrl: env.API_BASE_URL,
    serviceToken: env.TELEGRAM_SERVICE_TOKEN,
  });

  const bot = createTelegramBot({
    botToken: env.TELEGRAM_BOT_TOKEN,
    apiClient,
    publicAppUrl: env.PUBLIC_APP_URL,
    logger,
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Stopping Telegram bot');
    void bot.stop();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  logger.info({ apiBaseUrl: env.API_BASE_URL }, 'Starting ApplyMate Telegram bot');
  await bot.start();
}

void main();
