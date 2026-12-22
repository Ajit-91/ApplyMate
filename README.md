# ApplyMate

ApplyMate is a modular, privacy-conscious form automation platform. Its first priority is reliable automation of user-provided URLs—not job discovery.

A user supplies a form URL. ApplyMate inspects the form, maps fields to the user's manually maintained profile, fills and verifies the form, supports multi-step flows, and pauses for human review. **The user must explicitly approve the final submission.**

## Product principles
1. The automation engine is independent of the web UI, Telegram, and any particular entry point.
2. AI interprets form metadata; backend policy resolves user data; Playwright interacts with the browser.
3. Never guess high-impact answers such as salary, work authorization, legal declarations, or eligibility.
4. Never bypass CAPTCHA, anti-bot controls, MFA, or website access restrictions. Pause for the user.
5. Never submit without explicit, recorded user approval.
6. Persist progress and recover from browser/process loss. Do not rely on an indefinitely running browser.
7. Do not expose credentials, personal values, browser debugging ports, or VNC ports.
8. Build and validate one roadmap phase at a time. Stop for user approval before beginning the next phase.

## Monorepo Layout & Workspace Boundaries
This repository uses **npm workspaces** (`apps/*`, `packages/*`) with TypeScript strict mode and ESM (`"type": "module"`).

```text
applymate/
├── apps/
│   ├── api/              # Express HTTP API (/health, /ready, /api/v1/auth/*, /api/v1/profile/*)
│   ├── browser-worker/   # Worker scaffold (Phase 0: env validation + startup health; no Playwright yet)
│   └── web/              # React + TypeScript + Tailwind CSS (Vite): landing, auth, and profile UI
├── packages/
│   ├── shared-types/     # Runtime-independent shared contracts (health, errors, auth, profile, registry, resumes)
│   ├── validation/       # Zod schemas for env, envelopes, auth, profile CRUD, and resume validation
│   ├── logger/           # Pino logger factory with mandatory secret/PII/signed-URL redaction
│   ├── field-registry/   # Policy-controlled profile key allowlist and AI-sharing rules
│   ├── storage/          # Private Backblaze B2 S3-compatible presigned storage client
│   ├── ai-provider/      # AIProvider interface, Gemini adapter, sanitization, and policy validator
│   └── database/         # Mongoose ODM connection, models (User, RefreshToken, UserProfile, Resume), repositories
├── tests/                # Root Vitest smoke test and pure-Node test suite (tests/node/*.test.mjs)
├── .github/workflows/    # GitHub Actions CI smoke workflow
├── docs/                 # Authoritative project documentation and roadmap
└── .agent/workflows/     # Implementation and code-review workflows
```

### Dependency Rules
- `apps/web` may import `@applymate/shared-types` (never server-only packages like `@applymate/logger`, `@applymate/validation`, `@applymate/database`, or `@applymate/field-registry`).
- `apps/api` consumes `@applymate/shared-types`, `@applymate/validation`, `@applymate/logger`, `@applymate/field-registry`, and `@applymate/database`.
- `apps/browser-worker` consumes `@applymate/shared-types`, `@applymate/validation`, and `@applymate/logger`.
- `@applymate/validation`, `@applymate/field-registry`, and `@applymate/database` depend on `@applymate/shared-types`.
- `@applymate/shared-types` and `@applymate/logger` have no internal workspace dependencies.
- Future packages (`ai-provider`, `storage`, `queue`) and `apps/telegram-bot` will be created only in the phase that introduces a real consumer.

## Web Routes (Phase 1)
- `/` — Landing page (product overview, safeguards, auth CTAs)
- `/login` — Email/password sign-in
- `/register` — Email/password account creation (12-char min / 72-byte max)
- `/profile` — Protected structured profile editor and read-only Field Registry policy viewer
- `/resumes` — Protected PDF resume upload, list, default selection, rename, short-lived download, and delete

## API Endpoints (Through Phase 2)
- `GET /health`, `GET /ready`
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
- `GET /api/v1/profile`, `PUT /api/v1/profile`, `PATCH /api/v1/profile`, `GET /api/v1/profile/field-registry`
- `POST /api/v1/resumes/upload-intent`, `POST /api/v1/resumes/complete`, `GET /api/v1/resumes`, `GET /api/v1/resumes/:resumeId`, `GET /api/v1/resumes/:resumeId/download`, `PATCH /api/v1/resumes/:resumeId`, `DELETE /api/v1/resumes/:resumeId`

## Health & Error Conventions
- `GET /health` (liveness) returns `HealthResponse`: `{ status: "ok" | "degraded", service, version, timestamp }`.
- `GET /ready` (readiness) returns `ReadinessResponse`: `{ status: "ready" | "not_ready", service, version, timestamp, checks }`.
- Errors return `ApiErrorEnvelope`: `{ error: { code, message, requestId, details } }`. Stack traces, secrets, and internal infrastructure details are never returned.
- Every response includes an opaque `x-request-id` header. `x-powered-by` is disabled.

## Local Setup & Commands
Requires **Node.js `>=22.12.0`** and **npm** (bundled with Node.js). Do not use pnpm or Yarn.

```sh
npm install          # Generate/update dependencies (use `npm ci` in CI)
cp .env.example .env # Local environment placeholders (never commit `.env`)
npm run format:check # Prettier check
npm run lint         # ESLint across workspaces
npm run typecheck    # Build shared packages and typecheck all workspaces
npm run test:node    # Build packages/api/worker and run pure-Node unit/integration tests
npm run test         # Build shared packages, run workspace Vitest tests, and root smoke test (CI/Linux)
npm run build        # Build all packages and apps
```

> **Windows Note:** In PowerShell environments where `npm.ps1` is restricted, run `npm.cmd` instead.

## Read these files first
- `AGENTS.md` — mandatory implementation instructions.
- `docs/product-requirements.md` — scope and product behavior.
- `docs/system-architecture.md` — components and boundaries.
- `docs/technical-decisions.md` — approved stack and constraints.
- `docs/phase-wise-roadmap.md` — implementation sequence and acceptance criteria.
- `docs/security-guidelines.md` — security requirements.
- `.agent/workflows/implement-phase.md` — how to execute a phase.
- `.agent/workflows/code-review.md` — review checklist.

## Initial stack
React + TypeScript + Tailwind; Node.js + Express + TypeScript; MongoDB Atlas; Playwright + Chromium; Gemini behind a provider interface; Backblaze B2; BullMQ + Upstash Redis; Render for web/API; Oracle Cloud Ubuntu VM (1 GB RAM) for browser worker; grammY for Telegram; Zod; Pino; Vitest; GitHub Actions; npm workspaces.

The Oracle VM is severely resource-constrained. Start with one browser session at a time and benchmark. Remote viewing is optional and should only run for user intervention. Proposed Xvfb + x11vnc + noVNC + websockify is a prototype, not a guaranteed fit.

## Current status
Phase 5 (AI mapping) is implemented and verified with mocked provider, prompt-injection, schema, and policy tests; awaiting explicit user approval before starting Phase 6 (Form execution engine). See `docs/phase-wise-roadmap.md` and `infrastructure/oracle/README.md` for details. Job discovery is deliberately deferred to Phase 10.
