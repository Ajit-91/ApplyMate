import { Router, type Request, type Response } from 'express';
import { patchProfileRequestSchema, putProfileRequestSchema } from '@applymate/validation';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import type { ProfileService } from './profile.service.js';

export interface ProfileRouterOptions {
  profileService: ProfileService;
  requireAuth: (req: Request, res: Response, next: () => void) => Promise<void> | void;
}

export function createProfileRouter(options: ProfileRouterOptions): Router {
  const router = Router();

  router.use(options.requireAuth);

  router.get('/field-registry', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const registry = await options.profileService.getFieldRegistryForUser(auth.userId);
    res.status(200).json(registry);
  });

  router.get('/', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const profile = await options.profileService.getProfile(auth.userId);
    res.status(200).json({ profile });
  });

  router.put('/', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = putProfileRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'The request could not be processed.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const profile = await options.profileService.replaceProfile(auth.userId, parsed.data);
    res.status(200).json({ profile });
  });

  router.patch('/', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = patchProfileRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'The request could not be processed.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const profile = await options.profileService.patchProfile(auth.userId, parsed.data);
    res.status(200).json({ profile });
  });

  return router;
}
