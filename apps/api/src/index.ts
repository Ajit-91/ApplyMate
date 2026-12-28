import {
  FallbackInterviewPrepGenerator,
  FallbackJobAnalyzer,
  FallbackOutreachGenerator,
  FallbackSalaryPrepGenerator,
  FallbackStarPrepGenerator,
  FieldMappingService,
  GeminiAIProvider,
  GeminiInterviewPrepGenerator,
  GeminiJobAnalyzer,
  GeminiOutreachGenerator,
  GeminiSalaryPrepGenerator,
  GeminiStarPrepGenerator,
  TavilySearchClient,
  createGroqInterviewPrepGenerator,
  createGroqJobAnalyzer,
  createGroqOutreachGenerator,
  createGroqSalaryPrepGenerator,
  createGroqStarPrepGenerator,
  createOpenRouterInterviewPrepGenerator,
  createOpenRouterJobAnalyzer,
  createOpenRouterOutreachGenerator,
  createOpenRouterSalaryPrepGenerator,
  createOpenRouterStarPrepGenerator,
  type NamedInterviewPrepGenerator,
  type NamedJobAnalyzer,
  type NamedOutreachGenerator,
  type NamedSalaryPrepGenerator,
  type NamedStarPrepGenerator,
} from '@applymate/ai-provider';
import {
  MongooseJobAnalysisRepository,
  MongooseRefreshTokenRepository,
  MongooseResumeRepository,
  MongooseSavedJobRepository,
  MongooseTelegramRepository,
  MongooseUserProfileRepository,
  MongooseUserRepository,
  connectDatabase,
  disconnectDatabase,
  getDatabaseReadiness,
} from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { B2S3StorageClient } from '@applymate/storage';
import { assertProductionApiEnv, isB2Configured, parseApiEnv } from '@applymate/validation';
import { createApp } from './app.js';
import { AuthService } from './auth/auth.service.js';
import { BcryptPasswordHasher } from './auth/password.js';
import type { TokenConfig } from './auth/tokens.js';
import { JobAnalysisService } from './automation/job-analysis.service.js';
import { ExtensionService } from './extension/extension.service.js';
import { SavedJobService } from './jobs/saved-job.service.js';
import { ProfileService } from './profile/profile.service.js';
import { ResumeService } from './resumes/resume.service.js';
import { createTelegramBot, resolveTelegramMode } from './telegram/bot.js';
import { TelegramLinkService } from './telegram/telegram.service.js';

const APP_VERSION = '0.1.0';

