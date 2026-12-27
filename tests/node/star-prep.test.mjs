import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import {
  FallbackStarPrepGenerator,
  GeminiStarPrepGenerator,
  createGroqStarPrepGenerator,
} from '@applymate/ai-provider';
import { SavedJobModel } from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import {
  SavedJobService,
  extractNonSensitiveProfileForStarMapping,
} from '../../apps/api/dist/jobs/saved-job.service.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';

function silentLogger() {
  return createLogger({
    service: 'star-prep-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

function makeRichSyntheticProfile(userId = 'u1') {
  return {
    userId,
    personal: {
      fullName: 'Synthetic Secret Name',
      firstName: 'Synthetic',
      lastName: 'Name',
      email: 'secret-email@example.test',
      phoneCountryCode: '+91',
      phone: '9876543210',
      location: 'Private City',
      city: 'Private City',
      gender: 'SecretGender',
      dateOfBirth: '1994-05-06',
      currentSalary: '2100000',
      salaryExpectation: '3000000',
      salaryCurrency: 'INR',
      workAuthorization: 'Citizen',
      requiresSponsorship: false,
      noticePeriod: '30',
    },
    education: [{ id: 'edu-1', institution: 'Test University', degree: 'B.Tech' }],
    experience: [
      {
        id: 'exp-1',
        company: 'Acme Synthetic Labs',
        title: 'Backend Engineer',
        startDate: '2024-01',
        endDate: 'Present',
        description: 'Designed Node.js APIs and MongoDB indexes.',
        highlights: ['Cut query latency using compound indexes.'],
      },
    ],
    skills: [
      { id: 'sk-1', name: 'Node.js', proficiency: 'advanced' },
      { id: 'sk-2', name: 'TypeScript' },
    ],
    projects: [
      {
        id: 'pr-1',
        name: 'ApplyMate Demo',
        role: 'Lead',
        technologies: ['React', 'Express'],
        description: 'Built privacy-first workflow tooling.',
      },
    ],
    customAnswers: [
      {
        id: 'ca-1',
        key: 'private_answer',
        question: 'Private?',
        answer: 'Do not send this custom answer.',
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

describe('Phase 11 — Profile-to-JD Gap & STAR Story Mapper', () => {
  it('strictly strips all sensitive/contact/customAnswers fields in backend sanitizer', () => {
    const { nonSensitiveProfile, usedProfileSections } = extractNonSensitiveProfileForStarMapping(
      makeRichSyntheticProfile(),
    );

    assert.deepEqual(usedProfileSections, ['skills', 'experience', 'projects']);
    assert.deepEqual(Object.keys(nonSensitiveProfile).sort(), ['experience', 'projects', 'skills']);

    const dumped = JSON.stringify(nonSensitiveProfile);
    for (const forbidden of [
      'secret-email@example.test',
      '9876543210',
      'SecretGender',
      '1994-05-06',
      '2100000',
      '3000000',
      'Citizen',
      'Synthetic Secret Name',
      'Private City',
      'Do not send this custom answer',
      'exp-1',
      'sk-1',
      'pr-1',
    ]) {
      assert.equal(dumped.includes(forbidden), false, `Forbidden value leaked: ${forbidden}`);
    }
    assert.ok(dumped.includes('Acme Synthetic Labs'));
    assert.ok(dumped.includes('ApplyMate Demo'));
    assert.ok(dumped.includes('Node.js'));
  });

  it('falls back Gemini 429 -> Groq with key redaction and separates sourceFacts from STAR framing', async () => {
    const fallbackEvents = [];
    const gemini = new GeminiStarPrepGenerator({
      apiKey: 'AIzaSyntheticStarSecret12345',
      model: 'gemini-2.5-flash',
      fetchFn: async () =>
        new Response('RESOURCE_EXHAUSTED key=AIzaSyntheticStarSecret12345', { status: 429 }),
    });
    const groq = createGroqStarPrepGenerator({
      apiKey: 'gsk_SyntheticStarSecret67890',
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    matchingStrengths: ['Strong Node.js and TypeScript API background'],
                    topHighlights: [
                      {
                        kind: 'experience',
                        title: 'Backend Engineer — Acme Synthetic Labs',
                        whyRelevant: 'Matches API reliability and MongoDB requirements.',
                      },
                    ],
                    gapsToRevise: ['Kubernetes deployment basics'],
                    starStories: [
                      {
                        title: 'Scaling MongoDB-backed Node.js APIs',
                        sourceFacts:
                          'Designed Node.js APIs and MongoDB indexes at Acme Synthetic Labs.',
                        situation: 'Backend endpoints needed predictable query performance.',
                        task: 'Ensure reliable API execution using MongoDB.',
                        action: 'Designed Node.js APIs and added MongoDB indexes.',
                        result: '[Add exact latency or throughput metric from your role.]',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    const fallback = new FallbackStarPrepGenerator({
      generators: [
        { label: 'gemini:gemini-2.5-flash', generator: gemini },
        { label: 'groq:openai/gpt-oss-120b', generator: groq },
      ],
      onFallback: (info) => fallbackEvents.push(info),
    });

    const { nonSensitiveProfile, usedProfileSections } = extractNonSensitiveProfileForStarMapping(
      makeRichSyntheticProfile(),
    );
    const result = await fallback.generateStarPrep({
      companyName: 'Acme Corp',
      roleTitle: 'Backend Engineer',
      applicationUrl: 'https://acme.example/jobs/1',
      nonSensitiveProfile,
      usedProfileSections,
    });

    assert.equal(result.provider, 'groq');
    assert.equal(result.model, 'openai/gpt-oss-120b');
    assert.equal(result.starStories.length, 1);
    assert.ok(result.starStories[0].sourceFacts.includes('Acme Synthetic Labs'));
    assert.deepEqual(result.usedProfileSections, ['skills', 'experience', 'projects']);
    assert.equal(fallbackEvents.length, 1);
    assert.equal(
      String(fallbackEvents[0].detail ?? '').includes('AIzaSyntheticStarSecret12345'),
      false,
    );
  });

  it('requires confirmOptIn=true, INTERVIEWING status, ownership isolation, strips sensitive fields, and passes SavedJobModel validation', async () => {
    const logger = silentLogger();
    const users = new Map();
    const tokens = new Map();
    const profiles = new Map();
    const jobs = new Map();

    const userRepository = {
      async create(input) {
        const id = new Types.ObjectId().toHexString();
        const now = new Date().toISOString();
        const rec = {
          id,
          email: input.email.toLowerCase(),
          displayName: input.displayName,
          status: 'active',
          passwordHash: input.passwordHash,
          createdAt: now,
          updatedAt: now,
        };
        users.set(id, rec);
        const { passwordHash: _pw, ...pub } = rec;
        return pub;
      },
      async findById(id) {
        const r = users.get(id);
        if (!r) return null;
        const { passwordHash: _pw, ...pub } = r;
        return pub;
      },
      async findByEmail(email) {
        for (const r of users.values()) {
          if (r.email === email.toLowerCase()) {
            const { passwordHash: _pw, ...pub } = r;
            return pub;
          }
        }
        return null;
      },
      async findWithPasswordByEmail(email) {
        for (const r of users.values()) {
          if (r.email === email.toLowerCase()) return { ...r };
        }
        return null;
      },
    };
    const refreshTokenRepository = {
      async create(input) {
        const rec = {
          id: new Types.ObjectId().toHexString(),
          ...input,
          revokedAt: null,
          replacedByTokenHash: null,
          createdAt: new Date(),
        };
        tokens.set(input.tokenHash, rec);
        return rec;
      },
      async findByTokenHash(hash) {
        return tokens.get(hash) ?? null;
      },
      async markRotated(hash, replacedBy, revokedAt) {
        const r = tokens.get(hash);
        if (!r) return false;
        r.revokedAt = revokedAt;
        r.replacedByTokenHash = replacedBy;
        return true;
      },
      async revokeFamily(familyId, revokedAt) {
        let count = 0;
        for (const r of tokens.values()) {
          if (r.familyId === familyId) {
            r.revokedAt = revokedAt;
            count += 1;
          }
        }
        return count;
      },
    };
    const profileRepository = {
      async findByUserId(userId) {
        return profiles.get(userId) ?? null;
      },
      async upsertByUserId(userId, input) {
        const rec = { userId, ...input, updatedAt: new Date().toISOString() };
        profiles.set(userId, rec);
        return rec;
      },
    };
    const savedJobRepository = {
      async create(input) {
        const jobId = new Types.ObjectId().toHexString();
        const now = new Date().toISOString();
        const rec = {
          jobId,
          applicationUrl: input.applicationUrl,
          source: input.source,
          status: input.status ?? 'SAVED',
          selectedResumeId: input.selectedResumeId ?? null,
          notes: input.notes ?? null,
          jobDescription: input.jobDescription ?? null,
          ...(input.jobAnalysis ? { jobAnalysis: structuredClone(input.jobAnalysis) } : {}),
          appliedAt: input.appliedAt ? input.appliedAt.toISOString() : null,
          createdAt: now,
          updatedAt: now,
        };
        jobs.set(jobId, { userId: input.userId, rec });
        return structuredClone(rec);
      },
      async findByIdForUser(jobId, userId) {
        const entry = jobs.get(jobId);
        return entry && entry.userId === userId ? structuredClone(entry.rec) : null;
      },
      async findByUrlForUser(userId, applicationUrl) {
        for (const entry of jobs.values()) {
          if (entry.userId === userId && entry.rec.applicationUrl === applicationUrl) {
            return structuredClone(entry.rec);
          }
        }
        return null;
      },
      async listByUser(userId) {
        return [...jobs.values()]
          .filter((e) => e.userId === userId)
          .map((e) => structuredClone(e.rec));
      },
      async updateForUser(jobId, userId, input) {
        const entry = jobs.get(jobId);
        if (!entry || entry.userId !== userId) return null;
        if (input.status !== undefined) entry.rec.status = input.status;
        if (input.jobDescription !== undefined) entry.rec.jobDescription = input.jobDescription;
        if (input.starPrep !== undefined) {
          entry.rec.starPrep = input.starPrep ? structuredClone(input.starPrep) : undefined;
        }
        entry.rec.updatedAt = new Date().toISOString();
        return structuredClone(entry.rec);
      },
      async deleteForUser(jobId, userId) {
        const entry = jobs.get(jobId);
        if (!entry || entry.userId !== userId) return false;
        jobs.delete(jobId);
        return true;
      },
    };

    let receivedInput;
    const starPrepGenerator = {
      async generateStarPrep(input) {
        receivedInput = structuredClone(input);
        return {
          companyName: input.companyName,
          roleTitle: input.roleTitle,
          matchingStrengths: ['Node.js and TypeScript match'],
          topHighlights: [
            {
              kind: 'project',
              title: 'ApplyMate Demo',
              whyRelevant: 'Shows end-to-end engineering ownership.',
            },
          ],
          gapsToRevise: ['System observability'],
          starStories: [
            {
              title: 'Building ApplyMate Demo',
              sourceFacts: 'Built privacy-first workflow tooling using React and Express.',
              situation: 'Needed a structured way to manage job prep.',
              task: 'Design clean full-stack architecture.',
              action: 'Implemented React frontend and Express API.',
              result: '[Add concrete adoption or time-saved metric.]',
            },
          ],
          usedProfileSections: input.usedProfileSections,
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          generatedAt: new Date().toISOString(),
        };
      },
    };

    const savedJobService = new SavedJobService({
      savedJobRepository,
      profileRepository,
      starPrepGenerator,
      logger,
    });

    const tokenConfig = {
      accessSecret: 'synthetic-phase11-jwt-secret-32-chars-minimum',
      accessTtlSeconds: 900,
      refreshTtlSeconds: 604800,
      secureCookies: false,
    };

    const app = createApp({
      logger,
      version: '0.1.0',
      allowedOrigins: ['http://localhost:5173'],
      getDatabaseStatus: () => 'ok',
      getStorageStatus: () => 'not_configured',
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
        rateLimitWindowMs: 60_000,
        rateLimitMax: 100,
      },
      savedJobs: {
        savedJobService,
        jobAnalysisService: {
          analyzeJob: async () => {
            throw new Error('unused');
          },
          saveAnalyzedJob: async () => {
            throw new Error('unused');
          },
        },
      },
    });

    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const regA = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'stara@example.test',
          password: 'SyntheticPassword123!',
          displayName: 'Star A',
        }),
      });
      const cookieA = regA.headers.getSetCookie()[0].split(';')[0];
      const userAId = (await regA.json()).user.id;
      profiles.set(userAId, makeRichSyntheticProfile(userAId));

      const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'starb@example.test',
          password: 'SyntheticPassword123!',
          displayName: 'Star B',
        }),
      });
      const cookieB = regB.headers.getSetCookie()[0].split(';')[0];

      const job = await savedJobRepository.create({
        userId: userAId,
        applicationUrl: 'https://acme.example/jobs/fullstack',
        source: 'web',
        status: 'SAVED',
      });

      // Missing confirmOptIn -> 400
      const noOptInRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/star-prep/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({}),
      });
      assert.equal(noOptInRes.status, 400);

      // Not INTERVIEWING -> 409
      const wrongStatusRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/star-prep/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ confirmOptIn: true }),
      });
      assert.equal(wrongStatusRes.status, 409);

      // Move to INTERVIEWING
      await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ status: 'INTERVIEWING' }),
      });

      // User B isolated -> 404
      const forbiddenRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/star-prep/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieB },
        body: JSON.stringify({ confirmOptIn: true }),
      });
      assert.equal(forbiddenRes.status, 404);

      // User A succeeds with zero sensitive values leaked
      const okRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/star-prep/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({
          confirmOptIn: true,
          companyName: 'Acme Corp',
          roleTitle: 'Full Stack Engineer',
        }),
      });
      assert.equal(okRes.status, 200);
      const sentDump = JSON.stringify(receivedInput);
      assert.equal(sentDump.includes('secret-email@example.test'), false);
      assert.equal(sentDump.includes('3000000'), false);
      assert.equal(sentDump.includes('SecretGender'), false);

      const { job: updated } = await okRes.json();
      assert.equal(updated.starPrep.companyName, 'Acme Corp');
      assert.deepEqual(updated.starPrep.usedProfileSections, ['skills', 'experience', 'projects']);

      const doc = new SavedJobModel({
        userId: new Types.ObjectId(userAId),
        applicationUrl: updated.applicationUrl,
        source: updated.source,
        status: updated.status,
        starPrep: {
          ...updated.starPrep,
          generatedAt: new Date(updated.starPrep.generatedAt),
        },
      });
      assert.equal(doc.validateSync(), undefined);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
