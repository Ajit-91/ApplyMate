import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '@applymate/logger';
import type { DetectedButton, TaskCheckpoint } from '@applymate/shared-types';
import {
  ApprovalRequiredError,
  CheckpointManager,
  DuplicateSubmissionError,
  RetryBudget,
  StaleApprovalError,
  SubmissionCoordinator,
  classifyRecoveryError,
  type AuditStore,
  type SubmissionStateStore,
  type SubmissionTaskState,
} from './index.js';

function silentLogger() {
  return createLogger({
    service: 'recovery-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

const SUBMIT_BUTTON: DetectedButton = {
  buttonId: 'btn_0000000000000001',
  label: 'Submit Application',
  kind: 'submit',
  disabled: false,
  visible: true,
};

function createMemorySubmissionStore(initial: SubmissionTaskState) {
  let state: SubmissionTaskState = structuredClone(initial);
  const audits: Array<{ eventType: string; actor: string; metadata: Record<string, unknown> }> = [];

  const stateStore: SubmissionStateStore = {
    async findByIdForUser(taskId, userId) {
      return state.taskId === taskId && state.userId === userId ? structuredClone(state) : null;
    },
    async approveAtomic(params) {
      if (
        state.taskId !== params.taskId ||
        state.userId !== params.userId ||
        state.status !== 'READY_FOR_REVIEW' ||
        state.reviewVersion !== params.expectedReviewVersion ||
        state.submission.status !== 'NOT_STARTED'
      ) {
        return null;
      }
      state = {
        ...state,
        approval: {
          status: 'APPROVED',
          approvedBy: params.userId,
          approvedAt: params.approvedAt.toISOString(),
          approvalVersion: params.expectedReviewVersion,
        },
      };
      return structuredClone(state);
    },
    async claimSubmittingAtomic(params) {
      if (
        state.taskId !== params.taskId ||
        state.userId !== params.userId ||
        state.status !== 'READY_FOR_REVIEW' ||
        state.approval.status !== 'APPROVED' ||
        state.submission.status !== 'NOT_STARTED' ||
        state.submission.attemptCount !== 0
      ) {
        return null;
      }
      state = {
        ...state,
        status: 'SUBMITTING',
        submission: {
          ...state.submission,
          status: 'SUBMITTING',
          attemptedAt: params.attemptedAt.toISOString(),
          attemptCount: state.submission.attemptCount + 1,
        },
      };
      return structuredClone(state);
    },
    async updateSubmissionOutcome(params) {
      state = {
        ...state,
        status: params.status,
        submission: {
          ...state.submission,
          status: params.submissionStatus,
          verifiedAt: params.verifiedAt ? params.verifiedAt.toISOString() : null,
          ...(params.confirmationReference
            ? { confirmationReference: params.confirmationReference }
            : {}),
        },
      };
      return structuredClone(state);
    },
  };

  const auditStore: AuditStore = {
    async record(entry) {
      audits.push({
        eventType: entry.eventType,
        actor: entry.actor,
        metadata: entry.metadata,
      });
    },
  };

  return {
    stateStore,
    auditStore,
    getState: () => state,
    setState: (next: SubmissionTaskState) => {
      state = structuredClone(next);
    },
    getAudits: () => audits,
  };
}

function makeTask(reviewVersion = 1): SubmissionTaskState {
  return {
    taskId: 'task-1',
    userId: 'user-a',
    status: 'READY_FOR_REVIEW',
    reviewVersion,
    approval: { status: 'PENDING', approvedBy: null, approvedAt: null, approvalVersion: 0 },
    submission: { status: 'NOT_STARTED', attemptedAt: null, verifiedAt: null, attemptCount: 0 },
  };
}

describe('Phase 7 error classification & bounded retries', () => {
  it('classifies errors and enforces retry budgets without infinite loops', () => {
    expect(classifyRecoveryError(new Error('reCAPTCHA challenge detected'))).toMatchObject({
      category: 'CAPTCHA_OR_ANTIBOT',
      action: 'PAUSE_FOR_USER',
      maxRetries: 0,
    });
    expect(classifyRecoveryError(new Error('Session expired, 401'))).toMatchObject({
      category: 'SESSION_EXPIRED',
      action: 'PAUSE_FOR_USER',
      maxRetries: 0,
    });
    expect(classifyRecoveryError(new Error('Crash during submit'))).toMatchObject({
      category: 'SUBMISSION_AMBIGUOUS',
      action: 'MARK_UNKNOWN',
      maxRetries: 0,
    });

    const budget = new RetryBudget();
    expect(budget.consume('CAPTCHA_OR_ANTIBOT')).toBe(false);
    expect(budget.consume('NAVIGATION_ERROR')).toBe(true);
    expect(budget.consume('NAVIGATION_ERROR')).toBe(false);
    expect(budget.consume('ELEMENT_NOT_FOUND')).toBe(true);
    expect(budget.consume('ELEMENT_NOT_FOUND')).toBe(true);
    expect(budget.consume('ELEMENT_NOT_FOUND')).toBe(true);
    expect(budget.consume('ELEMENT_NOT_FOUND')).toBe(false);
  });
});

describe('Phase 7 CheckpointManager inactivity & expiry', () => {
  it('evaluates ACTIVE, WARN_INACTIVITY, DISPOSE_BROWSER, and EXPIRED transitions', async () => {
    let now = new Date('2026-12-22T10:00:00.000Z');
    let saved: TaskCheckpoint | null = null;
    const manager = new CheckpointManager({
      store: {
        async save(cp) {
          saved = structuredClone(cp);
          return saved;
        },
        async loadLatest() {
          return saved ? structuredClone(saved) : null;
        },
      },
      inactivityWarningMs: 15 * 60 * 1000,
      browserGracePeriodMs: 20 * 60 * 1000,
      checkpointExpiryMs: 24 * 60 * 60 * 1000,
      now: () => now,
    });

    const cp1 = await manager.saveCheckpoint({
      taskId: 't1',
      version: 0,
      status: 'READY_FOR_REVIEW',
      applicationUrl: 'https://forms.example.com',
      currentStep: 0,
      totalSteps: 1,
      steps: [],
      completedFieldIds: [],
      browserSessionId: 'sess-1',
      lastCheckpointAt: now.toISOString(),
      expiresAt: now.toISOString(),
    });
    expect(cp1.version).toBe(1);
    expect(manager.evaluateInactivity(cp1)).toBe('ACTIVE');

    now = new Date(now.getTime() + 16 * 60 * 1000);
    expect(manager.evaluateInactivity(cp1)).toBe('WARN_INACTIVITY');

    now = new Date(now.getTime() + 5 * 60 * 1000);
    expect(manager.evaluateInactivity(cp1)).toBe('DISPOSE_BROWSER');

    now = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    expect(manager.evaluateInactivity(cp1)).toBe('EXPIRED');
    const expired = await manager.expireIfNeeded(cp1);
    expect(expired.status).toBe('EXPIRED');
    expect(expired.browserSessionId).toBeNull();
  });
});

describe('Phase 7 SubmissionCoordinator safety guarantees', () => {
  it('refuses submit without explicit approval', async () => {
    const store = createMemorySubmissionStore(makeTask());
    const coord = new SubmissionCoordinator({
      stateStore: store.stateStore,
      auditStore: store.auditStore,
      logger: silentLogger(),
    });
    let clicks = 0;

    await expect(
      coord.executeApprovedSubmission({
        taskId: 'task-1',
        userId: 'user-a',
        submitButton: SUBMIT_BUTTON,
        driver: {
          async clickFinalSubmit() {
            clicks += 1;
          },
          async verifySubmissionOutcome() {
            return { result: 'CONFIRMED' };
          },
        },
      }),
    ).rejects.toBeInstanceOf(ApprovalRequiredError);
    expect(clicks).toBe(0);
  });

  it('rejects stale approval versions and prevents duplicate concurrent clicks', async () => {
    const store = createMemorySubmissionStore(makeTask(2));
    const coord = new SubmissionCoordinator({
      stateStore: store.stateStore,
      auditStore: store.auditStore,
      logger: silentLogger(),
    });

    await expect(
      coord.approveSubmission({ taskId: 'task-1', userId: 'user-a', reviewVersion: 1 }),
    ).rejects.toBeInstanceOf(StaleApprovalError);

    await coord.approveSubmission({ taskId: 'task-1', userId: 'user-a', reviewVersion: 2 });
    expect(store.getAudits().map((a) => a.eventType)).toContain('task.submission_approved');

    let clicks = 0;
    const driver = {
      async clickFinalSubmit() {
        clicks += 1;
      },
      async verifySubmissionOutcome() {
        return { result: 'CONFIRMED' as const, confirmationReference: 'REF-123' };
      },
    };

    const results = await Promise.allSettled([
      coord.executeApprovedSubmission({
        taskId: 'task-1',
        userId: 'user-a',
        submitButton: SUBMIT_BUTTON,
        driver,
      }),
      coord.executeApprovedSubmission({
        taskId: 'task-1',
        userId: 'user-a',
        submitButton: SUBMIT_BUTTON,
        driver,
      }),
    ]);

    expect(clicks).toBe(1);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(DuplicateSubmissionError);
    expect(store.getState().status).toBe('SUBMITTED');
  });

  it('marks UNKNOWN on crash during submit and blocks any blind retry', async () => {
    const store = createMemorySubmissionStore(makeTask(1));
    const coord = new SubmissionCoordinator({
      stateStore: store.stateStore,
      auditStore: store.auditStore,
      logger: silentLogger(),
    });

    await coord.approveSubmission({ taskId: 'task-1', userId: 'user-a', reviewVersion: 1 });

    let clicks = 0;
    const res = await coord.executeApprovedSubmission({
      taskId: 'task-1',
      userId: 'user-a',
      submitButton: SUBMIT_BUTTON,
      driver: {
        async clickFinalSubmit() {
          clicks += 1;
          throw new Error('Crash during submit');
        },
        async verifySubmissionOutcome() {
          return { result: 'CONFIRMED' };
        },
      },
    });

    expect(res.status).toBe('SUBMISSION_UNKNOWN');
    expect(res.submissionStatus).toBe('UNKNOWN');
    expect(clicks).toBe(1);
    expect(store.getAudits().some((a) => a.eventType === 'task.submission_unknown')).toBe(true);

    // Blind retry MUST be blocked!
    await expect(
      coord.executeApprovedSubmission({
        taskId: 'task-1',
        userId: 'user-a',
        submitButton: SUBMIT_BUTTON,
        driver: {
          async clickFinalSubmit() {
            clicks += 1;
          },
          async verifySubmissionOutcome() {
            return { result: 'CONFIRMED' };
          },
        },
      }),
    ).rejects.toBeInstanceOf(DuplicateSubmissionError);
    expect(clicks).toBe(1);
  });
});
