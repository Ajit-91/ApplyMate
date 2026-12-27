# Decision Log

| Decision | Current choice | Notes |
|---|---|---|
| Product priority | AI job analysis, saved-job tracking, outreach & extension autofill | Job discovery deferred to Phase 13 (plan saved in `docs/job-discovery-plan.md`) |
| Package manager | npm workspaces | Use npm consistently; no pnpm/Yarn lockfiles |
| Auth | Email/password only | Short-lived HS256 JWT + rotating SHA-256-hashed refresh token in MongoDB |
| Password hashing | bcrypt (`bcryptjs`) | Standard `$2b$` hashes, configurable cost (default 12), no native addon required |
| MongoDB client | Mongoose ODM (`^9.13.6`) | Wrapped behind repository interfaces in `@applymate/database` |
| API versioning | `/api/v1/*` | All authenticated and internal endpoints versioned under `/api/v1` |
| AI mapping & generation | Gemini primary behind provider abstraction | Free quotas vary; Groq & Flash-Lite fallbacks configured |
| Resume | No parsing; PDF only (max 5 MB) | Direct presigned upload/download to private Backblaze B2 via S3 SDK |
| Form execution | Chrome Extension (Manifest V3, `apps/extension`) | Fills live Chrome tab directly; user reviews and clicks Submit themselves |
| Job tracking schema | `saved_jobs` (`SavedJobModel`) | Statuses: `SAVED`, `APPLIED`, `INTERVIEWING`, `REJECTED`, `SKIPPED`, `ARCHIVED`; stores `jobAnalysis`, `jobDescription`, and `outreach` |
| Field Registry overrides | Per-user `fieldPolicyOverrides` array in `user_profiles` | All 3 flags actively enforced: `canShareWithAI`, `canUseForAnswerGeneration` (opt-in outreach), `requiresUserApproval` |
| AI job analysis | Tavily (incl. LinkedIn + company/platform split) + `gemini:gemini-2.5-flash` → `groq:openai/gpt-oss-120b` → `gemini:gemini-2.5-flash-lite` → optional `openrouter:openrouter/free` | Free web-grounded 6-point analysis before saving jobs (web & Telegram) |
| Recruiter outreach | On-demand generation on `/jobs/:jobId` | LinkedIn connection note (`≤ 300` chars), LinkedIn DM, and Email with per-card Copy & Regenerate; strict `canUseForAnswerGeneration` opt-in |
| Interview prep roadmap | Phases 10–12 (`APPROVED` / `DONE`) | Interview Brief & Prep Pack, opt-in Profile-to-JD Gap & STAR Mapper, and Salary & Offer Prep Card |
| Hosting | Render API/web | No separate background worker host or queue required |
| Bot | grammY | Account linking (`/link`), AI Job Analysis (`/analyze` or plain HTTPS URL), and inline Save to Jobs button |
| User submission | Explicit user action in Chrome | Extension never clicks final Submit |
| Docker | Not required | Reconsider only with explicit approval |
