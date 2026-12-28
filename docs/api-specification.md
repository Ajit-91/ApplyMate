# API Specification

All routes are served over HTTPS in production and versioned under `/api/v1/*`.

## Conventions
- JSON request/response bodies validated strictly with Zod.
- Authenticated routes derive `userId` strictly from verified server-side auth (`am_access` cookie or `Authorization: Bearer` token), never from client-supplied fields.
- Standard error envelope:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request could not be processed.",
    "requestId": "opaque-id",
    "details": []
  }
}
```
- Never return stack traces, secrets, API keys, password hashes, cookies, or raw object keys.

## Health & Readiness
- `GET /health`
- `GET /ready`

## Authentication (email/password only)
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`

No OAuth or social-login routes. Cookie-authenticated mutations require Origin/Referer CSRF validation.

## Profile & Field Registry
- `GET /api/v1/profile`
- `PUT /api/v1/profile`
- `PATCH /api/v1/profile`
- `GET /api/v1/profile/field-registry` (returns all 36 definitions merged with the caller's `fieldPolicyOverrides`)

## Resumes (Backblaze B2)
- `POST /api/v1/resumes/upload-intent`
- `POST /api/v1/resumes/complete`
- `GET /api/v1/resumes`
- `GET /api/v1/resumes/:resumeId`
- `PATCH /api/v1/resumes/:resumeId`
- `GET /api/v1/resumes/:resumeId/download` (short-lived presigned URL)
- `DELETE /api/v1/resumes/:resumeId` (removes exact-key object versions and delete markers)

## Saved Jobs, AI Job Analysis & Recruiter Outreach
- `GET /api/v1/jobs?status=<SAVED|APPLIED|INTERVIEWING|REJECTED|SKIPPED|ARCHIVED>`
- `POST /api/v1/jobs/analyze` — validates HTTPS job URL (SSRF check), fetches bounded metadata & snippet, runs Tavily + LLM fallback chain, stores 24h record in `job_analyses`.
- `POST /api/v1/jobs/from-analysis` — saves analyzed job (`jobAnalysis` + `jobDescription`) into `saved_jobs`. Idempotent when the same analysis is saved twice.
- `GET /api/v1/jobs/:jobId`
- `PATCH /api/v1/jobs/:jobId` — updates `status`, `notes`, `jobDescription`, or `selectedResumeId`.
- `DELETE /api/v1/jobs/:jobId`
- `POST /api/v1/jobs/:jobId/outreach/generate` — body `{ target: 'all' | 'linkedinConnectionNote' | 'linkedinDm' | 'email', jobDescription?: string }`. Enforces strict opt-in (`canUseForAnswerGeneration === true`) across the caller's Field Registry policies, merges partial regenerations with existing messages, and persists `outreach` on `saved_jobs`.

## Chrome Extension (MV3)
CORS allows `chrome-extension://` origins with stateless `Authorization: Bearer` tokens (no cookies/credentials).
- `POST /api/v1/extension/auth/login`
- `POST /api/v1/extension/auth/refresh`
- `POST /api/v1/extension/auth/logout`
- `POST /api/v1/extension/map-and-resolve` — accepts sanitized DOM snapshot; enforces per-user `canShareWithAI` and `requiresUserApproval`; never sends profile values to AI; returns resolved values and `checkedByDefault` flags.
- `POST /api/v1/extension/mark-applied` — saves an `APPLIED` entry with `source: 'extension'` in `saved_jobs`.

## Telegram Bot Integration
User routes (authenticated web session):
- `POST /api/v1/telegram/link-code`
- `GET /api/v1/telegram/status`
- `DELETE /api/v1/telegram/link`

Embedded bot webhook (production):
- `POST /bot<TELEGRAM_BOT_TOKEN>` — handled directly inside `apps/api` by grammY `webhookCallback(bot, 'express')` (calls `TelegramLinkService` and `JobAnalysisService` in-process; polling is used automatically in local development).

## URL Security (Job Analysis)
- Allow `https://` only.
- Resolve DNS A/AAAA records and block localhost, private, link-local, loopback, multicast, reserved, and cloud metadata IP ranges.
- Revalidate redirects manually (bounded to 2 hops).
- Enforce fetch timeout (5s) and bounded response size (256 KB).
