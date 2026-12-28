# Phase-wise Implementation Roadmap

**Rule:** Implement one phase, test it, update docs, report results, and wait for explicit user approval before starting the next phase.

Status values: `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `DONE`, `APPROVED`.

## Completed Phases (Phases 0–9 + Extension, Job Analysis & Outreach)

### Phase 0 — Foundation and architecture (`APPROVED`)
- npm workspaces monorepo (12 workspaces), strict TypeScript, ESLint/Prettier, Zod env validation, Pino secret/PII redaction, `/health` & `/ready`.
- Rollup native-addon compatibility handled via `@rollup/wasm-node@4.71.1` override.

### Phase 1 — Authentication and user profile (`APPROVED`)
- Email/password auth only (`bcryptjs`), HS256 JWT access tokens (`jose`) + rotating SHA-256-hashed refresh tokens in MongoDB, Origin/Referer CSRF protection.
- Structured profile CRUD (`personal` including `firstName`/`middleName`/`lastName`/computed `fullName`, `phoneCountryCode`, `gender`, `dateOfBirth`, `currentSalary`, `salaryCurrency`, `totalExperienceYears`, `totalExperienceMonths`, `preferredLocations`; `education`, `experience`, `skills`, `projects`, `customAnswers`).
- Editable per-user Field Registry policies (all 36 keys matching profile schemas; `canShareWithAI`, `canUseForAnswerGeneration`, and `requiresUserApproval` are all enforced per user).

### Phase 2 — Resume management (`APPROVED`)
- Private Backblaze B2 presigned upload/download via S3 SDK (PDF only, max 5 MB, `%PDF-` magic-byte check, permanent multi-version delete).

### Phases 3–8 — Extension Autofill, AI Mapping & Telegram Linking (`APPROVED`)
- **Chrome Extension (MV3, `apps/extension`)**: Primary execution layer in the user's live authenticated Chrome session. Stateless Bearer-token auth (`/api/v1/extension/auth/{login,refresh,logout}`), `chrome-extension://` CORS, `POST /api/v1/extension/map-and-resolve`, PDF resume attachment via `DataTransfer`, repeating Employer/Education fill, manual-field highlights, never clicks final Submit, and **Mark Applied** saves an `APPLIED` entry directly to `saved_jobs`.
- **Metadata-only AI Field Mapping (`@applymate/ai-provider`)**: Gemini maps sanitized form labels/metadata to allowlisted Field Registry keys respecting per-user `canShareWithAI` overrides.
- **Allowlist Value Resolution (`@applymate/automation-engine`)**: `resolveAllowedProfileValue` resolves permitted fields strictly against the Field Registry and fails closed on sensitive/unknown keys.
- **Telegram Bot (embedded in `apps/api`)**: grammY bot mounted inside Express (webhook at `/bot<TELEGRAM_BOT_TOKEN>` in production, polling in development) supporting `/start`, `/link <code>`, `/analyze <https://url>`, plain HTTPS URL auto-analysis, and inline **Save to Tasks** button linking straight to `/jobs/:jobId`.

### Phase 9 — Saved Jobs Dashboard & Tracking (`APPROVED`)
- Clean **`saved_jobs`** collection (`SavedJobModel`) with statuses **`SAVED`**, **`APPLIED`**, **`INTERVIEWING`**, **`REJECTED`**, **`SKIPPED`**, **`ARCHIVED`** and sources `web`, `telegram`, `extension`.
- Dashboard (`/dashboard`) and Saved Job Detail page (`/jobs/:jobId`) with status filters, search, inline status updates, notes, **Open job URL ↗**, delete, and Telegram connection panel.

### AI Job Analysis & Free Grounded Search Stack (`DONE`)
- Two-step **Analyze → Save to Jobs** flow in both Web (`/dashboard`) and Telegram (`/analyze <https://url>` or pasting any HTTPS job URL + inline **Save to Tasks** button).
- Stores pending analyses in `job_analyses` (24-hour TTL index) along with the fetched `jobDescription` text snippet, and embeds saved `jobAnalysis` + `jobDescription` on `saved_jobs`.
- Extracts JSON-LD `JobPosting.hiringOrganization.name`, skips job-board `og:site_name` (e.g. `Frontrunner Jobs`), and includes URL slug fallback.
- **Tavily free web search** runs 3 targeted queries (including `site:linkedin.com/company`), matches company identity against `title + url` only, separates **Company Sources** vs **Job Platform References**, and warns explicitly when `companySourcesFound === false`.
- **LLM fallback chain:**
  1. Primary: `gemini:gemini-2.5-flash` (native JSON mode when Tavily provides context, or `google_search` fallback)
  2. Secondary: `groq:openai/gpt-oss-120b`
  3. Last fallback: `gemini:gemini-2.5-flash-lite` (`GEMINI_FALLBACK_MODELS`)
  4. Optional extra: `openrouter:openrouter/free` (if `OPENROUTER_API_KEY` is set)
- 6 concise points saved & shown on `/jobs/:jobId`: Company Size, Funding & Future Outlook, Reviews & Ratings, Online Presence & Trust, About/Goals/Culture, AI Recommendation & Score (`1–10`).

