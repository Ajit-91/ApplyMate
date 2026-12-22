import type { TaskCheckpoint } from '@applymate/shared-types';
import type { CheckpointStore } from '../ports.js';
import { assertValidTaskTransition } from '../state-machine.js';

export type InactivityDecision = 'ACTIVE' | 'WARN_INACTIVITY' | 'DISPOSE_BROWSER' | 'EXPIRED';

export interface CheckpointManagerOptions {
  store: CheckpointStore;
  inactivityWarningMs?: number;
  browserGracePeriodMs?: number;
  checkpointExpiryMs?: number;
  now?: () => Date;
}

const DEFAULT_INACTIVITY_WARNING_MS = 15 * 60 * 1000;
const DEFAULT_BROWSER_GRACE_PERIOD_MS = 20 * 60 * 1000;
const DEFAULT_CHECKPOINT_EXPIRY_MS = 24 * 60 * 60 * 1000;

export class CheckpointManager {
  private readonly store: CheckpointStore;
  private readonly inactivityWarningMs: number;
  private readonly browserGracePeriodMs: number;
  private readonly checkpointExpiryMs: number;
  private readonly now: () => Date;

  constructor(options: CheckpointManagerOptions) {
    this.store = options.store;
    this.inactivityWarningMs = options.inactivityWarningMs ?? DEFAULT_INACTIVITY_WARNING_MS;
    this.browserGracePeriodMs = options.browserGracePeriodMs ?? DEFAULT_BROWSER_GRACE_PERIOD_MS;
    this.checkpointExpiryMs = options.checkpointExpiryMs ?? DEFAULT_CHECKPOINT_EXPIRY_MS;
    this.now = options.now ?? (() => new Date());
  }

  async saveCheckpoint(checkpoint: TaskCheckpoint): Promise<TaskCheckpoint> {
    const existing = await this.store.loadLatest(checkpoint.taskId);
    const nextVersion = existing ? Math.max(existing.version, checkpoint.version) + 1 : 1;
    const now = this.now();

    return this.store.save({
      ...checkpoint,
      version: nextVersion,
      lastCheckpointAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + this.checkpointExpiryMs).toISOString(),
    });
  }

  async loadValidCheckpoint(
    taskId: string,
  ): Promise<
    | { found: false }
    | { found: true; expired: true; checkpoint: TaskCheckpoint }
    | { found: true; expired: false; checkpoint: TaskCheckpoint }
  > {
    const latest = await this.store.loadLatest(taskId);
    if (!latest) {
      return { found: false };
    }
    const nowMs = this.now().getTime();
    if (new Date(latest.expiresAt).getTime() <= nowMs) {
      return { found: true, expired: true, checkpoint: latest };
    }
    return { found: true, expired: false, checkpoint: latest };
  }

  evaluateInactivity(checkpoint: TaskCheckpoint): InactivityDecision {
    const nowMs = this.now().getTime();
    if (new Date(checkpoint.expiresAt).getTime() <= nowMs || checkpoint.status === 'EXPIRED') {
      return 'EXPIRED';
    }
    const idleMs = nowMs - new Date(checkpoint.lastCheckpointAt).getTime();
    if (
      (checkpoint.status === 'READY_FOR_REVIEW' || checkpoint.status === 'PAUSED_FOR_USER') &&
      idleMs >= this.browserGracePeriodMs
    ) {
      return 'DISPOSE_BROWSER';
    }
    if (idleMs >= this.inactivityWarningMs) {
      return 'WARN_INACTIVITY';
    }
    return 'ACTIVE';
  }

  async expireIfNeeded(checkpoint: TaskCheckpoint): Promise<TaskCheckpoint> {
    if (this.evaluateInactivity(checkpoint) !== 'EXPIRED') {
      return checkpoint;
    }
    if (checkpoint.status === 'EXPIRED') {
      return checkpoint;
    }
    assertValidTaskTransition(checkpoint.status, 'EXPIRED');
    const now = this.now();
    return this.store.save({
      ...checkpoint,
      version: checkpoint.version + 1,
      status: 'EXPIRED',
      browserSessionId: null,
      lastCheckpointAt: now.toISOString(),
      safeFailureMessage: 'Checkpoint expired after inactivity window.',
    });
  }
}
