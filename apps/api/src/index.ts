import {
  MongooseAuditEventRepository,
  MongooseAutomationTaskRepository,
  MongooseRefreshTokenRepository,
  MongooseResumeRepository,
  MongooseTaskCheckpointRepository,
  MongooseTaskEventRepository,
  MongooseTelegramRepository,
  MongooseUserProfileRepository,
  MongooseUserRepository,
  connectDatabase,
  disconnectDatabase,
  getDatabaseReadiness,
} from '@applymate/database';
import { createLogger } from '@applymate/logger';
import { BullMqTaskQueueProducer } from '@applymate/queue';
import { B2S3StorageClient } from '@applymate/storage';
import { assertProductionApiEnv, isB2Configured, parseApiEnv } from '@applymate/validation';
import { createApp } from './app.js';
import { AuthService } from './auth/auth.service.js';
import { BcryptPasswordHasher } from './auth/password.js';
import type { TokenConfig } from './auth/tokens.js';
import { TaskService } from './automation/task.service.js';
import { ProfileService } from './profile/profile.service.js';
import { ResumeService } from './resumes/resume.service.js';
import { ReviewService } from './review/review.service.js';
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
    await connectDatabase(env.MONGODB_URI);
    logger.info({ event: 'db.connected' }, 'Connected to MongoDB');
  } else {
    logger.warn(
      { event: 'db.not_configured' },
      'MONGODB_URI is not set; auth and profile endpoints are disabled',
    );
  }

  let phase1: Parameters<typeof createApp>[0]['phase1'];
  if (env.MONGODB_URI && env.JWT_ACCESS_SECRET) {
    const tokenConfig: TokenConfig = {
      accessSecret: env.JWT_ACCESS_SECRET,
      accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
      refreshTtlSeconds: env.JWT_REFRESH_TTL_SECONDS,
      secureCookies: env.NODE_ENV === 'production',
    };

    const userRepository = new MongooseUserRepository();
    const refreshTokenRepository = new MongooseRefreshTokenRepository();
    const profileRepository = new MongooseUserProfileRepository();
    const passwordHasher = new BcryptPasswordHasher(env.BCRYPT_COST);

    phase1 = {
      authService: new AuthService({
        userRepository,
        refreshTokenRepository,
        passwordHasher,
        tokenConfig,
        logger,
      }),
      profileService: new ProfileService(profileRepository, logger),
      tokenConfig,
      rateLimitWindowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
      rateLimitMax: env.AUTH_RATE_LIMIT_MAX,
    };
  } else if (env.MONGODB_URI && !env.JWT_ACCESS_SECRET) {
    logger.warn(
      { event: 'auth.not_configured' },
      'JWT_ACCESS_SECRET is not set; auth and profile endpoints are disabled',
    );
  }

  let phase2: Parameters<typeof createApp>[0]['phase2'];
  const storageConfigured = isB2Configured(env);
  if (phase1 && env.B2_ENDPOINT && env.B2_BUCKET && env.B2_KEY_ID && env.B2_APPLICATION_KEY) {
    const storageClient = new B2S3StorageClient({
      endpoint: env.B2_ENDPOINT,
      bucket: env.B2_BUCKET,
      keyId: env.B2_KEY_ID,
      applicationKey: env.B2_APPLICATION_KEY,
      ...(env.B2_REGION ? { region: env.B2_REGION } : {}),
    });
    phase2 = {
      resumeService: new ResumeService({
        resumeRepository: new MongooseResumeRepository(),
        storageClient,
        logger,
        uploadUrlTtlSeconds: env.RESUME_UPLOAD_URL_TTL_SECONDS,
        downloadUrlTtlSeconds: env.RESUME_DOWNLOAD_URL_TTL_SECONDS,
      }),
    };
  } else if (phase1 && !storageConfigured) {
    logger.warn(
      { event: 'storage.not_configured' },
      'Backblaze B2 environment variables are incomplete; resume endpoints are disabled',
    );
  }

  const phase7: Parameters<typeof createApp>[0]['phase7'] = phase1
    ? {
        reviewService: new ReviewService({
          taskRepository: new MongooseAutomationTaskRepository(),
          checkpointRepository: new MongooseTaskCheckpointRepository(),
          auditRepository: new MongooseAuditEventRepository(),
          logger,
        }),
      }
    : undefined;

  const queueProducer = env.REDIS_URL ? new BullMqTaskQueueProducer(env.REDIS_URL) : undefined;
  const phase8: Parameters<typeof createApp>[0]['phase8'] = phase1
    ? {
        taskService: new TaskService({
          taskRepository: new MongooseAutomationTaskRepository(),
          resumeRepository: new MongooseResumeRepository(),
          profileRepository: new MongooseUserProfileRepository(),
          checkpointRepository: new MongooseTaskCheckpointRepository(),
          eventRepository: new MongooseTaskEventRepository(),
          ...(queueProducer ? { queueProducer } : {}),
          logger,
        }),
        telegramService: new TelegramLinkService({
          repository: new MongooseTelegramRepository(),
          logger,
          linkTtlSeconds: env.TELEGRAM_LINK_TTL_SECONDS,
        }),
        ...(env.WORKER_SERVICE_TOKEN ? { workerServiceToken: env.WORKER_SERVICE_TOKEN } : {}),
        ...(env.TELEGRAM_SERVICE_TOKEN ? { telegramServiceToken: env.TELEGRAM_SERVICE_TOKEN } : {}),
      }
    : undefined;

  const allowedOrigins = [env.PUBLIC_APP_URL, env.API_BASE_URL];
  const app = createApp({
    logger,
    version: APP_VERSION,
    allowedOrigins,
    getDatabaseStatus: () => getDatabaseReadiness(dbConfigured),
    getStorageStatus: () => (storageConfigured ? 'ok' : 'not_configured'),
    ...(phase1 ? { phase1 } : {}),
    ...(phase2 ? { phase2 } : {}),
    ...(phase7 ? { phase7 } : {}),
    ...(phase8 ? { phase8 } : {}),
  });

  const server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        nodeEnv: env.NODE_ENV,
        phase1Enabled: Boolean(phase1),
        phase2Enabled: Boolean(phase2),
      },
      'ApplyMate API started',
    );
  });

  const shutdown = (signal: NodeJS.Signals) => {
    logger.info({ signal }, 'Shutting down ApplyMate API');
    server.close(async () => {
      if (queueProducer) {
        await queueProducer.close();
      }
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main();
