import { Router, type Request, type Response } from 'express';
import {
  telegramAnalyzeJobSchema,
  telegramCompleteLinkSchema,
  telegramSaveAnalyzedJobSchema,
} from '@applymate/validation';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import type { JobAnalysisService } from '../automation/job-analysis.service.js';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import { createServiceTokenMiddleware } from '../middleware/service-token.js';
import type { TelegramLinkService } from './telegram.service.js';

export function createTelegramUserRouter(options: {
  telegramService: TelegramLinkService;
  requireAuth: (req: Request, res: Response, next: () => void) => Promise<void> | void;
}): Router {
  const router = Router();
  router.use(options.requireAuth);

  router.post('/link-code', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const result = await options.telegramService.createLinkCode(auth.userId);
    res.status(201).json(result);
  });

  router.get('/status', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const status = await options.telegramService.getStatus(auth.userId);
    res.status(200).json(status);
  });

  router.delete('/link', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const result = await options.telegramService.unlink(auth.userId);
    res.status(200).json(result);
  });

  return router;
}

export function createTelegramInternalRouter(options: {
  telegramService: TelegramLinkService;
  jobAnalysisService?: JobAnalysisService;
  telegramServiceToken: string;
}): Router {
  const router = Router();
  router.use(
    createServiceTokenMiddleware('x-telegram-service-token', options.telegramServiceToken),
  );

  router.post('/complete-link', async (req: Request, res: Response) => {
    const parsed = telegramCompleteLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid link payload.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    await options.telegramService.completeLink(parsed.data.code, parsed.data.telegramUserId);
    res.status(200).json({ linked: true });
  });

  if (options.jobAnalysisService) {
    const jobAnalysisService = options.jobAnalysisService;

    router.post('/analyze-job', async (req: Request, res: Response) => {
      const parsed = telegramAnalyzeJobSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          400,
          'VALIDATION_ERROR',
          'Please send a valid HTTPS job URL.',
          getRequestId(req),
          formatZodError(parsed.error),
        );
        return;
      }
      const userId = await options.telegramService.resolveUserIdByTelegramId(
        parsed.data.telegramUserId,
      );
      const result = await jobAnalysisService.analyzeJob(userId, parsed.data.applicationUrl);
      res.status(200).json(result);
    });

    router.post('/save-analyzed-job', async (req: Request, res: Response) => {
      const parsed = telegramSaveAnalyzedJobSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          400,
          'VALIDATION_ERROR',
          'Invalid job analysis save payload.',
          getRequestId(req),
          formatZodError(parsed.error),
        );
        return;
      }
      const userId = await options.telegramService.resolveUserIdByTelegramId(
        parsed.data.telegramUserId,
      );
      const result = await jobAnalysisService.saveAnalyzedJob(userId, parsed.data.analysisId, {
        source: 'telegram',
      });
      res.status(result.alreadySaved ? 200 : 201).json(result);
    });
  }

  return router;
}
