import { describe, expect, it } from 'vitest';
import type { TaskQueueJobPayload } from '@applymate/shared-types';
import { assertSafeQueuePayload, buildQueueJobId, parseRedisConnection } from './index.js';

describe('@applymate/queue', () => {
  it('accepts ID-only job payloads', () => {
    const payload: TaskQueueJobPayload = {
      taskId: 'task_abc123',
      action: 'START',
      requestedAt: '2026-12-22T00:00:00.000Z',
    };
    expect(assertSafeQueuePayload(payload)).toEqual(payload);
  });

  it('rejects disallowed sensitive fields in queue payloads', () => {
    for (const badKey of ['profileValues', 'password', 'resumeBytes', 'cookies', 'secret']) {
      const badPayload = {
        taskId: 'task_abc123',
        action: 'START',
        requestedAt: '2026-12-22T00:00:00.000Z',
        [badKey]: 'should-not-enter-redis',
      } as unknown as TaskQueueJobPayload;
      expect(() => assertSafeQueuePayload(badPayload)).toThrow(
        `Disallowed field in queue payload: ${badKey}`,
      );
    }
  });

  it('parses rediss TLS URLs with encoded credentials and default port', () => {
    const conn = parseRedisConnection('rediss://default:p%40ss%3Aw0rd@upstash.example.com');
    expect(conn).toEqual({
      host: 'upstash.example.com',
      port: 6379,
      username: 'default',
      password: 'p@ss:w0rd',
      tls: {},
      maxRetriesPerRequest: null,
    });
  });

  it('parses non-TLS redis URLs with explicit port', () => {
    const conn = parseRedisConnection('redis://127.0.0.1:6380');
    expect(conn).toEqual({
      host: '127.0.0.1',
      port: 6380,
      maxRetriesPerRequest: null,
    });
  });

  it('builds BullMQ-safe job IDs without colons', () => {
    const id = buildQueueJobId(
      {
        taskId: 'task:123',
        action: 'RESUME',
        requestedAt: '2026-12-22T00:00:00.000Z',
      },
      1700000000000,
    );
    expect(id).toBe('task-123-RESUME-1700000000000');
    expect(id.includes(':')).toBe(false);
  });
});
