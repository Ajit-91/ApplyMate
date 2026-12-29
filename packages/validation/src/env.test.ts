import { describe, expect, it } from 'vitest';
import {
  educationEntrySchema,
  experienceEntrySchema,
  healthResponseSchema,
  projectEntrySchema,
} from './index.js';

describe('validation schemas', () => {
  it('validates health response schema', () => {
    const parsed = healthResponseSchema.parse({
      status: 'ok',
      service: 'api',
      version: '0.1.0',
      timestamp: '2026-12-20T00:00:00.000Z',
    });

    expect(parsed.service).toBe('api');
  });

  it('accepts Present or Current as endDate on experience, education, and project entries', () => {
    expect(
      experienceEntrySchema.parse({
        id: 'exp-1',
        company: 'Acme Corp',
        title: 'Engineer',
        startDate: '2024-10',
        endDate: 'Present',
      }).endDate,
    ).toBe('Present');
    expect(
      educationEntrySchema.parse({
        id: 'edu-1',
        institution: 'State Univ',
        degree: 'BSc',
        endDate: 'current',
      }).endDate,
    ).toBe('current');
    expect(
      projectEntrySchema.parse({
        id: 'prj-1',
        name: 'App',
        endDate: '2026-05',
      }).endDate,
    ).toBe('2026-05');
    expect(
      experienceEntrySchema.safeParse({
        id: 'exp-2',
        company: 'Acme Corp',
        title: 'Engineer',
        endDate: 'someday',
      }).success,
    ).toBe(false);
    expect(
      experienceEntrySchema.safeParse({
        id: 'exp-3',
        company: 'Acme Corp',
        title: 'Engineer',
        startDate: 'Present',
      }).success,
    ).toBe(false);
  });
});
