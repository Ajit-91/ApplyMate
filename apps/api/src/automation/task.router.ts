import { Router, type Request, type Response } from 'express';
import { createTaskRequestSchema, taskIdSchema } from '@applymate/validation';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import type { TaskService } from './task.service.js';

export interface TaskRouterOptions {
  taskService: TaskService;
  requireAuth: (req: Request, res: Response, next: () => void) => Promise<void> | void;
}

export function createTaskRouter(options: TaskRouterOptions): Router {
  const router = Router();
  router.use(options.requireAuth);

  router.post('/tasks', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = createTaskRequestSchema.safeParse(req.body);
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
    const headerKey =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key'].trim()
        : undefined;
    const result = await options.taskService.createTask(auth.userId, parsed.data, headerKey);
    res.status(result.deduplicated ? 200 : 201).json({ task: result.task });
  });

  router.get('/tasks', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const tasks = await options.taskService.listTasks(auth.userId);
    res.status(200).json({ tasks });
  });

  router.get('/tasks/:taskId', async (req: Request, res: Response) => {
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
    const task = await options.taskService.getTask(auth.userId, idParsed.data);
    res.status(200).json({ task });
  });

  router.post('/tasks/:taskId/pause', async (req: Request, res: Response) => {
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
    const task = await options.taskService.pauseTask(auth.userId, idParsed.data);
    res.status(200).json({ task });
  });

  router.post('/tasks/:taskId/resume', async (req: Request, res: Response) => {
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
    const task = await options.taskService.resumeTask(auth.userId, idParsed.data);
    res.status(200).json({ task });
  });

  router.post('/tasks/:taskId/cancel', async (req: Request, res: Response) => {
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
    const task = await options.taskService.cancelTask(auth.userId, idParsed.data);
    res.status(200).json({ task });
  });

  router.get('/tasks/:taskId/events', async (req: Request, res: Response) => {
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
    const since = typeof req.query.since === 'string' ? req.query.since : undefined;
    const events = await options.taskService.listEvents(auth.userId, idParsed.data, since);
    res.status(200).json({ events });
  });

  return router;
}