### Recruiter Outreach Generator (`DONE`)
- On-demand **Generate Outreach** button on `/jobs/:jobId` (`POST /api/v1/jobs/:jobId/outreach/generate`), using the same Gemini → Groq → Flash-Lite → optional OpenRouter fallback chain.
- Strict Field Registry opt-in: sends **only** profile fields where `canUseForAnswerGeneration === true` (defaults to `false` across all 36 keys; displays reminder + link to `/profile` when none are opted in).
- Uses company analysis (especially goals), editable `jobDescription` (pre-filled from analysis snippet), and allowed profile fields to produce 3 messages, each with **Copy** and **Regenerate** buttons (regenerating one preserves the others):
  1. Short **LinkedIn Connection Note** (clamped to `≤ 300` chars)
  2. **LinkedIn Message (DM)**
  3. **Recruiter Email** (`emailSubject` + `emailBody`)
- Persists messages, `usedProfileKeys`, `provider`, `model`, and `generatedAt` on `saved_jobs.outreach`.

---

## Planned Future Phases

### Phase 10 — Interview Brief & Prep Pack (`APPROVED`)
Scope (triggered on saved jobs with status `INTERVIEWING`):
- **Generate Interview Prep** button on `/jobs/:jobId` (persisted in `saved_jobs.interviewPrep`).
- Tavily searches `<company> <role> interview questions experience glassdoor` (plus LeetCode/AmbitionBox snippets), reusing the Gemini → Groq → Flash-Lite fallback chain.
- Structured brief saved on the job:
  - Likely interview rounds (HR screen, coding/DSA, system design, managerial)
  - Role-specific technical topics to revise
  - Commonly asked company questions grounded in web sources (clickable links)
  - "Why this company?" talking points tied to mission/goals
  - Smart questions to ask the interviewer
- Interactive prep checklist persisted in MongoDB.
Acceptance:
- Only prompted/available when status is `INTERVIEWING` (or reopened later).
- No user profile values sent to AI.
- Grounded sources filtered to safe `http/https` URLs; explicit notice if no company-specific reports are found.
Tests: Tavily query/filtering tests, schema validation, API ownership (User A vs User B), UI rendering & persistence tests.
Stop for approval.

### Phase 11 — Profile-to-JD Gap & STAR Story Mapper (`APPROVED`)
Scope:
- Explicit opt-in toggle/button on `/jobs/:jobId` (status `INTERVIEWING`) before sending any profile context to AI.
- Compares non-sensitive profile fields only (`skills`, `experience`, `projects` — never email, phone, DOB, gender, or salary) against the job description/analysis.
- Produces matching strengths, top 2 projects/roles to highlight, gaps to revise, and 3 ready-to-tell **STAR stories** grounded strictly in the user's own profile entries.
Acceptance:
- Requires explicit user confirmation before sending profile data.
- Sensitive fields strictly stripped by backend code.
- Output clearly distinguishes user facts from suggested framing.
Tests: allowlist sanitizer test, schema validation, ownership test, UI opt-in test.
Stop for approval.

### Phase 12 — Salary & Offer Prep Card (`DONE`)
Scope:
- Triggered on `/jobs/:jobId` when status is `INTERVIEWING` (or offer prep).
- Tavily searches `<company> <role> salary levels.fyi ambitionbox glassdoor` to compile public compensation ranges and negotiation talking points.
- Never sends personal `currentSalary` or `salaryExpectation` to AI.
Acceptance:
- Clear disclaimer when public salary data is scarce or estimates vary.
- All source URLs validated (`http/https`).
- Zero personal compensation values in AI prompts or logs.
Tests: mocked Tavily + LLM tests, privacy assertion, UI rendering test.
Stop for approval.

### Phase 13 — Job discovery (deferred) (`NOT_STARTED`)
See detailed saved plan: [job-discovery-plan.md](./job-discovery-plan.md).
Scope:
- Pluggable free-tier `JobDiscoverySource` adapters: **JSearch** (`JSEARCH_API_KEY`, primary for India/global tech relevance, 200 req/month), **Adzuna** (`ADZUNA_APP_ID`/`ADZUNA_APP_KEY`, secondary for `salary_min` & predicted salary), plus optional keyless **Arbeitnow** / **Remotive**.
- **Tavily reserved for analysis/prep** (0 discovery credits burned).
- 1 batched **Gemini** call/day (Groq/Flash-Lite fallback) for `0–100` relevance score + match reason using **non-sensitive `skills` + `experience` only**.
- New **`/discover`** page with filters, daily refresh cooldown, URL deduplication, **Open URL ↗**, and one-click **Analyze with AI** → **Save to Jobs** into `saved_jobs`.
Acceptance:
- Every discovered job includes a valid `http/https` apply URL for AI Job Analysis.
- Strict privacy sanitizer strips all personal/contact/compensation/auth fields.
- Respect source terms, attribution requirements, and free-tier rate limits.
- Direct URL analysis & extension workflow remain usable independently.
Stop for approval.

### Phase 14 — Production hardening (`NOT_STARTED`)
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
- **Phases 0–9 (including Extension, AI Job Analysis, Recruiter Outreach Generator, and codebase cleanup):** `DONE` / `APPROVED`.
- **Phase 10 — Interview Brief & Prep Pack:** `APPROVED`
- **Phase 11 — Profile-to-JD Gap & STAR Story Mapper:** `APPROVED`
- **Phase 12 — Salary & Offer Prep Card:** `DONE` (awaiting user approval before Phase 13)
- **Phase 13 — Job discovery (deferred):** `NOT_STARTED`
- **Phase 14 — Production hardening:** `NOT_STARTED`
