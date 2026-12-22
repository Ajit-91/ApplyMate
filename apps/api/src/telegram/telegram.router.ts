import { Router, type Request, type Response } from 'express';
import {
  taskIdSchema,
  telegramCompleteLinkSchema,
  telegramTaskActionSchema,
} from '@applymate/validation';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import type { TaskService } from '../automation/task.service.js';
import { createServiceTokenMiddleware } from '../automation/worker.router.js';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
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
  taskService: TaskService;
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

  router.get('/tasks/:taskId', async (req: Request, res: Response) => {
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    const tgId = typeof req.query.telegramUserId === 'string' ? req.query.telegramUserId : '';
    if (!idParsed.success || !/^\d+$/.test(tgId)) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid task or Telegram user ID.',
        getRequestId(req),
      );
      return;
    }
    const userId = await options.telegramService.resolveUserIdByTelegramId(tgId);
    const task = await options.taskService.getTask(userId, idParsed.data);
    res.status(200).json({ task });
  });

  for (const action of ['pause', 'resume', 'cancel'] as const) {
    router.post(`/tasks/:taskId/${action}`, async (req: Request, res: Response) => {
      const idParsed = taskIdSchema.safeParse(req.params.taskId);
      const parsed = telegramTaskActionSchema.safeParse(req.body);
      if (!idParsed.success || !parsed.success) {
        sendError(res, 400, 'VALIDATION_ERROR', 'Invalid request payload.', getRequestId(req));
        return;
      }
      const userId = await options.telegramService.resolveUserIdByTelegramId(
        parsed.data.telegramUserId,
      );
      const task =
        action === 'pause'
          ? await options.taskService.pauseTask(userId, idParsed.data)
          : action === 'resume'
            ? await options.taskService.resumeTask(userId, idParsed.data)
            : await options.taskService.cancelTask(userId, idParsed.data);
      res.status(200).json({ task });
    });
  }

  return router;
}
