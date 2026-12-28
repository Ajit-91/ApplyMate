import { Bot, InlineKeyboard, type Context } from 'grammy';
import type { Logger } from '@applymate/logger';
import type { AnalyzeJobResponse } from '@applymate/shared-types';
import type { TelegramMode } from '@applymate/validation';
import type { JobAnalysisService } from '../automation/job-analysis.service.js';
import { AppError } from '../http/errors.js';
import type { TelegramLinkService } from './telegram.service.js';

export interface CreateTelegramBotOptions {
  botToken: string;
  telegramService: Pick<TelegramLinkService, 'completeLink' | 'resolveUserIdByTelegramId'>;
  jobAnalysisService: Pick<JobAnalysisService, 'analyzeJob' | 'saveAnalyzedJob'>;
  publicAppUrl: string;
  logger: Logger;
}

const LINK_CODE_PATTERN = /^[a-zA-Z0-9_-]{6,64}$/;

export function resolveTelegramMode(env: {
  NODE_ENV: 'development' | 'test' | 'production';
  TELEGRAM_MODE?: TelegramMode | undefined;
}): TelegramMode {
  if (env.TELEGRAM_MODE) {
    return env.TELEGRAM_MODE;
  }
  return env.NODE_ENV === 'production' ? 'webhook' : 'polling';
}

export function buildSavedJobDetailUrl(publicAppUrl: string, jobId: string): string {
  const base = publicAppUrl.replace(/\/+$/, '');
  return `${base}/jobs/${encodeURIComponent(jobId)}`;
}

export function formatJobAnalysisMessage(result: AnalyzeJobResponse): string {
  const a = result.analysis;
  const searchNote = a.groundedWithSearch
    ? `Web-grounded (${a.sources.length} source${a.sources.length === 1 ? '' : 's'})`
    : 'Limited web sources';
  const lines = [
    `AI Job Analysis — ${a.companyName}`,
    `Role: ${a.roleTitle}`,
    `Score: ${a.score}/10 · ${searchNote}`,
    '',
    `1. Size: ${a.companySize}`,
    `2. Funding & outlook: ${a.fundingAndOutlook}`,
    `3. Reviews & ratings: ${a.reviewsAndRatings}`,
    `4. Presence & trust: ${a.onlinePresenceAndTrust}`,
    `5. About & goals: ${a.companyOverviewAndGoals}`,
    `6. Recommendation: ${a.recommendation}`,
  ];
  if (a.companySourcesFound === false) {
    lines.push(
      '',
      `Note: No independent web references were found specifically for ${a.companyName}. Verify manually on LinkedIn.`,
    );
  }
  return lines.join('\n').slice(0, 3900);
}

function getTelegramUserId(ctx: Context): string | null {
  const id = ctx.from?.id;
  if (id === undefined || id === null) {
    return null;
  }
  return String(id);
}

function extractCommandArg(ctx: Context): string {
  if (typeof ctx.match === 'string') {
    return ctx.match.trim();
  }
  const text = ctx.message?.text ?? '';
  const parts = text.trim().split(/\s+/);
  return parts.slice(1).join(' ').trim();
}

function mapErrorToMessage(err: unknown): string {
  if (err instanceof AppError) {
    if (err.statusCode === 401) {
      return 'Your Telegram account is not linked or the code is invalid/expired. Generate a new link code in ApplyMate.';
    }
    if (err.statusCode === 404) {
      return 'Item not found for your account.';
    }
    if (err.statusCode === 429) {
      return err.message || 'AI provider quota/rate limit reached. Please try again later.';
    }
    if (err.statusCode === 400) {
      return 'Invalid request. Please check the command arguments and try again.';
    }
  }
  return 'Unable to complete that request right now. Please try again later.';
}

