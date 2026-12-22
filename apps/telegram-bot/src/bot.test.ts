import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import type { Update } from 'grammy/types';
import { createLogger } from '@applymate/logger';
import type { TaskSummary } from '@applymate/shared-types';
import { ApplyMateApiError, type ApplyMateApiClient } from './api-client.js';
import {
  buildReviewUrl,
  createTelegramBot,
  formatNotificationMessage,
  formatTaskSummary,
} from './bot.js';

function makeTask(overrides: Partial<TaskSummary> = {}): TaskSummary {
  const now = '2026-12-22T12:00:00.000Z';
  return {
    taskId: 'task_12345',
    applicationUrl: 'https://forms.example.com/apply',
    status: 'READY_FOR_REVIEW',
    selectedResumeId: null,
    currentStep: 2,
    totalSteps: 2,
    reviewVersion: 3,
    approval: {
      status: 'PENDING',
      approvedBy: null,
      approvedAt: null,
      approvalVersion: 0,
    },
    submission: {
      status: 'NOT_STARTED',
      attemptedAt: null,
      verifiedAt: null,
      attemptCount: 0,
    },
    lastActivityAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeCommandUpdate(text: string, telegramUserId = 987654321): Update {
  const cmd = text.split(/\s+/)[0] ?? text;
  return {
    update_id: Math.floor(Math.random() * 1000000),
    message: {
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: telegramUserId, type: 'private', first_name: 'Test' },
      from: { id: telegramUserId, is_bot: false, first_name: 'Test' },
      text,
      entities: [{ offset: 0, length: cmd.length, type: 'bot_command' }],
    },
  };
}

function setupBot(apiOverrides: Partial<ApplyMateApiClient> = {}) {
  const apiClient: ApplyMateApiClient = {
    completeLink: vi.fn().mockResolvedValue({ linked: true }),
    getTask: vi.fn().mockResolvedValue(makeTask()),
    pauseTask: vi.fn().mockResolvedValue(makeTask({ status: 'PAUSED_FOR_USER' })),
    resumeTask: vi.fn().mockResolvedValue(makeTask({ status: 'RECOVERING' })),
    cancelTask: vi.fn().mockResolvedValue(makeTask({ status: 'CANCELLED' })),
    ...apiOverrides,
  };

  const logger = createLogger({
    service: 'telegram-bot-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });

  const sentMessages: string[] = [];
  const bot = createTelegramBot({
    botToken: '123456:synthetic-test-token',
    apiClient,
    publicAppUrl: 'https://app.applymate.test/',
    logger,
  });

  bot.botInfo = {
    id: 123456,
    is_bot: true,
    first_name: 'ApplyMateTestBot',
    username: 'applymate_test_bot',
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  };

  bot.api.config.use(async (_prev, method, payload) => {
    if (method === 'sendMessage' && payload && 'text' in payload) {
      sentMessages.push(String(payload.text));
      return {
        ok: true,
        result: {
          message_id: sentMessages.length,
          date: Math.floor(Date.now() / 1000),
          chat: { id: 987654321, type: 'private', first_name: 'Test' },
          text: String(payload.text),
        },
      } as never;
    }
    return { ok: true, result: true } as never;
  });

  return { bot, apiClient, sentMessages };
}

describe('Telegram bot adapter', () => {
  it('formats review URLs, task summaries, and notifications without leaking PII', () => {
    expect(buildReviewUrl('https://app.applymate.test/', 'task_123')).toBe(
      'https://app.applymate.test/review/task_123',
    );
    const summary = formatTaskSummary(makeTask(), 'https://app.applymate.test');
    expect(summary).toContain('Task: task_12345');
    expect(summary).toContain('Status: READY_FOR_REVIEW');
    expect(summary).toContain('Progress: Step 2 of 2');
    expect(summary).toContain('https://app.applymate.test/review/task_12345');

    const notification = formatNotificationMessage({
      taskId: 'task_12345',
      status: 'PAUSED_FOR_USER',
      summary: 'Manual input needed.',
      reviewUrl: 'https://app.applymate.test/review/task_12345',
    });
    expect(notification).toContain('Task task_12345: PAUSED_FOR_USER');
    expect(notification).toContain('Manual input needed.');
    expect(notification).toContain('https://app.applymate.test/review/task_12345');
  });

  it('handles /start command with help instructions', async () => {
    const { bot, sentMessages } = setupBot();
    await bot.handleUpdate(makeCommandUpdate('/start'));
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toContain('/link <code>');
    expect(sentMessages[0]).toContain('web review');
  });

  it('handles /link valid code, missing code, and expired/invalid error without echoing code', async () => {
    const { bot, apiClient, sentMessages } = setupBot();
    await bot.handleUpdate(makeCommandUpdate('/link'));
    expect(sentMessages[0]).toContain('Usage: /link <code>');

    await bot.handleUpdate(makeCommandUpdate('/link AbCdEf123456'));
    expect(apiClient.completeLink).toHaveBeenCalledWith('AbCdEf123456', '987654321');
    expect(sentMessages[1]).toContain('now linked');
    expect(sentMessages[1]).not.toContain('AbCdEf123456');

    const failing = setupBot({
      completeLink: vi
        .fn()
        .mockRejectedValue(new ApplyMateApiError(401, 'UNAUTHORIZED', 'Expired code')),
    });
    await failing.bot.handleUpdate(makeCommandUpdate('/link SecretCode99'));
    expect(failing.sentMessages[0]).toContain('invalid/expired');
    expect(failing.sentMessages[0]).not.toContain('SecretCode99');
  });

  it('handles /status, /pause, /resume, /cancel, and /review commands', async () => {
    const { bot, apiClient, sentMessages } = setupBot();

    await bot.handleUpdate(makeCommandUpdate('/status task_12345'));
    expect(apiClient.getTask).toHaveBeenCalledWith('task_12345', '987654321');
    expect(sentMessages[0]).toContain('READY_FOR_REVIEW');

    await bot.handleUpdate(makeCommandUpdate('/pause task_12345'));
    expect(apiClient.pauseTask).toHaveBeenCalledWith('task_12345', '987654321');
    expect(sentMessages[1]).toContain('Task paused.');

    await bot.handleUpdate(makeCommandUpdate('/resume task_12345'));
    expect(apiClient.resumeTask).toHaveBeenCalledWith('task_12345', '987654321');
    expect(sentMessages[2]).toContain('Task resumed.');

    await bot.handleUpdate(makeCommandUpdate('/cancel task_12345'));
    expect(apiClient.cancelTask).toHaveBeenCalledWith('task_12345', '987654321');
    expect(sentMessages[3]).toContain('Task cancelled.');

    await bot.handleUpdate(makeCommandUpdate('/review task_12345'));
    expect(sentMessages[4]).toContain('https://app.applymate.test/review/task_12345');
  });

  it('maps 401 unlinked and 404 ownership errors cleanly', async () => {
    const unlinked = setupBot({
      getTask: vi.fn().mockRejectedValue(new ApplyMateApiError(401, 'UNAUTHORIZED', 'Not linked')),
    });
    await unlinked.bot.handleUpdate(makeCommandUpdate('/status task_999'));
    expect(unlinked.sentMessages[0]).toContain('not linked');

    const foreign = setupBot({
      pauseTask: vi.fn().mockRejectedValue(new ApplyMateApiError(404, 'NOT_FOUND', 'Missing')),
    });
    await foreign.bot.handleUpdate(makeCommandUpdate('/pause task_other'));
    expect(foreign.sentMessages[0]).toContain('not found for your account');
  });
});
