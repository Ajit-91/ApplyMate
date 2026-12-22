import { createHash } from 'node:crypto';
import type { DetectedButtonKind, DetectedFieldType } from '@applymate/shared-types';

const ZERO_WIDTH_CODE_POINTS = new Set([0x200b, 0x200c, 0x200d, 0xfeff]);

export function sanitizeText(raw: string | null | undefined, maxLength: number): string {
  if (!raw) {
    return '';
  }
  let cleaned = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (ZERO_WIDTH_CODE_POINTS.has(code)) {
      continue;
    }
    if (code < 0x20 || code === 0x7f) {
      cleaned += ' ';
    } else {
      cleaned += ch;
    }
  }
  const collapsed = cleaned.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }
  return collapsed.slice(0, maxLength).trim();
}

export function sanitizeSafeStepKey(rawUrl: string, stepTitle: string): string {
  let pathname = '/';
  try {
    // Strip query string and hash fragment to avoid leaking tokens or session IDs.
    const parsed = new URL(rawUrl);
    pathname = parsed.pathname || '/';
  } catch {
    pathname = '/';
  }

  const normalizedPath = pathname
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, '-')
    .replace(/\/+/g, '/')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

  const normalizedTitle = sanitizeText(stepTitle, 60)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const combined = normalizedTitle ? `${normalizedPath}:${normalizedTitle}` : normalizedPath || '/';
  return combined.slice(0, 160);
}

const SUPPORTED_INPUT_TYPES = new Map<string, DetectedFieldType>([
  ['text', 'text'],
  ['search', 'text'],
  ['email', 'email'],
  ['tel', 'tel'],
  ['url', 'url'],
  ['number', 'number'],
  ['date', 'date'],
  ['radio', 'radio'],
  ['checkbox', 'checkbox'],
  ['file', 'file'],
  ['password', 'password'],
]);

export function normalizeFieldType(
  tagName: string,
  inputType: string | undefined,
  role: string | undefined,
): { type: DetectedFieldType; supported: boolean; unsupportedReason?: string } {
  const tag = tagName.toLowerCase();
  const normalizedRole = role?.toLowerCase() ?? '';

  if (tag === 'textarea') {
    return { type: 'textarea', supported: true };
  }
  if (tag === 'select') {
    return { type: 'select', supported: true };
  }
  if (tag === 'input') {
    const rawType = (inputType ?? 'text').toLowerCase();
    const mapped = SUPPORTED_INPUT_TYPES.get(rawType);
    if (!mapped) {
      return { type: 'unsupported', supported: false, unsupportedReason: 'UNKNOWN_CONTROL' };
    }
    if (mapped === 'password') {
      return { type: 'password', supported: false, unsupportedReason: 'PASSWORD_FIELD' };
    }
    return { type: mapped, supported: true };
  }

  if (normalizedRole === 'textbox') {
    return { type: 'unsupported', supported: false, unsupportedReason: 'CUSTOM_WIDGET' };
  }
  if (normalizedRole === 'combobox' || normalizedRole === 'listbox') {
    return { type: 'unsupported', supported: false, unsupportedReason: 'CUSTOM_WIDGET' };
  }
  if (normalizedRole === 'checkbox' || normalizedRole === 'radio') {
    return { type: 'unsupported', supported: false, unsupportedReason: 'CUSTOM_WIDGET' };
  }

  return { type: 'unsupported', supported: false, unsupportedReason: 'UNKNOWN_CONTROL' };
}

/**
 * Conservative button classifier.
 * Ambiguous actions that could submit a form are classified as 'submit', never 'next'.
 */
export function classifyButtonKind(
  label: string,
  htmlType: string | undefined,
): DetectedButtonKind {
  const normalized = sanitizeText(label, 120).toLowerCase();
  const lowerType = htmlType?.toLowerCase() ?? '';

  // Check explicit destructive/submission verbs first (fail-safe!).
  if (
    /\b(submit|send application|apply now|finish|complete application|confirm & send|final submit)\b/.test(
      normalized,
    )
  ) {
    return 'submit';
  }
  if (/\b(save draft|save for later|save & continue later)\b/.test(normalized)) {
    return 'save_draft';
  }
  if (/\b(previous|prev|back|go back)\b/.test(normalized)) {
    return 'previous';
  }
  if (/\b(next|continue|proceed|next step|review)\b/.test(normalized)) {
    return 'next';
  }
  if (lowerType === 'submit') {
    return 'submit';
  }
  return 'other';
}

function sha256Hex16(parts: readonly (string | number | undefined)[]): string {
  const payload = parts.map((p) => String(p ?? '')).join('|');
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16);
}

export function computeStableFieldId(parts: {
  stepKey: string;
  formIndex: number;
  tagName: string;
  type: DetectedFieldType;
  htmlId?: string;
  name?: string;
  label: string;
  groupLabel?: string;
  ordinal: number;
}): string {
  const identity =
    parts.htmlId || parts.name
      ? [parts.stepKey, parts.formIndex, parts.tagName, parts.type, parts.htmlId, parts.name]
      : [
          parts.stepKey,
          parts.formIndex,
          parts.tagName,
          parts.type,
          parts.groupLabel,
          parts.label,
          parts.ordinal,
        ];
  return `fld_${sha256Hex16(identity)}`;
}

export function computeStableButtonId(parts: {
  stepKey: string;
  formIndex: number;
  kind: DetectedButtonKind;
  label: string;
  ordinal: number;
}): string {
  return `btn_${sha256Hex16([parts.stepKey, parts.formIndex, parts.kind, parts.label, parts.ordinal])}`;
}

export function computeSnapshotId(parts: {
  stepKey: string;
  fieldIds: readonly string[];
  buttonIds: readonly string[];
}): string {
  return `snp_${sha256Hex16([parts.stepKey, parts.fieldIds.join(','), parts.buttonIds.join(',')])}`;
}
