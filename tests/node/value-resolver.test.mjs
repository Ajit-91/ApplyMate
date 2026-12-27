import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveAllowedProfileValue } from '@applymate/automation-engine';

describe('Profile allowlist value resolver (node test)', () => {
  it('resolves allowed keys and fails closed on sensitive or unknown keys', () => {
    const now = new Date().toISOString();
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
      createdAt: now,
      updatedAt: now,
    };

    assert.deepEqual(resolveAllowedProfileValue(profile, 'personal.fullName'), {
      resolved: true,
      value: 'Synthetic User',
    });
    assert.equal(resolveAllowedProfileValue(profile, 'personal.salaryExpectation').resolved, false);
    assert.equal(resolveAllowedProfileValue(profile, '__proto__.polluted').resolved, false);
    assert.deepEqual(
      resolveAllowedProfileValue(profile, 'personal.salaryExpectation', {
        allowApprovalRequired: true,
      }),
      { resolved: true, value: '123456' },
    );
  });
});
