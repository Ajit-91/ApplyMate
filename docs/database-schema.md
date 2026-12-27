# Database Schema

MongoDB collections managed via Mongoose ODM in `@applymate/database`, with explicit ownership, validation, UTC timestamps, and indexes.

## `users`
- `_id`
- `email` (normalized lowercase, unique)
- `passwordHash` (`bcryptjs`, excluded from default projections)
- `displayName`
- `status` (`active` | `disabled`)
- `createdAt`, `updatedAt`

Email/password only — no OAuth or social-login fields.

## `refresh_tokens`
- `_id`, `userId`, `familyId`
- `tokenHash` (SHA-256 hash of opaque 256-bit refresh token, unique)
- `expiresAt` (TTL index)
- `revokedAt`, `replacedByTokenHash`
- `createdAt`

## `user_profiles`
- `_id`, `userId` (unique)
- `personal`: `fullName`, `firstName`, `middleName`, `lastName`, `pronouns`, `email`, `phoneCountryCode`, `phone`, `location`, `city`, `state`, `country`, `postalCode`, `linkedinUrl`, `githubUrl`, `portfolioUrl`, `websiteUrl`, `summary`, `workAuthorization`, `requiresSponsorship`, `willingToRelocate`, `salaryExpectation`, `currentSalary`, `salaryCurrency`, `totalExperienceYears`, `totalExperienceMonths`, `preferredLocations`, `gender`, `dateOfBirth`, `earliestStartDate`, `noticePeriod`
- `education[]`, `experience[]`, `skills[]`, `projects[]`, `customAnswers[]`
- `fieldPolicyOverrides[]`: subdocument array `{ key, canShareWithAI, canUseForAnswerGeneration, requiresUserApproval }` (array form avoids MongoDB dotted-key collisions)
- `createdAt`, `updatedAt`

## `resumes`
- `_id`, `userId`
- `name`, `originalFilename`
- `objectKey`, `bucket`, `mimeType` (`application/pdf`), `size` (max 5 MB)
- `status` (`PENDING_UPLOAD` | `READY` | `DELETE_PENDING` | `DELETED`)
- `isDefault`
- `createdAt`, `updatedAt`, `deletedAt`

Stores metadata and object key only — never PDF bytes.

## `job_analyses`
Temporary cache of web-grounded AI job analyses before saving (24-hour TTL index on `expiresAt`).
- `_id`, `userId`
- `applicationUrl`
- `jobDescription` (optional bounded text snippet extracted during analysis, max 4,000 chars)
- `analysis`: `companyName`, `roleTitle`, `companySize`, `fundingAndOutlook`, `reviewsAndRatings`, `onlinePresenceAndTrust`, `companyOverviewAndGoals`, `recommendation`, `score`, `sources[]` (`{ title, url, kind? }`), `groundedWithSearch`, `companySourcesFound?`, `provider`, `model`, `analyzedAt`
- `savedJobId` (nullable ref when saved to `saved_jobs`)
- `expiresAt` (TTL index), `createdAt`

## `saved_jobs`
Authoritative repository of jobs saved by the user after AI analysis or marked applied via the Chrome extension.
- `_id`, `userId`
- `applicationUrl`
- `source`: `web` | `telegram` | `extension`
- `status`: `SAVED` | `APPLIED` | `INTERVIEWING` | `REJECTED` | `SKIPPED` | `ARCHIVED`
- `selectedResumeId` (optional)
- `notes` (optional, max 1,000 chars)
- `jobDescription` (optional, editable, max 4,000 chars; copied from `job_analyses` on save)
- `jobAnalysis` (optional embedded analysis subdocument)
- `outreach` (optional): `{ linkedinConnectionNote (≤300), linkedinDm, emailSubject, emailBody, usedProfileKeys[], provider, model, generatedAt }`
- `appliedAt` (nullable UTC timestamp)
- `createdAt`, `updatedAt`

## `telegram_link_codes` & `telegram_accounts`
- `telegram_link_codes`: one-time SHA-256-hashed link codes with `expiresAt` TTL index and `usedAt`.
- `telegram_accounts`: unique mapping between `userId` and `telegramUserId` with `linkedAt`.

## Indexes
- `users`: unique `email`.
- `refresh_tokens`: unique `tokenHash`, TTL `expiresAt`, `familyId`.
- `user_profiles`: unique `userId`.
- `resumes`: `userId + createdAt`.
- `job_analyses`: `userId + createdAt`, TTL `expiresAt`.
- `saved_jobs`: `userId + createdAt`, `userId + status + updatedAt`.
- `telegram_link_codes`: unique `codeHash`, TTL `expiresAt`.
- `telegram_accounts`: unique `userId`, unique `telegramUserId`.

## Data lifecycle
- Deleting a resume deletes all exact-key versions and delete markers in Backblaze B2 (retrying transient failures and keeping `DELETE_PENDING` on persistent error).
- Pending `job_analyses` expire automatically after 24 hours; once saved, the analysis snapshot lives on `saved_jobs`.
- Never store passwords, API keys, cookies, raw HTML, or resume bytes in MongoDB.
