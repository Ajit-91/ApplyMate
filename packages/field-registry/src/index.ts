import type {
  FieldRegistryResponse,
  ProfileFieldAiPolicy,
  ProfileFieldDefinition,
} from '@applymate/shared-types';

export const FIELD_REGISTRY_VERSION = '1.0.0';

/**
 * Authoritative allowlist of profile keys and privacy policies.
 *
 * Security invariants (docs/field-registry-and-privacy.md):
 * - canShareWithAI governs key/description metadata ONLY, never actual values.
 * - canUseForAnswerGeneration defaults to false across all fields.
 * - Sensitive fields always require explicit user approval.
 * - Unknown keys fail closed.
 */
export const FIELD_REGISTRY: readonly ProfileFieldDefinition[] = [
  {
    key: 'personal.fullName',
    description: 'Full legal or preferred name',
    category: 'identity',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.firstName',
    description: 'First / given name',
    category: 'identity',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.middleName',
    description: 'Middle name',
    category: 'identity',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.lastName',
    description: 'Last / family name',
    category: 'identity',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.pronouns',
    description: 'Preferred pronouns',
    category: 'identity',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.email',
    description: 'Primary contact email address',
    category: 'contact',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.phoneCountryCode',
    description: 'Phone calling / country dial code (e.g. +91, +1)',
    category: 'contact',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.phone',
    description: 'Primary contact phone number',
    category: 'contact',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.location',
    description: 'Combined location string (city, state/region, country)',
    category: 'location',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.city',
    description: 'City of residence',
    category: 'location',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.state',
    description: 'State or province of residence',
    category: 'location',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.country',
    description: 'Country of residence',
    category: 'location',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.postalCode',
    description: 'Postal or ZIP code',
    category: 'location',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.linkedinUrl',
    description: 'LinkedIn profile URL',
    category: 'links',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'personal.githubUrl',
    description: 'GitHub profile URL',
    category: 'links',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'personal.portfolioUrl',
    description: 'Portfolio website URL',
    category: 'links',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'personal.websiteUrl',
    description: 'Personal website URL',
    category: 'links',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'personal.summary',
    description: 'Short professional summary',
    category: 'professional',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'personal.workAuthorization',
    description: 'Legal work authorization status',
    category: 'eligibility',
    aiPolicy: {
      canShareWithAI: false,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'sensitive',
  },
  {
    key: 'personal.requiresSponsorship',
    description: 'Whether visa sponsorship is required now or in the future',
    category: 'eligibility',
    aiPolicy: {
      canShareWithAI: false,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'sensitive',
  },
  {
    key: 'personal.willingToRelocate',
    description: 'Willingness to relocate for a role',
    category: 'preferences',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.salaryExpectation',
    description: 'Desired compensation or salary range',
    category: 'compensation',
    aiPolicy: {
      canShareWithAI: false,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'sensitive',
  },
  {
    key: 'personal.currentSalary',
    description: 'Current compensation or salary',
    category: 'compensation',
    aiPolicy: {
      canShareWithAI: false,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'sensitive',
  },
  {
    key: 'personal.salaryCurrency',
    description: 'Currency for compensation fields (e.g. INR, USD)',
    category: 'compensation',
    aiPolicy: {
      canShareWithAI: false,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'sensitive',
  },
  {
    key: 'personal.totalExperienceYears',
    description: 'Total work experience in years',
    category: 'experience',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'personal.totalExperienceMonths',
    description: 'Remaining work experience in months (0-11)',
    category: 'experience',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'personal.preferredLocations',
    description: 'Preferred work locations',
    category: 'location',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.gender',
    description: 'Self-identified gender (requires explicit approval)',
    category: 'demographics',
    aiPolicy: {
      canShareWithAI: false,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'sensitive',
  },
  {
    key: 'personal.dateOfBirth',
    description: 'Date of birth (requires explicit approval)',
    category: 'demographics',
    aiPolicy: {
      canShareWithAI: false,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'sensitive',
  },
  {
    key: 'personal.earliestStartDate',
    description: 'Earliest available start date',
    category: 'availability',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'personal',
  },
  {
    key: 'personal.noticePeriod',
    description: 'Current notice period length',
    category: 'availability',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'personal',
  },
  {
    key: 'education',
    description: 'Structured education history entries',
    category: 'education',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'experience',
    description: 'Structured work experience history entries',
    category: 'experience',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'skills',
    description: 'Structured technical and domain skills list',
    category: 'skills',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'projects',
    description: 'Structured portfolio and engineering projects list',
    category: 'projects',
    aiPolicy: {
      canShareWithAI: true,
      canUseForAnswerGeneration: false,
      requiresUserApproval: false,
    },
    sensitivity: 'normal',
  },
  {
    key: 'customAnswers',
    description: 'User-defined reusable custom question/answer pairs',
    category: 'custom',
    aiPolicy: {
      canShareWithAI: false,
      canUseForAnswerGeneration: false,
      requiresUserApproval: true,
    },
    sensitivity: 'sensitive',
  },
];

const FIELD_BY_KEY = new Map<string, ProfileFieldDefinition>(
  FIELD_REGISTRY.map((entry) => [entry.key, entry]),
);

const CUSTOM_ANSWER_KEY_PATTERN = /^customAnswers\.[a-z][a-z0-9_]*$/;

const FAIL_CLOSED_POLICY: ProfileFieldAiPolicy = {
  canShareWithAI: false,
  canUseForAnswerGeneration: false,
  requiresUserApproval: true,
};

export function getFieldDefinition(key: string): ProfileFieldDefinition | undefined {
  return FIELD_BY_KEY.get(key);
}

export function isAllowedProfileKey(key: string): boolean {
  if (FIELD_BY_KEY.has(key)) {
    return true;
  }
  return CUSTOM_ANSWER_KEY_PATTERN.test(key);
}

export function getFieldPolicy(key: string): {
  aiPolicy: ProfileFieldAiPolicy;
  sensitivity: ProfileFieldDefinition['sensitivity'];
  allowed: boolean;
} {
  const known = FIELD_BY_KEY.get(key);
  if (known) {
    return {
      aiPolicy: { ...known.aiPolicy },
      sensitivity: known.sensitivity,
      allowed: true,
    };
  }
  if (CUSTOM_ANSWER_KEY_PATTERN.test(key)) {
    return {
      aiPolicy: { ...FAIL_CLOSED_POLICY },
      sensitivity: 'sensitive',
      allowed: true,
    };
  }
  return {
    aiPolicy: { ...FAIL_CLOSED_POLICY },
    sensitivity: 'sensitive',
    allowed: false,
  };
}

export function getShareableFieldDefinitions(): ProfileFieldDefinition[] {
  return FIELD_REGISTRY.filter((field) => field.aiPolicy.canShareWithAI).map((field) => ({
    ...field,
    aiPolicy: { ...field.aiPolicy },
  }));
}

export function getFieldRegistryResponse(): FieldRegistryResponse {
  return {
    version: FIELD_REGISTRY_VERSION,
    fields: FIELD_REGISTRY.map((field) => ({
      ...field,
      aiPolicy: { ...field.aiPolicy },
    })),
  };
}
