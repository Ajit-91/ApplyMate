import { Router, type Request, type Response } from 'express';
import {
  analyzeJobRequestSchema,
  generateInterviewPrepRequestSchema,
  generateOutreachRequestSchema,
  generateSalaryPrepRequestSchema,
  generateStarPrepRequestSchema,
  saveAnalyzedJobRequestSchema,
  savedJobIdSchema,
  savedJobStatusSchema,
  updateInterviewChecklistRequestSchema,
  updateSavedJobRequestSchema,
} from '@applymate/validation';
import type { AuthenticatedRequest } from '../auth/auth.middleware.js';
import type { JobAnalysisService } from '../automation/job-analysis.service.js';
import { formatZodError, getRequestId, sendError } from '../http/errors.js';
import type { SavedJobService } from './saved-job.service.js';

export interface SavedJobRouterOptions {
  savedJobService: SavedJobService;
  jobAnalysisService: JobAnalysisService;
  requireAuth: (req: Request, res: Response, next: () => void) => Promise<void> | void;
}

export function createSavedJobRouter(options: SavedJobRouterOptions): Router {
  const router = Router();
  router.use(options.requireAuth);

  router.get('/', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    let status;
    if (rawStatus !== undefined && rawStatus.length > 0) {
      const parsedStatus = savedJobStatusSchema.safeParse(rawStatus);
      if (!parsedStatus.success) {
        sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job status.', getRequestId(req));
        return;
      }
      status = parsedStatus.data;
    }
    const jobs = await options.savedJobService.listJobs(auth.userId, status);
    res.status(200).json({ jobs });
  });

  router.post('/analyze', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = analyzeJobRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Please provide a valid HTTPS job URL.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const result = await options.jobAnalysisService.analyzeJob(
      auth.userId,
      parsed.data.applicationUrl,
    );
    res.status(200).json(result);
  });

  router.post('/from-analysis', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const parsed = saveAnalyzedJobRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid job analysis reference.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const result = await options.jobAnalysisService.saveAnalyzedJob(
      auth.userId,
      parsed.data.analysisId,
      {
        source: 'web',
        ...(parsed.data.resumeId ? { resumeId: parsed.data.resumeId } : {}),
      },
    );
    res.status(result.alreadySaved ? 200 : 201).json(result);
  });

  router.get('/:jobId', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = savedJobIdSchema.safeParse(req.params.jobId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job ID.', getRequestId(req));
      return;
    }
    const job = await options.savedJobService.getJob(auth.userId, idParsed.data);
    res.status(200).json({ job });
  });

  router.patch('/:jobId', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = savedJobIdSchema.safeParse(req.params.jobId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job ID.', getRequestId(req));
      return;
    }
    const parsed = updateSavedJobRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid saved job update payload.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const job = await options.savedJobService.updateJob(auth.userId, idParsed.data, parsed.data);
    res.status(200).json({ job });
  });

  router.post('/:jobId/outreach/generate', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = savedJobIdSchema.safeParse(req.params.jobId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job ID.', getRequestId(req));
      return;
    }
    const parsed = generateOutreachRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid outreach generation request.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const job = await options.savedJobService.generateOutreach(
      auth.userId,
      idParsed.data,
      parsed.data,
    );
    res.status(200).json({ job });
  });

  router.post('/:jobId/interview-prep/generate', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = savedJobIdSchema.safeParse(req.params.jobId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job ID.', getRequestId(req));
      return;
    }
    const parsed = generateInterviewPrepRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid interview prep request.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const job = await options.savedJobService.generateInterviewPrep(
      auth.userId,
      idParsed.data,
      parsed.data,
    );
    res.status(200).json({ job });
  });

  router.patch('/:jobId/interview-prep/checklist', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = savedJobIdSchema.safeParse(req.params.jobId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job ID.', getRequestId(req));
      return;
    }
    const parsed = updateInterviewChecklistRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid checklist update payload.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const job = await options.savedJobService.updateInterviewChecklist(
      auth.userId,
      idParsed.data,
      parsed.data,
    );
    res.status(200).json({ job });
  });

  router.post('/:jobId/star-prep/generate', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = savedJobIdSchema.safeParse(req.params.jobId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job ID.', getRequestId(req));
      return;
    }
    const parsed = generateStarPrepRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid STAR prep request.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const job = await options.savedJobService.generateStarPrep(
      auth.userId,
      idParsed.data,
      parsed.data,
    );
    res.status(200).json({ job });
  });

  router.post('/:jobId/salary-prep/generate', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = savedJobIdSchema.safeParse(req.params.jobId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job ID.', getRequestId(req));
      return;
    }
    const parsed = generateSalaryPrepRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Invalid salary prep request.',
        getRequestId(req),
        formatZodError(parsed.error),
      );
      return;
    }
    const job = await options.savedJobService.generateSalaryPrep(
      auth.userId,
      idParsed.data,
      parsed.data,
    );
    res.status(200).json({ job });
  });

  router.delete('/:jobId', async (req: Request, res: Response) => {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.', getRequestId(req));
      return;
    }
    const idParsed = savedJobIdSchema.safeParse(req.params.jobId);
    if (!idParsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid saved job ID.', getRequestId(req));
      return;
    }
    const result = await options.savedJobService.deleteJob(auth.userId, idParsed.data);
    res.status(200).json(result);
  });

  return router;
}
