# Decision Log

| Decision | Current choice | Notes |
|---|---|---|
| Product priority | Direct URL form automation | Job discovery deferred |
| Package manager | npm workspaces | Use npm consistently; no pnpm/Yarn lockfiles |
| Auth | Email/password only | Short-lived HS256 JWT + rotating SHA-256-hashed refresh token in MongoDB |
| Password hashing | bcrypt (`bcryptjs`) | Standard `$2b$` hashes, configurable cost (default 12), no native addon required |
| MongoDB client | Mongoose ODM (`^9.13.6`) | Wrapped behind repository interfaces in `@applymate/database` |
| API versioning | `/api/v1/*` | Auth and profile endpoints versioned under `/api/v1` |
| AI | Gemini first, provider abstraction | Free quotas may change |
| Resume | No parsing; PDF only (max 5 MB) | Direct presigned upload/download to private Backblaze B2 via S3 SDK (`@aws-sdk/client-s3`) |
| Browser | Removed (was Playwright + Chromium) | Removed `apps/browser-worker`, `infrastructure/oracle/`, and `packages/queue` after user-approved extension-only cleanup |
| Primary execution | Chrome Extension (Manifest V3, `apps/extension`) | User-approved pivot: fills live Chrome tab directly, user reviews & clicks Submit themselves; reuses API, AI Job Analysis, Field Registry, B2, Saved Jobs Dashboard, and Telegram bot |
| Job tracking schema | `saved_jobs` (`SavedJobModel`) | Clean saved-job repository (`SAVED`, `APPLIED`, `INTERVIEWING`, `REJECTED`, `SKIPPED`, `ARCHIVED`; `IN_PROGRESS` removed) storing explicit saves after AI analysis and extension `Mark Applied` entries |
| Field Registry overrides | Per-user `fieldPolicyOverrides` array in `user_profiles` | `requiresUserApproval` (extension default checkbox) and `canShareWithAI` (metadata-only prompt allowlist) enforced per user; `canUseForAnswerGeneration` reserved |
| AI job analysis | Tavily (incl. LinkedIn + company/platform split) + `gemini:gemini-2.5-flash` → `groq:openai/gpt-oss-120b` → `gemini:gemini-2.5-flash-lite` → optional `openrouter:openrouter/free` | Free web-grounded 6-point analysis before saving jobs (web & Telegram) |
| Interview prep roadmap | Planned Phases 10–13 (`NOT_STARTED`) | Interview Brief & Prep Pack, opt-in Profile-to-JD Gap & STAR Mapper, Salary & Offer Prep Card, and Telegram Interview Reminders |
| Queue | Removed (was BullMQ + Upstash Redis) | No background browser worker queue required |
| Hosting | Render API/web | No separate browser worker host required |
| Bot | grammY | Account linking (`/link`) + AI Job Analysis (`/analyze` or plain HTTPS URL) + inline Save to Jobs button; unused worker task-control commands removed |
| User submission | Explicit approval required | Never auto-submit |
| Recovery | Durable checkpoint + reinspection | Browser DOM state is not checkpointed by storageState |
| Docker | Not required initially | Can reconsider only with approval |
