import { describe, expect, it } from 'vitest';
import {
  EnvValidationError,
  educationEntrySchema,
  experienceEntrySchema,
  healthResponseSchema,
  parseApiEnv,
  parseWorkerEnv,
  projectEntrySchema,
} from './index.js';

describe('env validation', () => {
  it('applies safe defaults for API env when optional vars are blank', () => {
    const env = parseApiEnv({
      NODE_ENV: 'test',
      PORT: '',
      MONGODB_URI: '',
      REDIS_URL: '   ',
      B2_ENDPOINT: '',
      REMOTE_VIEW_ENABLED: '',
    });

    expect(env.NODE_ENV).toBe('test');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.PORT).toBe(3000);
    expect(env.PUBLIC_APP_URL).toBe('http://localhost:5173');
    expect(env.API_BASE_URL).toBe('http://localhost:3000');
    expect(env.MONGODB_URI).toBeUndefined();
    expect(env.REDIS_URL).toBeUndefined();
    expect(env.B2_ENDPOINT).toBeUndefined();
    expect(env.REMOTE_VIEW_ENABLED).toBe(false);
  });

  it('parses valid numeric port and boolean REMOTE_VIEW_ENABLED', () => {
    const env = parseApiEnv({
      PORT: '8080',
      REMOTE_VIEW_ENABLED: 'true',
      B2_ENDPOINT: 'https://s3.us-west-000.backblazeb2.com',
    });

    expect(env.PORT).toBe(8080);
    expect(env.REMOTE_VIEW_ENABLED).toBe(true);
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
        REMOTE_VIEW_ENABLED: 'maybe',
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    const err = caught as EnvValidationError;
    expect(err.invalidKeys).toEqual(['B2_ENDPOINT', 'NODE_ENV', 'PORT', 'REMOTE_VIEW_ENABLED']);
    expect(err.message).not.toContain(sentinel);
  });

  it('validates worker env independently of API-only variables', () => {
    const env = parseWorkerEnv({
      NODE_ENV: 'production',
      API_BASE_URL: 'https://api.applymate.example',
      WORKER_SERVICE_TOKEN: 'synthetic-worker-token',
      REMOTE_VIEW_ENABLED: 'false',
    });

    expect(env.NODE_ENV).toBe('production');
    expect(env.API_BASE_URL).toBe('https://api.applymate.example');
    expect(env.WORKER_SERVICE_TOKEN).toBe('synthetic-worker-token');
    expect(env.REMOTE_VIEW_ENABLED).toBe(false);
  });

  it('rejects invalid worker env URL', () => {
    expect(() =>
      parseWorkerEnv({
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
