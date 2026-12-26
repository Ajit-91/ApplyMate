import { AIProviderError, type JobAnalyzer, type JobPageMetadata } from '@applymate/ai-provider';
import type {
  JobAnalysisRepository,
  ResumeRepository,
  SavedJobRepository,
} from '@applymate/database';
import type { Logger } from '@applymate/logger';
import type {
  AnalyzeJobResponse,
  SaveJobFromAnalysisResponse,
  SavedJobSource,
} from '@applymate/shared-types';
import { AppError } from '../http/errors.js';
import { validateApplicationUrl, type ApiDnsResolver } from './url-validator.js';

const PENDING_ANALYSIS_TTL_MS = 24 * 60 * 60 * 1000;
const METADATA_FETCH_TIMEOUT_MS = 5_000;
const METADATA_MAX_BYTES = 256 * 1024;
const MAX_REDIRECTS = 2;

export type PageFetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface JobAnalysisServiceDeps {
  jobAnalyzer?: JobAnalyzer;
  jobAnalysisRepository: JobAnalysisRepository;
  savedJobRepository: SavedJobRepository;
  resumeRepository?: ResumeRepository;
  logger: Logger;
  resolveDns?: ApiDnsResolver;
  fetchPage?: PageFetchLike;
}

function decodeBasicEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function extractMetaContent(html: string, pattern: RegExp): string | undefined {
  const match = html.match(pattern);
  const val = match?.[1] ?? match?.[2];
  if (!val) return undefined;
  const cleaned = decodeBasicEntities(val).replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 400) : undefined;
}

