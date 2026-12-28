import { Router, type Request, type Response } from 'express';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import { getRequestId, sendError } from '../http/errors.js';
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
