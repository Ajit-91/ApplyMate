import type {
  DetectedButton,
  DetectedField,
  DetectedFieldOption,
  FormReinspectionDiff,
  FormSnapshot,
} from '@applymate/shared-types';
import { formSnapshotSchema } from '@applymate/validation';
import { extractRawFormDom, type RawExtractedForm } from './dom-extractor.js';
import {
  classifyButtonKind,
  computeSnapshotId,
  computeStableButtonId,
  computeStableFieldId,
  normalizeFieldType,
  sanitizeSafeStepKey,
  sanitizeText,
} from './sanitizer.js';

export interface InspectablePage {
  url(): string;
  evaluate<T>(pageFunction: () => T): Promise<T>;
}

function sanitizeOptions(options?: Array<{ value: string; label: string }>): DetectedFieldOption[] {
  if (!options) return [];
  return options.slice(0, 200).map((opt) => ({
    value: sanitizeText(opt.value, 200),
    label: sanitizeText(opt.label, 200),
  }));
}

export function buildFormSnapshotFromRaw(
  rawUrl: string,
  raw: RawExtractedForm,
  detectedAt: Date = new Date(),
): FormSnapshot {
  const stepTitle = sanitizeText(raw.stepTitle, 200);
  const stepKey = sanitizeSafeStepKey(rawUrl, stepTitle);

  const ordinalCounters = new Map<string, number>();
  const fields: DetectedField[] = [];

  for (const rawField of raw.fields.slice(0, 300)) {
    if (!rawField.visible) {
      continue;
    }

    const normalized = normalizeFieldType(rawField.tagName, rawField.inputType, rawField.role);
    const isPassword = normalized.type === 'password';
    const label = sanitizeText(rawField.label, 240) || 'Untitled field';
    const groupLabel = rawField.groupLabel ? sanitizeText(rawField.groupLabel, 200) : undefined;
    const htmlId = rawField.htmlId ? sanitizeText(rawField.htmlId, 120) : undefined;
    const name = rawField.name ? sanitizeText(rawField.name, 120) : undefined;
    const role = rawField.role ? sanitizeText(rawField.role, 60) : undefined;

    const ordinalKey = `${rawField.formIndex}:${rawField.tagName}:${normalized.type}:${label}`;
    const ordinal = ordinalCounters.get(ordinalKey) ?? 0;
    ordinalCounters.set(ordinalKey, ordinal + 1);

    const fieldId = computeStableFieldId({
      stepKey,
      formIndex: rawField.formIndex,
      tagName: rawField.tagName.toLowerCase(),
      type: normalized.type,
      ...(htmlId ? { htmlId } : {}),
      ...(name ? { name } : {}),
      label,
      ...(groupLabel ? { groupLabel } : {}),
      ordinal,
    });

    const options =
      rawField.options && rawField.options.length > 0
        ? sanitizeOptions(rawField.options)
        : undefined;
    const description =
      !isPassword && rawField.description ? sanitizeText(rawField.description, 400) : undefined;
    const placeholder =
      !isPassword && rawField.placeholder ? sanitizeText(rawField.placeholder, 160) : undefined;
    const validationMessage =
      !isPassword && rawField.validationMessage
        ? sanitizeText(rawField.validationMessage, 300)
        : undefined;
    const accept =
      normalized.type === 'file' && rawField.accept
        ? sanitizeText(rawField.accept, 200)
        : undefined;

    fields.push({
      fieldId,
      type: normalized.type,
      supported: normalized.supported,
      ...(normalized.unsupportedReason ? { unsupportedReason: normalized.unsupportedReason } : {}),
      label,
      ...(description ? { description } : {}),
      ...(placeholder ? { placeholder } : {}),
      ...(groupLabel ? { groupLabel } : {}),
      required: Boolean(rawField.required),
      disabled: Boolean(rawField.disabled),
      readOnly: Boolean(rawField.readOnly),
      visible: true,
      ...(accept ? { accept } : {}),
      ...(rawField.multiple !== undefined ? { multiple: Boolean(rawField.multiple) } : {}),
      ...(options ? { options } : {}),
      ...(validationMessage ? { validationMessage } : {}),
      hasValue: isPassword ? false : Boolean(rawField.hasValue),
      locatorHint: {
        ...(htmlId ? { htmlId } : {}),
        ...(name ? { name } : {}),
        ...(role ? { role } : {}),
        ...(label ? { label } : {}),
        formIndex: Math.max(0, rawField.formIndex),
        nthOfType: ordinal,
      },
    });
  }

  const buttonCounters = new Map<string, number>();
  const buttons: DetectedButton[] = [];

  for (const rawBtn of raw.buttons.slice(0, 100)) {
    if (!rawBtn.visible) {
      continue;
    }
    const label = sanitizeText(rawBtn.label, 160);
    if (!label) continue;
    const kind = classifyButtonKind(label, rawBtn.htmlType);
    const btnKey = `${rawBtn.formIndex}:${kind}:${label}`;
    const ordinal = buttonCounters.get(btnKey) ?? 0;
    buttonCounters.set(btnKey, ordinal + 1);

    const buttonId = computeStableButtonId({
      stepKey,
      formIndex: rawBtn.formIndex,
      kind,
      label,
      ordinal,
    });

    buttons.push({
      buttonId,
      label,
      kind,
      disabled: Boolean(rawBtn.disabled),
      visible: true,
    });
  }

  const snapshotId = computeSnapshotId({
    stepKey,
    fieldIds: fields.map((f) => f.fieldId),
    buttonIds: buttons.map((b) => b.buttonId),
  });

  const snapshot: FormSnapshot = {
    snapshotId,
    stepKey,
    stepTitle,
    fields,
    buttons,
    hasPasswordField: fields.some((f) => f.type === 'password'),
    hasFileInput: fields.some((f) => f.type === 'file'),
    detectedAt: detectedAt.toISOString(),
  };

  return formSnapshotSchema.parse(snapshot) as FormSnapshot;
}

