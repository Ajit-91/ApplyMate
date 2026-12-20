import { describe, expect, it } from 'vitest';
import { API_ERROR_CODES, SERVICE_NAMES } from '@applymate/shared-types';
import { parseApiEnv, parseWorkerEnv } from '@applymate/validation';
import { DEFAULT_REDACT_PATHS, createLogger } from '@applymate/logger';

describe('monorepo workspace resolution smoke test', () => {
  it('resolves shared workspace packages cleanly', () => {
    expect(SERVICE_NAMES).toEqual(['api', 'web', 'browser-worker']);
    expect(API_ERROR_CODES).toContain('VALIDATION_ERROR');
    expect(DEFAULT_REDACT_PATHS).toContain('authorization');
    expect(typeof createLogger).toBe('function');
    expect(parseApiEnv({ NODE_ENV: 'test' }).PORT).toBe(3000);
    expect(parseWorkerEnv({ NODE_ENV: 'test' }).REMOTE_VIEW_ENABLED).toBe(false);
  });
});
