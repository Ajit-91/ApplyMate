import type { TaskStatus } from '@applymate/shared-types';

export class InvalidTaskTransitionError extends Error {
  public readonly from: TaskStatus;
  public readonly to: TaskStatus;

  constructor(from: TaskStatus, to: TaskStatus) {
    super(`Invalid task state transition: ${from} -> ${to}`);
    this.name = 'InvalidTaskTransitionError';
    this.from = from;
    this.to = to;
  }
}

export class SubmissionNotApprovedError extends Error {
  constructor(message = 'Final submit button cannot be clicked without explicit task approval.') {
    super(message);
    this.name = 'SubmissionNotApprovedError';
  }
}

export const ALLOWED_TASK_TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  SAVED: ['QUEUED', 'SUBMITTED', 'CANCELLED', 'EXPIRED'],
  QUEUED: ['STARTING', 'CANCELLED', 'EXPIRED'],
  STARTING: ['INSPECTING', 'PAUSED_FOR_USER', 'FAILED', 'CANCELLED'],
  INSPECTING: [
    'MAPPING',
    'FILLING',
    'VERIFYING',
    'READY_FOR_REVIEW',
    'PAUSED_FOR_USER',
    'FAILED',
    'CANCELLED',
  ],
  MAPPING: ['FILLING', 'READY_FOR_REVIEW', 'PAUSED_FOR_USER', 'FAILED', 'CANCELLED'],
  FILLING: ['VERIFYING', 'INSPECTING', 'PAUSED_FOR_USER', 'FAILED', 'CANCELLED'],
  VERIFYING: ['INSPECTING', 'READY_FOR_REVIEW', 'PAUSED_FOR_USER', 'FAILED', 'CANCELLED'],
  READY_FOR_REVIEW: ['SUBMITTING', 'RECOVERING', 'PAUSED_FOR_USER', 'CANCELLED', 'EXPIRED'],
  PAUSED_FOR_USER: ['RECOVERING', 'INSPECTING', 'CANCELLED', 'EXPIRED'],
  RECOVERING: ['INSPECTING', 'PAUSED_FOR_USER', 'FAILED', 'CANCELLED', 'EXPIRED'],
  SUBMITTING: ['VERIFYING_SUBMISSION', 'SUBMISSION_UNKNOWN', 'FAILED'],
  VERIFYING_SUBMISSION: ['SUBMITTED', 'SUBMISSION_UNKNOWN', 'FAILED'],
  SUBMISSION_UNKNOWN: ['VERIFYING_SUBMISSION', 'PAUSED_FOR_USER', 'FAILED', 'CANCELLED'],
  SUBMITTED: [],
  FAILED: ['RECOVERING', 'CANCELLED'],
  CANCELLED: [],
  EXPIRED: [],
};

export function canTransitionTaskStatus(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_TASK_TRANSITIONS[from].includes(to);
}

export function assertValidTaskTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransitionTaskStatus(from, to)) {
    throw new InvalidTaskTransitionError(from, to);
  }
}
