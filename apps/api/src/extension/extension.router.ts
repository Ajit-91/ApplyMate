import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type {
  ExtensionAuthResponse,
  ExtensionMapRequest,
  ExtensionMarkAppliedRequest,
} from '@applymate/shared-types';
import {
  extensionLogoutSchema,
  extensionMapRequestSchema,
  extensionMarkAppliedSchema,
  extensionRefreshSchema,
  loginRequestSchema,
} from '@applymate/validation';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import type { ExtensionService } from './extension.service.js';

export interface ExtensionRouterOptions {
  authService: AuthService;
  extensionService: ExtensionService;
  requireAuth: (req: Request, res: Response, next: () => void) => Promise<void> | void;
  rateLimitWindowMs: number;
  rateLimitMax: number;
}

export function createExtensionRouter(options: ExtensionRouterOptions): Router {
  const router = Router();

  const authRateLimiter = rateLimit({
    windowMs: options.rateLimitWindowMs,
    limit: options.rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => {
      sendError(
        res,
        429,
        'RATE_LIMITED',
        'Too many authentication attempts. Please try again later.',
        getRequestId(req),
      );
    },
  });

  // Stateless Bearer-token auth for Chrome Extension (never sets or reads cookies).
  router.post('/auth/login', authRateLimiter, async (req: Request, res: Response) => {
    const parsed = loginRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid login request.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }

    const bundle = await options.authService.login(parsed.data);
    const body: ExtensionAuthResponse = {
      user: bundle.user,
      accessToken: bundle.accessToken.token,
      accessTokenExpiresAt: bundle.accessToken.expiresAt.toISOString(),
      refreshToken: bundle.refreshToken.rawToken,
      refreshTokenExpiresAt: bundle.refreshToken.expiresAt.toISOString(),
    };
    res.status(200).json(body);
  });

  router.post('/auth/refresh', authRateLimiter, async (req: Request, res: Response) => {
    const parsed = extensionRefreshSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Refresh token is required.', getRequestId(req));
      return;
    }
    const bundle = await options.authService.refresh(parsed.data.refreshToken);
    const body: ExtensionAuthResponse = {
      user: bundle.user,
      accessToken: bundle.accessToken.token,
      accessTokenExpiresAt: bundle.accessToken.expiresAt.toISOString(),
      refreshToken: bundle.refreshToken.rawToken,
      refreshTokenExpiresAt: bundle.refreshToken.expiresAt.toISOString(),
    };
    res.status(200).json(body);
  });

  router.post('/auth/logout', async (req: Request, res: Response) => {
    const parsed = extensionLogoutSchema.safeParse(req.body ?? {});
    await options.authService.logout(parsed.success ? parsed.data.refreshToken : undefined);
    res.status(200).json({ ok: true });
  });

  router.use(options.requireAuth);

  router.post('/map-and-resolve', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = extensionMapRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid form mapping request.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const result = await options.extensionService.mapAndResolve(
      auth.userId,
      parsed.data as unknown as ExtensionMapRequest,
    );
    res.status(200).json(result);
  });

  router.post('/mark-applied', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = extensionMarkAppliedSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid mark-applied request.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const result = await options.extensionService.markApplied(
      auth.userId,
      parsed.data as unknown as ExtensionMarkAppliedRequest,
    );
    res.status(201).json(result);
  });

  return router;
}
