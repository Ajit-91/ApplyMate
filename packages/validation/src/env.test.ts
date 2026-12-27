import { describe, expect, it } from 'vitest';
import {
  EnvValidationError,
  educationEntrySchema,
  experienceEntrySchema,
  healthResponseSchema,
  parseApiEnv,
  parseTelegramBotEnv,
  projectEntrySchema,
} from './index.js';

describe('env validation', () => {
  it('applies safe defaults for API env when optional vars are blank', () => {
    const env = parseApiEnv({
      NODE_ENV: 'test',
      PORT: '',
      MONGODB_URI: '',
      B2_ENDPOINT: '',
    });

    expect(env.NODE_ENV).toBe('test');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.PORT).toBe(3000);
    expect(env.PUBLIC_APP_URL).toBe('http://localhost:5173');
    expect(env.API_BASE_URL).toBe('http://localhost:3000');
    expect(env.MONGODB_URI).toBeUndefined();
    expect(env.B2_ENDPOINT).toBeUndefined();
  });

  it('parses valid numeric port and B2 endpoint', () => {
    const env = parseApiEnv({
      PORT: '8080',
      B2_ENDPOINT: 'https://s3.us-west-000.backblazeb2.com',
    });

    expect(env.PORT).toBe(8080);
    expect(env.B2_ENDPOINT).toBe('https://s3.us-west-000.backblazeb2.com');
  });

  it('rejects invalid API env values without echoing raw secret values', () => {
    const sentinel = 'super-secret-invalid-url-value';
    let caught: unknown;

    try {
      parseApiEnv({
        NODE_ENV: 'invalid-env',
        PORT: 'not-a-port',
        B2_ENDPOINT: sentinel,
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    const err = caught as EnvValidationError;
    expect(err.invalidKeys).toEqual(['B2_ENDPOINT', 'NODE_ENV', 'PORT']);
    expect(err.message).not.toContain(sentinel);
  });

  it('validates telegram bot env independently of API-only variables', () => {
    const env = parseTelegramBotEnv({
      NODE_ENV: 'production',
      API_BASE_URL: 'https://api.applymate.example',
      PUBLIC_APP_URL: 'https://app.applymate.example',
      TELEGRAM_SERVICE_TOKEN: 'synthetic-telegram-token',
    });

    expect(env.NODE_ENV).toBe('production');
    expect(env.API_BASE_URL).toBe('https://api.applymate.example');
    expect(env.TELEGRAM_SERVICE_TOKEN).toBe('synthetic-telegram-token');
  });

  it('rejects invalid telegram bot env URL', () => {
    expect(() =>
      parseTelegramBotEnv({
        API_BASE_URL: 'not-a-url',
      }),
    ).toThrow(EnvValidationError);
  });

  it('validates health response schema', () => {
    const parsed = healthResponseSchema.parse({
      status: 'ok',
      service: 'api',
      version: '0.1.0',
      timestamp: '2026-12-20T00:00:00.000Z',
    });

    expect(parsed.service).toBe('api');
  });

  it('accepts Present or Current as endDate on experience, education, and project entries', () => {
    expect(
      experienceEntrySchema.parse({
        id: 'exp-1',
        company: 'Acme Corp',
        title: 'Engineer',
        startDate: '2024-10',
        endDate: 'Present',
      }).endDate,
    ).toBe('Present');
    expect(
      educationEntrySchema.parse({
        id: 'edu-1',
        institution: 'State Univ',
        degree: 'BSc',
        endDate: 'current',
      }).endDate,
    ).toBe('current');
    expect(
      projectEntrySchema.parse({
        id: 'prj-1',
        name: 'App',
        endDate: '2026-05',
      }).endDate,
    ).toBe('2026-05');
    expect(
      experienceEntrySchema.safeParse({
        id: 'exp-2',
        company: 'Acme Corp',
        title: 'Engineer',
        endDate: 'someday',
      }).success,
    ).toBe(false);
    expect(
      experienceEntrySchema.safeParse({
        id: 'exp-3',
        company: 'Acme Corp',
        title: 'Engineer',
        startDate: 'Present',
      }).success,
    ).toBe(false);
  });
});
