# API Specification (Initial Contract)

Exact route naming can be finalized in Phase 1/8, but preserve these behaviors and security boundaries.

## Conventions
- JSON over HTTPS.
- Authenticated routes require user identity from verified server-side auth, never from a client-supplied `userId`.
- Validate every request with Zod.
- Use consistent error envelope:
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
- Do not return stack traces, secrets, profile values, cookies, or internal infrastructure details.
- Use idempotency keys for task creation.

## Authentication
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- No OAuth or social-login routes.
- Select a secure cookie/session or token strategy during Phase 1. Protect against CSRF, XSS token theft, and token replay. Authentication is email/password only.

## Profile
- `GET /api/v1/profile`
- `PUT /api/v1/profile`
- `PATCH /api/v1/profile`
- `GET /api/v1/profile/field-registry`

## Resumes
- `POST /api/v1/resumes/upload-intent`
- `POST /api/v1/resumes/complete`
- `GET /api/v1/resumes`
- `PATCH /api/v1/resumes/:resumeId`
- `DELETE /api/v1/resumes/:resumeId`
- Download/view should use a short-lived authorized URL or controlled stream; never public permanent URLs.

## Automation tasks
- `POST /api/v1/automation/tasks`
  - Input: `applicationUrl`, optional `resumeId`, optional idempotency key.
  - Output: `taskId`, initial `status`.
- `GET /api/v1/automation/tasks`
- `GET /api/v1/automation/tasks/:taskId`
- `POST /api/v1/automation/tasks/:taskId/pause`
- `POST /api/v1/automation/tasks/:taskId/resume`
- `POST /api/v1/automation/tasks/:taskId/cancel`
- `GET /api/v1/automation/tasks/:taskId/events` (polling endpoint initially).
- `GET /api/v1/automation/tasks/:taskId/review`
- `POST /api/v1/automation/tasks/:taskId/approve-submission`
  - Must be authenticated, authorized, task-specific, versioned, and auditable.
  - Reject stale review versions and invalid task states.
- `GET /api/v1/automation/tasks/:taskId/remote-view` (only if remote view is enabled; return a short-lived scoped access descriptor, not raw VNC credentials).

## Worker protocol
Worker communication must be authenticated and scoped. Use queue messages containing identifiers and minimal metadata. Worker retrieves only the data it needs through a service-to-service channel. Do not put raw profile values or credentials in Redis job payloads.

Potential internal operations:
- claim task / lease
- report safe status and progress
- request sanitized form mapping
- request permitted profile values from API
- report field verification
- request checkpoint persistence
- report user-intervention requirement
- request approval state
- report submission verification

## Task creation security
- Allow only HTTP/HTTPS as explicitly supported; normally require HTTPS.
- Block localhost, private, link-local, loopback, multicast, reserved, and cloud metadata IP ranges.
- Resolve and validate all A/AAAA records; protect against DNS rebinding and redirects.
- Revalidate each navigation and redirect.
- Apply navigation, download, upload, and execution timeouts.
- Consider domain allowlists or user confirmation for unknown hosts.
- Never permit arbitrary worker filesystem paths or shell commands from API input.

## Telegram adapter
Telegram must use the same API/application services. Link Telegram identity to an authenticated ApplyMate account through a short-lived one-time linking flow. Never trust Telegram username alone as account authentication.
