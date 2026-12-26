import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import type { Update } from 'grammy/types';
import { createLogger } from '@applymate/logger';
import { ApplyMateApiError, type ApplyMateApiClient } from './api-client.js';
import { buildSavedJobDetailUrl, createTelegramBot, formatJobAnalysisMessage } from './bot.js';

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
    analyzeJob: vi.fn().mockResolvedValue({
      analysisId: '507f1f77bcf86cd799439011',
      applicationUrl: 'https://careers.acme.example/jobs/1',
      expiresAt: '2026-12-27T12:00:00.000Z',
      analysis: {
        companyName: 'Acme Corp',
        roleTitle: 'Backend Engineer',
        companySize: '400 employees',
        fundingAndOutlook: 'Series B, profitable trajectory.',
        reviewsAndRatings: 'Glassdoor 4.1/5.',
        onlinePresenceAndTrust: 'Active site & LinkedIn.',
        companyOverviewAndGoals: 'Cloud observability platform.',
        recommendation: 'Strong Apply.',
        score: 8.4,
        sources: [{ title: 'Glassdoor', url: 'https://glassdoor.example/acme' }],
        groundedWithSearch: true,
        provider: 'groq',
        model: 'llama-3.3-70b-versatile',
        analyzedAt: '2026-12-26T12:00:00.000Z',
      },
    }),
    saveAnalyzedJob: vi.fn().mockResolvedValue({
      job: {
        jobId: '507f1f77bcf86cd799439022',
        applicationUrl: 'https://careers.acme.example/jobs/1',
        source: 'telegram',
        status: 'SAVED',
        selectedResumeId: null,
        notes: null,
        appliedAt: null,
        createdAt: '2026-12-26T12:00:00.000Z',
        updatedAt: '2026-12-26T12:00:00.000Z',
      },
      alreadySaved: false,
    }),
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
  it('builds saved job URLs and formats 6-point AI analysis', () => {
    expect(buildSavedJobDetailUrl('https://app.applymate.test/', 'job_123')).toBe(
      'https://app.applymate.test/jobs/job_123',
    );
    const text = formatJobAnalysisMessage({
      analysisId: '507f1f77bcf86cd799439011',
      applicationUrl: 'https://careers.acme.example/jobs/1',
      expiresAt: '2026-12-27T12:00:00.000Z',
      analysis: {
        companyName: 'Acme Corp',
        roleTitle: 'Backend Engineer',
        companySize: '400 employees',
        fundingAndOutlook: 'Series B',
        reviewsAndRatings: '4.1/5',
        onlinePresenceAndTrust: 'Legit',
        companyOverviewAndGoals: 'Cloud tools',
        recommendation: 'Apply',
        score: 8.4,
        sources: [{ title: 'Glassdoor', url: 'https://glassdoor.example/acme' }],
        groundedWithSearch: true,
        provider: 'groq',
        model: 'llama-3.3-70b-versatile',
        analyzedAt: '2026-12-26T12:00:00.000Z',
      },
    });
    expect(text).toContain('8.4/10');
    expect(text).toContain('1. Size:');
    expect(text).toContain('6. Recommendation:');
  });

  it('handles /start command with active commands only', async () => {
    const { bot, sentMessages } = setupBot();
    await bot.handleUpdate(makeCommandUpdate('/start'));
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toContain('/link <code>');
    expect(sentMessages[0]).toContain('/analyze');
    expect(sentMessages[0]).not.toContain('/pause');
    expect(sentMessages[0]).not.toContain('/resume');
  });

  it('handles /link valid code, missing code, and expired error without echoing code', async () => {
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

  it('handles /analyze and inline Save to Tasks callback', async () => {
    const { bot, apiClient, sentMessages } = setupBot();
    await bot.handleUpdate(makeCommandUpdate('/analyze https://careers.acme.example/jobs/1'));
    expect(apiClient.analyzeJob).toHaveBeenCalledWith(
      'https://careers.acme.example/jobs/1',
      '987654321',
    );
    expect(sentMessages.some((m) => m.includes('Acme Corp') && m.includes('8.4/10'))).toBe(true);

    await bot.handleUpdate({
      update_id: 777777,
      callback_query: {
        id: 'cb_1',
        from: { id: 987654321, is_bot: false, first_name: 'Test' },
        chat_instance: 'ci_1',
        data: 'save_job:507f1f77bcf86cd799439011',
        message: {
          message_id: 2,
          date: Math.floor(Date.now() / 1000),
          chat: { id: 987654321, type: 'private', first_name: 'Test' },
          text: 'analysis',
        },
      },
    });
    expect(apiClient.saveAnalyzedJob).toHaveBeenCalledWith('507f1f77bcf86cd799439011', '987654321');
    expect(sentMessages.some((m) => m.includes('/jobs/507f1f77bcf86cd799439022'))).toBe(true);
  });

  it('maps 401 unlinked and 429 quota errors cleanly', async () => {
    const unlinked = setupBot({
      analyzeJob: vi
        .fn()
        .mockRejectedValue(new ApplyMateApiError(401, 'UNAUTHORIZED', 'Not linked')),
    });
    await unlinked.bot.handleUpdate(makeCommandUpdate('/analyze https://careers.acme.example/1'));
    expect(unlinked.sentMessages.some((m) => m.includes('not linked'))).toBe(true);

    const limited = setupBot({
      analyzeJob: vi
        .fn()
        .mockRejectedValue(new ApplyMateApiError(429, 'RATE_LIMITED', 'Quota exceeded.')),
    });
    await limited.bot.handleUpdate(makeCommandUpdate('/analyze https://careers.acme.example/1'));
    expect(limited.sentMessages.some((m) => m.includes('Quota exceeded.'))).toBe(true);
  });
});
