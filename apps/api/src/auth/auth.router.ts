import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AuthSessionResponse } from '@applymate/shared-types';
import { loginRequestSchema, registerRequestSchema } from '@applymate/validation';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import type { AuthenticatedRequest } from './auth.middleware.js';
import type { AuthService } from './auth.service.js';
import {
  REFRESH_TOKEN_COOKIE,
  clearAuthCookies,
  setAuthCookies,
  type TokenConfig,
} from './tokens.js';

export interface AuthRouterOptions {
  authService: AuthService;
  tokenConfig: TokenConfig;
  requireAuth: (req: Request, res: Response, next: () => void) => Promise<void> | void;
  rateLimitWindowMs: number;
  rateLimitMax: number;
}

function readRefreshTokenCookie(req: Request): string | undefined {
  const token = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_TOKEN_COOKIE];
  return typeof token === 'string' && token.length > 0 ? token : undefined;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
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

  router.post('/register', authRateLimiter, async (req: Request, res: Response) => {
    const parsed = registerRequestSchema.safeParse(req.body);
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

    const bundle = await options.authService.register(parsed.data);
    setAuthCookies(res, bundle.accessToken, bundle.refreshToken, options.tokenConfig);
    const body: AuthSessionResponse = {
      user: bundle.user,
      accessTokenExpiresAt: bundle.accessToken.expiresAt.toISOString(),
    };
    res.status(201).json(body);
  });

  router.post('/login', authRateLimiter, async (req: Request, res: Response) => {
    const parsed = loginRequestSchema.safeParse(req.body);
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

    const bundle = await options.authService.login(parsed.data);
    setAuthCookies(res, bundle.accessToken, bundle.refreshToken, options.tokenConfig);
    const body: AuthSessionResponse = {
      user: bundle.user,
      accessTokenExpiresAt: bundle.accessToken.expiresAt.toISOString(),
    };
    res.status(200).json(body);
  });

  router.post('/refresh', authRateLimiter, async (req: Request, res: Response) => {
    const rawRefreshToken = readRefreshTokenCookie(req);
    if (!rawRefreshToken) {
      clearAuthCookies(res, options.tokenConfig);
      sendError(res, 401, 'UNAUTHORIZED', 'Refresh token is required.', getRequestId(req));
      return;
    }

    try {
      const bundle = await options.authService.refresh(rawRefreshToken);
      setAuthCookies(res, bundle.accessToken, bundle.refreshToken, options.tokenConfig);
      const body: AuthSessionResponse = {
        user: bundle.user,
        accessTokenExpiresAt: bundle.accessToken.expiresAt.toISOString(),
      };
      res.status(200).json(body);
    } catch (error) {
      clearAuthCookies(res, options.tokenConfig);
      throw error;
    }
  });

  router.post('/logout', async (req: Request, res: Response) => {
    const rawRefreshToken = readRefreshTokenCookie(req);
    await options.authService.logout(rawRefreshToken);
    clearAuthCookies(res, options.tokenConfig);
    res.status(200).json({ ok: true });
  });

  router.get('/me', options.requireAuth, async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const user = await options.authService.getCurrentUser(auth.userId);
    res.status(200).json({ user });
  });

  return router;
}
