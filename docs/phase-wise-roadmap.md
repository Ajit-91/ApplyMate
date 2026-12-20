# Phase-wise Implementation Roadmap

**Rule:** Implement one phase, test it, update docs, report results, and wait for explicit user approval before starting the next phase.

Status values: `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `DONE`, `APPROVED`.

## Phase 0 — Foundation and architecture
Scope:
- Inspect environment and create npm-workspaces monorepo.
- Root scripts, strict TypeScript config, lint/format, shared conventions.
- `.gitignore`, `.env.example`, README, health conventions.
- Minimal package/app scaffolds only; no business features.
Acceptance:
- Clean install.
- Lint, typecheck, tests, and builds pass.
- No secrets committed.
- Workspace boundaries documented.
Tests: CI smoke, package resolution, env validation.
Stop for approval.

## Phase 1 — Authentication and user profile
Scope:
- Email/password registration, login, logout, and current-user endpoint.
- User/profile models and CRUD.
- Education, experience, skills, projects, custom answers.
- Field Registry and profile policies.
Acceptance:
- Register/login/logout/me works.
- Passwords are hashed; authentication and authorization boundaries are tested.
- User A cannot access User B data.
- Profile CRUD validated with Zod.
- Sensitive values excluded from logs.
Tests: auth unit/integration, authorization matrix, validation, rate limiting, and session/token security.
Stop for approval.

## Phase 2 — Resume management
Scope:
- Private Backblaze B2 integration.
- Upload intent/completion, metadata, list, default, select, delete.
- File validation and ownership.
Acceptance:
- No public permanent resume URL.
- Object metadata consistent with B2.
- Delete cleans object and DB record safely.
- Resume bytes never reach AI.
Tests: mocked B2 integration, file signature/size validation, ownership, deletion retries.
Stop for approval.

## Phase 3 — Browser infrastructure
Scope:
- Oracle worker bootstrap and deployment scripts.
- Playwright/Chromium installation.
- Browser session manager, headless mode, task lease and cleanup.
- Resource benchmark and one-session limit.
- Prototype Xvfb/noVNC stack only after headless baseline.
Acceptance:
- Worker can start/stop one browser reliably.
- No public DevTools/VNC port.
- Resource metrics captured.
- Remote viewer optional and can be disabled.
- No Docker dependency.
Tests: worker smoke, timeout/cleanup, crash/restart, memory benchmark on VM.
Stop for approval.

## Phase 4 — Form detection
Scope:
- Inspect visible fields, labels, types, options, required state, buttons, file inputs.
- Stable field IDs and sanitized metadata.
- Dynamic/conditional reinspection.
Acceptance:
- Detection fixture coverage.
- No password/cookie/hidden-value leakage.
- Unknown controls marked unsupported/unresolved.
Tests: synthetic local forms and Playwright fixtures.
Stop for approval.

## Phase 5 — AI mapping
Scope:
- AI provider interface and Gemini adapter.
- Sanitization and registry subset selection.
- Structured mapping output, Zod validation, confidence/review.
Acceptance:
- AI gets metadata/allowed key definitions, not profile values by default.
- Invalid/arbitrary model output rejected.
- Sensitive fields unresolved or require user review.
- Quota and timeout failures handled.
Tests: provider mocks, prompt-injection fixtures, schema and policy tests.
Stop for approval.

## Phase 6 — Form execution engine
Scope:
- Resolve allowed values server-side.
- Fill supported controls, upload resume, verify.
- Multi-step handling.
- Persist checkpoints and resume from them.
Acceptance:
- Engine independent of HTTP/Telegram.
- Field states correct.
- Checkpoint after each completed step.
- Browser restart can re-inspect and reconstruct safe progress.
Tests: local multi-step forms, dynamic fields, browser crash/restart, changed profile values.
Stop for approval.

## Phase 7 — Recovery and approval
Scope:
- Error classification and bounded retries.
- User intervention pause/resume.
- Checkpoint manager and expiry.
- Review UI/API.
- Explicit final approval and submission verification.
Acceptance:
- No submit without task-specific approval.
- Approval persisted and auditable.
- Ambiguous result becomes UNKNOWN; no blind retry.
- Inactivity cleanup and resume path works in test fixtures.
Tests: fault injection, duplicate-click prevention, stale approval, crash during submit.
Stop for approval.

## Phase 8 — Automation API and Telegram
Scope:
- Public task API and authenticated worker protocol.
- Telegram bot adapter using grammY.
- Secure account linking.
- Task status, pause/resume/cancel, notifications, scoped review links.
Acceptance:
- Telegram uses same API/engine.
- No Telegram-specific logic in engine.
- User ownership enforced.
Tests: API integration, bot command tests, account-link expiry/replay.
Stop for approval.

## Phase 9 — Dashboard and tracking
Scope:
- Task history/details, status timeline, field review, resume task, errors, metrics.
- Progress via polling initially; consider Socket.IO only if needed.
Acceptance:
- Clear status and recovery actions.
- No sensitive values in notification/event payloads.
- Accessible responsive UI.
Tests: component, API integration, E2E task lifecycle.
Stop for approval.

## Phase 10 — Job discovery (deferred)
Scope:
- Authorized source integrations and job normalization.
- Filtering/matching and deduplication.
- Start automation from selected job.
Acceptance:
- Respect source terms and access restrictions.
- No unsupported scraping or bypass.
- Direct URL automation remains usable without discovery.
Stop for approval.

## Phase 11 — Production hardening
Scope:
- Security review, monitoring, backups, retention, incident response.
- Performance and resource optimization.
- CI/CD and deployment verification.
Acceptance:
- Recovery drills and backup restore tested.
- Security issues triaged.
- Resource limits documented.
- Operational runbooks complete.
Stop for approval.

## Roadmap status
- **Phase 0 — Foundation and architecture:** `APPROVED` (user approved proceeding to Phase 1; Rollup native-addon block subsequently resolved via official `@rollup/wasm-node@4.71.1` override).
- **Phase 1 — Authentication and user profile:** `APPROVED` (user approved and proceeded to Phase 2).
- **Phase 2 — Resume management:** `DONE` (awaiting user approval before Phase 3)
  - Storage & DB: `@applymate/storage` (`ObjectStorageClient` interface + `B2S3StorageClient` using `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`, random `resumes/<userId>/<uuid>.pdf` keys, `attachment` download disposition, 5-byte range read helper); `ResumeModel` and `MongooseResumeRepository` in `@applymate/database`.
  - Backend (`apps/api`): `/api/v1/resumes/upload-intent`, `/complete`, `GET /`, `GET /:resumeId`, `GET /:resumeId/download`, `PATCH /:resumeId`, `DELETE /:resumeId`; strict PDF-only (max 5 MB) validation by extension, MIME, B2 `headObject` size/MIME match, and `%PDF-` magic bytes; invalid uploads immediately deleted from B2; bounded deletion retries (3 attempts) keeping `DELETE_PENDING` with safe error codes on persistent failure; signed URLs & `objectKey` redacted in Pino logs; `storage` readiness check added to `/ready`.
  - Frontend (`apps/web`): Protected `/resumes` page (linked from `Navbar`) supporting 3-step direct presigned upload, list, default switching, rename, short-lived download, and delete.
  - Passing checks: `npm install` (`0` vulnerabilities), `npm run format`, `npm run lint`, `npm run typecheck` (all 9 workspaces), `npm run build:apps` (`vite build` 667ms), `node --test tests/node/*.test.mjs` (**18/18** passing), and workspace Vitest suites.
  - Manual verification remaining: configure Backblaze B2 bucket CORS (`PUT` from `http://localhost:5173`) and test live browser upload/download/delete against your private B2 bucket.
- **Phases 3–11:** `NOT_STARTED`.
- Stop here and wait for explicit user approval before starting Phase 3 (Browser infrastructure).
