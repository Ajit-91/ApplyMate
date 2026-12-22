import { timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { TaskCheckpoint } from '@applymate/shared-types';
import {
  taskIdSchema,
  workerCheckpointSchema,
  workerClaimTaskSchema,
  workerUpdateStatusSchema,
} from '@applymate/validation';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import type { TaskService } from './task.service.js';

export function createServiceTokenMiddleware(headerName: string, expectedToken: string) {
  const expectedBuf = Buffer.from(expectedToken, 'utf8');
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = req.headers[headerName.toLowerCase()];
    if (typeof raw !== 'string' || raw.length === 0) {
      sendError(res, 401, 'UNAUTHORIZED', 'Service token required.', getRequestId(req));
      return;
    }
    const actualBuf = Buffer.from(raw, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      sendError(res, 401, 'UNAUTHORIZED', 'Invalid service token.', getRequestId(req));
      return;
    }
    next();
  };
}

export function createWorkerRouter(options: {
  taskService: TaskService;
  workerServiceToken: string;
}): Router {
  const router = Router();
  router.use(createServiceTokenMiddleware('x-worker-token', options.workerServiceToken));

  router.post('/tasks/:taskId/claim', async (req: Request, res: Response) => {
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid task ID.', getRequestId(req));
      return;
    }
    const parsed = workerClaimTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid claim payload.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const task = await options.taskService.claimTaskForWorker(
      idParsed.data,
      parsed.data.workerId,
      parsed.data.browserSessionId,
    );
    res.status(200).json({ task });
  });

  router.post('/tasks/:taskId/status', async (req: Request, res: Response) => {
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid task ID.', getRequestId(req));
      return;
    }
    const parsed = workerUpdateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid status payload.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const task = await options.taskService.updateTaskStatusFromWorker(idParsed.data, {
      status: parsed.data.status,
      ...(parsed.data.currentStep !== undefined ? { currentStep: parsed.data.currentStep } : {}),
      ...(parsed.data.totalSteps !== undefined ? { totalSteps: parsed.data.totalSteps } : {}),
      ...(parsed.data.safeFailureMessage !== undefined
        ? { safeFailureMessage: parsed.data.safeFailureMessage }
        : {}),
      ...(parsed.data.summary !== undefined ? { summary: parsed.data.summary } : {}),
    });
    res.status(200).json({ task });
  });

  router.post('/tasks/:taskId/checkpoint', async (req: Request, res: Response) => {
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid task ID.', getRequestId(req));
      return;
    }
    const parsed = workerCheckpointSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid checkpoint payload.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const cp = await options.taskService.saveWorkerCheckpoint(idParsed.data, {
      version: parsed.data.version,
      status: parsed.data.status,
      currentStep: parsed.data.currentStep,
      totalSteps: parsed.data.totalSteps,
      steps: parsed.data.steps as unknown as TaskCheckpoint['steps'],
      completedFieldIds: parsed.data.completedFieldIds,
      browserSessionId: parsed.data.browserSessionId,
      ...(parsed.data.safeFailureMessage
        ? { safeFailureMessage: parsed.data.safeFailureMessage }
        : {}),
    });
    res.status(201).json({ checkpoint: cp });
  });

  router.get('/tasks/:taskId/profile-values', async (req: Request, res: Response) => {
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid task ID.', getRequestId(req));
      return;
    }
    const rawKeys = typeof req.query.keys === 'string' ? req.query.keys : '';
    const keys = rawKeys
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    const values = await options.taskService.resolveProfileValuesForWorker(idParsed.data, keys);
    res.status(200).json({ values });
  });

  router.get('/tasks/:taskId/approval', async (req: Request, res: Response) => {
    const idParsed = taskIdSchema.safeParse(req.params.taskId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid task ID.', getRequestId(req));
      return;
    }
    const approval = await options.taskService.getApprovalForWorker(idParsed.data);
    res.status(200).json(approval);
  });

  return router;
}
