import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '@applymate/logger';
import { healthResponseSchema, parseWorkerEnv } from '@applymate/validation';
import { bootWorker, describeWorkerStartup, getWorkerHealth } from './worker.js';

describe('browser-worker scaffold', () => {
  it('returns a valid worker health descriptor', () => {
    const health = healthResponseSchema.parse(getWorkerHealth('0.1.0-test'));
    expect(health.status).toBe('ok');
    expect(health.service).toBe('browser-worker');
    expect(health.version).toBe('0.1.0-test');
  });

  it('omits raw service token from startup metadata', () => {
    const env = parseWorkerEnv({
      NODE_ENV: 'test',
      WORKER_SERVICE_TOKEN: 'synthetic-token-value',
    });

    const summary = describeWorkerStartup(env);
    expect(summary.serviceTokenConfigured).toBe(true);
    expect(JSON.stringify(summary)).not.toContain('synthetic-token-value');
  });

  it('boots cleanly with a logger', () => {
    const destination = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
    const logger = createLogger({
      service: 'browser-worker',
      level: 'info',
      destination,
    });
    const env = parseWorkerEnv({ NODE_ENV: 'test' });
    const health = bootWorker(env, logger);

    expect(health.status).toBe('ok');
    expect(health.service).toBe('browser-worker');
  });
});
