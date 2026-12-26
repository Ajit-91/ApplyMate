import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import {
  FallbackOutreachGenerator,
  GeminiOutreachGenerator,
  createGroqOutreachGenerator,
} from '@applymate/ai-provider';
import { SavedJobModel } from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import { JobAnalysisService } from '../../apps/api/dist/automation/job-analysis.service.js';
import {
  SavedJobService,
  extractAllowedProfileForGeneration,
} from '../../apps/api/dist/jobs/saved-job.service.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';

function silentLogger() {
  return createLogger({
    service: 'outreach-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

function makeSyntheticProfile(overrides = {}) {
  return {
    userId: 'user-a',
    personal: {
      fullName: 'Synthetic Candidate',
      firstName: 'Synthetic',
      lastName: 'Candidate',
      email: 'synthetic@example.test',
      phone: '9999999999',
      summary: 'Backend engineer specializing in Node.js and distributed systems.',
      salaryExpectation: '5000000',
      gender: 'Prefer not to say',
      dateOfBirth: '1995-01-01',
    },
    education: [
      {
        id: 'edu-1',
        institution: 'Example Institute',
        degree: 'B.Tech',
      },
    ],
    experience: [
      {
        id: 'exp-1',
        company: 'Synthetic Corp',
        title: 'Software Engineer',
        summary: 'Built APIs serving synthetic test traffic.',
      },
    ],
    skills: [
      { id: 'sk-1', name: 'Node.js' },
      { id: 'sk-2', name: 'TypeScript' },
    ],
    projects: [
      {
        id: 'pr-1',
        name: 'Queue Engine',
        description: 'Synthetic demo queue project.',
      },
    ],
    customAnswers: [
      {
        id: 'ca-1',
        key: 'why_backend',
        question: 'Why backend?',
        answer: 'I enjoy reliable systems.',
      },
      {
        id: 'ca-2',
        key: 'empty_note',
        question: 'Empty',
        answer: '   ',
      },
    ],
    fieldPolicyOverrides: overrides,
    updatedAt: new Date().toISOString(),
  };
}

describe('Recruiter Outreach Generator', () => {
  it('enforces strict Field Registry opt-in for Value generation', () => {
    const defaultResult = extractAllowedProfileForGeneration(makeSyntheticProfile());
    assert.deepEqual(defaultResult.usedProfileKeys, []);
    assert.deepEqual(defaultResult.allowedProfileDetails, {});

    const optedIn = extractAllowedProfileForGeneration(
      makeSyntheticProfile({
        'personal.summary': {
          canShareWithAI: true,
          canUseForAnswerGeneration: true,
          requiresUserApproval: false,
        },
        skills: {
          canShareWithAI: true,
          canUseForAnswerGeneration: true,
          requiresUserApproval: false,
        },
        customAnswers: {
          canShareWithAI: false,
          canUseForAnswerGeneration: true,
          requiresUserApproval: true,
        },
      }),
    );

    assert.deepEqual(optedIn.usedProfileKeys, ['personal.summary', 'skills', 'customAnswers']);
    assert.deepEqual(optedIn.allowedProfileDetails, {
      personal: {
        summary: 'Backend engineer specializing in Node.js and distributed systems.',
      },
      skills: [{ name: 'Node.js' }, { name: 'TypeScript' }],
      customAnswers: [
        { key: 'why_backend', question: 'Why backend?', answer: 'I enjoy reliable systems.' },
      ],
    });
    assert.equal('email' in optedIn.allowedProfileDetails.personal, false);
    assert.equal('phone' in optedIn.allowedProfileDetails.personal, false);
    assert.equal('salaryExpectation' in optedIn.allowedProfileDetails.personal, false);
    assert.equal('gender' in optedIn.allowedProfileDetails.personal, false);
    assert.equal('dateOfBirth' in optedIn.allowedProfileDetails.personal, false);
  });

  it('falls back from Gemini 429 to Groq, redacts API keys, and clamps connection note to <= 300 chars', async () => {
    const fallbackEvents = [];
    const longNote =
      'Hi there! I saw your Backend Engineer role at Acme Cloud Corp and really admire your focus on multi-cloud reliability and developer observability platforms. With my Node.js and TypeScript background building resilient distributed services, I would love to connect and learn more about what your engineering team is building next quarter!';
    assert.ok(longNote.length > 300);

    const gemini = new GeminiOutreachGenerator({
      apiKey: 'AIzaSyntheticSecretKey1234567890',
      model: 'gemini-2.5-flash',
      fetchFn: async () =>
        new Response('RESOURCE_EXHAUSTED with key AIzaSyntheticSecretKey1234567890', {
          status: 429,
        }),
    });

    const groq = createGroqOutreachGenerator({
      apiKey: 'gsk_SyntheticSecretKey1234567890',
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    linkedinConnectionNote: longNote,
                    linkedinDm: 'Hi! Quick note about the Backend Engineer opening at Acme.',
                    emailSubject: 'Backend Engineer — Acme Cloud Corp',
                    emailBody: 'Hello team,\n\nSharing my interest in the role.\n\nBest regards,',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    const fallback = new FallbackOutreachGenerator({
      generators: [
        { label: 'gemini:gemini-2.5-flash', generator: gemini },
        { label: 'groq:openai/gpt-oss-120b', generator: groq },
      ],
      onFallback: (info) => fallbackEvents.push(info),
    });

    const out = await fallback.generateOutreach({
      target: 'all',
      applicationUrl: 'https://careers.acme.example/jobs/1',
      jobDescription: 'Build resilient Node.js APIs.',
      allowedProfileDetails: { skills: [{ name: 'Node.js' }] },
    });

    assert.equal(out.provider, 'groq');
    assert.equal(out.model, 'openai/gpt-oss-120b');
    assert.ok(out.linkedinConnectionNote.length <= 300);
    assert.equal(fallbackEvents.length, 1);
    assert.equal(fallbackEvents[0].failedLabel, 'gemini:gemini-2.5-flash');
    assert.equal(fallbackEvents[0].nextLabel, 'groq:openai/gpt-oss-120b');
    assert.equal(
      String(fallbackEvents[0].detail ?? '').includes('AIzaSyntheticSecretKey1234567890'),
      false,
    );
  });

  it('persists JD from analysis, enforces ownership, and preserves sibling messages on single-target regeneration', async () => {
    const logger = silentLogger();
    const users = new Map();
    const tokens = new Map();
    const profiles = new Map();
    const analyses = new Map();
    const jobs = new Map();
    const generatorCalls = [];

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
    const jobAnalysisRepository = {
      async create(input) {
        const analysisId = new Types.ObjectId().toHexString();
        const rec = {
          analysisId,
          userId: input.userId,
          applicationUrl: input.applicationUrl,
          jobDescription: input.jobDescription ?? null,
          analysis: structuredClone(input.analysis),
          savedJobId: null,
          expiresAt: input.expiresAt.toISOString(),
          createdAt: new Date().toISOString(),
        };
        analyses.set(analysisId, rec);
        return structuredClone(rec);
      },
      async findByIdForUser(analysisId, userId) {
        const r = analyses.get(analysisId);
        return r && r.userId === userId ? structuredClone(r) : null;
      },
      async markSavedJob(analysisId, userId, jobId) {
        const r = analyses.get(analysisId);
        if (!r || r.userId !== userId) return null;
        r.savedJobId = jobId;
        return structuredClone(r);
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
        if (input.selectedResumeId !== undefined)
          entry.rec.selectedResumeId = input.selectedResumeId;
        if (input.outreach !== undefined) {
          entry.rec.outreach = input.outreach ? structuredClone(input.outreach) : undefined;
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

    const outreachGenerator = {
      async generateOutreach(input) {
        generatorCalls.push(structuredClone(input));
        if (input.target === 'linkedinConnectionNote') {
          return {
            linkedinConnectionNote: 'Regenerated concise connection note referencing Orion goals.',
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
          };
        }
        return {
          linkedinConnectionNote: 'Initial connection note.',
          linkedinDm: 'Initial LinkedIn DM tailored to Orion AI.',
          emailSubject: 'Interest in Full Stack Engineer at Orion AI',
          emailBody: 'Hi Orion team,\n\nExcited about workflow automation.\n\nBest,',
          provider: 'gemini',
          model: 'gemini-2.5-flash',
        };
      },
    };

    const jobAnalysisService = new JobAnalysisService({
      jobAnalyzer: {
        async analyzeJob() {
          return {
            companyName: 'Orion AI',
            roleTitle: 'Full Stack Engineer',
            companySize: '120 employees',
            fundingAndOutlook: 'Series A',
            reviewsAndRatings: '4.3/5 Glassdoor',
            onlinePresenceAndTrust: 'Strong official presence',
            companyOverviewAndGoals: 'Automating developer workflows globally.',
            recommendation: 'Strong Apply',
            score: 8.7,
            sources: [{ title: 'Orion', url: 'https://orion.example' }],
            groundedWithSearch: true,
            provider: 'gemini',
            model: 'gemini-2.5-flash',
            analyzedAt: new Date().toISOString(),
          };
        },
      },
      jobAnalysisRepository,
      savedJobRepository,
      logger,
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchPage: async () =>
        new Response(
          '<html><head><title>Full Stack Engineer — Orion AI</title></head><body>Build TypeScript and Node.js workflow tools.</body></html>',
          { status: 200, headers: { 'content-type': 'text/html' } },
        ),
    });

    const savedJobService = new SavedJobService({
      savedJobRepository,
      profileRepository,
      outreachGenerator,
      logger,
    });

    const tokenConfig = {
      accessSecret: 'synthetic-outreach-jwt-secret-32-chars-minimum',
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
      savedJobs: { savedJobService, jobAnalysisService },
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
          email: 'usera@example.test',
          password: 'SyntheticPassword123!',
          displayName: 'User A',
        }),
      });
      const cookieA = regA.headers.getSetCookie()[0].split(';')[0];
      const userAId = (await regA.json()).user.id;

      const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'userb@example.test',
          password: 'SyntheticPassword123!',
          displayName: 'User B',
        }),
      });
      const cookieB = regB.headers.getSetCookie()[0].split(';')[0];

      // Opt in ONLY skills for User A
      profiles.set(userAId, {
        ...makeSyntheticProfile({
          skills: {
            canShareWithAI: true,
            canUseForAnswerGeneration: true,
            requiresUserApproval: false,
          },
        }),
        userId: userAId,
      });

      const analyzeRes = await fetch(`${baseUrl}/api/v1/jobs/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ applicationUrl: 'https://orion.example/jobs/fullstack' }),
      });
      assert.equal(analyzeRes.status, 200);
      const { analysisId } = await analyzeRes.json();

      const saveRes = await fetch(`${baseUrl}/api/v1/jobs/from-analysis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ analysisId }),
      });
      assert.equal(saveRes.status, 201);
      const { job: savedJob } = await saveRes.json();
      assert.ok(savedJob.jobDescription.includes('Build TypeScript and Node.js workflow tools.'));

      // User B cannot generate outreach for User A's job
      const forbiddenRes = await fetch(
        `${baseUrl}/api/v1/jobs/${savedJob.jobId}/outreach/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieB },
          body: JSON.stringify({ target: 'all' }),
        },
      );
      assert.equal(forbiddenRes.status, 404);

      // Generate all 3 messages for User A
      const genAllRes = await fetch(`${baseUrl}/api/v1/jobs/${savedJob.jobId}/outreach/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({
          target: 'all',
          jobDescription: 'Custom edited JD: Scale Node.js services.',
        }),
      });
      assert.equal(genAllRes.status, 200);
      const { job: withOutreach } = await genAllRes.json();
      assert.equal(withOutreach.jobDescription, 'Custom edited JD: Scale Node.js services.');
      assert.equal(withOutreach.outreach.linkedinConnectionNote, 'Initial connection note.');
      assert.equal(withOutreach.outreach.linkedinDm, 'Initial LinkedIn DM tailored to Orion AI.');
      assert.equal(
        withOutreach.outreach.emailSubject,
        'Interest in Full Stack Engineer at Orion AI',
      );
      assert.deepEqual(withOutreach.outreach.usedProfileKeys, ['skills']);
      assert.deepEqual(generatorCalls[0].allowedProfileDetails, {
        skills: [{ name: 'Node.js' }, { name: 'TypeScript' }],
      });

      // Regenerate ONLY connection note — DM and email must be preserved
      const regenNoteRes = await fetch(
        `${baseUrl}/api/v1/jobs/${savedJob.jobId}/outreach/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieA },
          body: JSON.stringify({ target: 'linkedinConnectionNote' }),
        },
      );
      assert.equal(regenNoteRes.status, 200);
      const { job: afterRegen } = await regenNoteRes.json();
      assert.equal(
        afterRegen.outreach.linkedinConnectionNote,
        'Regenerated concise connection note referencing Orion goals.',
      );
      assert.equal(afterRegen.outreach.linkedinDm, 'Initial LinkedIn DM tailored to Orion AI.');
      assert.equal(afterRegen.outreach.emailSubject, 'Interest in Full Stack Engineer at Orion AI');
      assert.equal(afterRegen.outreach.provider, 'groq');

      // Validate persisted document shape against Mongoose SavedJobModel schema
      const doc = new SavedJobModel({
        userId: new Types.ObjectId(userAId),
        applicationUrl: afterRegen.applicationUrl,
        source: afterRegen.source,
        status: afterRegen.status,
        jobDescription: afterRegen.jobDescription,
        outreach: {
          ...afterRegen.outreach,
          generatedAt: new Date(afterRegen.outreach.generatedAt),
        },
      });
      assert.equal(doc.validateSync(), undefined);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
