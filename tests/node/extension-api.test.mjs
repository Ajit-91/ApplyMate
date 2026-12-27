import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { DuplicateKeyError } from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import { ExtensionService } from '../../apps/api/dist/extension/extension.service.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';

describe('Chrome Extension API (Bearer Auth, CORS, Map-and-Resolve & Mark Applied)', () => {
  it('supports stateless Bearer login/refresh, extension CORS, metadata-only mapping, sensitive approval defaults, and mark-applied tracking', async () => {
    const usersById = new Map();
    const usersByEmail = new Map();
    const tokensByHash = new Map();
    const profilesByUserId = new Map();
    let seenByAi = null;

    const logger = createLogger({
      service: 'api-ext-test',
      level: 'silent',
      destination: new Writable({
        write(_c, _e, cb) {
          cb();
        },
      }),
    });

    const userRepository = {
      async create(input) {
        if (usersByEmail.has(input.email)) throw new DuplicateKeyError();
        const now = new Date().toISOString();
        const r = { id: randomUUID(), ...input, status: 'active', createdAt: now, updatedAt: now };
        usersById.set(r.id, r);
        usersByEmail.set(r.email, r);
        const { passwordHash: _h, ...pub } = r;
        return pub;
      },
      async findById(id) {
        const r = usersById.get(id);
        if (!r) return null;
        const { passwordHash: _h, ...pub } = r;
        return pub;
      },
      async findByEmail(email) {
        const r = usersByEmail.get(email);
        if (!r) return null;
        const { passwordHash: _h, ...pub } = r;
        return pub;
      },
      async findWithPasswordByEmail(email) {
        const r = usersByEmail.get(email);
        return r ? { ...r } : null;
      },
    };

    const refreshTokenRepository = {
      async create(input) {
        const r = {
          id: randomUUID(),
          ...input,
          revokedAt: null,
          replacedByTokenHash: null,
          createdAt: new Date(),
        };
        tokensByHash.set(r.tokenHash, r);
        return r;
      },
      async findByTokenHash(hash) {
        return tokensByHash.get(hash) ?? null;
      },
      async markRotated(hash, nextHash, revokedAt) {
        const r = tokensByHash.get(hash);
        if (!r || r.revokedAt !== null) return false;
        r.revokedAt = revokedAt;
        r.replacedByTokenHash = nextHash;
        return true;
      },
      async revokeFamily(fid, revokedAt) {
        let c = 0;
        for (const r of tokensByHash.values()) {
          if (r.familyId === fid && r.revokedAt === null) {
            r.revokedAt = revokedAt;
            c += 1;
          }
        }
        return c;
      },
    };

    const profileRepository = {
      async findByUserId(uid) {
        return profilesByUserId.get(uid) ?? null;
      },
      async upsertByUserId(uid, input) {
        const p = {
          userId: uid,
          ...input,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        profilesByUserId.set(uid, p);
        return p;
      },
    };

    const savedJobs = new Map();
    const savedJobRepository = {
      async create(input) {
        const now = new Date().toISOString();
        const job = {
          jobId: randomUUID(),
          applicationUrl: input.applicationUrl,
          source: input.source,
          status: input.status ?? 'SAVED',
          selectedResumeId: input.selectedResumeId ?? null,
          notes: input.notes ?? null,
          appliedAt: input.appliedAt ? input.appliedAt.toISOString() : null,
          createdAt: now,
          updatedAt: now,
        };
        savedJobs.set(job.jobId, { userId: input.userId, ...job });
        return structuredClone(job);
      },
      async findByIdForUser() {
        return null;
      },
      async findByUrlForUser(userId, applicationUrl) {
        for (const rec of savedJobs.values()) {
          if (rec.userId === userId && rec.applicationUrl === applicationUrl) {
            const { userId: _u, ...pub } = rec;
            return structuredClone(pub);
          }
        }
        return null;
      },
      async listByUser() {
        return [];
      },
      async updateForUser(jobId, userId, input) {
        const rec = savedJobs.get(jobId);
        if (!rec || rec.userId !== userId) return null;
        if (input.status !== undefined) rec.status = input.status;
        if (input.notes !== undefined) rec.notes = input.notes;
        if (input.selectedResumeId !== undefined) rec.selectedResumeId = input.selectedResumeId;
        if (input.appliedAt !== undefined) {
          rec.appliedAt = input.appliedAt ? input.appliedAt.toISOString() : null;
        }
        rec.updatedAt = new Date().toISOString();
        const { userId: _u, ...pub } = rec;
        return structuredClone(pub);
      },
      async deleteForUser() {
        return false;
      },
    };

    const tokenConfig = {
      accessSecret: 'synthetic-extension-jwt-secret-at-least-32-chars',
      accessTtlSeconds: 900,
      refreshTtlSeconds: 604800,
      secureCookies: false,
    };

    const extensionService = new ExtensionService({
      profileRepository,
      savedJobRepository,
      logger,
      mappingProvider: {
        async mapFormSnapshot(snapshot) {
          seenByAi = structuredClone(snapshot);
          return {
            rejectedCount: 0,
            telemetry: { provider: 'mock-gemini', model: 'mock', latencyMs: 5 },
            suggestions: [
              {
                fieldId: 'fld_0000000000000001',
                profileKey: 'personal.firstName',
                mappingKind: 'DIRECT',
                confidence: 0.99,
                requiresReview: false,
              },
              {
                fieldId: 'fld_0000000000000002',
                profileKey: 'personal.salaryExpectation',
                mappingKind: 'DIRECT',
                confidence: 0.95,
                requiresReview: true,
              },
            ],
          };
        },
      },
    });

    const app = createApp({
      logger,
      version: '0.1.0-test',
      allowedOrigins: ['http://localhost:5173'],
      phase1: {
        authService: new AuthService({
          userRepository,
          refreshTokenRepository,
          passwordHasher: new BcryptPasswordHasher(4),
          tokenConfig,
          logger,
        }),
        profileService: new ProfileService(profileRepository, logger),
        tokenConfig,
        rateLimitWindowMs: 60000,
        rateLimitMax: 100,
      },
      extension: { extensionService },
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const extOrigin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

    try {
      // Seed user & profile
      const reg = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'ext@example.test',
          password: 'SyntheticStrongPassword!55',
          displayName: 'Ext User',
        }),
      });
      const userId = (await reg.json()).user.id;
      profilesByUserId.set(userId, {
        userId,
        personal: {
          firstName: 'Ada',
          gender: 'Female',
          dateOfBirth: '1998-04-15',
          currentSalary: '180000',
          salaryExpectation: '250000',
          salaryCurrency: 'USD',
          totalExperienceYears: '3',
          totalExperienceMonths: '6',
          city: 'Gurugram',
          preferredLocations: 'Bengaluru, Remote',
          noticePeriod: '30',
        },
        education: [{ id: 'edu-1', institution: 'Test Univ', degree: 'BSc' }],
        experience: [{ id: 'exp-1', company: 'Test Corp', title: 'SDE' }],
        skills: [
          { id: 'sk-1', name: 'Node.js' },
          { id: 'sk-2', name: 'TypeScript' },
        ],
        projects: [],
        customAnswers: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      // Stateless extension login returns Bearer tokens & allows extension Origin without credentials
      const loginRes = await fetch(`${baseUrl}/api/v1/extension/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: extOrigin },
        body: JSON.stringify({
          email: 'ext@example.test',
          password: 'SyntheticStrongPassword!55',
        }),
      });
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.headers.get('access-control-allow-origin'), extOrigin);
      assert.equal(loginRes.headers.get('access-control-allow-credentials'), null);
      const loginBody = await loginRes.json();
      assert.ok(loginBody.accessToken);
      assert.ok(loginBody.refreshToken);

      // Map-and-resolve using Bearer token
      const mapRes = await fetch(`${baseUrl}/api/v1/extension/map-and-resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: extOrigin,
          Authorization: `Bearer ${loginBody.accessToken}`,
        },
        body: JSON.stringify({
          pageUrl: 'https://careers.example.test/apply',
          snapshot: {
            snapshotId: 'snp_0000000000000001',
            stepKey: 'apply:step-1',
            stepTitle: 'Apply Now',
            fields: [
              {
                fieldId: 'fld_0000000000000001',
                type: 'text',
                supported: true,
                label: 'First Name',
                required: true,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'first_name', formIndex: 0 },
              },
              {
                fieldId: 'fld_0000000000000002',
                type: 'text',
                supported: true,
                label: 'Expected Salary',
                required: false,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'salary', formIndex: 0 },
              },
              {
                fieldId: 'fld_0000000000000003',
                type: 'password',
                supported: false,
                label: 'Password',
                required: true,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'password', formIndex: 0 },
              },
              {
                fieldId: 'fld_0000000000000004',
                type: 'text',
                supported: true,
                label: 'Gender*',
                required: true,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'gender', formIndex: 0 },
              },
              {
                fieldId: 'fld_0000000000000005',
                type: 'text',
                supported: true,
                label: 'Work Experience.months*',
                required: true,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'exp_months', formIndex: 0 },
              },
              {
                fieldId: 'fld_0000000000000006',
                type: 'text',
                supported: true,
                label: 'Skills',
                required: false,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'skills', formIndex: 0 },
              },
              {
                fieldId: 'fld_0000000000000007',
                type: 'text',
                supported: true,
                label: 'Expected Salary.currency',
                required: false,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'salary_currency', formIndex: 0 },
              },
              {
                fieldId: 'fld_0000000000000008',
                type: 'checkbox',
                supported: true,
                label: 'Candidate Consent',
                required: true,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'consent', formIndex: 0 },
              },
            ],
            buttons: [],
            hasPasswordField: true,
            hasFileInput: false,
            detectedAt: new Date().toISOString(),
          },
        }),
      });
      assert.equal(mapRes.status, 200);
      const mapBody = await mapRes.json();

      // AI never saw raw profile values
      assert.equal(JSON.stringify(seenByAi).includes('Ada'), false);
      assert.equal(JSON.stringify(seenByAi).includes('250000'), false);

      // Non-sensitive field checked by default; sensitive field UNCHECKED by default; password NEVER autofilled
      const firstName = mapBody.fields.find((f) => f.fieldId === 'fld_0000000000000001');
      assert.equal(firstName.resolvedValue, 'Ada');
      assert.equal(firstName.checkedByDefault, true);
      assert.equal(firstName.requiresApproval, false);

      const salary = mapBody.fields.find((f) => f.fieldId === 'fld_0000000000000002');
      assert.equal(salary.resolvedValue, '250000');
      assert.equal(salary.requiresApproval, true);
      assert.equal(salary.checkedByDefault, false);

      const pw = mapBody.fields.find((f) => f.fieldId === 'fld_0000000000000003');
      assert.equal(pw.resolvedValue, null);
      assert.equal(pw.checkedByDefault, false);

      const gender = mapBody.fields.find((f) => f.fieldId === 'fld_0000000000000004');
      assert.equal(gender.profileKey, 'personal.gender');
      assert.equal(gender.resolvedValue, 'Female');
      assert.equal(gender.requiresApproval, true);
      assert.equal(gender.checkedByDefault, false);

      const expMonths = mapBody.fields.find((f) => f.fieldId === 'fld_0000000000000005');
      assert.equal(expMonths.profileKey, 'personal.totalExperienceMonths');
      assert.equal(expMonths.resolvedValue, '6');
      assert.equal(expMonths.checkedByDefault, true);

      const skills = mapBody.fields.find((f) => f.fieldId === 'fld_0000000000000006');
      assert.equal(skills.profileKey, 'skills');
      assert.equal(skills.resolvedValue, 'Node.js, TypeScript');
      assert.equal(skills.checkedByDefault, true);

      const currency = mapBody.fields.find((f) => f.fieldId === 'fld_0000000000000007');
      assert.equal(currency.profileKey, 'personal.salaryCurrency');
      assert.equal(currency.resolvedValue, 'USD');
      assert.equal(currency.requiresApproval, true);
      assert.equal(currency.checkedByDefault, false);

      const consent = mapBody.fields.find((f) => f.fieldId === 'fld_0000000000000008');
      assert.equal(consent.resolvedValue, null);
      assert.equal(consent.checkedByDefault, false);
      assert.equal(consent.reason, 'CONSENT_REQUIRES_MANUAL_REVIEW');

      assert.equal(mapBody.experience.length, 1);
      assert.equal(mapBody.education.length, 1);

      // Refresh rotates token cleanly
      const refreshRes = await fetch(`${baseUrl}/api/v1/extension/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: extOrigin },
        body: JSON.stringify({ refreshToken: loginBody.refreshToken }),
      });
      assert.equal(refreshRes.status, 200);
      const refreshBody = await refreshRes.json();
      assert.notEqual(refreshBody.refreshToken, loginBody.refreshToken);

      // Mark applied records APPLIED job in saved_jobs collection
      const markRes = await fetch(`${baseUrl}/api/v1/extension/mark-applied`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: extOrigin,
          Authorization: `Bearer ${refreshBody.accessToken}`,
        },
        body: JSON.stringify({ applicationUrl: 'https://careers.example.test/apply' }),
      });
      assert.equal(markRes.status, 201);
      const markBody = await markRes.json();
      assert.equal(markBody.job.status, 'APPLIED');
      assert.equal(markBody.job.source, 'extension');
      assert.ok(markBody.job.appliedAt);
      assert.equal(savedJobs.size, 1);

      // Marking the same URL applied again updates the existing record instead of duplicating
      const markAgainRes = await fetch(`${baseUrl}/api/v1/extension/mark-applied`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: extOrigin,
          Authorization: `Bearer ${refreshBody.accessToken}`,
        },
        body: JSON.stringify({
          applicationUrl: 'https://careers.example.test/apply',
          notes: 'Submitted after final check',
        }),
      });
      assert.equal(markAgainRes.status, 201);
      const markAgainBody = await markAgainRes.json();
      assert.equal(markAgainBody.job.jobId, markBody.job.jobId);
      assert.equal(markAgainBody.job.status, 'APPLIED');
      assert.equal(markAgainBody.job.notes, 'Submitted after final check');
      assert.equal(savedJobs.size, 1);

      // User policy overrides on requiresUserApproval flip checkedByDefault in extension map-and-resolve
      const existingProfile = profilesByUserId.get(userId);
      profilesByUserId.set(userId, {
        ...existingProfile,
        fieldPolicyOverrides: {
          'personal.gender': {
            canShareWithAI: false,
            canUseForAnswerGeneration: false,
            requiresUserApproval: false,
          },
          'personal.firstName': {
            canShareWithAI: true,
            canUseForAnswerGeneration: false,
            requiresUserApproval: true,
          },
        },
      });
      const overrideMapRes = await fetch(`${baseUrl}/api/v1/extension/map-and-resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: extOrigin,
          Authorization: `Bearer ${refreshBody.accessToken}`,
        },
        body: JSON.stringify({
          pageUrl: 'https://careers.example.test/apply',
          snapshot: {
            snapshotId: 'snp_0000000000000002',
            stepKey: 'apply:step-1',
            stepTitle: 'Apply Now',
            fields: [
              {
                fieldId: 'fld_0000000000000001',
                type: 'text',
                supported: true,
                label: 'First Name',
                required: true,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'first_name', formIndex: 0 },
              },
              {
                fieldId: 'fld_0000000000000004',
                type: 'text',
                supported: true,
                label: 'Gender*',
                required: true,
                disabled: false,
                readOnly: false,
                visible: true,
                hasValue: false,
                locatorHint: { name: 'gender', formIndex: 0 },
              },
            ],
            buttons: [],
            hasPasswordField: false,
            hasFileInput: false,
            detectedAt: new Date().toISOString(),
          },
        }),
      });
      assert.equal(overrideMapRes.status, 200);
      const overrideMapBody = await overrideMapRes.json();
      const firstNameOverridden = overrideMapBody.fields.find(
        (f) => f.fieldId === 'fld_0000000000000001',
      );
      const genderOverridden = overrideMapBody.fields.find(
        (f) => f.fieldId === 'fld_0000000000000004',
      );
      assert.equal(firstNameOverridden.requiresApproval, true);
      assert.equal(firstNameOverridden.checkedByDefault, false);
      assert.equal(genderOverridden.requiresApproval, false);
      assert.equal(genderOverridden.checkedByDefault, true);

      // Extension CORS allows Bearer-only preflight on /api/v1/jobs/* and /api/v1/profile/field-registry
      // while blocking unrelated auth/resumes endpoints.
      const jobsPreflight = await fetch(
        `${baseUrl}/api/v1/jobs/000000000000000000000001/outreach/generate`,
        {
          method: 'OPTIONS',
          headers: {
            Origin: extOrigin,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'Content-Type, Authorization',
          },
        },
      );
      assert.equal(jobsPreflight.status, 204);
      assert.equal(jobsPreflight.headers.get('access-control-allow-origin'), extOrigin);
      assert.equal(jobsPreflight.headers.get('access-control-allow-credentials'), null);
      assert.ok(jobsPreflight.headers.get('access-control-allow-methods').includes('PATCH'));

      const registryPreflight = await fetch(`${baseUrl}/api/v1/profile/field-registry`, {
        method: 'OPTIONS',
        headers: {
          Origin: extOrigin,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'Authorization',
        },
      });
      assert.equal(registryPreflight.status, 204);
      assert.equal(registryPreflight.headers.get('access-control-allow-origin'), extOrigin);
      assert.equal(registryPreflight.headers.get('access-control-allow-credentials'), null);

      const authPreflight = await fetch(`${baseUrl}/api/v1/auth/me`, {
        method: 'OPTIONS',
        headers: {
          Origin: extOrigin,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'Authorization',
        },
      });
      assert.equal(authPreflight.status, 403);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
