import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import {
  FallbackInterviewPrepGenerator,
  GeminiInterviewPrepGenerator,
  TavilySearchClient,
  createGroqInterviewPrepGenerator,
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
    service: 'interview-prep-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

describe('Phase 10 — Interview Brief & Prep Pack', () => {
  it('searches interview reports via Tavily, filters unsafe URLs, and falls back Gemini 429 -> Groq with key redaction', async () => {
    const tavilyQueries = [];
    const tavily = new TavilySearchClient({
      apiKey: 'tvly-SyntheticTestKey123456',
      fetchFn: async (_url, init) => {
        tavilyQueries.push(JSON.parse(init.body).query);
        return new Response(
          JSON.stringify({
            results: [
              {
                title: 'Acme Cloud Backend Interview Experience - Glassdoor',
                url: 'https://www.glassdoor.com/Interview/Acme-Cloud-Backend-123.htm',
                content: 'Two coding rounds and one system design round.',
              },
              {
                title: 'Unsafe script link',
                url: 'javascript:alert(1)',
                content: 'ignore me',
              },
              {
                title: 'Unrelated Corp Interview',
                url: 'https://leetcode.com/discuss/unrelated-corp',
                content: 'Nothing to do with Acme Cloud.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const fallbackEvents = [];
    const gemini = new GeminiInterviewPrepGenerator({
      apiKey: 'AIzaSyntheticPrepSecret99999',
      model: 'gemini-2.5-flash',
      fetchFn: async () =>
        new Response('RESOURCE_EXHAUSTED key=AIzaSyntheticPrepSecret99999', { status: 429 }),
    });

    let groqSentBody = '';
    const groq = createGroqInterviewPrepGenerator({
      apiKey: 'gsk_SyntheticPrepSecret88888',
      fetchFn: async (_url, init) => {
        groqSentBody = String(init.body ?? '');
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    likelyRounds: [
                      'Recruiter Screen (30 min)',
                      'DSA / Coding Round (60 min)',
                      'System Design (60 min)',
                    ],
                    technicalTopics: ['Node.js event loop', 'Distributed caching', 'PostgreSQL'],
                    commonQuestions: [
                      'Design a rate limiter',
                      'Explain how you debug production latency',
                    ],
                    whyThisCompany: ['Mission focuses on multi-cloud developer reliability.'],
                    questionsToAsk: ['What are the biggest scaling bottlenecks this quarter?'],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const generator = new FallbackInterviewPrepGenerator({
      webSearchClient: tavily,
      generators: [
        { label: 'gemini:gemini-2.5-flash', generator: gemini },
        { label: 'groq:openai/gpt-oss-120b', generator: groq },
      ],
      onFallback: (info) => fallbackEvents.push(info),
    });

    const pack = await generator.generateInterviewPrep({
      companyName: 'Acme Cloud',
      roleTitle: 'Backend Engineer',
      applicationUrl: 'https://careers.acme.example/jobs/1',
      jobDescription: 'Build resilient APIs in TypeScript and Node.js.',
    });

    assert.equal(tavilyQueries.length, 2);
    assert.ok(tavilyQueries[0].includes('interview questions experience glassdoor'));
    assert.ok(tavilyQueries[1].includes('interview experience leetcode ambitionbox'));
    assert.equal(pack.provider, 'groq');
    assert.equal(pack.model, 'openai/gpt-oss-120b');
    assert.equal(pack.groundedWithSearch, true);
    assert.equal(pack.companySourcesFound, true);
    assert.ok(pack.sources.every((s) => s.url.startsWith('https://')));
    assert.equal(pack.sources[0].kind, 'company');
    assert.ok(pack.checklist.length >= 6);
    assert.equal(pack.checklist[0].completed, false);
    assert.equal(fallbackEvents.length, 1);
    assert.equal(
      String(fallbackEvents[0].detail ?? '').includes('AIzaSyntheticPrepSecret99999'),
      false,
    );
    assert.equal(groqSentBody.includes('synthetic@'), false);
  });

  it('enforces INTERVIEWING status guard, ownership isolation, zero profile access, checklist persistence, and SavedJobModel validation', async () => {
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
        if (input.notes !== undefined) entry.rec.notes = input.notes;
        if (input.jobDescription !== undefined) entry.rec.jobDescription = input.jobDescription;
        if (input.interviewPrep !== undefined) {
          entry.rec.interviewPrep = input.interviewPrep
            ? structuredClone(input.interviewPrep)
            : undefined;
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

    let receivedPrepInput;
    const interviewPrepGenerator = {
      async generateInterviewPrep(input) {
        receivedPrepInput = structuredClone(input);
        return {
          companyName: input.companyName,
          roleTitle: input.roleTitle,
          likelyRounds: ['HR Screen', 'Technical Round'],
          technicalTopics: ['TypeScript', 'MongoDB indexing'],
          commonQuestions: ['Explain event loop phases'],
          whyThisCompany: ['Strong engineering focus'],
          questionsToAsk: ['How do teams ship safely?'],
          checklist: [
            { id: 'chk_1', label: 'Prepare for: HR Screen', completed: false },
            { id: 'chk_2', label: 'Revise: TypeScript', completed: false },
          ],
          sources: [
            { title: 'Acme Interview', url: 'https://glassdoor.com/acme', kind: 'company' },
          ],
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
      interviewPrepGenerator,
      logger,
    });

    const tokenConfig = {
      accessSecret: 'synthetic-phase10-jwt-secret-32-chars-minimum',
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
          email: 'prepa@example.test',
          password: 'SyntheticPassword123!',
          displayName: 'Prep A',
        }),
      });
      const cookieA = regA.headers.getSetCookie()[0].split(';')[0];
      const userAId = (await regA.json()).user.id;

      const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'prepb@example.test',
          password: 'SyntheticPassword123!',
          displayName: 'Prep B',
        }),
      });
      const cookieB = regB.headers.getSetCookie()[0].split(';')[0];

      const job = await savedJobRepository.create({
        userId: userAId,
        applicationUrl: 'https://acme.example/jobs/backend',
        source: 'web',
        status: 'SAVED',
        jobAnalysis: {
          companyName: 'Acme Corp',
          roleTitle: 'Backend Engineer',
          companySize: '150 employees',
          fundingAndOutlook: 'Series B',
          reviewsAndRatings: '4.1/5',
          onlinePresenceAndTrust: 'Verified',
          companyOverviewAndGoals: 'Developer APIs',
          recommendation: 'Apply',
          score: 8.5,
          sources: [],
          groundedWithSearch: true,
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          analyzedAt: new Date().toISOString(),
        },
      });

      // Blocked when status is SAVED (must be INTERVIEWING)
      const blockedRes = await fetch(
        `${baseUrl}/api/v1/jobs/${job.jobId}/interview-prep/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieA },
          body: JSON.stringify({}),
        },
      );
      assert.equal(blockedRes.status, 409);

      // Move to INTERVIEWING
      const patchStatus = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ status: 'INTERVIEWING' }),
      });
      assert.equal(patchStatus.status, 200);

      // User B cannot generate prep on User A's job
      const forbiddenRes = await fetch(
        `${baseUrl}/api/v1/jobs/${job.jobId}/interview-prep/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieB },
          body: JSON.stringify({}),
        },
      );
      assert.equal(forbiddenRes.status, 404);

      // User A generates prep — zero profile reads!
      const genRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/interview-prep/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({}),
      });
      assert.equal(genRes.status, 200);
      assert.equal(profileReads, 0);
      assert.equal('allowedProfileDetails' in receivedPrepInput, false);

      const { job: withPrep } = await genRes.json();
      assert.equal(withPrep.interviewPrep.companyName, 'Acme Corp');
      assert.equal(withPrep.interviewPrep.checklist.length, 2);

      // Toggle checklist item & verify persistence
      const chkRes = await fetch(`${baseUrl}/api/v1/jobs/${job.jobId}/interview-prep/checklist`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ items: [{ id: 'chk_1', completed: true }] }),
      });
      assert.equal(chkRes.status, 200);
      const { job: afterChk } = await chkRes.json();
      assert.equal(afterChk.interviewPrep.checklist[0].completed, true);
      assert.equal(afterChk.interviewPrep.checklist[1].completed, false);

      // User B cannot update User A's checklist
      const chkForbidden = await fetch(
        `${baseUrl}/api/v1/jobs/${job.jobId}/interview-prep/checklist`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: cookieB },
          body: JSON.stringify({ items: [{ id: 'chk_1', completed: false }] }),
        },
      );
      assert.equal(chkForbidden.status, 404);

      // Validate Mongoose schema
      const doc = new SavedJobModel({
        userId: new Types.ObjectId(userAId),
        applicationUrl: afterChk.applicationUrl,
        source: afterChk.source,
        status: afterChk.status,
        interviewPrep: {
          ...afterChk.interviewPrep,
          generatedAt: new Date(afterChk.interviewPrep.generatedAt),
        },
      });
      assert.equal(doc.validateSync(), undefined);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
