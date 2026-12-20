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
- **Phase 1 — Authentication and user profile:** `DONE` (awaiting user approval before Phase 2)
  - Backend: `@applymate/field-registry`, `@applymate/database` (Mongoose ODM v9: `User`, `RefreshToken`, `UserProfile` models + repositories), shared auth/profile types & strict Zod schemas, expanded Pino PII/auth redaction, and `apps/api` Phase 1 routes (`/api/v1/auth/register`, `/login`, `/refresh`, `/logout`, `/me`; `/api/v1/profile` `GET`/`PUT`/`PATCH`; `/api/v1/profile/field-registry`).
  - Frontend (`apps/web`): Landing page (`/`), email/password Login (`/login`) and Register (`/register`) pages, protected Profile & Field Registry viewer/editor (`/profile`), cookie-based API client (`credentials: 'include'`, single-flight refresh retry, no tokens in `localStorage`), and Vite `/api` dev proxy.
  - Passing checks: `npm install` (`0` vulnerabilities with `mongoose@^9.13.6` and `rollup: npm:@rollup/wasm-node@4.71.1` override), `npm run format:check`, `npm run lint`, `npm run typecheck` (all 8 workspaces), `npm run test` (**25/25 Vitest tests** across all 8 suites including `App.test.tsx`), `npm run test:node` (**14/14** pure-Node integration/unit tests), and `vite build` (633ms).
  - Manual verification remaining: live MongoDB Atlas + browser end-to-end walkthrough of `/`, `/login`, `/register`, `/profile`.
- **Phases 2–11:** `NOT_STARTED`.
- Stop here and wait for explicit user approval before starting Phase 2 (Resume management).
