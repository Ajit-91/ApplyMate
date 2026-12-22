import { Bot, type Context } from 'grammy';
import type { Logger } from '@applymate/logger';
import type { TaskSummary, TelegramNotificationPayload } from '@applymate/shared-types';
import { taskIdSchema } from '@applymate/validation';
import { ApplyMateApiError, type ApplyMateApiClient } from './api-client.js';

export interface CreateTelegramBotOptions {
  botToken: string;
  apiClient: ApplyMateApiClient;
  publicAppUrl: string;
  logger: Logger;
}

const LINK_CODE_PATTERN = /^[a-zA-Z0-9_-]{6,64}$/;

export function buildReviewUrl(publicAppUrl: string, taskId: string): string {
  const base = publicAppUrl.replace(/\/+$/, '');
  return `${base}/review/${encodeURIComponent(taskId)}`;
}

export function formatTaskSummary(task: TaskSummary, publicAppUrl: string): string {
  const stepText =
    task.totalSteps !== null
      ? `Step ${task.currentStep} of ${task.totalSteps}`
      : `Step ${task.currentStep}`;

  const lines = [
    `Task: ${task.taskId}`,
    `Status: ${task.status}`,
    `Progress: ${stepText}`,
    `Approval: ${task.approval.status}`,
    `Submission: ${task.submission.status}`,
  ];

  if (task.safeFailureMessage) {
    lines.push(`Note: ${task.safeFailureMessage}`);
  }

  if (task.status === 'READY_FOR_REVIEW' || task.status === 'PAUSED_FOR_USER') {
    lines.push(`Review link: ${buildReviewUrl(publicAppUrl, task.taskId)}`);
  }

  return lines.join('\n');
}

