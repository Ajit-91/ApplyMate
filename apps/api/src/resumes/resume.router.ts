import { Router, type Request, type Response } from 'express';
import {
  resumeCompleteSchema,
  resumeIdSchema,
  resumePatchSchema,
  resumeUploadIntentSchema,
} from '@applymate/validation';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import type { ResumeService } from './resume.service.js';

export interface ResumeRouterOptions {
  resumeService: ResumeService;
  requireAuth: (req: Request, res: Response, next: () => void) => Promise<void> | void;
}

export function createResumeRouter(options: ResumeRouterOptions): Router {
  const router = Router();

  router.use(options.requireAuth);

  router.post('/upload-intent', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = resumeUploadIntentSchema.safeParse(req.body);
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
    const intent = await options.resumeService.createUploadIntent(auth.userId, parsed.data);
    res.status(201).json(intent);
  });

  router.post('/complete', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = resumeCompleteSchema.safeParse(req.body);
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
    const resume = await options.resumeService.completeUpload(auth.userId, parsed.data.resumeId);
    res.status(200).json({ resume });
  });

  router.get('/', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const resumes = await options.resumeService.listResumes(auth.userId);
    res.status(200).json({ resumes });
  });

  router.get('/:resumeId', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = resumeIdSchema.safeParse(req.params.resumeId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid resume ID.', getRequestId(req));
      return;
    }
    const resume = await options.resumeService.getResume(auth.userId, idParsed.data);
    res.status(200).json({ resume });
  });

  router.get('/:resumeId/download', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = resumeIdSchema.safeParse(req.params.resumeId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid resume ID.', getRequestId(req));
      return;
    }
    const download = await options.resumeService.getDownloadUrl(auth.userId, idParsed.data);
    res.status(200).json(download);
  });

  router.patch('/:resumeId', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = resumeIdSchema.safeParse(req.params.resumeId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid resume ID.', getRequestId(req));
      return;
    }
    const parsed = resumePatchSchema.safeParse(req.body);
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
    const resume = await options.resumeService.updateResume(
      auth.userId,
      idParsed.data,
      parsed.data,
    );
    res.status(200).json({ resume });
  });

  router.delete('/:resumeId', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = resumeIdSchema.safeParse(req.params.resumeId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid resume ID.', getRequestId(req));
      return;
    }
    const result = await options.resumeService.deleteResume(auth.userId, idParsed.data);
    res.status(200).json(result);
  });

  return router;
}