export function createTelegramBot(options: CreateTelegramBotOptions): Bot {
  const { botToken, telegramService, jobAnalysisService, publicAppUrl, logger } = options;
  const bot = new Bot(botToken);

  bot.command('start', async (ctx) => {
    await ctx.reply(
      [
        'Welcome to ApplyMate Bot.',
        '',
        'Commands:',
        '/link <code> - Link your Telegram account using a one-time code from ApplyMate',
        '/analyze <https://url> - Get AI company & job analysis (or paste any job URL)',
        '',
        'Save promising jobs here, then open them in Chrome to apply with the ApplyMate extension.',
      ].join('\n'),
    );
  });

  bot.command('link', async (ctx) => {
    const telegramUserId = getTelegramUserId(ctx);
    if (!telegramUserId) {
      await ctx.reply('Unable to identify your Telegram user.');
      return;
    }

    const code = extractCommandArg(ctx);
    if (!code || !LINK_CODE_PATTERN.test(code)) {
      await ctx.reply('Usage: /link <code> (generate a one-time code in ApplyMate first).');
      return;
    }

    try {
      await telegramService.completeLink(code, telegramUserId);
      logger.info({ event: 'telegram.link.completed' }, 'Telegram account linked');
      await ctx.reply('Your Telegram account is now linked to ApplyMate.');
    } catch (err) {
      logger.warn(
        {
          event: 'telegram.link.failed',
          statusCode: err instanceof AppError ? err.statusCode : undefined,
        },
        'Telegram account linking failed',
      );
      await ctx.reply(mapErrorToMessage(err));
    }
  });

  const handleAnalyzeUrl = async (ctx: Context, rawUrl: string) => {
    const telegramUserId = getTelegramUserId(ctx);
    if (!telegramUserId) {
      await ctx.reply('Unable to identify your Telegram user.');
      return;
    }
    const trimmed = rawUrl.trim();
    if (!trimmed.startsWith('https://')) {
      await ctx.reply('Usage: /analyze https://careers.example.com/job (HTTPS URLs only).');
      return;
    }
    await ctx.reply('Analyzing company and job posting with AI. This takes ~10-20 seconds...');
    try {
      const userId = await telegramService.resolveUserIdByTelegramId(telegramUserId);
      const result = await jobAnalysisService.analyzeJob(userId, trimmed);
      const keyboard = new InlineKeyboard().text('Save to Tasks', `save_job:${result.analysisId}`);
      await ctx.reply(formatJobAnalysisMessage(result), { reply_markup: keyboard });
    } catch (err) {
      logger.warn(
        {
          event: 'telegram.analyze.failed',
          statusCode: err instanceof AppError ? err.statusCode : undefined,
        },
        'Failed to analyze job URL via Telegram',
      );
      await ctx.reply(mapErrorToMessage(err));
    }
  };

  bot.command('analyze', async (ctx) => {
    await handleAnalyzeUrl(ctx, extractCommandArg(ctx));
  });

  bot.callbackQuery(/^save_job:([a-fA-F0-9]{24})$/, async (ctx) => {
    const telegramUserId = getTelegramUserId(ctx);
    const analysisId = ctx.match[1];
    if (!telegramUserId || !analysisId) {
      await ctx.answerCallbackQuery({ text: 'Invalid request.', show_alert: true });
      return;
    }
    try {
      const userId = await telegramService.resolveUserIdByTelegramId(telegramUserId);
      const saved = await jobAnalysisService.saveAnalyzedJob(userId, analysisId, {
        source: 'telegram',
      });
      await ctx.answerCallbackQuery({
        text: saved.alreadySaved ? 'Already saved to Jobs.' : 'Saved to Jobs!',
      });
      const jobUrl = buildSavedJobDetailUrl(publicAppUrl, saved.job.jobId);
      const doneKeyboard = new InlineKeyboard().url('Open in ApplyMate', jobUrl);
      await ctx.editMessageReplyMarkup({ reply_markup: doneKeyboard }).catch(() => {});
      await ctx.reply(
        saved.alreadySaved
          ? `This job is already in your saved jobs.\nView details: ${jobUrl}`
          : `Saved to your jobs (${saved.job.jobId}).\nView AI analysis & details: ${jobUrl}\nOpen the job URL in Chrome and use the ApplyMate extension when ready to apply.`,
      );
    } catch (err) {
      logger.warn(
        {
          event: 'telegram.save_job.failed',
          statusCode: err instanceof AppError ? err.statusCode : undefined,
        },
        'Failed to save analyzed job from Telegram button',
      );
      await ctx.answerCallbackQuery({
        text: 'Could not save job. It may have expired — re-run /analyze.',
        show_alert: true,
      });
    }
  });

  bot.on('message:text', async (ctx, next) => {
    const text = ctx.message.text.trim();
    if (!text.startsWith('/') && /^https:\/\/\S+$/i.test(text)) {
      await handleAnalyzeUrl(ctx, text);
      return;
    }
    await next();
  });

  bot.catch((err) => {
    logger.error(
      {
        event: 'telegram.bot.error',
        errorName: err.error instanceof Error ? err.error.name : 'Unknown',
      },
      'Unhandled Telegram bot error',
    );
  });

  return bot;
}
