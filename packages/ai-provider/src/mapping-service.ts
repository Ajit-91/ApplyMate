import type { Logger } from '@applymate/logger';
import type { FormSnapshot, MappingResult, ProfileFieldAiPolicy } from '@applymate/shared-types';
import { validateAndApplyMappingPolicy } from './policy-validator.js';
import { buildSanitizedMappingInput, selectRegistrySubset } from './sanitizer.js';
import { AIProviderError, type AIProvider } from './types.js';

export interface FieldMappingServiceOptions {
  provider: AIProvider;
  logger: Logger;
  confidenceThreshold?: number;
}

export class FieldMappingService {
  private readonly provider: AIProvider;
  private readonly logger: Logger;
  private readonly confidenceThreshold: number;

  constructor(options: FieldMappingServiceOptions) {
    this.provider = options.provider;
    this.logger = options.logger;
    this.confidenceThreshold = options.confidenceThreshold ?? 0.75;
  }

  async mapFormSnapshot(
    snapshot: FormSnapshot,
    options?: {
      fallbackToUnresolved?: boolean;
      fieldPolicyOverrides?: Readonly<Record<string, ProfileFieldAiPolicy>>;
    },
  ): Promise<MappingResult> {
    const startMs = Date.now();
    const eligibleForSubset = snapshot.fields.filter(
      (f) => f.visible && f.supported && f.type !== 'password' && f.type !== 'unsupported',
    );
    const allowedKeysOverride = options?.fieldPolicyOverrides
      ? selectRegistrySubset(eligibleForSubset, options.fieldPolicyOverrides)
      : undefined;
    const sanitizedInput = buildSanitizedMappingInput(snapshot, allowedKeysOverride);

    if (sanitizedInput.fields.length === 0 || sanitizedInput.allowedKeys.length === 0) {
      return {
        suggestions: sanitizedInput.fields.map((f) => ({
          fieldId: f.fieldId,
          profileKey: null,
          mappingKind: 'UNRESOLVED',
          confidence: 0,
          requiresReview: true,
          reviewReason: 'NO_ELIGIBLE_KEYS',
        })),
        rejectedCount: 0,
        telemetry: {
          provider: this.provider.name,
          model: this.provider.model,
          latencyMs: Date.now() - startMs,
        },
      };
    }

    try {
      const { rawOutput, telemetry } = await this.provider.mapFields(sanitizedInput);
      const validated = validateAndApplyMappingPolicy(rawOutput, sanitizedInput, {
        confidenceThreshold: this.confidenceThreshold,
        ...(options?.fieldPolicyOverrides
          ? { fieldPolicyOverrides: options.fieldPolicyOverrides }
          : {}),
      });

      this.logger.info(
        {
          event: 'ai.mapping_completed',
          provider: telemetry.provider,
          model: telemetry.model,
          latencyMs: telemetry.latencyMs,
          promptTokens: telemetry.promptTokens,
          outputTokens: telemetry.outputTokens,
          fieldCount: sanitizedInput.fields.length,
          rejectedCount: validated.rejectedCount,
          unresolvedCount: validated.suggestions.filter((s) => s.mappingKind === 'UNRESOLVED')
            .length,
          reviewCount: validated.suggestions.filter((s) => s.requiresReview).length,
        },
        'Completed policy-validated AI field mapping',
      );

      return {
        suggestions: validated.suggestions,
        rejectedCount: validated.rejectedCount,
        telemetry,
      };
    } catch (error) {
      const category = error instanceof AIProviderError ? error.category : 'PROVIDER_UNAVAILABLE';
      const latencyMs = Date.now() - startMs;

      this.logger.warn(
        {
          event: 'ai.mapping_failed',
          provider: this.provider.name,
          model: this.provider.model,
          latencyMs,
          errorCategory: category,
        },
        'AI field mapping failed',
      );

      if (options?.fallbackToUnresolved) {
        return {
          suggestions: sanitizedInput.fields.map((f) => ({
            fieldId: f.fieldId,
            profileKey: null,
            mappingKind: 'UNRESOLVED',
            confidence: 0,
            requiresReview: true,
            reviewReason: category,
          })),
          rejectedCount: 0,
          telemetry: {
            provider: this.provider.name,
            model: this.provider.model,
            latencyMs,
            errorCategory: category,
          },
        };
      }

      throw error;
    }
  }
}
