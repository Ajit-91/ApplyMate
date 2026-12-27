# ApplyMate

ApplyMate is a privacy-conscious **job analysis, saved-job tracking, recruiter outreach, and Chrome-extension autofill** platform.

Paste a job URL in the web app or Telegram to get a brief **web-grounded 6-point AI review** (company size from LinkedIn/web, funding & outlook, AmbitionBox/Glassdoor reviews, online presence & trust, overview/goals, and score). Save promising roles to **Saved Jobs**, generate tailored **LinkedIn & email recruiter outreach** using only fields you explicitly opt in, and open saved roles in Chrome to preview and fill forms with the **ApplyMate MV3 Extension**. **You always review and click Submit yourself.**

## Product principles
1. AI interprets form metadata and public job/company pages; backend policy resolves user data; the Chrome extension fills your live browser tab.
2. Actual profile values are never sent to AI for form mapping or job analysis.
3. For Recruiter Outreach, only profile fields where you explicitly set **Value generation = Yes** in the Field Registry are shared with AI.
4. Never guess high-impact answers such as salary, work authorization, legal declarations, or demographics — approval-required fields start unchecked in the extension.
5. Never bypass CAPTCHA, anti-bot controls, MFA, or website access restrictions.
6. Never click a final Submit button automatically.
7. Build and validate one roadmap phase at a time. Stop for user approval before beginning the next phase.

## Monorepo Layout (12 workspaces)
This repository uses **npm workspaces** (`apps/*`, `packages/*`) with TypeScript strict mode and ESM (`"type": "module"`).

```text
applymate/
├── apps/
│   ├── api/              # Express HTTP API (/health, /ready, /api/v1/*)
│   ├── extension/        # Chrome Extension (Manifest V3) side panel & on-demand content script
│   ├── telegram-bot/     # grammY Telegram bot adapter (pure API client: /start, /link, /analyze, Save to Jobs)
│   └── web/              # React + TypeScript + Tailwind CSS (Vite): landing, auth, dashboard, saved jobs, profile, resumes
├── packages/
│   ├── shared-types/     # Shared TypeScript contracts (auth, profile, saved jobs, job analysis, outreach, extension, telegram)
│   ├── validation/       # Zod schemas for env, envelopes, auth, profile, resumes, saved jobs, job analysis, outreach, telegram, extension
│   ├── logger/           # Pino logger factory with secret/PII/key/token redaction
│   ├── field-registry/   # Policy-controlled 36-key profile allowlist and AI-sharing rules
│   ├── storage/          # Private Backblaze B2 S3-compatible presigned storage client
│   ├── ai-provider/      # Tavily search, Gemini/Groq/OpenRouter job analyzers & outreach generators, FieldMappingService, sanitizer
│   ├── automation-engine/# Shared allowlist value resolution (used by ExtensionService)
│   └── database/         # Mongoose ODM connection, models, and repositories
├── tests/                # Root Vitest smoke test and pure-Node test suite (tests/node/*.test.mjs)
├── .github/workflows/    # GitHub Actions CI workflow
└── docs/                 # Authoritative project documentation and roadmap
```

## Web Routes
- `/` — Landing page (product overview, safeguards, auth CTAs)
- `/login` — Email/password sign-in (redirects to `/dashboard`)
- `/register` — Email/password account creation (12-char min / 72-byte max)
- `/dashboard` — **Analyze a Job URL** (6-point AI preview + **Save to Jobs**), **Saved Jobs** tracker (`SAVED`, `APPLIED`, `INTERVIEWING`, `REJECTED`, `SKIPPED`, `ARCHIVED`), and **Telegram Connection** card
- `/jobs/:jobId` — Saved job detail view (status selector, editable notes, **Open job URL ↗**, delete, saved **AI Job Analysis** with separated Company Sources vs. Job Platform References, and **Recruiter Outreach** generator with Copy & Regenerate per message)
- `/profile` — Structured profile editor + editable per-user **Field Registry** policy table (`Share key with AI`, `Value generation`, `Requires approval` with hover tooltips)
- `/resumes` — Private Backblaze B2 PDF resume upload, list, default selection, rename, download, and delete

