# Field Registry and Privacy

## Purpose
The Field Registry (`packages/field-registry`, 36 keys matching profile schemas 1:1) is the policy-controlled bridge between user profile data, AI prompts, and Chrome extension autofill. It prevents AI from becoming an unrestricted data-access layer.

## Policy structure
```ts
interface ProfileFieldDefinition {
  key: string;
  description: string;
  category: string;
  aiPolicy: {
    canShareWithAI: boolean;
    canUseForAnswerGeneration: boolean;
    requiresUserApproval: boolean;
  };
  sensitivity: 'normal' | 'personal' | 'sensitive';
}
```

Users can customize all three flags per key on `/profile` → **Field Registry**. Overrides are stored as a subdocument array (`fieldPolicyOverrides`) on `user_profiles` and merged over server defaults on every request.

## Separate permissions (all actively enforced)
- **`canShareWithAI`** (metadata only): Controls whether the field's key name and description (e.g. `personal.email`) are sent to AI to match unknown form labels. **Never** shares the actual stored value.
- **`canUseForAnswerGeneration`** (strict opt-in, defaults to `false` for all 36 keys): Controls whether the field's actual value may be sent to AI for text generation such as **Recruiter Outreach** on `/jobs/:jobId`. Keys left as `No` are strictly excluded by `extractAllowedProfileForGeneration`.
- **`requiresUserApproval`**: Controls the default checkbox state in the Chrome extension before filling a form. `Required` leaves the field unchecked until the user ticks it (best for salary, gender, DOB, work authorization). `No` pre-checks it for quick autofill.

## Default privacy posture
- Form mapping and job analysis **never** receive actual profile values.
- Recruiter Outreach sends **zero** profile fields until the user explicitly enables `Value generation = Yes` for specific keys.
- Resume PDF bytes are **never** sent to AI.
- Unknown keys fail closed (`canShareWithAI: false`, `canUseForAnswerGeneration: false`, `requiresUserApproval: true`).
- Logs redact sensitive values, tokens, cookies, API keys, and resume URLs.

## Value resolution (Chrome Extension)
1. Validate user authentication (Bearer token) and ownership.
2. Validate mapped key against `FIELD_REGISTRY` via `resolveAllowedProfileValue` (blocks `__proto__` and unknown keys).
3. Resolve the user's current profile value locally in the API.
4. Set `checkedByDefault = !effectivePolicy.requiresUserApproval`.
5. Return only to the authenticated extension side panel so the user can review before clicking Fill.

## Logging redaction
Pino redacts:
- `authorization`, `cookie`, `set-cookie`, passwords, JWTs, API keys, service tokens
- profile fields (`personal`, `education`, `experience`, `skills`, `projects`, `customAnswers`, `email`, `phone`)
- resume URLs, storage credentials, and file contents

Log opaque IDs, event names, provider/model names, counts, and redacted error categories only.
