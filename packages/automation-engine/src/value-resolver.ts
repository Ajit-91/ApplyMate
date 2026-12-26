import { getFieldPolicy, isAllowedProfileKey } from '@applymate/field-registry';
import type { ProfilePersonal, UserProfile } from '@applymate/shared-types';

export type ResolvedValue = string | boolean;

export interface ValueResolutionResult {
  resolved: boolean;
  value?: ResolvedValue;
  reason?: string;
}

const PERSONAL_KEY_GETTERS: Readonly<
  Record<string, (personal: ProfilePersonal) => string | boolean | undefined>
> = {
  'personal.fullName': (p) => p.fullName,
  'personal.firstName': (p) => p.firstName,
  'personal.middleName': (p) => p.middleName,
  'personal.lastName': (p) => p.lastName,
  'personal.pronouns': (p) => p.pronouns,
  'personal.email': (p) => p.email,
  'personal.phoneCountryCode': (p) => p.phoneCountryCode,
  'personal.phone': (p) => p.phone,
  'personal.location': (p) => p.location,
  'personal.city': (p) => p.city,
  'personal.state': (p) => p.state,
  'personal.country': (p) => p.country,
  'personal.postalCode': (p) => p.postalCode,
  'personal.linkedinUrl': (p) => p.linkedinUrl,
  'personal.githubUrl': (p) => p.githubUrl,
  'personal.portfolioUrl': (p) => p.portfolioUrl,
  'personal.websiteUrl': (p) => p.websiteUrl,
  'personal.summary': (p) => p.summary,
  'personal.workAuthorization': (p) => p.workAuthorization,
  'personal.requiresSponsorship': (p) => p.requiresSponsorship,
  'personal.willingToRelocate': (p) => p.willingToRelocate,
  'personal.salaryExpectation': (p) => p.salaryExpectation,
  'personal.currentSalary': (p) => p.currentSalary,
  'personal.salaryCurrency': (p) => p.salaryCurrency,
  'personal.totalExperienceYears': (p) => p.totalExperienceYears,
  'personal.totalExperienceMonths': (p) => p.totalExperienceMonths,
  'personal.preferredLocations': (p) => p.preferredLocations,
  'personal.gender': (p) => p.gender,
  'personal.dateOfBirth': (p) => p.dateOfBirth,
  'personal.earliestStartDate': (p) => p.earliestStartDate,
  'personal.noticePeriod': (p) => p.noticePeriod,
};

const CUSTOM_ANSWER_PREFIX = 'customAnswers.';

/**
 * Resolves a profile value strictly server-side through the Field Registry allowlist.
 * Never performs arbitrary dotted-path property reflection.
 */
export function resolveAllowedProfileValue(
  profile: UserProfile,
  profileKey: string | null,
  options?: { allowApprovalRequired?: boolean },
): ValueResolutionResult {
  if (!profileKey) {
    return { resolved: false, reason: 'NO_PROFILE_KEY' };
  }

  if (!isAllowedProfileKey(profileKey)) {
    return { resolved: false, reason: 'DISALLOWED_PROFILE_KEY' };
  }

  const policy = getFieldPolicy(profileKey);
  if (!policy.allowed) {
    return { resolved: false, reason: 'POLICY_DENIED' };
  }

  if (policy.aiPolicy.requiresUserApproval && !options?.allowApprovalRequired) {
    return { resolved: false, reason: 'APPROVAL_REQUIRED' };
  }

  const getter = PERSONAL_KEY_GETTERS[profileKey];
  if (getter) {
    const raw = getter(profile.personal);
    if (raw === undefined || (typeof raw === 'string' && raw.trim().length === 0)) {
      return { resolved: false, reason: 'PROFILE_VALUE_MISSING' };
    }
    return {
      resolved: true,
      value: typeof raw === 'string' ? raw.trim() : raw,
    };
  }

  if (profileKey.startsWith(CUSTOM_ANSWER_PREFIX)) {
    const answerKey = profileKey.slice(CUSTOM_ANSWER_PREFIX.length);
    const entry = profile.customAnswers.find((a) => a.key === answerKey);
    if (!entry || entry.answer.trim().length === 0) {
      return { resolved: false, reason: 'PROFILE_VALUE_MISSING' };
    }
    if (entry.requiresApproval && !options?.allowApprovalRequired) {
      return { resolved: false, reason: 'APPROVAL_REQUIRED' };
    }
    return {
      resolved: true,
      value: entry.answer.trim(),
    };
  }

  if (profileKey === 'skills') {
    const names = profile.skills.map((s) => s.name.trim()).filter(Boolean);
    if (names.length === 0) {
      return { resolved: false, reason: 'PROFILE_VALUE_MISSING' };
    }
    return { resolved: true, value: names.join(', ') };
  }

  if (profileKey === 'experience') {
    const years = profile.personal.totalExperienceYears?.trim();
    if (!years) {
      return { resolved: false, reason: 'PROFILE_VALUE_MISSING' };
    }
    return { resolved: true, value: years };
  }

  // Remaining non-scalar collection keys (education, projects) require step-specific
  // structured mapping rather than flattening blindly.
  return { resolved: false, reason: 'UNSUPPORTED_KEY_KIND' };
}

export function normalizeValueForControl(
  value: ResolvedValue,
  fieldType: string,
  options?: readonly { value: string; label: string }[],
): ResolvedValue {
  if (fieldType === 'checkbox') {
    if (typeof value === 'boolean') return value;
    const lower = value.toLowerCase();
    return lower === 'true' || lower === 'yes' || lower === '1';
  }

  if (fieldType === 'radio' || fieldType === 'select') {
    const str = typeof value === 'boolean' ? (value ? 'yes' : 'no') : value;
    if (!options || options.length === 0) return str;
    const lower = str.toLowerCase();
    const matched = options.find(
      (opt) => opt.value.toLowerCase() === lower || opt.label.toLowerCase() === lower,
    );
    return matched ? matched.value : str;
  }

  return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value;
}
