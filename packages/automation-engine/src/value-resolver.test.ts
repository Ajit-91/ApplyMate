import { describe, expect, it } from 'vitest';
import type { UserProfile } from '@applymate/shared-types';
import { normalizeValueForControl, resolveAllowedProfileValue } from './value-resolver.js';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  const now = '2026-12-27T00:00:00.000Z';
  return {
    userId: 'u1',
    personal: {
      fullName: 'Synthetic User',
      email: 'synthetic@example.test',
      salaryExpectation: '123456',
      willingToRelocate: true,
    },
    education: [],
    experience: [],
    skills: [],
    projects: [],
    customAnswers: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('value-resolver', () => {
  it('resolves allowed profile fields and blocks sensitive/unknown keys', () => {
    const profile = makeProfile();
    expect(resolveAllowedProfileValue(profile, 'personal.fullName')).toEqual({
      resolved: true,
      value: 'Synthetic User',
    });
    expect(resolveAllowedProfileValue(profile, 'personal.salaryExpectation').resolved).toBe(false);
    expect(resolveAllowedProfileValue(profile, '__proto__.polluted').resolved).toBe(false);
    expect(resolveAllowedProfileValue(profile, 'personal.nonExistent').resolved).toBe(false);
  });

  it('allows approval-required fields when explicit override is passed', () => {
    const profile = makeProfile();
    expect(
      resolveAllowedProfileValue(profile, 'personal.salaryExpectation', {
        allowApprovalRequired: true,
      }),
    ).toEqual({
      resolved: true,
      value: '123456',
    });
  });

  it('normalizes boolean values for controls', () => {
    expect(normalizeValueForControl(true, 'checkbox')).toBe(true);
    expect(normalizeValueForControl(false, 'checkbox')).toBe(false);
    expect(normalizeValueForControl(true, 'text')).toBe('Yes');
  });
});