## Active API Endpoints
- `GET /health`, `GET /ready`
- Auth: `POST /api/v1/auth/{register,login,refresh,logout}`, `GET /api/v1/auth/me`
- Profile & Field Registry: `GET/PUT/PATCH /api/v1/profile`, `GET /api/v1/profile/field-registry`
- Resumes: `POST /api/v1/resumes/{upload-intent,complete}`, `GET /api/v1/resumes`, `GET/PATCH/DELETE /api/v1/resumes/:resumeId`, `GET /api/v1/resumes/:resumeId/download`
- Saved Jobs, AI Analysis & Outreach:
  - `GET /api/v1/jobs`
  - `POST /api/v1/jobs/analyze`
  - `POST /api/v1/jobs/from-analysis`
  - `GET/PATCH/DELETE /api/v1/jobs/:jobId`
  - `POST /api/v1/jobs/:jobId/outreach/generate`
- Chrome Extension (Bearer JWT + `chrome-extension://` CORS): `POST /api/v1/extension/auth/{login,refresh,logout}`, `POST /api/v1/extension/{map-and-resolve,mark-applied}`
- Telegram user routes: `POST /api/v1/telegram/link-code`, `GET /api/v1/telegram/status`, `DELETE /api/v1/telegram/link`
- Telegram internal (`x-telegram-service-token`): `POST /api/v1/internal/telegram/{complete-link,analyze-job,save-analyzed-job}`

## Telegram Bot Commands
- `/start` — Help overview
- `/link <code>` — One-time link to your ApplyMate account (code generated in `/dashboard`)
- `/analyze <https://url>` *(or paste any plain `https://` job URL)* — Returns the 6-point AI analysis, score, and an inline **Save to Tasks** button linking straight to `/jobs/:jobId`

## Local Setup & Commands
Requires **Node.js `>=22.12.0`** and **npm** (bundled with Node.js). Do not use pnpm or Yarn.

```sh
npm install          # Install dependencies (use `npm ci` in CI)
cp .env.example .env # Local environment placeholders (never commit `.env`)
npm run dev          # Launch API, Web, and Telegram Bot in separate terminals (Windows)
npm run format:check # Prettier check
npm run lint         # ESLint across workspaces
npm run typecheck    # Build shared packages and typecheck all 12 workspaces
npm run test:node    # Build packages/api/telegram-bot and run Node integration tests
npm run test         # Build shared packages, run workspace Vitest tests, and root smoke test
npm run build        # Build all packages and apps (including apps/extension/dist)
```

> **Windows Note:** In PowerShell environments where `npm.ps1` is restricted, run `npm.cmd` instead.

### Recommended AI `.env` keys
```env
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-2.5-flash
GEMINI_FALLBACK_MODELS=gemini-2.5-flash-lite
TAVILY_API_KEY=...
GROQ_API_KEY=...
GROQ_MODEL=openai/gpt-oss-120b
```
Fallback order for Job Analysis & Recruiter Outreach: `gemini:gemini-2.5-flash` → `groq:openai/gpt-oss-120b` → `gemini:gemini-2.5-flash-lite` (plus optional `openrouter:openrouter/free` if `OPENROUTER_API_KEY` is set).

### Chrome Extension
Run `npm run build` (or `npm run build --workspace=@applymate/extension`) and load **`apps/extension/dist`** unpacked via `chrome://extensions`.

## Planned Next Phases (see `docs/phase-wise-roadmap.md`)
- **Phase 10:** Interview Brief & Prep Pack (when status = `INTERVIEWING`)
- **Phase 11:** Opt-in Profile-to-JD Gap & STAR Story Mapper
- **Phase 12:** Salary & Offer Prep Card
- **Phase 13:** Telegram Interview Reminders
- **Phase 14:** Job discovery (deferred)
- **Phase 15:** Production hardening

## Authoritative Docs
- `AGENTS.md` — mandatory implementation instructions.
- `docs/phase-wise-roadmap.md` — implementation sequence, current status, and upcoming phases.
- `docs/technical-decisions.md` — approved stack, constraints, and resolved decisions.
- `docs/decision-log.md` — concise architectural decision history.
- `docs/security-guidelines.md` — security requirements.
