import type { Logger } from '@applymate/logger';
import type {
  AuditActor,
  DetectedButton,
  SubmissionStatus,
  TaskApprovalRecord,
  TaskStatus,
  TaskSubmissionRecord,
} from '@applymate/shared-types';

export class ApprovalRequiredError extends Error {
  constructor(message = 'Explicit, task-specific user approval is required before submission.') {
    super(message);
    this.name = 'ApprovalRequiredError';
  }
}

export class StaleApprovalError extends Error {
  constructor(message = 'Approval version is stale; please review the latest task state.') {
    super(message);
    this.name = 'StaleApprovalError';
  }
}

export class DuplicateSubmissionError extends Error {
  constructor(message = 'Submission has already been attempted or is currently in progress.') {
    super(message);
    this.name = 'DuplicateSubmissionError';
  }
}

export class TaskNotFoundError extends Error {
  constructor(message = 'Task not found.') {
    super(message);
    this.name = 'TaskNotFoundError';
  }
}

export class InvalidSubmissionStateError extends Error {
  constructor(message = 'Task is not in a valid state for this operation.') {
    super(message);
    this.name = 'InvalidSubmissionStateError';
  }
}

export interface SubmissionTaskState {
  taskId: string;
  userId: string;
  status: TaskStatus;
  reviewVersion: number;
  approval: TaskApprovalRecord;
  submission: TaskSubmissionRecord;
}

export interface AuditStore {
  record(entry: {
    userId: string;
    taskId: string;
    eventType: string;
    actor: AuditActor;
    occurredAt: Date;
    metadata: Record<string, string | number | boolean | null>;
  }): Promise<void>;
}

/**
 * Storage contract with atomic compare-and-set operations to guarantee
 * stale approvals and concurrent/duplicate submission clicks are rejected.
 */
export interface SubmissionStateStore {
  findByIdForUser(taskId: string, userId: string): Promise<SubmissionTaskState | null>;
  approveAtomic(params: {
    taskId: string;
    userId: string;
    expectedReviewVersion: number;
    approvedAt: Date;
  }): Promise<SubmissionTaskState | null>;
  claimSubmittingAtomic(params: {
    taskId: string;
    userId: string;
    attemptedAt: Date;
  }): Promise<SubmissionTaskState | null>;
  updateSubmissionOutcome(params: {
    taskId: string;
    status: TaskStatus;
    submissionStatus: SubmissionStatus;
    verifiedAt: Date | null;
    confirmationReference?: string;
  }): Promise<SubmissionTaskState | null>;
}

export type SubmissionVerificationOutcome =
  | { result: 'CONFIRMED'; confirmationReference?: string }
  | { result: 'FAILED' }
  | { result: 'AMBIGUOUS' };

export interface SubmissionBrowserDriver {
  clickFinalSubmit(button: DetectedButton): Promise<void>;
  verifySubmissionOutcome(): Promise<SubmissionVerificationOutcome>;
}

export interface SubmissionCoordinatorDeps {
  stateStore: SubmissionStateStore;
  auditStore: AuditStore;
  logger: Logger;
  now?: () => Date;
}

export interface SubmissionExecutionResult {
  taskId: string;
  status: TaskStatus;
  submissionStatus: SubmissionStatus;
  confirmationReference?: string;
}

export class SubmissionCoordinator {
  private readonly stateStore: SubmissionStateStore;
  private readonly auditStore: AuditStore;
  private readonly logger: Logger;
  private readonly now: () => Date;

  constructor(deps: SubmissionCoordinatorDeps) {
    this.stateStore = deps.stateStore;
    this.auditStore = deps.auditStore;
    this.logger = deps.logger;
    this.now = deps.now ?? (() => new Date());
  }

  async approveSubmission(input: {
    taskId: string;
    userId: string;
    reviewVersion: number;
  }): Promise<SubmissionTaskState> {
    const existing = await this.stateStore.findByIdForUser(input.taskId, input.userId);
    if (!existing) {
      throw new TaskNotFoundError();
    }
    if (existing.status !== 'READY_FOR_REVIEW') {
      throw new InvalidSubmissionStateError(
        `Task cannot be approved while in status ${existing.status}.`,
      );
    }
    if (existing.submission.status !== 'NOT_STARTED') {
      throw new DuplicateSubmissionError();
    }
    if (existing.reviewVersion !== input.reviewVersion) {
      throw new StaleApprovalError();
    }

    const approvedAt = this.now();
    const updated = await this.stateStore.approveAtomic({
      taskId: input.taskId,
      userId: input.userId,
      expectedReviewVersion: input.reviewVersion,
      approvedAt,
    });
    if (!updated) {
      // Concurrent state/version change between read and CAS write.
      throw new StaleApprovalError();
    }

    await this.auditStore.record({
      userId: input.userId,
      taskId: input.taskId,
      eventType: 'task.submission_approved',
      actor: 'USER',
      occurredAt: approvedAt,
      metadata: {
        approvalVersion: input.reviewVersion,
        status: updated.status,
      },
    });

    this.logger.info(
      {
        taskId: input.taskId,
        userId: input.userId,
        approvalVersion: input.reviewVersion,
        event: 'task.submission_approved',
      },
      'User explicitly approved task submission',
    );
    return updated;
  }

