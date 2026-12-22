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
- **Phase 2 — Resume management:** `APPROVED` (live Backblaze B2 upload confirmed; hard-delete fix applied to remove all exact-key B2 versions and delete markers via `ListObjectVersionsCommand` + `VersionId`).
- **Phase 3 — Browser infrastructure:** `APPROVED` (user approved and proceeded to Phase 4; added conditional Windows dev support + `smoke:local` script).
- **Phase 4 — Form detection:** `APPROVED` (user approved and proceeded to Phase 5; verified in real Playwright Chromium via `test:fixtures`).
- **Phase 5 — AI mapping:** `APPROVED` (user approved and proceeded to Phase 6; live `gemini-2.5-flash` mapping test passed).
- **Phase 6 — Form execution engine:** `APPROVED` (user approved and proceeded to Phase 7; real Playwright Chromium E2E `test:engine` passed).
- **Phase 7 — Recovery and approval:** `APPROVED` (user approved and proceeded to Phase 8).
- **Phase 8 — Automation API and Telegram:** `DONE` (awaiting user approval before Phase 9)
  - Shared contracts, validation & logging: `TaskSummary`, `QUEUE_JOB_ACTIONS`, `TaskQueueJobPayload`, `TelegramLinkCodeResponse`, `TelegramAccountStatusResponse`, `TelegramNotificationPayload` in `@applymate/shared-types`; `createTaskRequestSchema`, `workerClaimTaskSchema`, `workerUpdateStatusSchema`, `workerCheckpointSchema`, `telegramCompleteLinkSchema`, `telegramTaskActionSchema`, `telegramBotEnvSchema`, and `TELEGRAM_BOT_TOKEN` / `TELEGRAM_SERVICE_TOKEN` / `TELEGRAM_LINK_TTL_SECONDS` env keys in `@applymate/validation`; Pino redaction for `x-telegram-service-token`, `telegramBotToken`, `telegramServiceToken`, `linkCode`, and `codeHash` in `@applymate/logger`.
  - Queue producer (`@applymate/queue`): minimal BullMQ `^6.9.0` + Redis producer (`BullMqTaskQueueProducer`) with `assertSafeQueuePayload` enforcing ID-only payloads (`taskId`, `action`, `requestedAt`), `parseRedisConnection` supporting `rediss://` TLS, and `buildQueueJobId` avoiding colons rejected by BullMQ (`0` npm audit vulnerabilities).
  - Database (`@applymate/database`): `TelegramLinkCodeModel` (unique `codeHash` + TTL on `expiresAt`), `TelegramAccountModel` (unique `userId` and `telegramUserId`), `TaskEventModel` (indexed `{ taskId: 1, occurredAt: 1 }` and `{ userId: 1, occurredAt: -1 }`), `MongooseTelegramRepository` (atomic single-use `redeemLinkCodeAtomic`), `MongooseTaskEventRepository`, and extended `task.repository.ts` (`create`, `findByIdempotencyKey`, `findById`, `listByUser`, `updateStatusForUser`, `claimByWorker`, `updateFromWorker`).
  - API (`apps/api`):
    - Public task API (`/api/v1/automation/tasks`, list, get, pause, resume, cancel, events polling) with SSRF URL validation (`apps/api/src/automation/url-validator.ts`), idempotency key deduplication, resume ownership check, and CSRF + JWT auth.
    - Internal worker protocol (`/api/v1/internal/worker/tasks/:taskId/{claim,status,checkpoint,profile-values,approval}`) protected by constant-time `x-worker-token` (`crypto.timingSafeEqual`) outside browser CSRF middleware.
    - Telegram linking API (`/api/v1/telegram/{link-code,status,link}`) and internal bot API (`/api/v1/internal/telegram/{complete-link,tasks/:taskId,tasks/:taskId/pause|resume|cancel}`) protected by constant-time `x-telegram-service-token` and reusing the same `TaskService`.
  - Telegram bot adapter (`apps/telegram-bot`): `grammY` pure API client (`HttpApplyMateApiClient` + `createTelegramBot`) handling `/start`, `/link <code>`, `/status <taskId>`, `/pause <taskId>`, `/resume <taskId>`, `/cancel <taskId>`, and `/review <taskId>` (scoped `${PUBLIC_APP_URL}/review/${taskId}` links). Verified zero Telegram-specific logic in `@applymate/automation-engine` and zero engine/DB/Playwright imports in `apps/telegram-bot`.
  - Passing checks: `npm run format`, `npm run lint`, `npm run typecheck` (all **13** workspaces), `npm run build:apps` (`vite build` 2.02s), `npm audit` (**0 vulnerabilities**), `node --test tests/node/*.test.mjs` (**30/30** passing across 11 suites), `@applymate/queue` Vitest (**5/5** passing), and `@applymate/telegram-bot` Vitest (**5/5** passing).
- **Phases 9–11:** `NOT_STARTED`.
- Stop here and wait for explicit user approval before starting Phase 9 (Dashboard and tracking).
