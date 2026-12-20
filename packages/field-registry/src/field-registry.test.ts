import { describe, expect, it } from 'vitest';
import {
  FIELD_REGISTRY,
  getFieldDefinition,
  getFieldPolicy,
  getFieldRegistryResponse,
  getShareableFieldDefinitions,
  isAllowedProfileKey,
} from './index.js';

describe('field registry policies', () => {
  it('defaults canUseForAnswerGeneration to false across all fields', () => {
    for (const field of FIELD_REGISTRY) {
      expect(field.aiPolicy.canUseForAnswerGeneration).toBe(false);
    }
  });

  it('requires user approval and excludes AI sharing for sensitive fields', () => {
    const sensitiveKeys = [
      'personal.workAuthorization',
      'personal.requiresSponsorship',
      'personal.salaryExpectation',
      'customAnswers',
    ];
    for (const key of sensitiveKeys) {
      const def = getFieldDefinition(key);
      expect(def).toBeDefined();
      expect(def?.sensitivity).toBe('sensitive');
      expect(def?.aiPolicy.requiresUserApproval).toBe(true);
      expect(def?.aiPolicy.canShareWithAI).toBe(false);
    }
  });

  it('fails closed for unknown keys', () => {
    expect(isAllowedProfileKey('__proto__.polluted')).toBe(false);
    expect(isAllowedProfileKey('personal.ssn')).toBe(false);
    const policy = getFieldPolicy('personal.ssn');
    expect(policy.allowed).toBe(false);
    expect(policy.aiPolicy.canShareWithAI).toBe(false);
    expect(policy.aiPolicy.canUseForAnswerGeneration).toBe(false);
    expect(policy.aiPolicy.requiresUserApproval).toBe(true);
    expect(policy.sensitivity).toBe('sensitive');
  });

  it('allows valid snake_case customAnswers keys with strict approval policy', () => {
    expect(isAllowedProfileKey('customAnswers.notice_period_reason')).toBe(true);
    expect(isAllowedProfileKey('customAnswers.InvalidKey')).toBe(false);
    const policy = getFieldPolicy('customAnswers.notice_period_reason');
    expect(policy.allowed).toBe(true);
    expect(policy.sensitivity).toBe('sensitive');
    expect(policy.aiPolicy.requiresUserApproval).toBe(true);
    expect(policy.aiPolicy.canShareWithAI).toBe(false);
  });

  it('filters shareable definitions and exposes versioned registry response', () => {
    const shareable = getShareableFieldDefinitions();
    expect(shareable.length).toBeGreaterThan(0);
    expect(shareable.every((f) => f.aiPolicy.canShareWithAI)).toBe(true);
    const response = getFieldRegistryResponse();
    expect(response.version).toBe('1.0.0');
    expect(response.fields.length).toBe(FIELD_REGISTRY.length);
  });
});
