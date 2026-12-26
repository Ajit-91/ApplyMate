# Technical Decisions

These are the current approved direction. Do not silently replace them.

| Area | Decision |
|---|---|
| Monorepo | npm workspaces (`apps/*`, `packages/*`) |
| Language | TypeScript, strict mode |
| Frontend | React + TypeScript + Vite |
| Styling | Tailwind CSS |
| Backend | Node.js + Express + TypeScript |
| Database | MongoDB Atlas (Mongoose ODM) |
| Authentication | Email/password only (`bcryptjs` + HS256 JWT + rotating hashed refresh tokens) |
| File storage | Backblaze B2, private buckets/objects (presigned S3 SDK) |
| Primary form execution | Chrome Extension (Manifest V3, `apps/extension`) |
| AI Job Analysis search | Tavily Search API (`TAVILY_API_KEY`, 3 targeted queries incl. `site:linkedin.com/company`) |
| AI LLM fallback chain | Job Analysis: `gemini:gemini-2.5-flash` → `groq:openai/gpt-oss-120b` → `gemini:gemini-2.5-flash-lite` → optional `openrouter:openrouter/free` |
| AI Form Mapping | Gemini (`gemini-2.5-flash`) behind provider abstraction with per-user `canShareWithAI` overrides |
| Main hosting | Render (API + web) |
| Telegram | grammY (linking, `/analyze`, plain HTTPS URL analysis, inline Save to Jobs) |
| Validation | Zod |
| Logging | Pino (secret/PII/key redaction) |
| Testing | Vitest + Node test runner (`tests/node/*.test.mjs`) |
| CI/CD | GitHub Actions |
| Containers | Not required |

## Removed legacy components (user-approved cleanup)
- **`apps/browser-worker`** (Playwright + Chromium remote worker)
- **`packages/queue`** (BullMQ + Upstash Redis queue)
- **`infrastructure/oracle/`** (PM2 worker supervisor + Xvfb/x11vnc/noVNC/websockify scripts)
- Legacy API routes: `/api/v1/internal/worker/*`, `/api/v1/automation/tasks/*`, `/api/v1/automation/tasks/:taskId/{review,approve-submission,audit}`, and Telegram task-control endpoints (`/api/v1/internal/telegram/tasks/*`).
- Legacy Telegram bot commands: `/status`, `/pause`, `/resume`, `/cancel`, `/review`.
- Legacy web views: `TaskDetailPage`, `ReviewPage`, `StatusBadge`.
- `IN_PROGRESS` status removed from `SAVED_JOB_STATUSES`.

*(Dormant Mongoose model files `automation-task.model.ts`, `task-checkpoint.model.ts`, `audit-event.model.ts`, and `task-event.model.ts` remain only until legacy MongoDB collections are explicitly retired.)*

## Constraints and caveats
- Gemini free-tier quotas vary per project and Google Search grounding (`google_search` tool) often returns `429` without billing enabled. Using **Tavily** for web search avoids paid Gemini grounding while preserving real clickable source links.
- Groq free tier (`openai/gpt-oss-120b`) has tighter limits (`10 RPM`, `100 RPD`, `8,000 TPM`, `200,000 TPD`) than Gemini (`250,000 TPM`), so Gemini runs primary and Groq runs secondary for Job Analysis.
- Note: `llama-3.3-70b-versatile` was deprecated on Groq on August 16, 2026; default is `openai/gpt-oss-120b`.
- AI never receives actual profile values by default. Future **Phase 11 (Profile-to-JD Gap & STAR Story Mapper)** will require an explicit user opt-in and will strictly exclude sensitive fields (`email`, `phone`, `dateOfBirth`, `gender`, salary, work authorization).
- Resume parsing is not required.
- Job discovery is deferred to Phase 14.

## Resolved decisions
- **Authentication strategy (Phase 1):** Short-lived HS256 JWT access tokens (`jose`) via `HttpOnly; SameSite=Lax` cookie (`am_access`, `Secure` in production; `Authorization: Bearer` for extension/non-cookie API clients) + opaque 256-bit refresh tokens stored as SHA-256 hashes in MongoDB (`refresh_tokens` with TTL expiry, atomic rotation, and family revocation on replay). Origin/Referer CSRF check protects cookie-authenticated mutations.
- **Password hashing (Phase 1):** `bcryptjs` (pure JS `$2b$` bcrypt, configurable `BCRYPT_COST`, default `12`, min `10` in production).
- **Backblaze B2 upload strategy (Phase 2):** Direct presigned upload/download to private B2 via S3 SDK. Permanent delete enumerates and removes exact-key versions and delete markers via `ListObjectVersionsCommand` + `VersionId`. PDF only, max 5 MB, `%PDF-` magic-byte check.
- **Primary execution (Chrome Extension MV3):** Extracts sanitized DOM metadata only, calls `POST /api/v1/extension/map-and-resolve`, keeps approval-required fields unchecked by default, fills the user's live Chrome tab, attaches PDF resumes via `DataTransfer`, never clicks final Submit, and **Mark Applied** saves an `APPLIED` entry in `saved_jobs`.
- **Saved Jobs schema (`saved_jobs`):** Clean replacement for Playwright-era tasks with statuses `SAVED`, `APPLIED`, `INTERVIEWING`, `REJECTED`, `SKIPPED`, `ARCHIVED` and sources `web`, `telegram`, `extension`.
- **Per-user Field Registry overrides:** Stored as a subdocument array (`fieldPolicyOverrides`) on `user_profiles` to avoid MongoDB dotted-key collisions. `requiresUserApproval` controls default checkboxes in the Chrome extension; `canShareWithAI` filters metadata keys sent to AI (`canUseForAnswerGeneration` is reserved for future drafting).
- **AI Job Analysis company disambiguation:** Extracts JSON-LD `JobPosting.hiringOrganization.name`, ignores job-board `og:site_name` (e.g. `Frontrunner Jobs`), falls back to URL slug parsing, searches LinkedIn (`site:linkedin.com/company`), matches company identity against `title + url` only, separates `company` vs `platform` sources, and explicitly warns when `companySourcesFound === false`.
- **Upcoming Interview Prep phases (Phases 10–13):** Approved for future implementation — Interview Brief & Prep Pack, opt-in Profile-to-JD Gap & STAR Story Mapper, Salary & Offer Prep Card, and Telegram Interview Reminders (no Redis/BullMQ required).