async function main(): Promise<void> {
  const env = parseApiEnv(process.env);
  assertProductionApiEnv(env);

  const logger = createLogger({
    service: 'api',
    level: env.LOG_LEVEL,
  });

  const dbConfigured = Boolean(env.MONGODB_URI);
  if (env.MONGODB_URI) {
    try {
      await connectDatabase(env.MONGODB_URI);
      logger.info({ event: 'db.connected' }, 'Connected to MongoDB');
    } catch (error) {
      logger.error(
        {
          event: 'db.connect_failed',
          errorName: error instanceof Error ? error.name : 'UnknownError',
        },
        'Failed to connect to MongoDB',
      );
      if (env.NODE_ENV === 'production') {
        process.exit(1);
      }
    }
  } else {
    logger.warn({ event: 'db.not_configured' }, 'MONGODB_URI is not set; DB checks disabled');
  }

  const jwtSecret = env.JWT_ACCESS_SECRET;
  const phase1: Parameters<typeof createApp>[0]['phase1'] =
    dbConfigured && jwtSecret
      ? (() => {
          const tokenConfig: TokenConfig = {
            accessSecret: jwtSecret,
            accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
            refreshTtlSeconds: env.JWT_REFRESH_TTL_SECONDS,
            secureCookies: env.NODE_ENV === 'production',
          };
          return {
            authService: new AuthService({
              userRepository: new MongooseUserRepository(),
              refreshTokenRepository: new MongooseRefreshTokenRepository(),
              passwordHasher: new BcryptPasswordHasher(env.BCRYPT_COST),
              tokenConfig,
              logger,
            }),
            profileService: new ProfileService(new MongooseUserProfileRepository(), logger),
            tokenConfig,
            rateLimitWindowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
            rateLimitMax: env.AUTH_RATE_LIMIT_MAX,
          };
        })()
      : undefined;

  const storageConfigured = isB2Configured(env);
  const phase2: Parameters<typeof createApp>[0]['phase2'] =
    phase1 &&
    storageConfigured &&
    env.B2_ENDPOINT &&
    env.B2_BUCKET &&
    env.B2_KEY_ID &&
    env.B2_APPLICATION_KEY
      ? {
          resumeService: new ResumeService({
            resumeRepository: new MongooseResumeRepository(),
            storageClient: new B2S3StorageClient({
              endpoint: env.B2_ENDPOINT,
              bucket: env.B2_BUCKET,
              keyId: env.B2_KEY_ID,
              applicationKey: env.B2_APPLICATION_KEY,
              ...(env.B2_REGION ? { region: env.B2_REGION } : {}),
            }),
            logger,
            uploadUrlTtlSeconds: env.RESUME_UPLOAD_URL_TTL_SECONDS,
            downloadUrlTtlSeconds: env.RESUME_DOWNLOAD_URL_TTL_SECONDS,
          }),
        }
      : undefined;

  const jobAnalyzerList: NamedJobAnalyzer[] = [];
  const outreachGeneratorList: NamedOutreachGenerator[] = [];
  const interviewPrepGeneratorList: NamedInterviewPrepGenerator[] = [];
  const starPrepGeneratorList: NamedStarPrepGenerator[] = [];
  const salaryPrepGeneratorList: NamedSalaryPrepGenerator[] = [];
  const analyzerTimeoutMs = Math.max(env.GEMINI_TIMEOUT_MS, 25_000);
  const primaryGeminiModel = env.GEMINI_MODEL ?? 'gemini-2.5-flash';

  // 1. Primary: Gemini (default gemini-2.5-flash)
  if (env.GEMINI_API_KEY) {
    jobAnalyzerList.push({
      label: `gemini:${primaryGeminiModel}`,
      analyzer: new GeminiJobAnalyzer({
        apiKey: env.GEMINI_API_KEY,
        model: primaryGeminiModel,
        timeoutMs: analyzerTimeoutMs,
      }),
    });
    outreachGeneratorList.push({
      label: `gemini:${primaryGeminiModel}`,
      generator: new GeminiOutreachGenerator({
        apiKey: env.GEMINI_API_KEY,
        model: primaryGeminiModel,
        timeoutMs: analyzerTimeoutMs,
      }),
    });
    interviewPrepGeneratorList.push({
      label: `gemini:${primaryGeminiModel}`,
      generator: new GeminiInterviewPrepGenerator({
        apiKey: env.GEMINI_API_KEY,
        model: primaryGeminiModel,
        timeoutMs: analyzerTimeoutMs,
      }),
    });
    starPrepGeneratorList.push({
      label: `gemini:${primaryGeminiModel}`,
      generator: new GeminiStarPrepGenerator({
        apiKey: env.GEMINI_API_KEY,
        model: primaryGeminiModel,
        timeoutMs: analyzerTimeoutMs,
      }),
    });
    salaryPrepGeneratorList.push({
      label: `gemini:${primaryGeminiModel}`,
      generator: new GeminiSalaryPrepGenerator({
        apiKey: env.GEMINI_API_KEY,
        model: primaryGeminiModel,
        timeoutMs: analyzerTimeoutMs,
      }),
    });
  }

  // 2. Secondary: Groq (default openai/gpt-oss-120b)
  if (env.GROQ_API_KEY) {
    const groqAnalyzer = createGroqJobAnalyzer({
      apiKey: env.GROQ_API_KEY,
      ...(env.GROQ_MODEL ? { model: env.GROQ_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    jobAnalyzerList.push({ label: `groq:${groqAnalyzer.model}`, analyzer: groqAnalyzer });

    const groqOutreach = createGroqOutreachGenerator({
      apiKey: env.GROQ_API_KEY,
      ...(env.GROQ_MODEL ? { model: env.GROQ_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    outreachGeneratorList.push({ label: `groq:${groqOutreach.model}`, generator: groqOutreach });

    const groqInterviewPrep = createGroqInterviewPrepGenerator({
      apiKey: env.GROQ_API_KEY,
      ...(env.GROQ_MODEL ? { model: env.GROQ_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    interviewPrepGeneratorList.push({
      label: `groq:${groqInterviewPrep.model}`,
      generator: groqInterviewPrep,
    });

    const groqStarPrep = createGroqStarPrepGenerator({
      apiKey: env.GROQ_API_KEY,
      ...(env.GROQ_MODEL ? { model: env.GROQ_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    starPrepGeneratorList.push({
      label: `groq:${groqStarPrep.model}`,
      generator: groqStarPrep,
    });

    const groqSalaryPrep = createGroqSalaryPrepGenerator({
      apiKey: env.GROQ_API_KEY,
      ...(env.GROQ_MODEL ? { model: env.GROQ_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    salaryPrepGeneratorList.push({
      label: `groq:${groqSalaryPrep.model}`,
      generator: groqSalaryPrep,
    });
  }

  // 3. Last fallback(s): Gemini fallback models (e.g. gemini-2.5-flash-lite)
  if (env.GEMINI_API_KEY) {
    const fallbackModels = (env.GEMINI_FALLBACK_MODELS ?? '')
      .split(',')
      .map((m) => m.trim())
      .filter((m) => m.length > 0 && m !== primaryGeminiModel);
    for (const model of fallbackModels) {
      jobAnalyzerList.push({
        label: `gemini:${model}`,
        analyzer: new GeminiJobAnalyzer({
          apiKey: env.GEMINI_API_KEY,
          model,
          timeoutMs: analyzerTimeoutMs,
        }),
      });
      outreachGeneratorList.push({
        label: `gemini:${model}`,
        generator: new GeminiOutreachGenerator({
          apiKey: env.GEMINI_API_KEY,
          model,
          timeoutMs: analyzerTimeoutMs,
        }),
      });
      interviewPrepGeneratorList.push({
        label: `gemini:${model}`,
        generator: new GeminiInterviewPrepGenerator({
          apiKey: env.GEMINI_API_KEY,
          model,
          timeoutMs: analyzerTimeoutMs,
        }),
      });
      starPrepGeneratorList.push({
        label: `gemini:${model}`,
        generator: new GeminiStarPrepGenerator({
          apiKey: env.GEMINI_API_KEY,
          model,
          timeoutMs: analyzerTimeoutMs,
        }),
      });
      salaryPrepGeneratorList.push({
        label: `gemini:${model}`,
        generator: new GeminiSalaryPrepGenerator({
          apiKey: env.GEMINI_API_KEY,
          model,
          timeoutMs: analyzerTimeoutMs,
        }),
      });
    }
  }

  // Optional extra fallback: OpenRouter (:free) if configured
  if (env.OPENROUTER_API_KEY) {
    const orAnalyzer = createOpenRouterJobAnalyzer({
      apiKey: env.OPENROUTER_API_KEY,
      ...(env.OPENROUTER_MODEL ? { model: env.OPENROUTER_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    jobAnalyzerList.push({ label: `openrouter:${orAnalyzer.model}`, analyzer: orAnalyzer });

    const orOutreach = createOpenRouterOutreachGenerator({
      apiKey: env.OPENROUTER_API_KEY,
      ...(env.OPENROUTER_MODEL ? { model: env.OPENROUTER_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    outreachGeneratorList.push({ label: `openrouter:${orOutreach.model}`, generator: orOutreach });

    const orInterviewPrep = createOpenRouterInterviewPrepGenerator({
      apiKey: env.OPENROUTER_API_KEY,
      ...(env.OPENROUTER_MODEL ? { model: env.OPENROUTER_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    interviewPrepGeneratorList.push({
      label: `openrouter:${orInterviewPrep.model}`,
      generator: orInterviewPrep,
    });

    const orStarPrep = createOpenRouterStarPrepGenerator({
      apiKey: env.OPENROUTER_API_KEY,
      ...(env.OPENROUTER_MODEL ? { model: env.OPENROUTER_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    starPrepGeneratorList.push({
      label: `openrouter:${orStarPrep.model}`,
      generator: orStarPrep,
    });

    const orSalaryPrep = createOpenRouterSalaryPrepGenerator({
      apiKey: env.OPENROUTER_API_KEY,
      ...(env.OPENROUTER_MODEL ? { model: env.OPENROUTER_MODEL } : {}),
      timeoutMs: analyzerTimeoutMs,
    });
    salaryPrepGeneratorList.push({
      label: `openrouter:${orSalaryPrep.model}`,
      generator: orSalaryPrep,
    });
  }

  const outreachGenerator =
    outreachGeneratorList.length > 0
      ? new FallbackOutreachGenerator({
          generators: outreachGeneratorList,
          onFallback: ({ failedLabel, category, detail, nextLabel }) => {
            logger.warn(
              {
                failedLabel,
                category,
                ...(detail ? { detail } : {}),
                nextLabel,
                event: 'outreach.provider_fallback',
              },
              nextLabel
                ? 'Outreach provider failed, falling back to next provider'
                : 'Final outreach provider failed',
            );
          },
        })
      : undefined;

  const tavilyClient = env.TAVILY_API_KEY
    ? new TavilySearchClient({ apiKey: env.TAVILY_API_KEY })
    : undefined;

  const interviewPrepGenerator =
    interviewPrepGeneratorList.length > 0
      ? new FallbackInterviewPrepGenerator({
          generators: interviewPrepGeneratorList,
          ...(tavilyClient ? { webSearchClient: tavilyClient } : {}),
          onFallback: ({ failedLabel, category, detail, nextLabel }) => {
            logger.warn(
              {
                failedLabel,
                category,
                ...(detail ? { detail } : {}),
                nextLabel,
                event: 'interview_prep.provider_fallback',
              },
              nextLabel
                ? 'Interview prep provider failed, falling back to next provider'
                : 'Final interview prep provider failed',
            );
          },
        })
      : undefined;

  const jobAnalyzer =
    jobAnalyzerList.length > 0
      ? new FallbackJobAnalyzer({
          analyzers: jobAnalyzerList,
          ...(tavilyClient ? { webSearchClient: tavilyClient } : {}),
          onFallback: ({ failedLabel, category, detail, nextLabel }) => {
            logger.warn(
              {
                failedLabel,
                category,
                ...(detail ? { detail } : {}),
                nextLabel,
                event: 'job_analysis.provider_fallback',
              },
              nextLabel
                ? 'Job analysis provider failed, falling back to next provider'
                : 'Final job analysis provider failed',
            );
          },
        })
      : undefined;

  logger.info(
    {
      event: 'job_analysis.configured',
      tavilySearchEnabled: Boolean(tavilyClient),
      providers: jobAnalyzerList.map((entry) => entry.label),
    },
    'AI job analysis providers configured',
  );

  const savedJobRepository = new MongooseSavedJobRepository();
  const profileRepository = new MongooseUserProfileRepository();
  const starPrepGenerator =
    starPrepGeneratorList.length > 0
      ? new FallbackStarPrepGenerator({
          generators: starPrepGeneratorList,
          onFallback: ({ failedLabel, category, detail, nextLabel }) => {
            logger.warn(
              {
                failedLabel,
                category,
                ...(detail ? { detail } : {}),
                nextLabel,
                event: 'star_prep.provider_fallback',
              },
              nextLabel
                ? 'STAR prep provider failed, falling back to next provider'
                : 'Final STAR prep provider failed',
            );
          },
        })
      : undefined;

  const salaryPrepGenerator =
    salaryPrepGeneratorList.length > 0
      ? new FallbackSalaryPrepGenerator({
          generators: salaryPrepGeneratorList,
          ...(tavilyClient ? { webSearchClient: tavilyClient } : {}),
          onFallback: ({ failedLabel, category, detail, nextLabel }) => {
            logger.warn(
              {
                failedLabel,
                category,
                ...(detail ? { detail } : {}),
                nextLabel,
                event: 'salary_prep.provider_fallback',
              },
              nextLabel
                ? 'Salary prep provider failed, falling back to next provider'
                : 'Final salary prep provider failed',
            );
          },
        })
      : undefined;

  const savedJobService = new SavedJobService({
    savedJobRepository,
    resumeRepository: new MongooseResumeRepository(),
    profileRepository,
    ...(outreachGenerator ? { outreachGenerator } : {}),
    ...(interviewPrepGenerator ? { interviewPrepGenerator } : {}),
    ...(starPrepGenerator ? { starPrepGenerator } : {}),
    ...(salaryPrepGenerator ? { salaryPrepGenerator } : {}),
    logger,
  });

  const jobAnalysisService = new JobAnalysisService({
    ...(jobAnalyzer ? { jobAnalyzer } : {}),
    jobAnalysisRepository: new MongooseJobAnalysisRepository(),
    savedJobRepository,
    resumeRepository: new MongooseResumeRepository(),
    logger,
  });

  const telegramService = phase1
    ? new TelegramLinkService({
        repository: new MongooseTelegramRepository(),
        logger,
        linkTtlSeconds: env.TELEGRAM_LINK_TTL_SECONDS,
      })
    : undefined;

  const telegramBotMode = resolveTelegramMode(env);
  const telegramBot =
    phase1 && telegramService && env.TELEGRAM_BOT_TOKEN
      ? createTelegramBot({
          botToken: env.TELEGRAM_BOT_TOKEN,
          telegramService,
          jobAnalysisService,
          publicAppUrl: env.PUBLIC_APP_URL,
          logger,
        })
      : undefined;

  const telegramWebhookPath =
    telegramBot && telegramBotMode === 'webhook' && env.TELEGRAM_BOT_TOKEN
      ? `/bot${env.TELEGRAM_BOT_TOKEN}`
      : undefined;

  const telegram: Parameters<typeof createApp>[0]['telegram'] =
    phase1 && telegramService
      ? {
          telegramService,
          ...(telegramBot && telegramWebhookPath
            ? { bot: telegramBot, botWebhookPath: telegramWebhookPath }
            : {}),
        }
      : undefined;

  const mappingService = env.GEMINI_API_KEY
    ? new FieldMappingService({
        provider: new GeminiAIProvider({
          apiKey: env.GEMINI_API_KEY,
          ...(env.GEMINI_MODEL ? { model: env.GEMINI_MODEL } : {}),
          timeoutMs: env.GEMINI_TIMEOUT_MS,
          maxRetries: env.GEMINI_MAX_RETRIES,
        }),
        logger,
        confidenceThreshold: env.AI_MAPPING_CONFIDENCE_THRESHOLD,
      })
    : undefined;

  const extension: Parameters<typeof createApp>[0]['extension'] = phase1
    ? {
        extensionService: new ExtensionService({
          profileRepository: new MongooseUserProfileRepository(),
          resumeRepository: new MongooseResumeRepository(),
          ...(phase2 ? { resumeService: phase2.resumeService } : {}),
          savedJobRepository,
          ...(mappingService ? { mappingProvider: mappingService } : {}),
          logger,
        }),
      }
    : undefined;

  const allowedOrigins = [env.PUBLIC_APP_URL, env.API_BASE_URL];
  const app = createApp({
    logger,
    version: APP_VERSION,
    allowedOrigins,
    trustProxy: env.NODE_ENV === 'production' ? 1 : false,
    getDatabaseStatus: () => getDatabaseReadiness(dbConfigured),
    getStorageStatus: () => (storageConfigured ? 'ok' : 'not_configured'),
    ...(phase1 ? { phase1 } : {}),
    ...(phase2 ? { phase2 } : {}),
    ...(telegram ? { telegram } : {}),
    ...(phase1 ? { savedJobs: { savedJobService, jobAnalysisService } } : {}),
    ...(extension ? { extension } : {}),
  });

  const server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        nodeEnv: env.NODE_ENV,
        phase1Enabled: Boolean(phase1),
        phase2Enabled: Boolean(phase2),
        telegramBotEnabled: Boolean(telegramBot),
        ...(telegramBot ? { telegramBotMode } : {}),
      },
      'ApplyMate API started',
    );

    if (telegramBot && telegramWebhookPath) {
      const apiBase = env.API_BASE_URL.replace(/\/+$/, '');
      if (apiBase.startsWith('https://')) {
        void telegramBot.api
          .setWebhook(`${apiBase}${telegramWebhookPath}`, { drop_pending_updates: false })
          .then(() => {
            logger.info({ event: 'telegram.webhook.registered' }, 'Telegram webhook registered');
          })
          .catch((error: unknown) => {
            logger.error(
              {
                event: 'telegram.webhook.register_failed',
                errorName: error instanceof Error ? error.name : 'UnknownError',
              },
              'Failed to register Telegram webhook',
            );
          });
      } else {
        logger.warn(
          { event: 'telegram.webhook.skipped_non_https' },
          'API_BASE_URL is not https://; skipping automatic Telegram setWebhook call',
        );
      }
    } else if (telegramBot && telegramBotMode === 'polling') {
      void telegramBot
        .start({
          onStart: (botInfo) => {
            logger.info(
              { event: 'telegram.polling.active', username: botInfo.username },
              'Telegram bot polling active',
            );
          },
        })
        .catch((error: unknown) => {
          logger.error(
            {
              event: 'telegram.polling.failed',
              errorName: error instanceof Error ? error.name : 'UnknownError',
            },
            'Telegram bot polling failed',
          );
        });
    }
  });

  const shutdown = (signal: NodeJS.Signals) => {
    logger.info({ signal }, 'Shutting down ApplyMate API');
    if (telegramBot && telegramBotMode === 'polling') {
      void telegramBot.stop();
    }
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main();
