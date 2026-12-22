import { Router, type Request, type Response } from 'express';
import { approveSubmissionSchema, taskIdSchema } from '@applymate/validation';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import type { ReviewService } from './review.service.js';

export interface ReviewRouterOptions {
  reviewService: ReviewService;
  requireAuth: (req: Request, res: Response, next: () => void) => Promise<void> | void;
}

export function createReviewRouter(options: ReviewRouterOptions): Router {
  const router = Router();

  router.use(options.requireAuth);

  router.get('/tasks/:taskId/review', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid task ID.', getRequestId(req));
      return;
    }
    const review = await options.reviewService.getTaskReview(idParsed.data, auth.userId);
    res.status(200).json(review);
  });

  router.post('/tasks/:taskId/approve-submission', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid task ID.', getRequestId(req));
      return;
    }
    const bodyParsed = approveSubmissionSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'The request could not be processed.',
        getRequestId(req),
        formatZodError(bodyParsed.error),
      );
      return;
    }
    const review = await options.reviewService.approveSubmission(
      idParsed.data,
      auth.userId,
      bodyParsed.data.reviewVersion,
    );
    res.status(200).json(review);
  });

  router.get('/tasks/:taskId/audit', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid task ID.', getRequestId(req));
      return;
    }
    const events = await options.reviewService.listAuditEvents(idParsed.data, auth.userId);
    res.status(200).json({ events });
  });

  return router;
}
