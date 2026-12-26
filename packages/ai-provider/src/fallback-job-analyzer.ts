import type { JobAnalysis } from '@applymate/shared-types';
import type { JobAnalysisRequestInput, JobAnalyzer } from './job-analyzer.js';
import type { WebSearchClient } from './tavily-search.js';
import { AIProviderError } from './types.js';

export interface NamedJobAnalyzer {
  label: string;
  analyzer: JobAnalyzer;
}

export interface FallbackJobAnalyzerOptions {
  analyzers: readonly NamedJobAnalyzer[];
  webSearchClient?: WebSearchClient;
  onFallback?: (info: {
    failedLabel: string;
    category: string;
    detail?: string;
    nextLabel?: string;
  }) => void;
}

/**
 * Runs optional free web search once (Tavily), then executes configured job analyzers
 * in order (e.g. Gemini primary -> Gemini fallback models -> Groq -> OpenRouter :free).
 */
export class FallbackJobAnalyzer implements JobAnalyzer {
  private readonly analyzers: readonly NamedJobAnalyzer[];
  private readonly webSearchClient: WebSearchClient | undefined;
  private readonly onFallback: FallbackJobAnalyzerOptions['onFallback'];

  constructor(options: FallbackJobAnalyzerOptions) {
    this.analyzers = options.analyzers;
    this.webSearchClient = options.webSearchClient;
    this.onFallback = options.onFallback;
  }

  async analyzeJob(input: JobAnalysisRequestInput): Promise<JobAnalysis> {
    if (this.analyzers.length === 0) {
      throw new AIProviderError({
        category: 'BAD_REQUEST',
        message: 'No AI job analysis providers are configured.',
        retryable: false,
        provider: 'none',
        model: 'none',
      });
    }

    let enrichedInput: JobAnalysisRequestInput = input;
    if (this.webSearchClient && !input.webContext) {
      try {
        const webContext = await this.webSearchClient.searchCompanyForJob(input);
        if (webContext.sources.length > 0) {
          enrichedInput = { ...input, webContext };
        }
      } catch {
        // Proceed without Tavily context if search fails.
      }
    }

    let lastError: AIProviderError | null = null;
    for (let i = 0; i < this.analyzers.length; i += 1) {
      const entry = this.analyzers[i];
      if (!entry) continue;
      try {
        return await entry.analyzer.analyzeJob(enrichedInput);
      } catch (error) {
        const aiError =
          error instanceof AIProviderError
            ? error
            : new AIProviderError({
                category: 'PROVIDER_UNAVAILABLE',
                message: 'Unexpected AI provider error.',
                retryable: true,
                provider: entry.label,
                model: 'unknown',
              });
        lastError = aiError;

        const nextEntry = this.analyzers[i + 1];
        this.onFallback?.({
          failedLabel: entry.label,
          category: aiError.category,
          ...(aiError.detail ? { detail: aiError.detail } : {}),
          ...(nextEntry ? { nextLabel: nextEntry.label } : {}),
        });
      }
    }

    throw (
      lastError ??
      new AIProviderError({
        category: 'PROVIDER_UNAVAILABLE',
        message: 'All configured AI providers failed to analyze this job.',
        retryable: false,
        provider: 'fallback',
        model: 'none',
      })
    );
  }
}
