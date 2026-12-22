import { describe, expect, it } from 'vitest';
import {
  buildFormSnapshotFromRaw,
  classifyButtonKind,
  diffFormSnapshots,
  normalizeFieldType,
  reinspectForm,
  sanitizeSafeStepKey,
  sanitizeText,
  type RawExtractedForm,
} from './detection/index.js';

const BASE_RAW: RawExtractedForm = {
  stepTitle: 'Candidate\u200b Details  Step 1',
  fields: [
    {
      tagName: 'input',
      inputType: 'text',
      htmlId: 'full_name',
      name: 'fullName',
      label: 'Full\n  Name',
      required: true,
      disabled: false,
      readOnly: false,
      visible: true,
      hasValue: true,
      formIndex: 0,
    },
    {
      tagName: 'input',
      inputType: 'password',
      htmlId: 'pw',
      name: 'password',
      label: 'Portal Password',
      placeholder: 'SECRET_PLACEHOLDER',
      description: 'SECRET_DESCRIPTION',
      validationMessage: 'SECRET_VALIDATION',
      required: true,
      disabled: false,
      readOnly: false,
      visible: true,
      hasValue: true,
      formIndex: 0,
    },
    {
      tagName: 'input',
      inputType: 'file',
      htmlId: 'resume',
      name: 'resume',
      label: 'Upload Resume',
      accept: '.pdf,application/pdf',
      multiple: false,
      required: true,
      disabled: false,
      readOnly: false,
      visible: true,
      hasValue: false,
      formIndex: 0,
    },
    {
      tagName: 'div',
      role: 'combobox',
      htmlId: 'country_picker',
      label: 'Country Picker',
      required: false,
      disabled: false,
      readOnly: false,
      visible: true,
      hasValue: false,
      formIndex: 0,
    },
    {
      tagName: 'input',
      inputType: 'text',
      htmlId: 'hidden_trap',
      label: 'Hidden Trap',
      required: false,
      disabled: false,
      readOnly: false,
      visible: false,
      hasValue: true,
      formIndex: 0,
    },
  ],
  buttons: [
    { label: 'Back', htmlType: 'button', disabled: false, visible: true, formIndex: 0 },
    { label: 'Save Draft', htmlType: 'button', disabled: false, visible: true, formIndex: 0 },
    { label: 'Next', htmlType: 'button', disabled: false, visible: true, formIndex: 0 },
    {
      label: 'Submit Application',
      htmlType: 'submit',
      disabled: false,
      visible: true,
      formIndex: 0,
    },
  ],
};

describe('Phase 4 form detection', () => {
  it('sanitizes text and strips query tokens from step keys', () => {
    expect(sanitizeText('Hello\u200b\t World\nTest', 50)).toBe('Hello World Test');
    const key1 = sanitizeSafeStepKey(
      'https://jobs.example.com/apply/step1?token=SECRET_A#frag',
      'Details',
    );
    const key2 = sanitizeSafeStepKey(
      'https://jobs.example.com/apply/step1?token=SECRET_B',
      'Details',
    );
    expect(key1).toBe(key2);
    expect(key1).not.toContain('SECRET_A');
    expect(key1).not.toContain('frag');
  });

  it('classifies buttons conservatively so submit actions are never marked next', () => {
    expect(classifyButtonKind('Submit Application', 'submit')).toBe('submit');
    expect(classifyButtonKind('Apply Now', 'button')).toBe('submit');
    expect(classifyButtonKind('Confirm & Send', 'button')).toBe('submit');
    expect(classifyButtonKind('Continue', 'submit')).toBe('next');
    expect(classifyButtonKind('Unknown Action', 'submit')).toBe('submit');
    expect(classifyButtonKind('Save Draft', 'button')).toBe('save_draft');
    expect(classifyButtonKind('Previous', 'button')).toBe('previous');
  });

  it('marks password and custom widgets unsupported and excludes hidden inputs and password metadata', () => {
    const snap = buildFormSnapshotFromRaw(
      'https://jobs.example.com/apply?sid=SHOULD_NOT_LEAK',
      BASE_RAW,
    );
    const serialized = JSON.stringify(snap);

    expect(serialized).not.toContain('SHOULD_NOT_LEAK');
    expect(serialized).not.toContain('SECRET_PLACEHOLDER');
    expect(serialized).not.toContain('SECRET_DESCRIPTION');
    expect(serialized).not.toContain('SECRET_VALIDATION');
    expect(serialized).not.toContain('Hidden Trap');

    expect(snap.hasPasswordField).toBe(true);
    expect(snap.hasFileInput).toBe(true);
    expect(snap.fields).toHaveLength(4);

    const pw = snap.fields.find((f) => f.type === 'password');
    expect(pw?.supported).toBe(false);
    expect(pw?.unsupportedReason).toBe('PASSWORD_FIELD');
    expect(pw?.hasValue).toBe(false);

    const combo = snap.fields.find((f) => f.label === 'Country Picker');
    expect(combo?.supported).toBe(false);
    expect(combo?.type).toBe('unsupported');
    expect(combo?.unsupportedReason).toBe('CUSTOM_WIDGET');

    const unknown = normalizeFieldType('input', 'weirdtype', undefined);
    expect(unknown.supported).toBe(false);
    expect(unknown.unsupportedReason).toBe('UNKNOWN_CONTROL');
  });

  it('keeps field IDs stable across reinspections and diffs added/removed/changed fields accurately', async () => {
    const before = buildFormSnapshotFromRaw('https://jobs.example.com/apply?t=1', BASE_RAW);
    const modifiedRaw: RawExtractedForm = {
      ...BASE_RAW,
      fields: [
        ...BASE_RAW.fields.map((f) => (f.htmlId === 'full_name' ? { ...f, required: false } : f)),
        {
          tagName: 'input',
          inputType: 'text',
          htmlId: 'visa_details',
          name: 'visaDetails',
          label: 'Sponsorship Details',
          required: true,
          disabled: false,
          readOnly: false,
          visible: true,
          hasValue: false,
          formIndex: 0,
        },
      ],
    };

    const { snapshot: after, diff } = await reinspectForm(
      {
        url: () => 'https://jobs.example.com/apply?t=2',
        evaluate: async <T>() => modifiedRaw as T,
      },
      before,
    );

    expect(diff.stepChanged).toBe(false);
    expect(diff.addedFieldIds).toHaveLength(1);
    expect(diff.removedFieldIds).toHaveLength(0);
    expect(diff.changedFieldIds).toHaveLength(1);
    expect(diff.unchangedFieldIds).toHaveLength(3);

    const stepNext = buildFormSnapshotFromRaw('https://jobs.example.com/apply/step2', BASE_RAW);
    expect(diffFormSnapshots(after, stepNext).stepChanged).toBe(true);
  });
});