export function formatNotificationMessage(payload: TelegramNotificationPayload): string {
  const lines = [`Task ${payload.taskId}: ${payload.status}`, payload.summary];
  if (payload.reviewUrl) {
    lines.push(`Review link: ${payload.reviewUrl}`);
  }
  return lines.join('\n');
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

function mapApiErrorToMessage(err: unknown): string {
  if (err instanceof ApplyMateApiError) {
    if (err.statusCode === 401) {
      return 'Your Telegram account is not linked or the code is invalid/expired. Generate a new link code in ApplyMate.';
    }
    if (err.statusCode === 404) {
      return 'Task not found for your account.';
    }
    if (err.statusCode === 409) {
      return err.message || 'That action is not allowed for the task current status.';
    }
    if (err.statusCode === 400) {
      return 'Invalid request. Please check the command arguments and try again.';
    }
  }
  return 'Unable to complete that request right now. Please try again later.';
}

export function createTelegramBot(options: CreateTelegramBotOptions): Bot {
  const { botToken, apiClient, publicAppUrl, logger } = options;
  const bot = new Bot(botToken);

  bot.command('start', async (ctx) => {
    await ctx.reply(
      [
        'Welcome to ApplyMate Bot.',
        '',
        'Commands:',
        '/link <code> - Link your Telegram account using a one-time code from ApplyMate',
        '/status <taskId> - Check task status',
        '/pause <taskId> - Pause an active task',
        '/resume <taskId> - Resume a paused task',
        '/cancel <taskId> - Cancel a task',
        '/review <taskId> - Get your task review link',
        '',
        'Final submission approval always happens inside ApplyMate web review.',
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
      await apiClient.completeLink(code, telegramUserId);
      logger.info({ event: 'telegram.link.completed' }, 'Telegram account linked');
      await ctx.reply('Your Telegram account is now linked to ApplyMate.');
    } catch (err) {
      logger.warn(
        {
          event: 'telegram.link.failed',
          statusCode: err instanceof ApplyMateApiError ? err.statusCode : undefined,
        },
        'Telegram account linking failed',
      );
      await ctx.reply(mapApiErrorToMessage(err));
    }
  });

  bot.command('status', async (ctx) => {
    const telegramUserId = getTelegramUserId(ctx);
    const parsedTaskId = taskIdSchema.safeParse(extractCommandArg(ctx));
    if (!telegramUserId || !parsedTaskId.success) {
      await ctx.reply('Usage: /status <taskId>');
      return;
    }

    try {
      const task = await apiClient.getTask(parsedTaskId.data, telegramUserId);
      await ctx.reply(formatTaskSummary(task, publicAppUrl));
    } catch (err) {
      logger.warn(
        { event: 'telegram.status.failed', taskId: parsedTaskId.data },
        'Failed to fetch task status',
      );
      await ctx.reply(mapApiErrorToMessage(err));
    }
  });

  bot.command('pause', async (ctx) => {
    const telegramUserId = getTelegramUserId(ctx);
    const parsedTaskId = taskIdSchema.safeParse(extractCommandArg(ctx));
    if (!telegramUserId || !parsedTaskId.success) {
      await ctx.reply('Usage: /pause <taskId>');
      return;
    }

    try {
      const task = await apiClient.pauseTask(parsedTaskId.data, telegramUserId);
      await ctx.reply(`Task paused.\n\n${formatTaskSummary(task, publicAppUrl)}`);
    } catch (err) {
      logger.warn(
        { event: 'telegram.pause.failed', taskId: parsedTaskId.data },
        'Failed to pause task',
      );
      await ctx.reply(mapApiErrorToMessage(err));
    }
  });

  bot.command('resume', async (ctx) => {
    const telegramUserId = getTelegramUserId(ctx);
    const parsedTaskId = taskIdSchema.safeParse(extractCommandArg(ctx));
    if (!telegramUserId || !parsedTaskId.success) {
      await ctx.reply('Usage: /resume <taskId>');
      return;
    }

    try {
      const task = await apiClient.resumeTask(parsedTaskId.data, telegramUserId);
      await ctx.reply(`Task resumed.\n\n${formatTaskSummary(task, publicAppUrl)}`);
    } catch (err) {
      logger.warn(
        { event: 'telegram.resume.failed', taskId: parsedTaskId.data },
        'Failed to resume task',
      );
      await ctx.reply(mapApiErrorToMessage(err));
    }
  });

  bot.command('cancel', async (ctx) => {
    const telegramUserId = getTelegramUserId(ctx);
    const parsedTaskId = taskIdSchema.safeParse(extractCommandArg(ctx));
    if (!telegramUserId || !parsedTaskId.success) {
      await ctx.reply('Usage: /cancel <taskId>');
      return;
    }

    try {
      const task = await apiClient.cancelTask(parsedTaskId.data, telegramUserId);
      await ctx.reply(`Task cancelled.\n\n${formatTaskSummary(task, publicAppUrl)}`);
    } catch (err) {
      logger.warn(
        { event: 'telegram.cancel.failed', taskId: parsedTaskId.data },
        'Failed to cancel task',
      );
      await ctx.reply(mapApiErrorToMessage(err));
    }
  });

  bot.command('review', async (ctx) => {
    const telegramUserId = getTelegramUserId(ctx);
    const parsedTaskId = taskIdSchema.safeParse(extractCommandArg(ctx));
    if (!telegramUserId || !parsedTaskId.success) {
      await ctx.reply('Usage: /review <taskId>');
      return;
    }

    try {
      const task = await apiClient.getTask(parsedTaskId.data, telegramUserId);
      const reviewUrl = buildReviewUrl(publicAppUrl, task.taskId);
      await ctx.reply(
        `Task ${task.taskId} (${task.status})\nReview and approve submission in ApplyMate:\n${reviewUrl}`,
      );
    } catch (err) {
      logger.warn(
        { event: 'telegram.review.failed', taskId: parsedTaskId.data },
        'Failed to build task review link',
      );
      await ctx.reply(mapApiErrorToMessage(err));
    }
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
