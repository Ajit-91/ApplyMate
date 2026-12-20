# Field Registry and Privacy

## Purpose
The Field Registry is the policy-controlled bridge between form fields and profile data. It prevents the AI from becoming a data-access layer.

## Example definition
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
  sensitivity: "normal" | "personal" | "sensitive";
}
```

## Separate permissions
- `canShareWithAI`: whether the key/description itself may be included in AI context. This does not mean its value may be shared.
- `canUseForAnswerGeneration`: whether its value may be included in a tightly scoped answer-generation request. Default false.
- `requiresUserApproval`: whether use of the field must be surfaced for user approval.
- `sensitivity`: classification for handling, logging, retention, and UI display.

## Default policy
- Actual profile values are not sent to AI.
- Email, phone, address, salary, and other personal identifiers are not sent to AI for personalized answers.
- Resume content is never sent to AI.
- Only the minimum relevant field definitions are sent.
- Backend resolves values after AI returns a valid allowlisted key.
- A value is fetched just-in-time for the specific task/field.
- Never log actual field values.

## Value resolution
1. Validate task ownership.
2. Validate mapping key against server-side registry.
3. Validate field policy and task state.
4. Read the user's current profile value.
5. Apply deterministic formatting and type validation.
6. Return only to the authorized worker for the exact field operation.
7. Do not persist the resolved value in checkpoint or event records.

## Data categories
Classify values as normal, personal, or sensitive. The classification must drive policy, not merely UI styling. Sensitive values should generally be unresolved until the user explicitly provides/approves them.

## Screenshots and artifacts
Screenshots can contain PII, personal accounts, and session details. Store only when needed; restrict access by task owner; encrypt in transit and at rest; use short-lived links; redact where feasible; set retention; never expose via public bucket.

## Logging
Redact:
- passwords, OTPs, API keys, OAuth tokens, cookies, auth headers
- profile values and generated answers
- resume URLs and file contents
- browser storage state
- full HTML and screenshots
Log opaque IDs, event categories, timing, counts, and safe error summaries.

## User control
Users must be able to edit profile data, see unresolved fields, review sensitive mappings, select resume, pause/cancel tasks, and approve final submission. Never infer consent from starting a task.
