import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './index.js';

function createMemorySink() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  return {
    stream,
    getRecords: () =>
      chunks
        .join('')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe('logger redaction', () => {
  it('redacts sensitive fields from logs', () => {
    const sink = createMemorySink();
    const logger = createLogger({
      service: 'test-service',
      level: 'info',
      destination: sink.stream,
    });

    logger.info(
      {
        authorization: 'Bearer synthetic-token',
        cookie: 'session=synthetic-cookie',
        password: 'synthetic-password',
        profileValues: { fullName: 'Synthetic User' },
        resumeUrl: 'https://private.example/synthetic.pdf',
        b2ApplicationKey: 'synthetic-b2-key',
        nested: {
          accessToken: 'synthetic-access',
          refreshToken: 'synthetic-refresh',
          workerServiceToken: 'synthetic-worker-token',
          storageCredentials: 'synthetic-storage-creds',
        },
        safeField: 'visible-value',
      },
      'test log entry',
    );

    const [record] = sink.getRecords();
    expect(record).toBeDefined();
    expect(record?.service).toBe('test-service');
    expect(record?.authorization).toBe('[REDACTED]');
    expect(record?.cookie).toBe('[REDACTED]');
    expect(record?.password).toBe('[REDACTED]');
    expect(record?.profileValues).toBe('[REDACTED]');
    expect(record?.resumeUrl).toBe('[REDACTED]');
    expect(record?.b2ApplicationKey).toBe('[REDACTED]');
    expect((record?.nested as Record<string, unknown>)?.accessToken).toBe('[REDACTED]');
    expect((record?.nested as Record<string, unknown>)?.refreshToken).toBe('[REDACTED]');
    expect((record?.nested as Record<string, unknown>)?.workerServiceToken).toBe('[REDACTED]');
    expect((record?.nested as Record<string, unknown>)?.storageCredentials).toBe('[REDACTED]');
    expect(record?.safeField).toBe('visible-value');
  });
});
