# Phase-wise Implementation Roadmap

**Rule:** Implement one phase, test it, update docs, report results, and wait for explicit user approval before starting the next phase.

Status values: `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `DONE`, `APPROVED`.

## Completed Foundation & Pivots (Phases 0–9 + Extension-First Refactor)

### Phase 0 — Foundation and architecture (`APPROVED`)
- npm workspaces monorepo, strict TypeScript, ESLint/Prettier, Zod env validation, Pino redaction, `/health` & `/ready`.
- Rollup native-addon block resolved via `@rollup/wasm-node@4.71.1` override.

### Phase 1 — Authentication and user profile (`APPROVED`)
- Email/password auth only (`bcryptjs`), HS256 JWT access tokens (`jose`) + rotating SHA-256-hashed refresh tokens in MongoDB, Origin/Referer CSRF protection.
- Structured profile CRUD (`personal` including `firstName`/`middleName`/`lastName`/computed `fullName`, `phoneCountryCode`, `gender`, `dateOfBirth`, `currentSalary`, `salaryCurrency`, `totalExperienceYears`, `totalExperienceMonths`, `preferredLocations`; `education`, `experience`, `skills`, `projects`, `customAnswers`).
- Editable per-user Field Registry policies (all 36 keys matching profile schemas; `canShareWithAI` and `requiresUserApproval` enforced per user, `canUseForAnswerGeneration` reserved).

### Phase 2 — Resume management (`APPROVED`)
- Private Backblaze B2 presigned upload/download via S3 SDK (PDF only, max 5 MB, `%PDF-` magic-byte check, permanent multi-version delete).

### Phases 3–8 — Original Playwright/Worker Automation & Telegram (`APPROVED`, later refactored)
- Built and verified Playwright browser infrastructure, DOM detection, Gemini metadata-only AI mapping, form execution engine, recovery/approval, worker/review APIs, and Telegram bot linking.
- **Cleanup completed (user-approved):** Removed `apps/browser-worker`, `packages/queue` (`bullmq`/`ioredis`), `infrastructure/oracle/`, `worker.router.ts`, `task.router.ts`, `task.service.ts`, `apps/api/src/review/`, unused Telegram task-control endpoints/commands (`/status`, `/pause`, `/resume`, `/cancel`, `/review`), and legacy web task/review UI.
- `@applymate/automation-engine` remains for shared `resolveAllowedProfileValue` policy resolution (zero Playwright/Redis dependencies).

### Phase 9 — Saved Jobs Dashboard & Tracking (`APPROVED` / updated)
- Replaced legacy task tracking UI with the clean **`saved_jobs`** collection (`SavedJobModel`, zero Playwright fields).
- Active statuses: **`SAVED`**, **`APPLIED`**, **`INTERVIEWING`**, **`REJECTED`**, **`SKIPPED`**, **`ARCHIVED`** (`IN_PROGRESS` removed).
- Sources: `web`, `telegram`, `extension`.
- Dashboard (`/dashboard`) and Saved Job Detail page (`/jobs/:jobId`) with status filters, search, inline status updates, notes, **Open job URL ↗**, delete, and Telegram connection panel.

### Chrome Extension (`apps/extension`, Manifest V3) (`DONE`)
- Primary execution layer in the user's live authenticated Chrome session (no remote VM/noVNC needed, zero `SUBMISSION_UNKNOWN` ambiguity).
- Stateless Bearer-token auth (`/api/v1/extension/auth/{login,refresh,logout}`), `chrome-extension://` CORS (no cookies/credentials).
- `POST /api/v1/extension/map-and-resolve` (respects per-user `canShareWithAI` and `requiresUserApproval` overrides; never sends profile values to AI; keeps approval-required fields unchecked by default).
- Attaches selected PDF resume via `DataTransfer`, fills repeating Employer/Education sections, highlights manual fields, never clicks final Submit, and **Mark Applied** saves an `APPLIED` entry directly to `saved_jobs`.
- Queue tab reads `/api/v1/jobs`.

### AI Job Analysis & Free Grounded Search Stack (`DONE`)
- Two-step **Analyze → Save to Jobs** flow in both Web (`/dashboard`) and Telegram (`/analyze <https://url>` or pasting any HTTPS job URL + inline **Save to Tasks** button → `/jobs/:jobId`).
- Stores pending analyses in `job_analyses` (24-hour TTL index) and embeds saved `jobAnalysis` directly on `saved_jobs`.
- Extracts JSON-LD `JobPosting.hiringOrganization.name` and skips job-board `og:site_name` (e.g. `Frontrunner Jobs`) when identifying the real hiring company; includes URL slug fallback.
- **Tavily free web search** runs 3 targeted queries (including `site:linkedin.com/company` for LinkedIn employee ranges like `2-10 employees`), matches company identity against `title + url` only (filtering out LinkedIn "Similar pages" noise), separates **Company Sources** vs **Job Platform References**, and shows an explicit warning when `companySourcesFound === false`.
- **LLM fallback chain (configured order):**
  1. Primary: `gemini:gemini-2.5-flash` (with native `responseMimeType: 'application/json'` when Tavily provides context, or `google_search` fallback)
  2. Secondary: `groq:openai/gpt-oss-120b`
  3. Last fallback: `gemini:gemini-2.5-flash-lite` (via `GEMINI_FALLBACK_MODELS`)
  4. Optional extra: `openrouter:openrouter/free` (if `OPENROUTER_API_KEY` is set)
- 6 concise points saved & shown on `/jobs/:jobId`: Company Size, Funding & Future Outlook, Reviews & Ratings, Online Presence & Trust, About/Goals/Culture, AI Recommendation & Score (`1–10`).

