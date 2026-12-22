import type { RecoveryErrorCategory } from '@applymate/shared-types';

export type RecoveryAction =
  'WAIT_AND_REDETECT' | 'RETRY_ONCE' | 'REMAP_ONCE' | 'PAUSE_FOR_USER' | 'MARK_UNKNOWN' | 'FAIL';

export interface RecoveryClassification {
  category: RecoveryErrorCategory;
  action: RecoveryAction;
  maxRetries: number;
  safeMessage: string;
}

export const RECOVERY_RETRY_BUDGETS: Readonly<Record<RecoveryErrorCategory, number>> = {
  ELEMENT_NOT_FOUND: 3,
  INTERACTION_FAILURE: 1,
  VALIDATION_ERROR: 1,
  MAPPING_ERROR: 1,
  NAVIGATION_ERROR: 1,
  SESSION_EXPIRED: 0,
  CAPTCHA_OR_ANTIBOT: 0,
  WEBSITE_ERROR: 0,
  SUBMISSION_AMBIGUOUS: 0,
  UNKNOWN: 0,
};

export function classifyRecoveryError(error: unknown): RecoveryClassification {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Unknown execution error';
  const lower = message.toLowerCase();

  if (
    /\b(captcha|recaptcha|hcaptcha|turnstile|anti-?bot|cloudflare|verify you are human)\b/.test(
      lower,
    )
  ) {
    return {
      category: 'CAPTCHA_OR_ANTIBOT',
      action: 'PAUSE_FOR_USER',
      maxRetries: RECOVERY_RETRY_BUDGETS.CAPTCHA_OR_ANTIBOT,
      safeMessage: 'CAPTCHA or anti-bot challenge detected; paused for user action.',
    };
  }
  if (
    /\b(session expired|unauthorized|log ?in required|sign ?in required|mfa|otp|401)\b/.test(lower)
  ) {
    return {
      category: 'SESSION_EXPIRED',
      action: 'PAUSE_FOR_USER',
      maxRetries: RECOVERY_RETRY_BUDGETS.SESSION_EXPIRED,
      safeMessage: 'Site session expired or requires authentication; paused for user login.',
    };
  }
  if (/\b(ambiguous|submission unknown|crash during submit)\b/.test(lower)) {
    return {
      category: 'SUBMISSION_AMBIGUOUS',
      action: 'MARK_UNKNOWN',
      maxRetries: RECOVERY_RETRY_BUDGETS.SUBMISSION_AMBIGUOUS,
      safeMessage: 'Submission outcome is ambiguous; inspect the site before any retry.',
    };
  }
  if (/\b(not found|detached|no element|waiting for locator)\b/.test(lower)) {
    return {
      category: 'ELEMENT_NOT_FOUND',
      action: 'WAIT_AND_REDETECT',
      maxRetries: RECOVERY_RETRY_BUDGETS.ELEMENT_NOT_FOUND,
      safeMessage: 'Expected form element was not found; will wait and re-detect safely.',
    };
  }
  if (/\b(mapping|unmapped|invalid profile key|schema)\b/.test(lower)) {
    return {
      category: 'MAPPING_ERROR',
      action: 'REMAP_ONCE',
      maxRetries: RECOVERY_RETRY_BUDGETS.MAPPING_ERROR,
      safeMessage: 'Field mapping failed validation; allowed one sanitized remap attempt.',
    };
  }
  if (/\b(validation|invalid format|constraint)\b/.test(lower)) {
    return {
      category: 'VALIDATION_ERROR',
      action: 'RETRY_ONCE',
      maxRetries: RECOVERY_RETRY_BUDGETS.VALIDATION_ERROR,
      safeMessage: 'Form field validation rejected the input; requires review if unresolved.',
    };
  }
  if (/\b(navigation|err_name_not_resolved|net::err_|timeout.*goto)\b/.test(lower)) {
    return {
      category: 'NAVIGATION_ERROR',
      action: 'RETRY_ONCE',
      maxRetries: RECOVERY_RETRY_BUDGETS.NAVIGATION_ERROR,
      safeMessage: 'Navigation failed; inspect current page before retrying.',
    };
  }
  if (/\b(500|502|503|504|server error|service unavailable)\b/.test(lower)) {
    return {
      category: 'WEBSITE_ERROR',
      action: 'PAUSE_FOR_USER',
      maxRetries: RECOVERY_RETRY_BUDGETS.WEBSITE_ERROR,
      safeMessage: 'Target website returned a server error; paused for user review.',
    };
  }
  if (/\b(click|fill|select|intercepted|not enabled|not visible|interaction)\b/.test(lower)) {
    return {
      category: 'INTERACTION_FAILURE',
      action: 'RETRY_ONCE',
      maxRetries: RECOVERY_RETRY_BUDGETS.INTERACTION_FAILURE,
      safeMessage: 'Control interaction failed; inspect actual state before retrying.',
    };
  }

  return {
    category: 'UNKNOWN',
    action: 'FAIL',
    maxRetries: RECOVERY_RETRY_BUDGETS.UNKNOWN,
    safeMessage: 'Unexpected error occurred; safe checkpoint preserved.',
  };
}

/**
 * Tracks bounded retry counts per error category so recovery never loops indefinitely.
 */
export class RetryBudget {
  private readonly counts = new Map<RecoveryErrorCategory, number>();
  private readonly limits: Readonly<Record<RecoveryErrorCategory, number>>;

  constructor(limits: Partial<Record<RecoveryErrorCategory, number>> = {}) {
    this.limits = { ...RECOVERY_RETRY_BUDGETS, ...limits };
  }

  canRetry(category: RecoveryErrorCategory): boolean {
    const used = this.counts.get(category) ?? 0;
    return used < this.limits[category];
  }

  consume(category: RecoveryErrorCategory): boolean {
    if (!this.canRetry(category)) {
      return false;
    }
    this.counts.set(category, (this.counts.get(category) ?? 0) + 1);
    return true;
  }

  getUsed(category: RecoveryErrorCategory): number {
    return this.counts.get(category) ?? 0;
  }
}
