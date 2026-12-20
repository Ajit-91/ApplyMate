# Antigravity Agent Instructions — ApplyMate

## Mission
Implement ApplyMate as a modular, reusable form-automation platform according to the documentation in `docs/`. Treat this repository's documented decisions as authoritative unless the user explicitly approves a change.

## Mandatory operating rules
1. **One phase at a time.** Follow `docs/phase-wise-roadmap.md` in order. Implement only the current phase.
2. Before coding a phase, inspect the repository and relevant docs, summarize the intended scope and files, and identify risks or unresolved decisions.
3. Do not start the next phase until the current phase is implemented, tests pass, documentation/roadmap are updated, and the user explicitly approves proceeding.
4. Do not silently change technologies, architecture, security posture, data model, or product scope. Propose a change with trade-offs and wait for approval.
5. Do not build job discovery before its roadmap phase. Do not add unrelated features.
6. Prefer small, reviewable changes. Avoid speculative abstractions and premature microservices.
7. TypeScript strict mode. Validate all external input at runtime with Zod. Keep secrets in environment variables/secret stores.
8. Never place real secrets, tokens, personal profile data, resume contents, or authentication state in source control, logs, fixtures, screenshots, or documentation.
9. AI output is untrusted. Validate it against schemas and allowlists. Never execute model-generated code, selectors, scripts, shell commands, or arbitrary property paths.
10. The AI must not receive actual profile values by default. Follow the privacy policy in `field-registry-and-privacy.md`.
11. Do not bypass CAPTCHA, MFA, anti-bot controls, paywalls, access restrictions, or website terms. Pause and request user action where needed.
12. Never click a final submit button without an explicit, authenticated, task-specific user approval. Approval must be persisted and auditable.
13. Never blindly retry an ambiguous submission. Use `UNKNOWN` and inspect the site before considering another attempt.
14. Checkpoint meaningful progress. Browser storage state does not preserve DOM form values. Follow `error-recovery.md`.
15. Treat screenshots and page metadata as potentially sensitive. Restrict access, redact where feasible, and apply retention limits.
16. Do not expose Chrome DevTools, VNC, x11vnc, or worker management ports publicly. Remote-view access must be short-lived, authenticated, scoped to the task, and revocable.
17. For the 1 GB Oracle VM, enforce a single active browser session initially. Measure memory and CPU. Do not assume the proposed remote-view stack will fit.
18. Keep the engine independent from web and Telegram adapters. No Telegram-specific code in the engine.
19. Do not introduce Docker as a requirement for the initial browser-worker deployment.
20. Use safe, bounded retries. Never loop indefinitely.
21. Update relevant docs when implementation reveals a necessary change, but do not treat documentation edits as approval to change a decision.
22. Do not claim a feature works unless it has tests or a documented manual verification result.

## Expected workflow for every phase
- Read the phase and its dependencies.
- Inspect existing code before editing.
- State assumptions and unresolved questions.
- Implement only in-scope work.
- Add unit/integration tests and update docs.
- Run formatter, lint, typecheck, tests, and build commands that exist.
- Report changed files, decisions, test results, known limitations, and manual steps.
- Update the roadmap status.
- Stop and ask for explicit approval before the next phase.

## Engineering conventions
- Use clear names, small modules, explicit interfaces, and dependency injection where useful.
- Keep API contracts versionable and validate request/response boundaries.
- Use UTC timestamps in persisted records.
- Use stable IDs for tasks, steps, fields, and browser sessions.
- Make task transitions explicit and validated; reject invalid transitions.
- Avoid storing duplicate sensitive values. Store references and metadata where possible.
- Use idempotency keys for task creation and other retryable API operations.
- Pino logs must redact authorization headers, cookies, tokens, passwords, profile values, resume URLs, and storage credentials.
- Use deterministic test fixtures with synthetic data only.


## Package Manager Decision

Use **npm with npm workspaces** throughout this repository. Do not use pnpm, Yarn, or mix lockfiles. The root `package.json` declares `apps/*` and `packages/*` as workspaces. Use `npm install` locally and `npm ci` in reproducible CI/deployment environments once the root `package-lock.json` has been generated and committed. Do not commit `pnpm-lock.yaml` or `pnpm-workspace.yaml`.

## Authentication Decision

Implement email/password authentication only. Hash passwords with bcrypt. Do not implement Google OAuth, social login, OAuth callback routes, OAuth account linking, or Google-specific environment variables.
