import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import {
  FallbackSalaryPrepGenerator,
  GeminiSalaryPrepGenerator,
  TavilySearchClient,
  createGroqSalaryPrepGenerator,
} from '@applymate/ai-provider';
import { SavedJobModel } from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import { SavedJobService } from '../../apps/api/dist/jobs/saved-job.service.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';

function silentLogger() {
  return createLogger({
    service: 'salary-prep-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

describe('Phase 12 — Salary & Offer Prep Card', () => {
  it('searches Tavily salary data, strips unsafe URLs, and falls back Gemini 429 -> Groq with key redaction', async () => {
    const tavilyQueries = [];
    const tavily = new TavilySearchClient({
      apiKey: 'tvly-SyntheticSalaryKey1234',
      fetchFn: async (_url, init) => {
        tavilyQueries.push(JSON.parse(init.body).query);
        return new Response(
          JSON.stringify({
            results: [
              {
                title: 'Acme Cloud Backend Engineer Salary - Levels.fyi',
                url: 'https://www.levels.fyi/companies/acme-cloud/salaries/software-engineer',
                content: 'Median base reported around INR 24L with stock options.',
              },
              {
                title: 'Unsafe javascript link',
                url: 'javascript:alert(1)',
                content: 'ignore',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const fallbackEvents = [];
    const gemini = new GeminiSalaryPrepGenerator({
      apiKey: 'AIzaSyntheticSalarySecret11111',
      model: 'gemini-2.5-flash',
      fetchFn: async () =>
        new Response('RESOURCE_EXHAUSTED key=AIzaSyntheticSalarySecret11111', { status: 429 }),
    });
    const groq = createGroqSalaryPrepGenerator({
      apiKey: 'gsk_SyntheticSalarySecret22222',
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    compensationRange: 'Reported public range roughly INR 20L–28L base.',
                    breakdownNotes: [
                      'Base salary typically dominates cash compensation.',
                      'Verify variable bonus and equity vesting schedule.',
                    ],
                    negotiationPoints: [
                      'Anchor on scope and market data rather than prior pay.',
                      'Clarify total cash vs equity liquidity.',
                    ],
                    disclaimer: 'Public estimates vary by level, team, and location.',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    const fallback = new FallbackSalaryPrepGenerator({
      webSearchClient: tavily,
      generators: [
        { label: 'gemini:gemini-2.5-flash', generator: gemini },
        { label: 'groq:openai/gpt-oss-120b', generator: groq },
      ],
      onFallback: (info) => fallbackEvents.push(info),
    });

    const result = await fallback.generateSalaryPrep({
      companyName: 'Acme Cloud',
      roleTitle: 'Backend Engineer',
      locationHint: 'Bengaluru',
      applicationUrl: 'https://acme.example/jobs/backend',
    });

    assert.equal(tavilyQueries.length, 2);
    assert.ok(tavilyQueries[0].includes('levels.fyi ambitionbox glassdoor'));
    assert.ok(tavilyQueries[0].includes('Bengaluru'));
    assert.equal(result.provider, 'groq');
    assert.equal(result.model, 'openai/gpt-oss-120b');
    assert.equal(result.groundedWithSearch, true);
    assert.equal(result.companySourcesFound, true);
    assert.ok(result.sources.every((s) => s.url.startsWith('https://')));
    assert.equal(result.locationHint, 'Bengaluru');
    assert.ok(result.disclaimer.length > 0);
    assert.equal(fallbackEvents.length, 1);
    assert.equal(
      String(fallbackEvents[0].detail ?? '').includes('AIzaSyntheticSalarySecret11111'),
      false,
    );
  });

  it('enforces INTERVIEWING status guard, ownership isolation, zero profile/salary reads, and SavedJobModel validation', async () => {
    const logger = silentLogger();
    const users = new Map();
    const tokens = new Map();
    const profiles = new Map();
    const jobs = new Map();
    let profileReads = 0;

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
        profileReads += 1;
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
        if (input.salaryPrep !== undefined) {
          entry.rec.salaryPrep = input.salaryPrep ? structuredClone(input.salaryPrep) : undefined;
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
    const salaryPrepGenerator = {
      async generateSalaryPrep(input) {
        receivedInput = structuredClone(input);
        return {
          companyName: input.companyName,
          roleTitle: input.roleTitle,
          ...(input.locationHint ? { locationHint: input.locationHint } : {}),
          compensationRange: 'Estimated INR 20L–28L base.',
          breakdownNotes: ['Cash base + optional performance bonus.'],
          negotiationPoints: ['Discuss role scope and growth milestones.'],
          disclaimer: 'Public estimates vary by location and level.',
          sources: [{ title: 'Levels.fyi', url: 'https://www.levels.fyi', kind: 'company' }],
          groundedWithSearch: true,
          companySourcesFound: true,
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          generatedAt: new Date().toISOString(),
        };
      },
    };

    const savedJobService = new SavedJobService({
      savedJobRepository,
      profileRepository,
      salaryPrepGenerator,
      logger,
    });

    const tokenConfig = {
      accessSecret: 'synthetic-phase12-jwt-secret-32-chars-minimum',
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
          email: 'sala@example.test',
          password: 'SyntheticPassword123!',
          displayName: 'Salary A',
        }),
      });
      const cookieA = regA.headers.getSetCookie()[0].split(';')[0];
      const userAId = (await regA.json()).user.id;
      profiles.set(userAId, {
        userId: userAId,
        personal: {
          currentSalary: '9999999',
          salaryExpectation: '12345678',
          salaryCurrency: 'INR',
        },
        education: [],
        experience: [],
        skills: [],
        projects: [],
        customAnswers: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'salb@example.test',
          password: 'SyntheticPassword123!',
          displayName: 'Salary B',
        }),
      });
      const cookieB = regB.headers.getSetCookie()[0].split(';')[0];

      const job = await savedJobRepository.create({
        userId: userAId,
        applicationUrl: 'https://acme.example/jobs/backend',
        source: 'web',
        status: 'SAVED',
      });

      // Blocked when not INTERVIEWING
      const blockedRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/salary-prep/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({}),
      });
      assert.equal(blockedRes.status, 409);

      // Move to INTERVIEWING
      await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ status: 'INTERVIEWING' }),
      });

      // User B isolated -> 404
      const forbiddenRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/salary-prep/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieB },
        body: JSON.stringify({}),
      });
      assert.equal(forbiddenRes.status, 404);

      // User A succeeds with ZERO profile reads and ZERO compensation leaked
      const okRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/salary-prep/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({
          companyName: 'Acme Corp',
          roleTitle: 'Backend Engineer',
          locationHint: 'Bengaluru',
        }),
      });
      assert.equal(okRes.status, 200);
      assert.equal(profileReads, 0);
      const dumped = JSON.stringify(receivedInput);
      assert.equal(dumped.includes('9999999'), false);
      assert.equal(dumped.includes('12345678'), false);

      const { job: updated } = await okRes.json();
      assert.equal(updated.salaryPrep.companyName, 'Acme Corp');
      assert.equal(updated.salaryPrep.locationHint, 'Bengaluru');

      const doc = new SavedJobModel({
        userId: new Types.ObjectId(userAId),
        applicationUrl: updated.applicationUrl,
        source: updated.source,
        status: updated.status,
        salaryPrep: {
          ...updated.salaryPrep,
          generatedAt: new Date(updated.salaryPrep.generatedAt),
        },
      });
      assert.equal(doc.validateSync(), undefined);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
