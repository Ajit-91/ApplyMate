import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '@applymate/logger';
import type {
  AutomationEvent,
  DetectedField,
  FormSnapshot,
  TaskCheckpoint,
  UserProfile,
} from '@applymate/shared-types';
import {
  FormExecutionEngine,
  InvalidTaskTransitionError,
  assertValidTaskTransition,
  resolveAllowedProfileValue,
  type FormPageDriver,
} from './index.js';

function silentLogger() {
  return createLogger({
    service: 'engine-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

function makeProfile(phone = '+1-555-0100'): UserProfile {
  return {
    userId: 'u1',
    personal: {
      fullName: 'Synthetic Candidate',
      email: 'alice@example.test',
      phone,
      salaryExpectation: '150000 USD',
      summary: 'Synthetic summary',
      githubUrl: 'https://github.example/alice',
    },
    education: [],
    experience: [],
    skills: [],
    projects: [],
    customAnswers: [],
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
  };
}

function field(
  id: string,
  name: string,
  type: DetectedField['type'],
  label: string,
  required = true,
): DetectedField {
  return {
    fieldId: id,
    type,
    supported: type !== 'password' && type !== 'unsupported',
    label,
    required,
    disabled: false,
    readOnly: false,
    visible: true,
    hasValue: false,
    locatorHint: { htmlId: name, name, formIndex: 0 },
  };
}

function createFakeMultiStepDriver(opts?: { loop?: boolean; hasPassword?: boolean }) {
  let step = 1;
  let dynamicRevealed = false;
  let submitClicked = false;
  let cleanedUp = false;
  const domValues = new Map<string, string | boolean>();
  const uploadedFiles = new Map<string, number>();

  const step1Snapshot = (): FormSnapshot => ({
    snapshotId: 'snp_0000000000000001',
    stepKey: 'apply:step-1',
    stepTitle: 'Step 1',
    hasPasswordField: Boolean(opts?.hasPassword),
    hasFileInput: false,
    detectedAt: new Date().toISOString(),
    fields: [
      field('fld_0000000000000001', 'fullName', 'text', 'Full Name'),
      field('fld_0000000000000002', 'phone', 'tel', 'Phone'),
      {
        ...field('fld_0000000000000003', 'shareGithub', 'select', 'Share GitHub', false),
        options: [
          { value: 'no', label: 'No' },
          { value: 'yes', label: 'Yes' },
        ],
      },
      ...(dynamicRevealed
        ? [field('fld_0000000000000004', 'githubUrl', 'url', 'GitHub URL', false)]
        : []),
      ...(opts?.hasPassword
        ? [field('fld_0000000000000009', 'password', 'password', 'Password', true)]
        : []),
    ],
    buttons: [
      {
        buttonId: 'btn_0000000000000001',
        label: 'Next',
        kind: 'next',
        disabled: false,
        visible: true,
      },
    ],
  });

  const step2Snapshot = (): FormSnapshot => ({
    snapshotId: 'snp_0000000000000002',
    stepKey: 'apply:step-2',
    stepTitle: 'Step 2',
    hasPasswordField: false,
    hasFileInput: true,
    detectedAt: new Date().toISOString(),
    fields: [
      field('fld_0000000000000005', 'summary', 'textarea', 'Summary'),
      field('fld_0000000000000006', 'resume', 'file', 'Resume PDF'),
    ],
    buttons: [
      {
        buttonId: 'btn_0000000000000002',
        label: 'Submit Application',
        kind: 'submit',
        disabled: false,
        visible: true,
      },
    ],
  });

  const driver: FormPageDriver = {
    async inspectForm() {
      return step === 1 ? step1Snapshot() : step2Snapshot();
    },
    async reinspectForm(prev) {
      const next = await this.inspectForm();
      const prevIds = new Set(prev.fields.map((f) => f.fieldId));
      const addedFieldIds = next.fields
        .filter((f) => !prevIds.has(f.fieldId))
        .map((f) => f.fieldId);
      return {
        snapshot: next,
        diff: {
          previousSnapshotId: prev.snapshotId,
          currentSnapshotId: next.snapshotId,
          stepChanged: prev.stepKey !== next.stepKey,
          addedFieldIds,
          removedFieldIds: [],
          changedFieldIds: [],
          unchangedFieldIds: [],
        },
      };
    },
    async fillField(f, value) {
      domValues.set(f.fieldId, value);
      if (f.fieldId === 'fld_0000000000000003' && value === 'yes') {
        dynamicRevealed = true;
      }
    },
    async uploadFile(f) {
      uploadedFiles.set(f.fieldId, 1);
    },
    async readFieldValue(f) {
      if (f.type === 'file') {
        const count = uploadedFiles.get(f.fieldId) ?? 0;
        return { filled: count > 0, fileCount: count };
      }
      const val = domValues.get(f.fieldId);
      if (val === undefined) return { filled: false };
      return { filled: true, value: String(val) };
    },
    async clickButton(button) {
      if (button.kind === 'submit') {
        submitClicked = true;
        throw new Error('Should never click submit');
      }
      if (!opts?.loop && button.kind === 'next') {
        step = 2;
      }
    },
    async waitForTransition() {},
  };

  return {
    driver,
    domValues,
    uploadedFiles,
    markCleanedUp: () => {
      cleanedUp = true;
    },
    wasCleanedUp: () => cleanedUp,
    wasSubmitClicked: () => submitClicked,
    simulateCrash: () => {
      step = 1;
      domValues.clear();
      uploadedFiles.clear();
    },
  };
}

describe('@applymate/automation-engine', () => {
  it('enforces explicit state machine transitions and allowlisted value resolution', () => {
    expect(() => assertValidTaskTransition('QUEUED', 'STARTING')).not.toThrow();
    expect(() => assertValidTaskTransition('QUEUED', 'SUBMITTED')).toThrow(
      InvalidTaskTransitionError,
    );
    expect(() => assertValidTaskTransition('READY_FOR_REVIEW', 'SUBMITTED')).toThrow(
      InvalidTaskTransitionError,
    );

    const profile = makeProfile();
    expect(resolveAllowedProfileValue(profile, 'personal.fullName')).toEqual({
      resolved: true,
      value: 'Synthetic Candidate',
    });
    expect(resolveAllowedProfileValue(profile, 'personal.salaryExpectation')).toEqual({
      resolved: false,
      reason: 'APPROVAL_REQUIRED',
    });
    expect(resolveAllowedProfileValue(profile, '__proto__.polluted')).toEqual({
      resolved: false,
      reason: 'DISALLOWED_PROFILE_KEY',
    });
  });

  it('executes multi-step form with dynamic field, resume upload, PII-free checkpoints, and crash resume with updated profile', async () => {
    let profile = makeProfile('+1-555-0100');
    const checkpoints: TaskCheckpoint[] = [];
    const events: AutomationEvent[] = [];
    const fake = createFakeMultiStepDriver();

    const engine = new FormExecutionEngine({
      profileProvider: { getProfile: async () => profile },
      resumeProvider: {
        getResumeFileHandle: async () => ({
          filePath: '/tmp/synthetic.pdf',
          cleanup: async () => fake.markCleanedUp(),
        }),
      },
      mappingProvider: {
        async mapFormSnapshot(snapshot) {
          const map: Record<string, string> = {
            fld_0000000000000001: 'personal.fullName',
            fld_0000000000000002: 'personal.phone',
            fld_0000000000000004: 'personal.githubUrl',
            fld_0000000000000005: 'personal.summary',
          };
          return {
            rejectedCount: 0,
            telemetry: { provider: 'mock', model: 'mock', latencyMs: 1 },
            suggestions: snapshot.fields.map((f) => ({
              fieldId: f.fieldId,
              profileKey: map[f.fieldId] ?? null,
              mappingKind: map[f.fieldId] ? 'DIRECT' : 'UNRESOLVED',
              confidence: map[f.fieldId] ? 0.99 : 0,
              requiresReview: !map[f.fieldId],
            })),
          };
        },
      },
      checkpointStore: {
        async save(cp) {
          const cloned = structuredClone(cp);
          checkpoints.push(cloned);
          return cloned;
        },
        async loadLatest(taskId) {
          const list = checkpoints.filter((c) => c.taskId === taskId);
          return list.length ? structuredClone(list[list.length - 1]!) : null;
        },
      },
      eventPublisher: {
        async publish(event) {
          events.push(event);
        },
      },
      logger: silentLogger(),
    });

    const run1 = await engine.run({
      taskId: 'task-1',
      userId: 'u1',
      applicationUrl: 'https://forms.example.com/apply',
      driver: fake.driver,
      selectedResumeId: 'res-1',
    });

    expect(run1.status).toBe('READY_FOR_REVIEW');
    expect(fake.wasSubmitClicked()).toBe(false);
    expect(fake.wasCleanedUp()).toBe(true);
    expect(fake.domValues.get('fld_0000000000000002')).toBe('+1-555-0100');

    // Simulate browser crash + changed profile phone value!
    fake.simulateCrash();
    profile = makeProfile('+1-555-0199');

    const run2 = await engine.resume({
      taskId: 'task-1',
      userId: 'u1',
      applicationUrl: 'https://forms.example.com/apply',
      driver: fake.driver,
      selectedResumeId: 'res-1',
    });

    expect(run2.status).toBe('READY_FOR_REVIEW');
    expect(fake.domValues.get('fld_0000000000000002')).toBe('+1-555-0199');
    expect(fake.wasSubmitClicked()).toBe(false);
    expect(run2.checkpoint.version).toBeGreaterThan(run1.checkpoint.version);

    // Zero PII in checkpoints or events!
    const serialized = JSON.stringify({ checkpoints, events });
    expect(serialized).not.toContain('Synthetic Candidate');
    expect(serialized).not.toContain('alice@example.test');
    expect(serialized).not.toContain('+1-555-0100');
    expect(serialized).not.toContain('+1-555-0199');
  });

  it('pauses on password field and detects repeated step loops safely', async () => {
    const baseDeps = {
      profileProvider: { getProfile: async () => makeProfile() },
      mappingProvider: {
        async mapFormSnapshot(snapshot: FormSnapshot) {
          return {
            rejectedCount: 0,
            telemetry: { provider: 'mock', model: 'mock', latencyMs: 1 },
            suggestions: snapshot.fields.map((f) => {
              const key =
                f.fieldId === 'fld_0000000000000001'
                  ? 'personal.fullName'
                  : f.fieldId === 'fld_0000000000000002'
                    ? 'personal.phone'
                    : null;
              return {
                fieldId: f.fieldId,
                profileKey: key,
                mappingKind: key ? ('DIRECT' as const) : ('UNRESOLVED' as const),
                confidence: key ? 1 : 0,
                requiresReview: !key,
              };
            }),
          };
        },
      },
      checkpointStore: {
        async save(cp: TaskCheckpoint) {
          return cp;
        },
        async loadLatest() {
          return null;
        },
      },
      eventPublisher: { async publish() {} },
      logger: silentLogger(),
    };

    const pwFake = createFakeMultiStepDriver({ hasPassword: true });
    const pwEngine = new FormExecutionEngine(baseDeps);
    const pwRes = await pwEngine.run({
      taskId: 'pw-task',
      userId: 'u1',
      applicationUrl: 'https://forms.example.com/login',
      driver: pwFake.driver,
    });
    expect(pwRes.status).toBe('PAUSED_FOR_USER');
    expect(pwFake.wasSubmitClicked()).toBe(false);

    const loopFake = createFakeMultiStepDriver({ loop: true });
    const loopEngine = new FormExecutionEngine(baseDeps);
    const loopRes = await loopEngine.run({
      taskId: 'loop-task',
      userId: 'u1',
      applicationUrl: 'https://forms.example.com/loop',
      driver: loopFake.driver,
    });
    expect(loopRes.status).toBe('PAUSED_FOR_USER');
    expect(loopRes.checkpoint.safeFailureMessage).toContain('repeated');
  });
});
