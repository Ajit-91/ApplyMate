import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import {
  FallbackJobAnalyzer,
  GeminiJobAnalyzer,
  TavilySearchClient,
  createGroqJobAnalyzer,
  createOpenRouterJobAnalyzer,
  extractSafeErrorDetail,
  inferCompanySearchHint,
} from '@applymate/ai-provider';
import { JobAnalysisModel, SavedJobModel } from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { createApp } from '../../apps/api/dist/app.js';
import { AuthService } from '../../apps/api/dist/auth/auth.service.js';
import { BcryptPasswordHasher } from '../../apps/api/dist/auth/password.js';
import {
  JobAnalysisService,
  extractJobPageMetadataFromHtml,
} from '../../apps/api/dist/automation/job-analysis.service.js';
import { SavedJobService } from '../../apps/api/dist/jobs/saved-job.service.js';
import { ProfileService } from '../../apps/api/dist/profile/profile.service.js';
import { formatJobAnalysisMessage } from '../../apps/telegram-bot/dist/bot.js';

function silentLogger() {
  return createLogger({
    service: 'job-analysis-test',
    level: 'silent',
    destination: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
  });
}

describe('AI Job Analysis & SavedJob schema (Option B)', () => {
  it('calls Gemini with google_search grounding, header API key, safe source filtering, and tool fallback', async () => {
    const calls = [];
    const analyzer = new GeminiJobAnalyzer({
      apiKey: 'synthetic-gemini-key',
      model: 'gemini-2.5-flash',
      fetchFn: async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: [
                        'Here is the analysis:',
                        '```json',
                        JSON.stringify({
                          companyName: 'Acme Cloud Corp',
                          roleTitle: 'Senior Backend Engineer',
                          companySize: 'Around 450 employees across India and the US.',
                          fundingAndOutlook:
                            'Series C ($65M raised). Growing ARR, reasonably stable to join.',
                          reviewsAndRatings:
                            'Glassdoor ~4.1/5, AmbitionBox ~3.9/5; strong WLB, moderate pay.',
                          onlinePresenceAndTrust:
                            'Active official site, verified LinkedIn, press coverage. No scam signals.',
                          companyOverviewAndGoals:
                            'Builds developer observability tools focused on multi-cloud reliability.',
                          recommendation: 'Apply — solid mid-stage product company.',
                          score: 8.24,
                        }),
                        '```',
                      ].join('\n'),
                    },
                  ],
                },
                groundingMetadata: {
                  groundingChunks: [
                    { web: { title: 'Glassdoor', uri: 'https://www.glassdoor.com/acme' } },
                    { web: { title: 'Unsafe', uri: 'javascript:alert(1)' } },
                    { web: { title: 'Dup', uri: 'https://www.glassdoor.com/acme' } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const result = await analyzer.analyzeJob({
      applicationUrl: 'https://careers.acme.example/jobs/42',
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url.includes('synthetic-gemini-key'), false);
    assert.equal(calls[0].init.headers['x-goog-api-key'], 'synthetic-gemini-key');
    const sentBody = JSON.parse(calls[0].init.body);
    assert.deepEqual(sentBody.tools, [{ google_search: {} }]);
    assert.equal(result.companyName, 'Acme Cloud Corp');
    assert.equal(result.score, 8.2);
    assert.equal(result.groundedWithSearch, true);
    assert.deepEqual(result.sources, [
      { title: 'Glassdoor', url: 'https://www.glassdoor.com/acme' },
    ]);

    // Fallback when google_search tool is rejected
    let attempt = 0;
    const fallbackAnalyzer = new GeminiJobAnalyzer({
      apiKey: 'synthetic-gemini-key',
      fetchFn: async () => {
        attempt += 1;
        if (attempt === 1) {
          return new Response('google_search tool not supported', { status: 400 });
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        companyName: 'Beta Labs',
                        roleTitle: 'Software Engineer',
                        companySize: 'Unknown public headcount.',
                        fundingAndOutlook: 'No verified funding data.',
                        reviewsAndRatings: 'Insufficient public reviews.',
                        onlinePresenceAndTrust: 'Official site present; verify recruiter email.',
                        companyOverviewAndGoals: 'Early-stage SaaS startup.',
                        recommendation: 'Apply with Caution — research further in interview.',
                        score: 6,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    const fallbackRes = await fallbackAnalyzer.analyzeJob({
      applicationUrl: 'https://beta.example/careers',
    });
    assert.equal(attempt, 2);
    assert.equal(fallbackRes.groundedWithSearch, false);
    assert.equal(fallbackRes.companyName, 'Beta Labs');

    // Fallback when google_search grounding returns 429 quota exhausted on free-tier keys
    let quotaAttempt = 0;
    const quotaFallbackAnalyzer = new GeminiJobAnalyzer({
      apiKey: 'synthetic-gemini-key',
      fetchFn: async () => {
        quotaAttempt += 1;
        if (quotaAttempt === 1) {
          return new Response('RESOURCE_EXHAUSTED: quota exceeded for google_search', {
            status: 429,
          });
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        companyName: 'CityMall',
                        roleTitle: 'Backend Engineer SDE III',
                        companySize: 'Mid-sized startup (verify live headcount).',
                        fundingAndOutlook: 'Venture-backed; verify latest funding round.',
                        reviewsAndRatings: 'Check AmbitionBox/Glassdoor directly.',
                        onlinePresenceAndTrust: 'Uses Freshteam careers portal.',
                        companyOverviewAndGoals: 'Social e-commerce platform in India.',
                        recommendation: 'Apply with Caution — verify live reviews manually.',
                        score: 7.0,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    const quotaFallbackRes = await quotaFallbackAnalyzer.analyzeJob({
      applicationUrl: 'https://citymall.freshteam.com/jobs/123',
    });
    assert.equal(quotaAttempt, 2);
    assert.equal(quotaFallbackRes.groundedWithSearch, false);
    assert.equal(quotaFallbackRes.companyName, 'CityMall');

    // Still surfaces 429 when BOTH grounded and ungrounded calls hit quota limits
    let bothQuotaAttempts = 0;
    const fullyExhaustedAnalyzer = new GeminiJobAnalyzer({
      apiKey: 'synthetic-gemini-key',
      fetchFn: async () => {
        bothQuotaAttempts += 1;
        return new Response('RESOURCE_EXHAUSTED: quota exceeded', { status: 429 });
      },
    });
    await assert.rejects(
      () =>
        fullyExhaustedAnalyzer.analyzeJob({
          applicationUrl: 'https://example.com/jobs/1',
        }),
      (err) => err.category === 'QUOTA_EXHAUSTED' && err.message.includes('Google AI Studio'),
    );
    assert.equal(bothQuotaAttempts, 2);
  });

  it('uses Tavily free web search and falls back Gemini -> Gemini Lite -> Groq/OpenRouter cleanly', async () => {
    assert.equal(
      inferCompanySearchHint({
        applicationUrl:
          'https://citymall.freshteam.com/jobs/wRX0jtUqbsww/backend-engineer-sde-iii-nodejs',
      }),
      'citymall',
    );
    assert.equal(
      inferCompanySearchHint({
        applicationUrl: 'https://boards.greenhouse.io/stripe/jobs/12345',
      }),
      'stripe',
    );
    // Job board siteName must NOT shadow the actual hiring company slug/JSON-LD
    assert.equal(
      inferCompanySearchHint({
        applicationUrl: 'https://jobsfrontrunner.com/jobs/altraize-node-js-developer-1nq2u',
        pageMetadata: {
          siteName: 'Frontrunner Jobs',
          title: 'Node JS Developer | Frontrunner Jobs',
        },
      }),
      'altraize',
    );
    assert.equal(
      inferCompanySearchHint({
        applicationUrl: 'https://jobsfrontrunner.com/jobs/altraize-node-js-developer-1nq2u',
        pageMetadata: {
          hiringCompany: 'Altraize',
          siteName: 'Frontrunner Jobs',
          title: 'Node JS Developer | Frontrunner Jobs',
        },
      }),
      'Altraize',
    );

    const jsonLdMeta = extractJobPageMetadataFromHtml(
      '<html><head><meta property="og:site_name" content="Frontrunner Jobs" /><script type="application/ld+json">{"@type":"JobPosting","hiringOrganization":{"@type":"Organization","name":"Altraize"}}</script></head><body>Node JS Developer</body></html>',
    );
    assert.equal(jsonLdMeta.hiringCompany, 'Altraize');
    assert.equal(jsonLdMeta.siteName, 'Frontrunner Jobs');

    const tavilyCalls = [];
    const tavily = new TavilySearchClient({
      apiKey: 'synthetic-tavily-key',
      fetchFn: async (url, init) => {
        tavilyCalls.push({ url: String(url), init });
        return new Response(
          JSON.stringify({
            results: [
              {
                title: 'CityMall on Glassdoor',
                url: 'https://www.glassdoor.co.in/citymall',
                content: 'Rated 3.6/5 across employee reviews.',
              },
              {
                title: 'Bad link',
                url: 'javascript:alert(1)',
                content: 'ignore me',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const geminiSentBodies = [];
    const geminiPrimary = new GeminiJobAnalyzer({
      apiKey: 'synthetic-gemini-key',
      model: 'gemini-2.5-flash',
      fetchFn: async (_url, init) => {
        geminiSentBodies.push(JSON.parse(init.body));
        return new Response('RESOURCE_EXHAUSTED: quota exceeded', { status: 429 });
      },
    });

    const groqCalls = [];
    const groq = createGroqJobAnalyzer({
      apiKey: 'synthetic-groq-key',
      fetchFn: async (url, init) => {
        groqCalls.push({ url: String(url), init });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    companyName: 'CityMall',
                    roleTitle: 'Backend Engineer SDE III',
                    companySize: '500–1000 employees in India.',
                    fundingAndOutlook: 'Series C funded social commerce company.',
                    reviewsAndRatings: 'Glassdoor ~3.6/5 based on Tavily snippet.',
                    onlinePresenceAndTrust: 'Active Freshteam portal and press coverage.',
                    companyOverviewAndGoals: 'Community group-buying platform for Tier 2/3 India.',
                    recommendation: 'Apply — solid backend scale; check recent WLB reviews.',
                    score: '7.4/10',
                    extraNote: 'harmless extra field ignored by normalizer',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const fallbackEvents = [];
    const composite = new FallbackJobAnalyzer({
      webSearchClient: tavily,
      analyzers: [
        { label: 'gemini:gemini-2.5-flash', analyzer: geminiPrimary },
        { label: 'groq:openai/gpt-oss-120b', analyzer: groq },
      ],
      onFallback: (info) => fallbackEvents.push(info),
    });

    const res = await composite.analyzeJob({
      applicationUrl: 'https://citymall.freshteam.com/jobs/123',
    });

    // Tavily ran 3 targeted queries (including LinkedIn company search) with Bearer header
    assert.equal(tavilyCalls.length, 3);
    assert.ok(JSON.parse(tavilyCalls[0].init.body).query.includes('site:linkedin.com/company'));
    assert.equal(tavilyCalls[0].init.headers.Authorization, 'Bearer synthetic-tavily-key');
    assert.equal(tavilyCalls[0].url.includes('synthetic-tavily-key'), false);

    // Gemini skipped google_search tool and enabled strict JSON mode with Tavily snippets
    assert.equal(geminiSentBodies.length, 1);
    assert.equal(geminiSentBodies[0].tools, undefined);
    assert.equal(geminiSentBodies[0].generationConfig.responseMimeType, 'application/json');

    // Fell back to Groq (default openai/gpt-oss-120b) with Tavily verified sources attached
    assert.equal(groqCalls.length, 1);
    assert.equal(groqCalls[0].init.headers.Authorization, 'Bearer synthetic-groq-key');
    assert.equal(res.provider, 'groq');
    assert.equal(res.model, 'openai/gpt-oss-120b');
    assert.equal(res.score, 7.4);
    assert.equal(res.groundedWithSearch, true);
    assert.equal(res.companySourcesFound, true);
    assert.deepEqual(res.sources, [
      {
        title: 'CityMall on Glassdoor',
        url: 'https://www.glassdoor.co.in/citymall',
        kind: 'company',
      },
    ]);

    // When only job-board platform results come back, companySourcesFound is explicitly false
    const platformOnlyTavily = new TavilySearchClient({
      apiKey: 'synthetic-tavily-key',
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            results: [
              {
                title: 'Frontrunner Jobs | LinkedIn',
                url: 'https://www.linkedin.com/company/frontrunner-jobs',
                content: 'Job platform connecting engineers.',
              },
              {
                title: 'Maya Research | LinkedIn',
                url: 'https://www.linkedin.com/company/maya-research',
                content: 'Similar pages: Altraize, Acme Corp.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    const platformCtx = await platformOnlyTavily.searchCompanyForJob({
      applicationUrl: 'https://jobsfrontrunner.com/jobs/altraize-node-js-developer-1nq2u',
      pageMetadata: { hiringCompany: 'Altraize', siteName: 'Frontrunner Jobs' },
    });
    assert.equal(platformCtx.companyHint, 'Altraize');
    assert.equal(platformCtx.companySourcesFound, false);
    assert.equal(platformCtx.sources.length, 1);
    assert.equal(platformCtx.sources[0].kind, 'platform');
    assert.equal(fallbackEvents.length, 1);
    assert.equal(fallbackEvents[0].failedLabel, 'gemini:gemini-2.5-flash');
    assert.equal(fallbackEvents[0].nextLabel, 'groq:openai/gpt-oss-120b');
    assert.ok(fallbackEvents[0].detail.includes('HTTP 429'));

    // Key redaction in error details
    const redactedDetail = extractSafeErrorDetail(
      400,
      JSON.stringify({ error: { message: 'Bad key AIzaSySecret1234567890 and gsk_abcd1234' } }),
    );
    assert.equal(redactedDetail.includes('AIzaSySecret1234567890'), false);
    assert.equal(redactedDetail.includes('gsk_abcd1234'), false);
    assert.equal(redactedDetail.includes('[KEY]'), true);

    // OpenRouter factory targets OpenRouter endpoint and defaults to openrouter/free
    const openRouter = createOpenRouterJobAnalyzer({
      apiKey: 'synthetic-or-key',
      fetchFn: async (url) => {
        assert.equal(String(url), 'https://openrouter.ai/api/v1/chat/completions');
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    companyName: 'CityMall',
                    roleTitle: 'SDE III',
                    companySize: '500+',
                    fundingAndOutlook: 'Funded',
                    reviewsAndRatings: '3.6/5',
                    onlinePresenceAndTrust: 'Legit',
                    companyOverviewAndGoals: 'Social commerce',
                    recommendation: 'Apply',
                    score: 7.5,
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    const orRes = await openRouter.analyzeJob({
      applicationUrl: 'https://citymall.freshteam.com/jobs/123',
    });
    assert.equal(orRes.provider, 'openrouter');
    assert.equal(orRes.model, 'openrouter/free');
    assert.equal(orRes.groundedWithSearch, false);
  });

  it('validates clean SavedJobModel schema without Playwright fields and JobAnalysisModel', async () => {
    const meta = extractJobPageMetadataFromHtml(
      '<html><head><title>Backend Engineer — Acme</title><meta name="description" content="Join Acme Cloud" /><script>alert(1)</script><style>body{color:red}</style></head><body><h1>Backend Engineer</h1><p>Build APIs.</p></body></html>',
    );
    assert.equal(meta.title, 'Backend Engineer — Acme');
    assert.equal(meta.description, 'Join Acme Cloud');
    assert.equal(meta.textSnippet.includes('alert(1)'), false);

    const sampleAnalysis = {
      companyName: 'Acme Cloud Corp',
      roleTitle: 'Backend Engineer',
      companySize: '300 employees',
      fundingAndOutlook: 'Series B',
      reviewsAndRatings: '4.1/5 on Glassdoor',
      onlinePresenceAndTrust: 'Verified LinkedIn and site',
      companyOverviewAndGoals: 'Developer tooling',
      recommendation: 'Apply',
      score: 8.5,
      sources: [{ title: 'Glassdoor', url: 'https://glassdoor.example/acme' }],
      groundedWithSearch: true,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      analyzedAt: new Date(),
    };

    const analysisDoc = new JobAnalysisModel({
      userId: new Types.ObjectId(),
      applicationUrl: 'https://careers.acme.example/jobs/1',
      analysis: sampleAnalysis,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await assert.doesNotReject(() => analysisDoc.validate());

    const savedJobDoc = new SavedJobModel({
      userId: new Types.ObjectId(),
      applicationUrl: 'https://careers.acme.example/jobs/1',
      source: 'web',
      status: 'SAVED',
      notes: 'Ask about platform team',
      jobAnalysis: sampleAnalysis,
    });
    await assert.doesNotReject(() => savedJobDoc.validate());
    const paths = Object.keys(SavedJobModel.schema.paths);
    assert.equal(paths.includes('workerId'), false);
    assert.equal(paths.includes('browserSessionId'), false);
    assert.equal(paths.includes('reviewVersion'), false);
    assert.equal(SavedJobModel.collection.name, 'saved_jobs');
  });

  it('supports analyze -> save to saved_jobs -> list/update/delete across Web & Telegram with user isolation', async () => {
    const logger = silentLogger();
    const usersById = new Map();
    const usersByEmail = new Map();
    const tokensByHash = new Map();
    const analyses = new Map();
    const jobs = new Map();
    const tgToUser = new Map();

    const userRepository = {
      async create(input) {
        const id = new Types.ObjectId().toHexString();
        const now = new Date().toISOString();
        const rec = { id, ...input, status: 'active', createdAt: now, updatedAt: now };
        usersById.set(id, rec);
        usersByEmail.set(input.email, rec);
        const { passwordHash: _h, ...pub } = rec;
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
        return usersByEmail.get(email) ?? null;
      },
    };
    const refreshTokenRepository = {
      async create(input) {
        const r = {
          id: new Types.ObjectId().toHexString(),
          ...input,
          revokedAt: null,
          replacedByTokenHash: null,
          createdAt: new Date(),
        };
        tokensByHash.set(r.tokenHash, r);
        return r;
      },
      async findByTokenHash(h) {
        return tokensByHash.get(h) ?? null;
      },
      async markRotated() {
        return true;
      },
      async revokeFamily() {
        return 0;
      },
    };
    const profileRepository = {
      async findByUserId() {
        return null;
      },
      async upsertByUserId(_u, i) {
        return i;
      },
    };
    const jobAnalysisRepository = {
      async create(input) {
        const analysisId = new Types.ObjectId().toHexString();
        const rec = {
          analysisId,
          userId: input.userId,
          applicationUrl: input.applicationUrl,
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
      async listByUser(userId, options) {
        return [...jobs.values()]
          .filter(
            (e) => e.userId === userId && (!options?.status || e.rec.status === options.status),
          )
          .map((e) => structuredClone(e.rec));
      },
      async updateForUser(jobId, userId, input) {
        const entry = jobs.get(jobId);
        if (!entry || entry.userId !== userId) return null;
        if (input.status !== undefined) entry.rec.status = input.status;
        if (input.notes !== undefined) entry.rec.notes = input.notes;
        if (input.selectedResumeId !== undefined)
          entry.rec.selectedResumeId = input.selectedResumeId;
        if (input.appliedAt !== undefined) {
          entry.rec.appliedAt = input.appliedAt ? input.appliedAt.toISOString() : null;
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

    const jobAnalysisService = new JobAnalysisService({
      jobAnalyzer: {
        async analyzeJob() {
          return {
            companyName: 'Orion AI',
            roleTitle: 'Full Stack Engineer',
            companySize: '120 employees',
            fundingAndOutlook: 'Series A ($20M)',
            reviewsAndRatings: '4.3/5 Glassdoor',
            onlinePresenceAndTrust: 'Strong official presence',
            companyOverviewAndGoals: 'AI workflow automation',
            recommendation: 'Strong Apply',
            score: 8.7,
            sources: [{ title: 'Crunchbase', url: 'https://www.crunchbase.com/orion-ai' }],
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
        new Response('<title>Full Stack Engineer — Orion AI</title>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    });

    const savedJobService = new SavedJobService({ savedJobRepository, logger });

    const tokenConfig = {
      accessSecret: 'synthetic-job-analysis-jwt-secret-32-chars-min',
      accessTtlSeconds: 900,
      refreshTtlSeconds: 604800,
      secureCookies: false,
    };

    const app = createApp({
      logger,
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
      savedJobs: { savedJobService, jobAnalysisService },
      telegram: {
        jobAnalysisService,
        telegramService: {
          async resolveUserIdByTelegramId(tgId) {
            const uid = tgToUser.get(tgId);
            if (!uid) throw new Error('not linked');
            return uid;
          },
        },
        telegramServiceToken: 'synthetic-tg-service-token',
      },
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const regA = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'analyzer-a@example.test',
          password: 'SyntheticPassword!123',
          displayName: 'User A',
        }),
      });
      const userAId = (await regA.json()).user.id;
      const cookieA = regA.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      tgToUser.set('123456', userAId);

      const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'analyzer-b@example.test',
          password: 'SyntheticPassword!456',
          displayName: 'User B',
        }),
      });
      const cookieB = regB.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');

      // Analyze does NOT save yet
      const analyzeRes = await fetch(`${baseUrl}/api/v1/jobs/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ applicationUrl: 'https://careers.orion.example/jobs/99' }),
      });
      assert.equal(analyzeRes.status, 200);
      const analyzeBody = await analyzeRes.json();
      assert.equal(jobs.size, 0);

      const tgText = formatJobAnalysisMessage(analyzeBody);
      assert.ok(tgText.includes('8.7/10'));
      assert.ok(tgText.includes('1. Size:'));
      assert.ok(tgText.includes('6. Recommendation:'));

      // User B cannot save User A's analysis
      const hijackRes = await fetch(`${baseUrl}/api/v1/jobs/from-analysis`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieB,
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ analysisId: analyzeBody.analysisId }),
      });
      assert.equal(hijackRes.status, 404);

      // Save via Web API -> SAVED job in saved_jobs
      const saveRes = await fetch(`${baseUrl}/api/v1/jobs/from-analysis`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ analysisId: analyzeBody.analysisId }),
      });
      assert.equal(saveRes.status, 201);
      const saveBody = await saveRes.json();
      assert.equal(saveBody.alreadySaved, false);
      assert.equal(saveBody.job.status, 'SAVED');
      assert.equal(saveBody.job.source, 'web');
      assert.equal(saveBody.job.jobAnalysis.companyName, 'Orion AI');

      // Idempotent re-save
      const saveAgain = await fetch(`${baseUrl}/api/v1/jobs/from-analysis`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ analysisId: analyzeBody.analysisId }),
      });
      assert.equal(saveAgain.status, 200);
      assert.equal((await saveAgain.json()).alreadySaved, true);

      // User B cannot read or update User A's saved job
      const bRead = await fetch(`${baseUrl}/api/v1/jobs/${saveBody.job.jobId}`, {
        headers: { Cookie: cookieB },
      });
      assert.equal(bRead.status, 404);

      // User A updates status -> APPLIED (auto-sets appliedAt) and notes
      const patchRes = await fetch(`${baseUrl}/api/v1/jobs/${saveBody.job.jobId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({ status: 'APPLIED', notes: 'Applied via Chrome extension' }),
      });
      assert.equal(patchRes.status, 200);
      const patchedJob = (await patchRes.json()).job;
      assert.equal(patchedJob.status, 'APPLIED');
      assert.equal(patchedJob.notes, 'Applied via Chrome extension');
      assert.ok(patchedJob.appliedAt);

      // Filter list by status
      const listApplied = await fetch(`${baseUrl}/api/v1/jobs?status=APPLIED`, {
        headers: { Cookie: cookieA },
      });
      assert.equal(listApplied.status, 200);
      assert.equal((await listApplied.json()).jobs.length, 1);

      // Telegram internal analyze + save flow
      const unauthTg = await fetch(`${baseUrl}/api/v1/internal/telegram/analyze-job`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegramUserId: '123456',
          applicationUrl: 'https://careers.orion.example/jobs/100',
        }),
      });
      assert.equal(unauthTg.status, 401);

      const tgAnalyze = await fetch(`${baseUrl}/api/v1/internal/telegram/analyze-job`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-service-token': 'synthetic-tg-service-token',
        },
        body: JSON.stringify({
          telegramUserId: '123456',
          applicationUrl: 'https://careers.orion.example/jobs/100',
        }),
      });
      assert.equal(tgAnalyze.status, 200);
      const tgAnalyzeBody = await tgAnalyze.json();

      const tgSave = await fetch(`${baseUrl}/api/v1/internal/telegram/save-analyzed-job`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-service-token': 'synthetic-tg-service-token',
        },
        body: JSON.stringify({
          telegramUserId: '123456',
          analysisId: tgAnalyzeBody.analysisId,
        }),
      });
      assert.equal(tgSave.status, 201);
      const tgSaveBody = await tgSave.json();
      assert.equal(tgSaveBody.job.status, 'SAVED');
      assert.equal(tgSaveBody.job.source, 'telegram');

      // Delete saved job
      const delRes = await fetch(`${baseUrl}/api/v1/jobs/${saveBody.job.jobId}`, {
        method: 'DELETE',
        headers: { Cookie: cookieA, Origin: 'http://localhost:5173' },
      });
      assert.equal(delRes.status, 200);
      assert.equal((await delRes.json()).deleted, true);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
