import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Logger } from '@applymate/logger';
import type {
  HealthResponse,
  ReadinessCheckStatus,
  ReadinessResponse,
} from '@applymate/shared-types';
import { createRequireAuthMiddleware } from './auth/auth.middleware.js';
import { createAuthRouter } from './auth/auth.router.js';
import type { AuthService } from './auth/auth.service.js';
import type { TokenConfig } from './auth/tokens.js';
import type { JobAnalysisService } from './automation/job-analysis.service.js';
import { createExtensionRouter } from './extension/extension.router.js';
import type { ExtensionService } from './extension/extension.service.js';
import { AppError, getRequestId, sendError } from './http/errors.js';
import { createSavedJobRouter } from './jobs/saved-job.router.js';
import type { SavedJobService } from './jobs/saved-job.service.js';
import {
  createCorsMiddleware,
  createCsrfOriginMiddleware,
  securityHeadersMiddleware,
} from './middleware/security.js';
import { createProfileRouter } from './profile/profile.router.js';
import type { ProfileService } from './profile/profile.service.js';
import { createResumeRouter } from './resumes/resume.router.js';
import type { ResumeService } from './resumes/resume.service.js';
import {
  createTelegramInternalRouter,
  createTelegramUserRouter,
} from './telegram/telegram.router.js';
import type { TelegramLinkService } from './telegram/telegram.service.js';

export interface CreateAppOptions {
  logger: Logger;
  version?: string;
  allowedOrigins?: readonly string[];
  getDatabaseStatus?: () => ReadinessCheckStatus;
  getStorageStatus?: () => ReadinessCheckStatus;
  phase1?: {
    authService: AuthService;
    profileService: ProfileService;
    tokenConfig: TokenConfig;
    rateLimitWindowMs: number;
    rateLimitMax: number;
  };
  phase2?: {
    resumeService: ResumeService;
  };
  telegram?: {
    telegramService: TelegramLinkService;
    jobAnalysisService?: JobAnalysisService;
    telegramServiceToken?: string;
  };
  savedJobs?: {
    savedJobService: SavedJobService;
    jobAnalysisService: JobAnalysisService;
  };
  extension?: {
    extensionService: ExtensionService;
  };
}

export function createApp(options: CreateAppOptions): express.Express {
  const app = express();
  const version = options.version ?? '0.1.0';
  const allowedOrigins = options.allowedOrigins ?? ['http://localhost:5173'];

  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(createCorsMiddleware(allowedOrigins));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = getRequestId(req);
    res.setHeader('x-request-id', requestId);
    next();
  });

  app.get('/health', (_req: Request, res: Response) => {
    const body: HealthResponse = {
      status: 'ok',
      service: 'api',
      version,
      timestamp: new Date().toISOString(),
    };
    res.status(200).json(body);
  });

  app.get('/ready', (_req: Request, res: Response) => {
    const databaseStatus = options.getDatabaseStatus
      ? options.getDatabaseStatus()
      : 'not_configured';
    const storageStatus = options.getStorageStatus ? options.getStorageStatus() : 'not_configured';
    const ready = databaseStatus !== 'error' && storageStatus !== 'error';
    const body: ReadinessResponse = {
      status: ready ? 'ready' : 'not_ready',
      service: 'api',
      version,
      timestamp: new Date().toISOString(),
      checks: {
        env: 'ok',
        database: databaseStatus,
        storage: storageStatus,
      },
    };
    res.status(ready ? 200 : 503).json(body);
  });

  if (options.phase1) {
    const csrfMiddleware = createCsrfOriginMiddleware(allowedOrigins);
    const requireAuth = createRequireAuthMiddleware(options.phase1.tokenConfig);

    app.use('/api/v1', csrfMiddleware);
    app.use(
      '/api/v1/auth',
      createAuthRouter({
        authService: options.phase1.authService,
        tokenConfig: options.phase1.tokenConfig,
        requireAuth,
        rateLimitWindowMs: options.phase1.rateLimitWindowMs,
        rateLimitMax: options.phase1.rateLimitMax,
      }),
    );
    app.use(
      '/api/v1/profile',
      createProfileRouter({
        profileService: options.phase1.profileService,
        requireAuth,
      }),
    );

    if (options.phase2) {
      app.use(
        '/api/v1/resumes',
        createResumeRouter({
          resumeService: options.phase2.resumeService,
          requireAuth,
        }),
      );
    }

    if (options.telegram) {
      app.use(
        '/api/v1/telegram',
        createTelegramUserRouter({
          telegramService: options.telegram.telegramService,
          requireAuth,
        }),
      );
    }

    if (options.savedJobs) {
      app.use(
        '/api/v1/jobs',
        createSavedJobRouter({
          savedJobService: options.savedJobs.savedJobService,
          jobAnalysisService: options.savedJobs.jobAnalysisService,
          requireAuth,
        }),
      );
    }

    if (options.extension) {
      app.use(
        '/api/v1/extension',
        createExtensionRouter({
          authService: options.phase1.authService,
          extensionService: options.extension.extensionService,
          requireAuth,
          rateLimitWindowMs: options.phase1.rateLimitWindowMs,
          rateLimitMax: options.phase1.rateLimitMax,
        }),
      );
    }
  }

  // Internal Telegram bot route is mounted outside browser CSRF middleware and protected
  // strictly by constant-time service token header verification.
  if (options.telegram?.telegramServiceToken) {
    app.use(
      '/api/v1/internal/telegram',
      createTelegramInternalRouter({
        telegramService: options.telegram.telegramService,
        ...(options.telegram.jobAnalysisService
          ? { jobAnalysisService: options.telegram.jobAnalysisService }
          : {}),
        telegramServiceToken: options.telegram.telegramServiceToken,
      }),
    );
  }

  app.use((req: Request, res: Response) => {
    const requestId = getRequestId(req);
    sendError(res, 404, 'NOT_FOUND', 'The requested resource was not found.', requestId);
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = getRequestId(req);
    if (err instanceof AppError) {
      sendError(res, err.statusCode, err.code, err.message, requestId, err.details);
      return;
    }

    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: unknown }).type === 'entity.parse.failed'
    ) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.', requestId);
      return;
    }

    options.logger.error(
      {
        requestId,
        method: req.method,
        path: req.path,
        errorName: err instanceof Error ? err.name : 'UnknownError',
      },
      'Unhandled API error',
    );
    sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected error occurred.', requestId);
  });

  return app;
}
