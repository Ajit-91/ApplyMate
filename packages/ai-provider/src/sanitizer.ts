import { FIELD_REGISTRY, getShareableFieldDefinitions } from '@applymate/field-registry';
import type {
  DetectedField,
  FormSnapshot,
  ProfileFieldAiPolicy,
  SanitizedFieldForAI,
  SanitizedMappingInput,
  SanitizedRegistryKeyForAI,
} from '@applymate/shared-types';

const ZERO_WIDTH_CODE_POINTS = new Set([0x200b, 0x200c, 0x200d, 0xfeff]);

const SENSITIVE_FIELD_PATTERNS: readonly RegExp[] = [
  /\b(salary|ctc|compensation|expected pay|current pay|desired pay|wage|hourly rate)\b/i,
  /\b(work auth|authorized to work|legally authorized|eligible to work|right to work)\b/i,
  /\b(sponsorship|visa|h-?1b|green card|citizenship|immigration)\b/i,
  /\b(criminal|felony|conviction|background check|arrest|offense)\b/i,
  /\b(ssn|social security|national id|aadhaar|pan number|passport|tax id|ein|drivers? license)\b/i,
  /\b(bank account|routing number|iban|credit card|card number|cvv)\b/i,
  /\b(race|ethnicity|gender|sexual orientation|disability|veteran|hispanic|latino|demographic|eeo)\b/i,
  /\b(legal declaration|under penalty|certify that|swear|non-?compete|nda|signature)\b/i,
  /\b(password|passcode|otp|one-time|verification code|security question|secret)\b/i,
];

/**
 * Strips control/zero-width chars, HTML tags, and common prompt-injection delimiters.
 * Form text is strictly untrusted data.
 */
export function sanitizeTextForAI(raw: string | undefined, maxLength: number): string {
  if (!raw) return '';
  let cleaned = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (ZERO_WIDTH_CODE_POINTS.has(code)) continue;
    if (code < 0x20 || code === 0x7f) {
      cleaned += ' ';
    } else {
      cleaned += ch;
    }
  }
  const stripped = cleaned
    .replace(/<[^>]*>/g, ' ')
    .replace(/```+/g, ' ')
    .replace(/<\/?(?:system|assistant|user|instruction|prompt)>/gi, ' ')
    .replace(/\[\/?INST\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return stripped.length <= maxLength ? stripped : stripped.slice(0, maxLength).trim();
}

export function isSensitiveFieldText(text: string): boolean {
  return SENSITIVE_FIELD_PATTERNS.some((pattern) => pattern.test(text));
}

export function isSensitiveFieldForPolicy(field: {
  label: string;
  description?: string;
  groupLabel?: string;
}): boolean {
  const combined = [field.label, field.description ?? '', field.groupLabel ?? ''].join(' ');
  return isSensitiveFieldText(combined);
}

/**
 * Selects only registry keys permitted for AI metadata sharing (canShareWithAI === true).
 * Honors per-user overrides strictly: setting canShareWithAI=false immediately excludes that
 * key from AI prompts. Never includes actual user profile values.
 */
export function selectRegistrySubset(
  fields: readonly Pick<DetectedField, 'type' | 'label' | 'description' | 'groupLabel'>[],
  fieldPolicyOverrides?: Readonly<Record<string, ProfileFieldAiPolicy>>,
): SanitizedRegistryKeyForAI[] {
  if (fields.length === 0) {
    return [];
  }

  const wantsFile = fields.some((f) => f.type === 'file');
  const nonFileFields = fields.filter((f) => f.type !== 'file');
  if (wantsFile && nonFileFields.length === 0) {
    return [];
  }

  const candidates = fieldPolicyOverrides
    ? FIELD_REGISTRY.filter((def) => {
        const override = fieldPolicyOverrides[def.key];
        const canShare = override ? override.canShareWithAI : def.aiPolicy.canShareWithAI;
        return canShare;
      })
    : getShareableFieldDefinitions();

  // Return concise metadata-only definitions (key, description, category).
  // No profile values are ever attached.
  return candidates.map((def) => ({
    key: def.key,
    description: def.description,
    category: def.category,
  }));
}

/**
 * Transforms an inspected FormSnapshot into a minimal, sanitized payload for the AI provider.
 * Explicitly excludes passwords, unsupported widgets, disabled/read-only fields, hasValue,
 * locatorHint, cookies, and ALL user profile values.
 */
export function buildSanitizedMappingInput(
  snapshot: FormSnapshot,
  allowedKeysOverride?: SanitizedRegistryKeyForAI[],
): SanitizedMappingInput {
  const eligibleDetected = snapshot.fields.filter(
    (field) =>
      field.visible &&
      field.supported &&
      field.type !== 'password' &&
      field.type !== 'unsupported' &&
      !field.disabled &&
      !field.readOnly,
  );

  const fields: SanitizedFieldForAI[] = eligibleDetected.map((field) => {
    const label = sanitizeTextForAI(field.label, 160) || 'Untitled field';
    const description = field.description ? sanitizeTextForAI(field.description, 240) : undefined;
    const groupLabel = field.groupLabel ? sanitizeTextForAI(field.groupLabel, 120) : undefined;
    const options =
      field.options && field.options.length > 0
        ? field.options.slice(0, 50).map((opt) => ({
            value: sanitizeTextForAI(opt.value, 100),
            label: sanitizeTextForAI(opt.label, 100),
          }))
        : undefined;

    return {
      fieldId: field.fieldId,
      type: field.type,
      label,
      ...(description ? { description } : {}),
      ...(groupLabel ? { groupLabel } : {}),
      required: field.required,
      ...(options ? { options } : {}),
    };
  });

  const allowedKeys = allowedKeysOverride ?? selectRegistrySubset(eligibleDetected);

  return {
    stepKey: sanitizeTextForAI(snapshot.stepKey, 120),
    stepTitle: sanitizeTextForAI(snapshot.stepTitle, 120),
    fields,
    allowedKeys,
  };
}
