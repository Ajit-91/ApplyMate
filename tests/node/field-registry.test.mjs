import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FIELD_REGISTRY,
  getFieldDefinition,
  getFieldPolicy,
  getFieldRegistryResponse,
  getShareableFieldDefinitions,
  isAllowedProfileKey,
} from '../../packages/field-registry/dist/index.js';

describe('field-registry (node test)', () => {
  it('defaults canUseForAnswerGeneration to false for every field', () => {
    assert.ok(FIELD_REGISTRY.length > 0);
    for (const field of FIELD_REGISTRY) {
      assert.equal(field.aiPolicy.canUseForAnswerGeneration, false);
    }
  });

  it('protects sensitive fields from AI sharing and requires user approval', () => {
    for (const key of [
      'personal.workAuthorization',
      'personal.requiresSponsorship',
      'personal.salaryExpectation',
      'customAnswers',
    ]) {
      const def = getFieldDefinition(key);
      assert.ok(def);
      assert.equal(def.sensitivity, 'sensitive');
      assert.equal(def.aiPolicy.requiresUserApproval, true);
      assert.equal(def.aiPolicy.canShareWithAI, false);
    }
  });

  it('fails closed on unknown keys and validates custom answer keys', () => {
    assert.equal(isAllowedProfileKey('personal.ssn'), false);
    const unknown = getFieldPolicy('personal.ssn');
    assert.equal(unknown.allowed, false);
    assert.equal(unknown.aiPolicy.canShareWithAI, false);
    assert.equal(unknown.aiPolicy.requiresUserApproval, true);

    assert.equal(isAllowedProfileKey('customAnswers.relocation_note'), true);
    assert.equal(isAllowedProfileKey('customAnswers.BadKey'), false);
    const custom = getFieldPolicy('customAnswers.relocation_note');
    assert.equal(custom.allowed, true);
    assert.equal(custom.sensitivity, 'sensitive');
    assert.equal(custom.aiPolicy.requiresUserApproval, true);
  });

  it('exposes shareable subset and full versioned response', () => {
    const shareable = getShareableFieldDefinitions();
    assert.ok(shareable.length > 0);
    assert.ok(shareable.every((f) => f.aiPolicy.canShareWithAI));
    assert.equal(getFieldRegistryResponse().fields.length, FIELD_REGISTRY.length);
  });
});