---

## Planned Future Phases

### Phase 10 — Interview Brief & Prep Pack (`NOT_STARTED`)
Scope (triggered on saved jobs with status `INTERVIEWING`):
- **Generate Interview Prep** button on `/jobs/:jobId` (and persisted in `saved_jobs.interviewPrep`).
- Tavily searches `<company> <role> interview questions experience glassdoor` (plus LeetCode/AmbitionBox snippets), reusing the existing Gemini → Groq → Flash-Lite fallback chain.
- Structured brief saved on the job:
  - Likely interview rounds (HR screen, coding/DSA, system design, managerial)
  - Role-specific technical topics to revise
  - Commonly asked company questions grounded in web sources (with clickable source links)
  - "Why this company?" talking points tied to mission/goals
  - Smart questions to ask the interviewer
- Interactive prep checklist so users can tick off topics as they study.
Acceptance:
- Only available / prompted when status is `INTERVIEWING` (or reopened later).
- No user profile values sent to AI.
- Grounded sources filtered to safe `http/https` URLs; explicit notice if no company-specific interview reports are found.
- Prep pack and checklist state persist in MongoDB across reloads.
Tests: Tavily query/filtering tests, schema validation, API ownership (User A vs User B), UI rendering & persistence tests.
Stop for approval.

### Phase 11 — Profile-to-JD Gap & STAR Story Mapper (`NOT_STARTED`)
Scope:
- Explicit opt-in toggle/button on `/jobs/:jobId` (status `INTERVIEWING`) before sending any profile context to AI.
- Compares **non-sensitive** profile fields only (`skills`, `experience` titles/summaries, `projects` — never email, phone, DOB, gender, or salary) against the job description/analysis.
- Produces:
  - Matching strengths and the top 2 projects/roles to highlight
  - Skill/experience gaps to revise before the interview
  - 3 ready-to-tell **STAR stories** grounded strictly in the user's own experience entries (no fabricated metrics or projects).
Acceptance:
- Requires explicit user confirmation before sending non-sensitive profile data to AI.
- Sensitive fields (`email`, `phone`, `dateOfBirth`, `gender`, `currentSalary`, `salaryExpectation`, `workAuthorization`) are strictly stripped by backend code.
- Output clearly distinguishes user facts from suggested framing.
Tests: sanitizer allowlist test verifying zero sensitive fields leave the backend, schema validation, ownership test, UI opt-in flow test.
Stop for approval.

### Phase 12 — Salary & Offer Prep Card (`NOT_STARTED`)
Scope:
- Triggered on `/jobs/:jobId` when status is `INTERVIEWING` (or optional offer prep).
- Tavily searches `<company> <role> salary levels.fyi ambitionbox glassdoor` to compile public compensation ranges and concise negotiation talking points.
- Never sends the user's personal `currentSalary` or `salaryExpectation` to AI.
Acceptance:
- Clear disclaimer when public salary data is scarce or estimates vary by location/level.
- All source URLs validated (`http/https`).
- Zero personal compensation values included in AI prompts or logs.
Tests: mocked Tavily + LLM tests, privacy assertion ensuring compensation values never reach prompts, UI rendering test.
Stop for approval.

### Phase 13 — Telegram Interview Reminders (`NOT_STARTED`)
Scope:
- Optional interview schedule fields (`scheduledAt` UTC, `roundName`, `meetingNote`) on `saved_jobs`.
- Reminder scheduler (in-process or lightweight DB-backed cron job — no Redis/BullMQ required) sending Telegram messages via the existing linked bot **24 hours** and **1 hour** before the scheduled interview with concise prep highlights and a direct `/jobs/:jobId` link.
- Prevents duplicate reminder sends via persisted `remindersSent` markers.
Acceptance:
- Reminders only send to the linked owner's Telegram account.
- Editing/cancelling an interview date resets or cancels pending reminders.
- No sensitive profile values in Telegram reminder payloads.
Tests: scheduler time-window unit tests, idempotent deduplication tests, Telegram API client tests, timezone/UTC handling tests.
Stop for approval.

### Phase 14 — Job discovery (deferred) (`NOT_STARTED`)
Scope:
- Authorized source integrations and job normalization.
- Filtering/matching and deduplication.
- Analyze/save directly into `saved_jobs`.
Acceptance:
- Respect source terms and access restrictions.
- No unsupported scraping or bypass.
- Direct URL analysis & extension workflow remain usable without discovery.
Stop for approval.

### Phase 15 — Production hardening (`NOT_STARTED`)
Scope:
- Security review, monitoring, backups, retention, incident response.
- Performance and cost optimization (Tavily/AI caching, rate limiting).
- CI/CD and deployment verification.
Acceptance:
- Recovery drills and backup restore tested.
- Security issues triaged.
- Operational runbooks complete.
Stop for approval.

## Roadmap status
- **Phases 0–9 (including Extension pivot, AI Job Analysis, `saved_jobs` schema, Playwright/worker/queue cleanup, and `IN_PROGRESS` removal):** `DONE` / `APPROVED`.
- **Phase 10 — Interview Brief & Prep Pack:** `NOT_STARTED`
- **Phase 11 — Profile-to-JD Gap & STAR Story Mapper:** `NOT_STARTED`
- **Phase 12 — Salary & Offer Prep Card:** `NOT_STARTED`
- **Phase 13 — Telegram Interview Reminders:** `NOT_STARTED`
- **Phase 14 — Job discovery (deferred):** `NOT_STARTED`
- **Phase 15 — Production hardening:** `NOT_STARTED`
