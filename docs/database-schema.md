# Database Schema (Logical Proposal)

Use MongoDB collections with explicit ownership, indexes, validation, and timestamps. Exact schema implementation belongs to the relevant roadmap phase.

## Users
- `_id`
- `email` (normalized, unique)
- `passwordHash` (required for every account)
- No social-provider or OAuth fields; email/password only.
- `displayName`
- `createdAt`, `updatedAt`
- `status`

Never store plaintext passwords. Store only a bcrypt password hash; never return it in API responses or logs.

## UserProfiles
- `_id`, `userId` (unique)
- `personal`: manually entered fields
- `education[]`
- `experience[]`
- `skills[]`
- `projects[]`
- `customAnswers[]`
- `createdAt`, `updatedAt`

Keep data structured and keyed. Do not store a second redundant copy of profile values in task records.

## Resumes
- `_id`, `userId`
- `name`, `originalFilename`
- `objectKey`, `bucket`
- `mimeType`, `size`
- `isDefault`
- `createdAt`, `updatedAt`
- optional `deletedAt`

Store object metadata, not file bytes. Enforce ownership on every operation.

## AutomationTasks
- `_id`, `userId`
- `applicationUrl` (validated; consider storing normalized URL)
- `status`
- `selectedResumeId` (optional)
- `currentStep`, `totalSteps` (total may be unknown)
- `createdAt`, `updatedAt`, `startedAt`, `completedAt`
- `lastActivityAt`
- `workerId`, `browserSessionId` (opaque identifiers)
- `failureCategory`, `safeFailureMessage`
- `approval`: `{ status, approvedBy, approvedAt, approvalVersion }`
- `submission`: `{ status, attemptedAt, verifiedAt, confirmationReference? }`
- `idempotencyKey`

Avoid storing raw form values. Do not store credentials, cookies, page source, or full HTML in task documents.

## FormSteps
- `_id`, `taskId`, `stepIndex`
- `safeLabel`, `status`
- `detectedAt`, `completedAt`
- `fieldIds[]`
- `checkpointVersion`

## FieldMappings
- `_id`, `taskId`, `stepIndex`, `fieldId`
- `fieldType`, `label` (sanitized/length-limited)
- `profileKey` (allowlisted key only)
- `mappingKind`: `DIRECT | DERIVED | GENERATED | UNRESOLVED`
- `confidence`
- `requiresReview`
- `status`
- timestamps

Do not persist actual profile values in mappings.

## TaskCheckpoints
- `_id`, `taskId`, `version`
- `currentStep`, `totalSteps`
- `completedFieldIds[]`
- safe mapping references and statuses
- `browserSessionId`
- `lastCheckpointAt`, `expiresAt`
- `authStateReference` (encrypted protected reference only, if enabled)
- `recoveryStatus`

Checkpoint must not contain raw PII values, passwords, OTPs, cookies, or unencrypted browser storage state.

## BrowserAuthStates (optional)
Store encrypted browser storage state only if a security review approves it. Include user/task ownership, encryption key version, creation/expiry, and revocation metadata. Prefer a dedicated encrypted secret store or encrypted object storage. Do not put raw state in logs or ordinary MongoDB fields.

## AuditEvents
- `_id`, `userId`, `taskId`
- `eventType`
- `occurredAt`
- safe metadata (no secrets/PII values)
- actor (`USER | SYSTEM | WORKER`)
- approval and submission audit records

## Indexes
- Users: unique normalized email.
- UserProfiles: unique userId.
- Resumes: userId + createdAt.
- AutomationTasks: userId + createdAt; status + updatedAt; unique userId + idempotencyKey where applicable.
- FormSteps: taskId + stepIndex unique.
- FieldMappings: taskId + stepIndex + fieldId unique.
- TaskCheckpoints: taskId + version unique; TTL index on expiresAt only if TTL semantics are appropriate.
- AuditEvents: taskId + occurredAt and userId + occurredAt.

## Data lifecycle
- Define retention for tasks, screenshots, logs, checkpoints, and auth state.
- Deleting a resume must delete its B2 object and metadata, with safe retry/compensation.
- Expired checkpoints must not silently restart or submit tasks.
- User deletion must cascade or schedule deletion of owned objects and records.