  async executeApprovedSubmission(input: {
    taskId: string;
    userId: string;
    submitButton: DetectedButton;
    driver: SubmissionBrowserDriver;
  }): Promise<SubmissionExecutionResult> {
    if (input.submitButton.kind !== 'submit') {
      throw new InvalidSubmissionStateError('Target button is not classified as a submit control.');
    }

    const existing = await this.stateStore.findByIdForUser(input.taskId, input.userId);
    if (!existing) {
      throw new TaskNotFoundError();
    }
    if (
      existing.submission.status === 'SUBMITTING' ||
      existing.submission.status === 'VERIFYING' ||
      existing.submission.status === 'SUBMITTED' ||
      existing.submission.status === 'UNKNOWN'
    ) {
      throw new DuplicateSubmissionError();
    }
    if (existing.status !== 'READY_FOR_REVIEW') {
      throw new InvalidSubmissionStateError(
        `Cannot submit task while in status ${existing.status}.`,
      );
    }
    if (existing.approval.status !== 'APPROVED') {
      throw new ApprovalRequiredError();
    }
    if (existing.approval.approvalVersion !== existing.reviewVersion) {
      throw new StaleApprovalError();
    }

    const attemptedAt = this.now();
    // Atomic CAS guard prevents concurrent workers / double-clicks from clicking twice!
    const claimed = await this.stateStore.claimSubmittingAtomic({
      taskId: input.taskId,
      userId: input.userId,
      attemptedAt,
    });
    if (!claimed) {
      throw new DuplicateSubmissionError();
    }

    await this.auditStore.record({
      userId: input.userId,
      taskId: input.taskId,
      eventType: 'task.submission_attempted',
      actor: 'WORKER',
      occurredAt: attemptedAt,
      metadata: {
        approvalVersion: claimed.approval.approvalVersion,
        attemptCount: claimed.submission.attemptCount,
      },
    });

    // Click submit EXACTLY ONCE. If clicking throws or crashes, mark UNKNOWN — never blind retry!
    try {
      await input.driver.clickFinalSubmit(input.submitButton);
    } catch {
      await this.markUnknown(input.taskId, input.userId, 'CLICK_ERROR_OR_CRASH');
      return {
        taskId: input.taskId,
        status: 'SUBMISSION_UNKNOWN',
        submissionStatus: 'UNKNOWN',
      };
    }

    await this.stateStore.updateSubmissionOutcome({
      taskId: input.taskId,
      status: 'VERIFYING_SUBMISSION',
      submissionStatus: 'VERIFYING',
      verifiedAt: null,
    });

    let outcome: SubmissionVerificationOutcome;
    try {
      outcome = await input.driver.verifySubmissionOutcome();
    } catch {
      await this.markUnknown(input.taskId, input.userId, 'VERIFICATION_ERROR');
      return {
        taskId: input.taskId,
        status: 'SUBMISSION_UNKNOWN',
        submissionStatus: 'UNKNOWN',
      };
    }

    const verifiedAt = this.now();
    if (outcome.result === 'CONFIRMED') {
      await this.stateStore.updateSubmissionOutcome({
        taskId: input.taskId,
        status: 'SUBMITTED',
        submissionStatus: 'SUBMITTED',
        verifiedAt,
        ...(outcome.confirmationReference
          ? { confirmationReference: outcome.confirmationReference }
          : {}),
      });
      await this.auditStore.record({
        userId: input.userId,
        taskId: input.taskId,
        eventType: 'task.submission_confirmed',
        actor: 'WORKER',
        occurredAt: verifiedAt,
        metadata: {
          hasReference: Boolean(outcome.confirmationReference),
        },
      });
      this.logger.info(
        { taskId: input.taskId, userId: input.userId, event: 'task.submission_confirmed' },
        'Submission verified as submitted',
      );
      return {
        taskId: input.taskId,
        status: 'SUBMITTED',
        submissionStatus: 'SUBMITTED',
        ...(outcome.confirmationReference
          ? { confirmationReference: outcome.confirmationReference }
          : {}),
      };
    }

    if (outcome.result === 'FAILED') {
      await this.stateStore.updateSubmissionOutcome({
        taskId: input.taskId,
        status: 'FAILED',
        submissionStatus: 'FAILED',
        verifiedAt,
      });
      await this.auditStore.record({
        userId: input.userId,
        taskId: input.taskId,
        eventType: 'task.submission_failed',
        actor: 'WORKER',
        occurredAt: verifiedAt,
        metadata: { reason: 'DEFINITE_FAILURE' },
      });
      return {
        taskId: input.taskId,
        status: 'FAILED',
        submissionStatus: 'FAILED',
      };
    }

    await this.markUnknown(input.taskId, input.userId, 'AMBIGUOUS_OUTCOME');
    return {
      taskId: input.taskId,
      status: 'SUBMISSION_UNKNOWN',
      submissionStatus: 'UNKNOWN',
    };
  }

  private async markUnknown(taskId: string, userId: string, reason: string): Promise<void> {
    const occurredAt = this.now();
    await this.stateStore.updateSubmissionOutcome({
      taskId,
      status: 'SUBMISSION_UNKNOWN',
      submissionStatus: 'UNKNOWN',
      verifiedAt: null,
    });
    await this.auditStore.record({
      userId,
      taskId,
      eventType: 'task.submission_unknown',
      actor: 'WORKER',
      occurredAt,
      metadata: { reason },
    });
    this.logger.warn(
      { taskId, userId, reason, event: 'task.submission_unknown' },
      'Submission outcome ambiguous; marked UNKNOWN without retrying',
    );
  }
}