function extractHiringOrganizationFromJsonLd(html: string): string | undefined {
  const scriptPattern =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptPattern.exec(html)) !== null) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length > 0) {
        const node = queue.shift();
        if (!node || typeof node !== 'object') continue;
        const rec = node as Record<string, unknown>;
        if (Array.isArray(rec['@graph'])) {
          queue.push(...rec['@graph']);
        }
        const typeVal = rec['@type'];
        const isJobPosting =
          typeVal === 'JobPosting' || (Array.isArray(typeVal) && typeVal.includes('JobPosting'));
        if (isJobPosting && rec.hiringOrganization && typeof rec.hiringOrganization === 'object') {
          const orgName = (rec.hiringOrganization as Record<string, unknown>).name;
          if (typeof orgName === 'string' && orgName.trim().length >= 2) {
            return decodeBasicEntities(orgName).replace(/\s+/g, ' ').trim().slice(0, 120);
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return undefined;
}

export function extractJobPageMetadataFromHtml(html: string): JobPageMetadata {
  const hiringCompany = extractHiringOrganizationFromJsonLd(html);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ? decodeBasicEntities(titleMatch[1]).replace(/\s+/g, ' ').trim().slice(0, 200)
    : undefined;
  const siteName = extractMetaContent(
    html,
    /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i,
  );
  const ogTitle = extractMetaContent(
    html,
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
  );
  const description =
    extractMetaContent(
      html,
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i,
    ) ??
    extractMetaContent(
      html,
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i,
    );

  const visibleText = decodeBasicEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2500);

  const resolvedTitle = ogTitle ?? title;
  return {
    ...(hiringCompany ? { hiringCompany } : {}),
    ...(resolvedTitle ? { title: resolvedTitle } : {}),
    ...(siteName ? { siteName } : {}),
    ...(description ? { description } : {}),
    ...(visibleText ? { textSnippet: visibleText } : {}),
  };
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    return (await response.text()).slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    const remaining = maxBytes - total;
    if (value.byteLength > remaining) {
      chunks.push(value.slice(0, remaining));
      total += remaining;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

export class JobAnalysisService {
  private readonly jobAnalyzer: JobAnalyzer | undefined;
  private readonly jobAnalysisRepository: JobAnalysisRepository;
  private readonly savedJobRepository: SavedJobRepository;
  private readonly resumeRepository: ResumeRepository | undefined;
  private readonly logger: Logger;
  private readonly resolveDns: ApiDnsResolver | undefined;
  private readonly fetchPage: PageFetchLike;

  constructor(deps: JobAnalysisServiceDeps) {
    this.jobAnalyzer = deps.jobAnalyzer;
    this.jobAnalysisRepository = deps.jobAnalysisRepository;
    this.savedJobRepository = deps.savedJobRepository;
    this.resumeRepository = deps.resumeRepository;
    this.logger = deps.logger;
    this.resolveDns = deps.resolveDns;
    this.fetchPage = deps.fetchPage ?? ((url, init) => globalThis.fetch(url, init));
  }

  private async fetchPublicPageMetadata(validatedUrl: string): Promise<JobPageMetadata> {
    let currentUrl = validatedUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), METADATA_FETCH_TIMEOUT_MS);
      timer.unref?.();
      try {
        const res = await this.fetchPage(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
            'User-Agent': 'ApplyMateJobAnalyzer/0.1 (+metadata-preview)',
          },
          signal: controller.signal,
        });

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          if (!location || hop >= MAX_REDIRECTS) {
            return {};
          }
          const resolved = new URL(location, currentUrl).toString();
          currentUrl = await validateApplicationUrl(resolved, {
            allowHttp: false,
            ...(this.resolveDns ? { resolveDns: this.resolveDns } : {}),
          });
          continue;
        }

        if (!res.ok) {
          return {};
        }
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
        if (!contentType.includes('text/html') && !contentType.includes('xhtml')) {
          return {};
        }
        const html = await readBoundedText(res, METADATA_MAX_BYTES);
        return extractJobPageMetadataFromHtml(html);
      } catch {
        return {};
      } finally {
        clearTimeout(timer);
      }
    }
    return {};
  }

  async analyzeJob(userId: string, rawUrl: string): Promise<AnalyzeJobResponse> {
    if (!this.jobAnalyzer) {
      throw new AppError(
        503,
        'INTERNAL_ERROR',
        'AI job analysis is not configured. Set GEMINI_API_KEY in the API environment.',
      );
    }

    const validatedUrl = await validateApplicationUrl(rawUrl, {
      allowHttp: false,
      ...(this.resolveDns ? { resolveDns: this.resolveDns } : {}),
    });

    const pageMetadata = await this.fetchPublicPageMetadata(validatedUrl);

    let analysis;
    try {
      analysis = await this.jobAnalyzer.analyzeJob({
        applicationUrl: validatedUrl,
        ...(Object.keys(pageMetadata).length > 0 ? { pageMetadata } : {}),
      });
    } catch (error) {
      if (error instanceof AIProviderError) {
        const statusCode =
          error.category === 'RATE_LIMITED' || error.category === 'QUOTA_EXHAUSTED' ? 429 : 502;
        throw new AppError(
          statusCode,
          statusCode === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR',
          error.message,
        );
      }
      throw new AppError(502, 'INTERNAL_ERROR', 'Unable to analyze this job right now.');
    }

    const expiresAt = new Date(Date.now() + PENDING_ANALYSIS_TTL_MS);
    const stored = await this.jobAnalysisRepository.create({
      userId,
      applicationUrl: validatedUrl,
      jobDescription: pageMetadata.textSnippet ?? null,
      analysis,
      expiresAt,
    });

    this.logger.info(
      {
        userId,
        analysisId: stored.analysisId,
        score: analysis.score,
        groundedWithSearch: analysis.groundedWithSearch,
        sourceCount: analysis.sources.length,
        event: 'job_analysis.completed',
      },
      'Completed AI job analysis',
    );

    return {
      analysisId: stored.analysisId,
      applicationUrl: stored.applicationUrl,
      analysis: stored.analysis,
      expiresAt: stored.expiresAt,
    };
  }

  async saveAnalyzedJob(
    userId: string,
    analysisId: string,
    options?: { source?: SavedJobSource; resumeId?: string },
  ): Promise<SaveJobFromAnalysisResponse> {
    const stored = await this.jobAnalysisRepository.findByIdForUser(analysisId, userId);
    if (!stored) {
      throw new AppError(
        404,
        'NOT_FOUND',
        'Job analysis not found or expired. Please analyze the URL again.',
      );
    }

    if (stored.savedJobId) {
      const existing = await this.savedJobRepository.findByIdForUser(stored.savedJobId, userId);
      if (existing) {
        return { job: existing, alreadySaved: true };
      }
    }

    const resumeId = options?.resumeId;
    if (resumeId && this.resumeRepository) {
      const resume = await this.resumeRepository.findByIdForUser(resumeId, userId);
      if (!resume || resume.status !== 'READY') {
        throw new AppError(404, 'NOT_FOUND', 'Selected resume not found.');
      }
    }

    const created = await this.savedJobRepository.create({
      userId,
      applicationUrl: stored.applicationUrl,
      source: options?.source ?? 'web',
      status: 'SAVED',
      selectedResumeId: resumeId ?? null,
      jobDescription: stored.jobDescription ?? null,
      jobAnalysis: stored.analysis,
    });

    await this.jobAnalysisRepository.markSavedJob(analysisId, userId, created.jobId);

    this.logger.info(
      {
        userId,
        jobId: created.jobId,
        analysisId,
        source: created.source,
        score: stored.analysis.score,
        event: 'job_analysis.saved_to_jobs',
      },
      'Saved analyzed job to saved_jobs',
    );

    return { job: created, alreadySaved: false };
  }
}
