import type { JobAnalysis } from '@applymate/shared-types';
import type { FetchLike } from './gemini-provider.js';
import {
  JOB_ANALYSIS_SYSTEM_INSTRUCTION,
  buildJobAnalysisUserPayload,
  clampScore,
  extractJsonObject,
  extractSafeErrorDetail,
  normalizeAndValidateJobAnalysis,
  type JobAnalysisRequestInput,
  type JobAnalyzer,
} from './job-analyzer.js';
import { AIProviderError } from './types.js';

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
export const DEFAULT_OPENROUTER_MODEL = 'openrouter/free';

export interface OpenAICompatibleJobAnalyzerOptions {
  name: string;
  endpoint: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
  extraHeaders?: Record<string, string>;
  fetchFn?: FetchLike;
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

/**
 * Reusable job analyzer for OpenAI-compatible free providers (Groq, OpenRouter :free).
 * Uses Tavily web search snippets when available to ground answers with verified URLs.
 */
export class OpenAICompatibleJobAnalyzer implements JobAnalyzer {
  public readonly name: string;
  public readonly model: string;
  private readonly endpoint: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly extraHeaders: Record<string, string>;
  private readonly fetchFn: FetchLike;

  constructor(options: OpenAICompatibleJobAnalyzerOptions) {
    this.name = options.name;
    this.endpoint = options.endpoint;
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.timeoutMs = options.timeoutMs ?? 25_000;
    this.extraHeaders = options.extraHeaders ?? {};
    this.fetchFn = options.fetchFn ?? ((url, init) => globalThis.fetch(url, init));
  }

  async analyzeJob(input: JobAnalysisRequestInput): Promise<JobAnalysis> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();

    let rawText: string;
    try {
      const response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          ...this.extraHeaders,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0.2,
          messages: [
            { role: 'system', content: JOB_ANALYSIS_SYSTEM_INSTRUCTION },
            { role: 'user', content: buildJobAnalysisUserPayload(input) },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        const detail = extractSafeErrorDetail(response.status, errText);
        if (response.status === 429) {
          const isQuota = /quota|exhausted|billing|insufficient/i.test(errText);
          throw new AIProviderError({
            category: isQuota ? 'QUOTA_EXHAUSTED' : 'RATE_LIMITED',
            message: `${this.name} rate limit or quota reached.`,
            retryable: !isQuota,
            provider: this.name,
            model: this.model,
            detail,
          });
        }
        throw new AIProviderError({
          category: response.status >= 500 ? 'PROVIDER_UNAVAILABLE' : 'BAD_REQUEST',
          message: `${this.name} rejected or could not complete the request.`,
          retryable: response.status >= 500,
          provider: this.name,
          model: this.model,
          detail,
        });
      }

      const payload = (await response.json()) as ChatCompletionResponse;
      const content = payload.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new AIProviderError({
          category: 'INVALID_OUTPUT',
          message: `${this.name} returned an empty response.`,
          retryable: false,
          provider: this.name,
          model: this.model,
        });
      }
      rawText = content.trim();
    } catch (error) {
      if (error instanceof AIProviderError) {
        throw error;
      }
      if (
        error instanceof Error &&
        (error.name === 'AbortError' || error.name === 'TimeoutError')
      ) {
        throw new AIProviderError({
          category: 'TIMEOUT',
          message: `${this.name} timed out after ${this.timeoutMs}ms.`,
          retryable: true,
          provider: this.name,
          model: this.model,
        });
      }
      throw new AIProviderError({
        category: 'PROVIDER_UNAVAILABLE',
        message: `Network failure communicating with ${this.name}.`,
        retryable: true,
        provider: this.name,
        model: this.model,
      });
    } finally {
      clearTimeout(timer);
    }

    let parsedJson: unknown;
    try {
      parsedJson = extractJsonObject(rawText);
    } catch {
      throw new AIProviderError({
        category: 'INVALID_OUTPUT',
        message: `${this.name} returned non-JSON job analysis output.`,
        retryable: false,
        provider: this.name,
        model: this.model,
        detail: `Non-JSON preview: ${rawText.replace(/\s+/g, ' ').slice(0, 140)}`,
      });
    }

    const validatedData = normalizeAndValidateJobAnalysis(parsedJson, this.name, this.model);

    const sources = input.webContext?.sources ?? [];
    const companySourcesFound = input.webContext?.companySourcesFound;
    return {
      companyName: validatedData.companyName,
      roleTitle: validatedData.roleTitle,
      companySize: validatedData.companySize,
      fundingAndOutlook: validatedData.fundingAndOutlook,
      reviewsAndRatings: validatedData.reviewsAndRatings,
      onlinePresenceAndTrust: validatedData.onlinePresenceAndTrust,
      companyOverviewAndGoals: validatedData.companyOverviewAndGoals,
      recommendation: validatedData.recommendation,
      score: clampScore(validatedData.score),
      sources,
      groundedWithSearch: sources.length > 0,
      ...(companySourcesFound !== undefined ? { companySourcesFound } : {}),
      provider: this.name,
      model: this.model,
      analyzedAt: new Date().toISOString(),
    };
  }
}

export function createGroqJobAnalyzer(options: {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  fetchFn?: FetchLike;
}): OpenAICompatibleJobAnalyzer {
  return new OpenAICompatibleJobAnalyzer({
    name: 'groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    apiKey: options.apiKey,
    model: options.model ?? DEFAULT_GROQ_MODEL,
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
  });
}

export function createOpenRouterJobAnalyzer(options: {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  fetchFn?: FetchLike;
}): OpenAICompatibleJobAnalyzer {
  return new OpenAICompatibleJobAnalyzer({
    name: 'openrouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    apiKey: options.apiKey,
    model: options.model ?? DEFAULT_OPENROUTER_MODEL,
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
  });
}
