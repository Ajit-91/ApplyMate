# Technical Decisions

These are the current approved decisions. Do not silently replace them.

| Area | Decision |
|---|---|
| Monorepo | npm workspaces (`apps/*`, `packages/*`, 12 workspaces) |
| Language | TypeScript, strict mode |
| Frontend | React + TypeScript + Vite |
| Styling | Tailwind CSS |
| Backend | Node.js + Express + TypeScript |
| Database | MongoDB Atlas (Mongoose ODM) |
| Authentication | Email/password only (`bcryptjs` + HS256 JWT + rotating hashed refresh tokens) |
| File storage | Backblaze B2, private buckets/objects (presigned S3 SDK) |
| Form execution | Chrome Extension (Manifest V3, `apps/extension`) |
| AI web search | Tavily Search API (`TAVILY_API_KEY`, 3 targeted queries incl. `site:linkedin.com/company`) |
| AI LLM fallback chain | Job Analysis & Recruiter Outreach: `gemini:gemini-2.5-flash` → `groq:openai/gpt-oss-120b` → `gemini:gemini-2.5-flash-lite` → optional `openrouter:openrouter/free` |
| AI Form Mapping | Gemini (`gemini-2.5-flash`) behind provider abstraction with per-user `canShareWithAI` overrides |
| Main hosting | Render (API + web) |
| Telegram | grammY (linking, `/analyze`, plain HTTPS URL analysis, inline Save to Jobs button) |
| Validation | Zod |
| Logging | Pino (secret/PII/key/token redaction) |
| Testing | Vitest + Node test runner (`tests/node/*.test.mjs`) |
| CI/CD | GitHub Actions |
| Containers | Not required |

## Constraints and caveats
- Gemini free-tier quotas vary per project and Google Search grounding (`google_search` tool) often returns `429` without billing enabled. Using **Tavily** for web search avoids paid Gemini grounding while preserving real clickable source links.
- Groq free tier (`openai/gpt-oss-120b`) has tighter limits (`10 RPM`, `100 RPD`, `8,000 TPM`, `200,000 TPD`) than Gemini (`250,000 TPM`), so Gemini runs primary and Groq runs secondary.
- `llama-3.3-70b-versatile` was deprecated on Groq on August 16, 2026; default is `openai/gpt-oss-120b`.
- AI never receives actual profile values for form mapping or job analysis. For **Recruiter Outreach** (and future Phase 11 STAR Story mapping), strict opt-in applies via Field Registry `canUseForAnswerGeneration` (default `false`).
- Resume parsing is not required.
- Job discovery is deferred to Phase 13 (see [job-discovery-plan.md](./job-discovery-plan.md): JSearch + Adzuna + optional Arbeitnow/Remotive + 1 batched Gemini ranking call/day; Tavily reserved for on-demand analysis/prep).

## Resolved decisions
- **Authentication strategy:** Short-lived HS256 JWT access tokens (`jose`) via `HttpOnly; SameSite=Lax` cookie (`am_access`, `Secure` in production; `Authorization: Bearer` for extension/non-cookie API clients) + opaque 256-bit refresh tokens stored as SHA-256 hashes in MongoDB (`refresh_tokens` with TTL expiry, atomic rotation, and family revocation on replay). Origin/Referer CSRF check protects cookie-authenticated mutations.
- **Password hashing:** `bcryptjs` (pure JS `$2b$` bcrypt, configurable `BCRYPT_COST`, default `12`, min `10` in production).
- **Backblaze B2 upload strategy:** Direct presigned upload/download to private B2 via S3 SDK. Permanent delete enumerates and removes exact-key versions and delete markers via `ListObjectVersionsCommand` + `VersionId`. PDF only, max 5 MB, `%PDF-` magic-byte check.
- **Form execution (Chrome Extension MV3):** Extracts sanitized DOM metadata only, calls `POST /api/v1/extension/map-and-resolve`, keeps approval-required fields unchecked by default, fills the user's live Chrome tab, attaches PDF resumes via `DataTransfer`, never clicks final Submit, and **Mark Applied** saves an `APPLIED` entry in `saved_jobs`.
- **Saved Jobs schema (`saved_jobs`):** Statuses `SAVED`, `APPLIED`, `INTERVIEWING`, `REJECTED`, `SKIPPED`, `ARCHIVED`; sources `web`, `telegram`, `extension`; embeds `jobAnalysis`, editable `jobDescription`, and generated `outreach`.
- **Per-user Field Registry overrides:** Stored as a subdocument array (`fieldPolicyOverrides`) on `user_profiles` to avoid MongoDB dotted-key collisions. All 3 flags are actively enforced per user:
  - `canShareWithAI`: filters metadata keys sent to AI during form mapping.
  - `canUseForAnswerGeneration`: strict opt-in controlling which profile fields are sent to AI for Recruiter Outreach generation (defaults to `false`).
  - `requiresUserApproval`: controls default checkbox state in the Chrome extension.
- **AI Job Analysis company disambiguation:** Extracts JSON-LD `JobPosting.hiringOrganization.name`, ignores job-board `og:site_name` (e.g. `Frontrunner Jobs`), falls back to URL slug parsing, searches LinkedIn (`site:linkedin.com/company`), matches company identity against `title + url` only, separates `company` vs `platform` sources, and explicitly warns when `companySourcesFound === false`.
- **Interview Prep phases (Phases 10–12):** Implemented — Interview Brief & Prep Pack, opt-in Profile-to-JD Gap & STAR Story Mapper, and Salary & Offer Prep Card.
