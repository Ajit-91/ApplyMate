import { Queue } from 'bullmq';
import type { TaskQueueJobPayload } from '@applymate/shared-types';

export const AUTOMATION_QUEUE_NAME = 'applymate-automation-tasks';

export interface TaskQueueProducer {
  enqueueTask(payload: TaskQueueJobPayload): Promise<{ jobId: string }>;
  close(): Promise<void>;
}

/**
 * Validates that queue payloads contain ONLY opaque identifiers and metadata.
 * Raw profile values, resume bytes, cookies, and credentials must never enter Redis.
 */
export function assertSafeQueuePayload(payload: TaskQueueJobPayload): TaskQueueJobPayload {
  const allowedKeys = new Set(['taskId', 'action', 'requestedAt']);
  for (const key of Object.keys(payload as unknown as Record<string, unknown>)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`Disallowed field in queue payload: ${key}`);
    }
  }
  return {
    taskId: payload.taskId,
    action: payload.action,
    requestedAt: payload.requestedAt,
  };
}

export function parseRedisConnection(redisUrl: string): {
  host: string;
  port: number;
  username?: string;
  password?: string;
  tls?: Record<string, never>;
  maxRetriesPerRequest: null;
} {
  const parsed = new URL(redisUrl);
  const useTls = parsed.protocol === 'rediss:';
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(useTls ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

export function buildQueueJobId(payload: TaskQueueJobPayload, timestampMs = Date.now()): string {
  const safeTaskId = payload.taskId.replaceAll(':', '-');
  return `${safeTaskId}-${payload.action}-${timestampMs}`;
}

export class BullMqTaskQueueProducer implements TaskQueueProducer {
  private readonly queue: Queue<TaskQueueJobPayload>;

  constructor(redisUrl: string) {
    this.queue = new Queue<TaskQueueJobPayload>(AUTOMATION_QUEUE_NAME, {
      connection: parseRedisConnection(redisUrl),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }

  async enqueueTask(payload: TaskQueueJobPayload): Promise<{ jobId: string }> {
    const safe = assertSafeQueuePayload(payload);
    const jobId = buildQueueJobId(safe);
    const job = await this.queue.add(safe.action, safe, { jobId });
    return { jobId: job.id ?? safe.taskId };
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}
