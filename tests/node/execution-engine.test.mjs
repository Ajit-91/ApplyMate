import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import {
  FormExecutionEngine,
  InvalidTaskTransitionError,
  assertValidTaskTransition,
  resolveAllowedProfileValue,
} from '@applymate/automation-engine';
import { createLogger } from '@applymate/logger';

describe('Phase 6 Form Execution Engine (node test)', () => {
  it('enforces state machine transitions and server-side allowlist value resolution', () => {
    assertValidTaskTransition('QUEUED', 'STARTING');
    assert.throws(
      () => assertValidTaskTransition('QUEUED', 'SUBMITTED'),
      InvalidTaskTransitionError,
    );
    assert.throws(
      () => assertValidTaskTransition('READY_FOR_REVIEW', 'SUBMITTED'),
      InvalidTaskTransitionError,
    );

    const profile = {
      userId: 'u1',
      personal: {
        fullName: 'Synthetic User',
        salaryExpectation: '123456',
      },
      education: [],
      experience: [],
      skills: [],
      projects: [],
      customAnswers: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    assert.deepEqual(resolveAllowedProfileValue(profile, 'personal.fullName'), {
      resolved: true,
      value: 'Synthetic User',
    });
    assert.equal(resolveAllowedProfileValue(profile, 'personal.salaryExpectation').resolved, false);
    assert.equal(resolveAllowedProfileValue(profile, '__proto__.polluted').resolved, false);
  });

  it('stops at READY_FOR_REVIEW without clicking submit and stores no PII in checkpoints', async () => {
    const dom = new Map();
    const checkpoints = [];
    const events = [];
    const logger = createLogger({
      service: 'engine-node-test',
      level: 'silent',
      destination: new Writable({
        write(_c, _e, cb) {
          cb();
        },
      }),
    });

    const engine = new FormExecutionEngine({
      profileProvider: {
        getProfile: async () => ({
          userId: 'u1',
          personal: { fullName: 'Synthetic Person', email: 'person@example.test' },
          education: [],
          experience: [],
          skills: [],
          projects: [],
          customAnswers: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      },
      mappingProvider: {
        async mapFormSnapshot(snapshot) {
          return {
            rejectedCount: 0,
            telemetry: { provider: 'mock', model: 'mock', latencyMs: 1 },
            suggestions: snapshot.fields.map((f) => ({
              fieldId: f.fieldId,
              profileKey: f.locatorHint.name === 'email' ? 'personal.email' : 'personal.fullName',
              mappingKind: 'DIRECT',
              confidence: 1,
              requiresReview: false,
            })),
          };
        },
      },
      checkpointStore: {
        async save(cp) {
          checkpoints.push(structuredClone(cp));
          return cp;
        },
        async loadLatest() {
          return checkpoints[checkpoints.length - 1] ?? null;
        },
      },
      eventPublisher: {
        async publish(e) {
          events.push(e);
        },
      },
      logger,
    });

    let submitClicked = false;
    const result = await engine.run({
      taskId: 't-node-1',
      userId: 'u1',
      applicationUrl: 'https://forms.example.com/apply',
      driver: {
        async inspectForm() {
          return {
            snapshotId: 'snp_0000000000000001',
            stepKey: 'apply:only',
            stepTitle: 'Apply',
            hasPasswordField: false,
            hasFileInput: false,
            detectedAt: new Date().toISOString(),
            fields: [
              {
                fieldId: 'fld_0000000000000001',
                type: 'email',
                supported: true,
                label: 'Email',
                required: true,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'email', formIndex: 0 },
              },
            ],
            buttons: [
              {
                buttonId: 'btn_0000000000000001',
                label: 'Submit',
                kind: 'submit',
                disabled: false,
                visible: true,
              },
            ],
          };
        },
        async reinspectForm(prev) {
          return {
            snapshot: prev,
            diff: {
              previousSnapshotId: prev.snapshotId,
              currentSnapshotId: prev.snapshotId,
              stepChanged: false,
              addedFieldIds: [],
              removedFieldIds: [],
              changedFieldIds: [],
              unchangedFieldIds: [],
            },
          };
        },
        async fillField(f, v) {
          dom.set(f.fieldId, v);
        },
        async uploadFile() {},
        async readFieldValue(f) {
          const val = dom.get(f.fieldId);
          return val !== undefined ? { filled: true, value: String(val) } : { filled: false };
        },
        async clickButton(btn) {
          if (btn.kind === 'submit') submitClicked = true;
        },
        async waitForTransition() {},
      },
    });

    assert.equal(result.status, 'READY_FOR_REVIEW');
    assert.equal(submitClicked, false);
    const dumped = JSON.stringify({ checkpoints, events });
    assert.ok(!dumped.includes('person@example.test'));
    assert.ok(!dumped.includes('Synthetic Person'));
  });
});
