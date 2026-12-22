import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formSnapshotSchema } from '@applymate/validation';
import {
  buildFormSnapshotFromRaw,
  classifyButtonKind,
  reinspectForm,
  sanitizeSafeStepKey,
} from '../../apps/browser-worker/dist/detection/index.js';

describe('Phase 4 Form Detection (node test)', () => {
  it('sanitizes step keys, excludes hidden/password metadata, and classifies buttons safely', () => {
    const stepKey = sanitizeSafeStepKey('https://jobs.example.com/form?token=SECRET', 'Step 1');
    assert.ok(!stepKey.includes('SECRET'));
    assert.equal(classifyButtonKind('Submit Application', 'submit'), 'submit');
    assert.equal(classifyButtonKind('Apply Now', 'button'), 'submit');
    assert.equal(classifyButtonKind('Next', 'button'), 'next');

    const snapshot = buildFormSnapshotFromRaw('https://jobs.example.com/form?token=SECRET', {
      stepTitle: 'Step 1',
      fields: [
        {
          tagName: 'input',
          inputType: 'email',
          htmlId: 'email',
          name: 'email',
          label: 'Email',
          required: true,
          disabled: false,
          readOnly: false,
          visible: true,
          hasValue: false,
          formIndex: 0,
        },
        {
          tagName: 'input',
          inputType: 'password',
          htmlId: 'pw',
          name: 'password',
          label: 'Password',
          placeholder: 'DO_NOT_LEAK',
          required: true,
          disabled: false,
          readOnly: false,
          visible: true,
          hasValue: true,
          formIndex: 0,
        },
        {
          tagName: 'input',
          inputType: 'text',
          htmlId: 'hidden',
          name: 'hidden',
          label: 'Hidden',
          required: false,
          disabled: false,
          readOnly: false,
          visible: false,
          hasValue: true,
          formIndex: 0,
        },
        {
          tagName: 'div',
          role: 'combobox',
          htmlId: 'custom',
          label: 'Custom Select',
          required: false,
          disabled: false,
          readOnly: false,
          visible: true,
          hasValue: false,
          formIndex: 0,
        },
      ],
      buttons: [
        { label: 'Next', htmlType: 'button', disabled: false, visible: true, formIndex: 0 },
        { label: 'Submit', htmlType: 'submit', disabled: false, visible: true, formIndex: 0 },
      ],
    });

    assert.ok(formSnapshotSchema.parse(snapshot));
    const json = JSON.stringify(snapshot);
    assert.ok(!json.includes('SECRET'));
    assert.ok(!json.includes('DO_NOT_LEAK'));
    assert.ok(!json.includes('Hidden'));
    assert.equal(snapshot.fields.length, 3);
    assert.equal(snapshot.fields.find((f) => f.type === 'password').hasValue, false);
    assert.equal(snapshot.fields.find((f) => f.type === 'password').supported, false);
    assert.equal(snapshot.fields.find((f) => f.type === 'unsupported').supported, false);
  });

  it('keeps stable IDs and computes dynamic reinspection diffs', async () => {
    const baseRaw = {
      stepTitle: 'Eligibility',
      fields: [
        {
          tagName: 'select',
          htmlId: 'sponsor',
          name: 'sponsor',
          label: 'Requires Sponsorship',
          required: true,
          disabled: false,
          readOnly: false,
          visible: true,
          options: [
            { value: 'no', label: 'No' },
            { value: 'yes', label: 'Yes' },
          ],
          hasValue: false,
          formIndex: 0,
        },
      ],
      buttons: [
        { label: 'Continue', htmlType: 'button', disabled: false, visible: true, formIndex: 0 },
      ],
    };

    const before = buildFormSnapshotFromRaw('https://jobs.example.com/step?x=1', baseRaw);
    const { diff } = await reinspectForm(
      {
        url: () => 'https://jobs.example.com/step?x=2',
        evaluate: async () => ({
          ...baseRaw,
          fields: [
            ...baseRaw.fields,
            {
              tagName: 'input',
              inputType: 'text',
              htmlId: 'details',
              name: 'details',
              label: 'Details',
              required: true,
              disabled: false,
              readOnly: false,
              visible: true,
              hasValue: false,
              formIndex: 0,
            },
          ],
        }),
      },
      before,
    );

    assert.equal(diff.stepChanged, false);
    assert.equal(diff.addedFieldIds.length, 1);
    assert.equal(diff.removedFieldIds.length, 0);
    assert.equal(diff.unchangedFieldIds.length, 1);
  });
});
