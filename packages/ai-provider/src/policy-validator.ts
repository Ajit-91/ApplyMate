import { getFieldPolicy, isAllowedProfileKey } from '@applymate/field-registry';
import type { MappingSuggestion, SanitizedMappingInput } from '@applymate/shared-types';
import { aiRawMappingResponseSchema } from '@applymate/validation';
import { isSensitiveFieldForPolicy } from './sanitizer.js';

export interface PolicyValidationOptions {
  confidenceThreshold?: number;
}

export interface PolicyValidationResult {
  suggestions: MappingSuggestion[];
  rejectedCount: number;
}

const UNSAFE_KEY_CHARS = /[[\]();<>$\s]|(\.\.)|__proto__|constructor|prototype/i;

function makeUnresolved(fieldId: string, reason: string, confidence = 0): MappingSuggestion {
  return {
    fieldId,
    profileKey: null,
    mappingKind: 'UNRESOLVED',
    confidence,
    requiresReview: true,
    reviewReason: reason,
  };
}

/**
 * Enforces all Zod, allowlist, prompt-injection, sensitivity, confidence, and review policies
 * strictly in backend code (never trusting prompt instructions alone).
 */
export function validateAndApplyMappingPolicy(
  rawModelOutput: unknown,
  input: SanitizedMappingInput,
  options: PolicyValidationOptions = {},
): PolicyValidationResult {
  const confidenceThreshold = options.confidenceThreshold ?? 0.75;
  const fieldById = new Map(input.fields.map((f) => [f.fieldId, f]));
  const allowedKeySet = new Set(input.allowedKeys.map((k) => k.key));

  const parsed = aiRawMappingResponseSchema.safeParse(rawModelOutput);
  if (!parsed.success) {
    return {
      suggestions: input.fields.map((f) => makeUnresolved(f.fieldId, 'INVALID_MODEL_OUTPUT')),
      rejectedCount: input.fields.length || 1,
    };
  }

  let rejectedCount = 0;
  const resolvedByFieldId = new Map<string, MappingSuggestion>();
  const seenDuplicates = new Set<string>();

  for (const item of parsed.data.mappings) {
    const field = fieldById.get(item.fieldId);
    // Reject hallucinated or cross-step field IDs.
    if (!field) {
      rejectedCount += 1;
      continue;
    }

    // Fail safe on duplicate conflicting suggestions for the same field.
    if (seenDuplicates.has(item.fieldId)) {
      rejectedCount += 1;
      continue;
    }
    if (resolvedByFieldId.has(item.fieldId)) {
      seenDuplicates.add(item.fieldId);
      rejectedCount += 1;
      resolvedByFieldId.set(item.fieldId, makeUnresolved(item.fieldId, 'DUPLICATE_MODEL_MAPPING'));
      continue;
    }

    // File upload inputs map through selected resume, never arbitrary profile keys.
    if (field.type === 'file') {
      resolvedByFieldId.set(item.fieldId, {
        fieldId: item.fieldId,
        profileKey: null,
        mappingKind: 'UNRESOLVED',
        confidence: item.confidence,
        requiresReview: true,
        reviewReason: 'FILE_INPUT_REQUIRES_RESUME_SELECTION',
      });
      continue;
    }

    // Never allow AI to auto-map high-impact or sensitive fields.
    if (isSensitiveFieldForPolicy(field)) {
      rejectedCount += item.profileKey !== null ? 1 : 0;
      resolvedByFieldId.set(
        item.fieldId,
        makeUnresolved(item.fieldId, 'SENSITIVE_FIELD_REQUIRES_USER_INPUT', item.confidence),
      );
      continue;
    }

    if (item.mappingKind === 'UNRESOLVED' || item.profileKey === null) {
      resolvedByFieldId.set(
        item.fieldId,
        makeUnresolved(item.fieldId, 'NO_SAFE_MAPPING', item.confidence),
      );
      continue;
    }

    // Reject unsafe key patterns or arbitrary property paths.
    if (
      UNSAFE_KEY_CHARS.test(item.profileKey) ||
      !isAllowedProfileKey(item.profileKey) ||
      !allowedKeySet.has(item.profileKey)
    ) {
      rejectedCount += 1;
      resolvedByFieldId.set(item.fieldId, makeUnresolved(item.fieldId, 'DISALLOWED_PROFILE_KEY'));
      continue;
    }

    const policy = getFieldPolicy(item.profileKey);
    if (!policy.allowed || !policy.aiPolicy.canShareWithAI || policy.sensitivity === 'sensitive') {
      rejectedCount += 1;
      resolvedByFieldId.set(
        item.fieldId,
        makeUnresolved(item.fieldId, 'POLICY_DENIED_PROFILE_KEY'),
      );
      continue;
    }

    // GENERATED answers require explicit canUseForAnswerGeneration permission.
    if (item.mappingKind === 'GENERATED' && !policy.aiPolicy.canUseForAnswerGeneration) {
      rejectedCount += 1;
      resolvedByFieldId.set(item.fieldId, makeUnresolved(item.fieldId, 'GENERATION_NOT_PERMITTED'));
      continue;
    }

    const lowConfidence = item.confidence < confidenceThreshold;
    const needsApproval = policy.aiPolicy.requiresUserApproval;
    const modelFlaggedReview = Boolean(item.requiresReview);
    const requiresReview =
      lowConfidence || needsApproval || modelFlaggedReview || item.mappingKind === 'GENERATED';

    let reviewReason: string | undefined;
    if (needsApproval) {
      reviewReason = 'POLICY_REQUIRES_APPROVAL';
    } else if (lowConfidence) {
      reviewReason = 'LOW_CONFIDENCE';
    } else if (item.mappingKind === 'GENERATED') {
      reviewReason = 'GENERATED_ANSWER_REQUIRES_REVIEW';
    } else if (modelFlaggedReview) {
      reviewReason = 'MODEL_FLAGGED_REVIEW';
    }

    resolvedByFieldId.set(item.fieldId, {
      fieldId: item.fieldId,
      profileKey: item.profileKey,
      mappingKind: item.mappingKind,
      confidence: item.confidence,
      requiresReview,
      ...(reviewReason ? { reviewReason } : {}),
    });
  }

  // Ensure every eligible inspected field appears in the output.
  const suggestions: MappingSuggestion[] = input.fields.map(
    (field) =>
      resolvedByFieldId.get(field.fieldId) ??
      makeUnresolved(field.fieldId, 'MISSING_MODEL_MAPPING'),
  );

  return {
    suggestions,
    rejectedCount,
  };
}
