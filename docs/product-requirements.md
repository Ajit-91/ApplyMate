# Product Requirements

## 1. Vision
ApplyMate streamlines the job application workflow from discovery triage through form completion using a user's manually maintained profile:
1. Analyze any public HTTPS job URL with web-grounded AI before committing time to apply.
2. Save worthwhile jobs into a clean tracker with notes, status, and saved analysis.
3. Generate tailored recruiter outreach (LinkedIn connection note, LinkedIn DM, email) using strictly opted-in profile fields.
4. Autofill job application forms inside the user's own authenticated Chrome session via the Manifest V3 extension — leaving final review and submission in the user's hands.

Job discovery and job-board integrations are deferred to Phase 13.

## 2. Primary user journey
1. User registers and signs in using email/password.
2. User maintains profile data manually: personal details, education, work experience, skills, projects, and reusable custom answers.
3. User configures per-field privacy policies in the **Field Registry** (`Share key with AI`, `Value generation`, `Requires approval`).
4. User optionally uploads one or more PDF resumes to private Backblaze B2 storage.
5. User submits a public HTTPS job URL in the web dashboard or Telegram bot.
6. ApplyMate validates the URL (SSRF protection), fetches safe page metadata/snippet, searches the web via Tavily (including LinkedIn), and returns a concise 6-point AI analysis with score (`1–10`) and source references.
7. User explicitly saves the analyzed job to **Saved Jobs** (`SAVED`).
8. On `/jobs/:jobId`, user can edit notes/JD, update status, and optionally generate tailored recruiter outreach messages (with Copy and Regenerate per message).
9. User opens the job URL in Chrome, opens the ApplyMate extension side panel, previews proposed field mappings, ticks approval-required fields as desired, fills the form (including PDF resume attachment), reviews the live page, and clicks Submit themselves.
10. User clicks **Mark Applied** in the extension or updates the job status to `APPLIED` / `INTERVIEWING` / etc. in the dashboard.

## 3. Functional requirements
### Authentication and account
- Email/password registration, login, refresh, and logout only (no OAuth or social login).
- Bcrypt password hashing (`bcryptjs`) and HS256 JWT access tokens + rotating hashed refresh tokens.
- Authenticated ownership checks on every user-owned resource.

### Profile & Field Registry
- CRUD for structured profile sections (`personal`, `education`, `experience`, `skills`, `projects`, `customAnswers`).
- Editable per-user Field Registry policies across all 36 keys.
- No automatic resume parsing.
- Form mapping never receives actual profile values; outreach generation receives only fields with `canUseForAnswerGeneration === true`.

### Resume management
- Upload, list, set default, rename, download (presigned short-lived URL), and permanently delete PDF resumes (max 5 MB, `%PDF-` signature validation).
- Private Backblaze B2 objects; MongoDB stores metadata and object key only.
- Resume bytes are used solely for browser file-input attachment and never sent to AI.

### AI Job Analysis
- Accept public HTTPS job URLs from the web app or Telegram bot.
- Block private, loopback, link-local, metadata, and non-HTTPS destinations (SSRF protection) and revalidate redirects.
- Disambiguate real hiring company from job-board wrappers (JSON-LD `hiringOrganization.name`, slug fallback).
- Provide 6 concise points: Company Size, Funding & Outlook, Reviews & Ratings, Online Presence & Trust, About/Goals/Culture, and Recommendation + Score (`1–10`), separating Company Sources from Job Platform References.

### Saved Jobs & Recruiter Outreach
- Statuses: `SAVED`, `APPLIED`, `INTERVIEWING`, `REJECTED`, `SKIPPED`, `ARCHIVED`.
- Editable notes and job description (`jobDescription`, pre-filled from analysis snippet when available).
- On-demand generation of 3 tailored outreach messages: LinkedIn connection note (`≤ 300` chars), LinkedIn DM, and Recruiter Email (`subject` + `body`), each with independent Copy and Regenerate controls.

### Chrome Extension (Manifest V3)
- Stateless Bearer-token authentication with the API.
- Extracts sanitized visible DOM metadata (no hidden/password values, no scripts).
- AI proposes mappings to allowlisted Field Registry keys; backend resolves permitted values and sets `checkedByDefault` based on `requiresUserApproval`.
- Fills standard inputs, selects, checkboxes, radios, repeating Experience/Education sections, and attaches PDF resumes via `DataTransfer`.
- Never clicks final Submit automatically.

### Notifications and interfaces
- Web dashboard for job analysis, saved jobs, outreach, profile, Field Registry, resumes, and Telegram linking.
- Telegram bot as an optional thin API client for `/start`, `/link <code>`, `/analyze <https://url>`, plain HTTPS URL auto-analysis, and saving jobs.

## 4. Non-functional requirements
- Privacy by design and least privilege.
- Strict Zod validation at every API and AI boundary.
- Bounded retries and timeouts with free-tier LLM fallback chain.
- Zero leakage of secrets, tokens, or PII in logs.
- User stays in control of final form submission.

## 5. Out of scope initially
- Job discovery, recommendations, and job-board crawling (deferred to Phase 13).
- Automatic final form submission.
- CAPTCHA, MFA, or anti-bot bypass.
- Resume parsing or AI extraction from resume files.
- Guaranteed support for every custom web widget.

## 6. Product success measures
- Accurate company disambiguation and clickable source grounding on AI job analyses.
- Field-level autofill accuracy in Chrome without overwriting manual edits.
- Zero accidental/unapproved submissions.
- High signal-to-noise recruiter outreach tailored cleanly within LinkedIn's 300-char limit.
- Zero leakage of non-opted-in profile fields to AI.
