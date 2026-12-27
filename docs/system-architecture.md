# System Architecture

## 1. High-level shape
ApplyMate uses a modular Express API backed by MongoDB Atlas and Backblaze B2, paired with three thin client surfaces: the React web app, the Chrome Extension (MV3), and the optional Telegram bot.

```text
+-----------------------+     +------------------------+     +----------------------+
| React Web Application |     | Chrome Extension (MV3) |     | Telegram Bot (grammY)|
| (apps/web)            |     | (apps/extension)       |     | (apps/telegram-bot)  |
+-----------+-----------+     +------------+-----------+     +-----------+----------+
            |                              |                             |
     Cookies + CSRF                 Bearer JWT + CORS          x-telegram-service-token
            |                              |                             |
            +------------------------------+-----------------------------+
                                           |
                                +----------v-----------+
                                | Express API          |
                                | (apps/api)           |
                                | Auth, Profile, Jobs, |
                                | Analysis, Outreach,  |
                                | Resumes, Extension   |
                                +----+------+------+---+
                                     |      |      |
                        MongoDB Atlas   Backblaze  Tavily + LLM APIs
                                           B2      (Gemini -> Groq ->
                                                    Flash-Lite -> OR)
```

## 2. Monorepo structure (12 workspaces)

Uses **npm workspaces** (not pnpm or Yarn). Root `package.json` declares `apps/*` and `packages/*`. Commit `package-lock.json` and use `npm install` / `npm ci`.

```text
applymate/
├── AGENTS.md
├── README.md
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── apps/
│   ├── web/               # React + Vite + Tailwind web dashboard
│   ├── api/               # Express HTTP API
│   ├── extension/         # Chrome Extension (Manifest V3)
│   └── telegram-bot/      # grammY bot adapter (thin API client)
├── packages/
│   ├── shared-types/      # Domain & API TypeScript contracts
│   ├── validation/        # Zod schemas & env parsers
│   ├── logger/            # Pino logger with redaction
│   ├── field-registry/    # 36-key profile allowlist & default policies
│   ├── database/          # Mongoose ODM models & repositories
│   ├── storage/           # Private Backblaze B2 presigned S3 client
│   ├── ai-provider/       # Tavily search, job analyzers, outreach generators, mapping service
│   └── automation-engine/ # Shared allowlist value resolver (value-resolver.ts)
├── tests/
│   ├── workspace-smoke.test.ts
│   └── node/              # Pure-Node integration test suites
└── docs/
```

## 3. Component responsibilities
- **Web (`apps/web`):** Email/password auth, dashboard job analysis & saved-job tracker, `/jobs/:jobId` detail & outreach generator, profile & Field Registry policy editor, resume manager, and Telegram linking UI.
- **API (`apps/api`):** Authentication, authorization, CSRF protection, Zod validation, SSRF-checked URL metadata fetching, Tavily + LLM orchestration, strict Field Registry enforcement, Backblaze B2 presigning, and extension/Telegram endpoints.
- **Chrome Extension (`apps/extension`):** Side panel + on-demand content script. Extracts sanitized DOM metadata, requests server-side field mapping + policy-checked values, renders user approval checkboxes, fills the active Chrome tab (including PDF resumes via `DataTransfer`), never clicks final Submit, and marks applied jobs directly in `saved_jobs`.
- **Telegram Bot (`apps/telegram-bot`):** Thin API client for `/start`, `/link <code>`, `/analyze <https://url>`, plain HTTPS URL auto-analysis, and inline **Save to Tasks** button. Contains no DB or AI credentials.
- **AI Provider (`packages/ai-provider`):** Provider-agnostic adapters for form mapping (`FieldMappingService`), web-grounded job analysis (`FallbackJobAnalyzer` + `TavilySearchClient`), and recruiter outreach (`FallbackOutreachGenerator`).
- **Allowlist Resolver (`packages/automation-engine`):** `resolveAllowedProfileValue` enforces Field Registry keys, sensitivity checks, and prototype-pollution guards when resolving extension autofill values.
- **Storage (`packages/storage`):** Private Backblaze B2 S3-compatible client for presigned upload/download and multi-version permanent deletion.
- **Database (`packages/database`):** Mongoose ODM models & repository interfaces for MongoDB Atlas.

## 4. Saved job lifecycle
Statuses stored on `saved_jobs`:
`SAVED` → `APPLIED` → `INTERVIEWING` → `REJECTED` | `SKIPPED` | `ARCHIVED`.

Users can transition statuses directly as their real-world application progresses. `appliedAt` is recorded automatically when moving to `APPLIED`.

## 5. Infrastructure
- **Render:** React frontend and Express API (and optional Telegram bot process).
- **MongoDB Atlas:** Persistent user, profile, resume metadata, analysis cache (24h TTL), saved jobs, outreach, and Telegram link data.
- **Backblaze B2:** Private PDF resume storage.
- **AI & Search APIs:** Gemini (primary), Groq (secondary), Gemini Flash-Lite (fallback), optional OpenRouter, and Tavily Search API.
- **Client browser:** User's own Google Chrome running `apps/extension`.
