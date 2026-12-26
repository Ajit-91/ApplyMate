import type {
  AiErrorCategory,
  MappingTelemetry,
  SanitizedMappingInput,
} from '@applymate/shared-types';

export class AIProviderError extends Error {
  public readonly category: AiErrorCategory;
  public readonly retryable: boolean;
  public readonly provider: string;
  public readonly model: string;
  public readonly detail?: string;

  constructor(options: {
    category: AiErrorCategory;
    message: string;
    retryable: boolean;
    provider: string;
    model: string;
    detail?: string;
  }) {
    super(options.message);
    this.name = 'AIProviderError';
    this.category = options.category;
    this.retryable = options.retryable;
    this.provider = options.provider;
    this.model = options.model;
    if (options.detail !== undefined) {
      this.detail = options.detail;
    }
  }
}

export interface AIProviderMapOutput {
  rawOutput: unknown;
  telemetry: MappingTelemetry;
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  mapFields(input: SanitizedMappingInput): Promise<AIProviderMapOutput>;
}