function fieldStateSignature(field: DetectedField): string {
  return JSON.stringify({
    type: field.type,
    supported: field.supported,
    label: field.label,
    required: field.required,
    disabled: field.disabled,
    readOnly: field.readOnly,
    options: field.options ?? [],
    validationMessage: field.validationMessage ?? '',
  });
}

export function diffFormSnapshots(
  previous: FormSnapshot,
  current: FormSnapshot,
): FormReinspectionDiff {
  const prevMap = new Map(previous.fields.map((f) => [f.fieldId, f]));
  const currMap = new Map(current.fields.map((f) => [f.fieldId, f]));

  const addedFieldIds: string[] = [];
  const removedFieldIds: string[] = [];
  const changedFieldIds: string[] = [];
  const unchangedFieldIds: string[] = [];

  for (const [id, currField] of currMap.entries()) {
    const prevField = prevMap.get(id);
    if (!prevField) {
      addedFieldIds.push(id);
      continue;
    }
    if (fieldStateSignature(prevField) !== fieldStateSignature(currField)) {
      changedFieldIds.push(id);
    } else {
      unchangedFieldIds.push(id);
    }
  }

  for (const id of prevMap.keys()) {
    if (!currMap.has(id)) {
      removedFieldIds.push(id);
    }
  }

  return {
    previousSnapshotId: previous.snapshotId,
    currentSnapshotId: current.snapshotId,
    stepChanged: previous.stepKey !== current.stepKey,
    addedFieldIds,
    removedFieldIds,
    changedFieldIds,
    unchangedFieldIds,
  };
}

export async function inspectPageForm(page: InspectablePage): Promise<FormSnapshot> {
  const raw = await page.evaluate(extractRawFormDom);
  return buildFormSnapshotFromRaw(page.url(), raw);
}

export async function reinspectForm(
  page: InspectablePage,
  previousSnapshot: FormSnapshot,
): Promise<{ snapshot: FormSnapshot; diff: FormReinspectionDiff }> {
  const snapshot = await inspectPageForm(page);
  const diff = diffFormSnapshots(previousSnapshot, snapshot);
  return { snapshot, diff };
}
