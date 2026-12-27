# Phase 13 — Job Discovery Plan (Deferred)

**Status:** `NOT_STARTED` (planned & saved for later implementation).

## Goal
Add a **`/discover`** page where a user can configure job preferences (role keywords, country/location, remote toggle, minimum salary, freshness window) and automatically receive daily relevant job postings matched against **non-sensitive** profile context (`skills` and `experience` titles/descriptions only).

Every discovered job post must include a valid direct `http/https` apply URL so users can trigger **AI Job Analysis** directly on the card and save promising roles into `saved_jobs`.

## Recommended Free-Tier Architecture
Do **not** use Tavily alone for job discovery (it is a general web search engine without reliable salary/location/freshness filtering, and its 1,000 free credits/month should stay reserved for on-demand AI Job Analysis, Interview Prep, and Salary Prep).

Use a pluggable **`JobDiscoverySource`** adapter combining:

| Layer | Provider | Role | Free-Tier Quota & Limitations |
|---|---|---|---|
| **Primary** | **JSearch** (OpenWeb Ninja / RapidAPI, `JSEARCH_API_KEY`) | India & global tech coverage (aggregates LinkedIn, Indeed, Glassdoor via Google for Jobs), direct `job_apply_link`, `date_posted` filter | **200 req/month** (no card); no ML salary backfill; aggregator redirects may appear; deduplicate by URL + company/title |
| **Secondary** | **Adzuna** (`in` / global, `ADZUNA_APP_ID` + `ADZUNA_APP_KEY`) | Structured `salary_min`, `sort_by=salary`, ML `salary_is_predicted` estimates | Free dev key (no card); personal/evaluation use only (no login-walled commercial SaaS; attribution required); thinner India startup coverage; truncated descriptions |
| **Optional keyless** | **Arbeitnow** & **Remotive** | Global/EU remote ATS feeds (Greenhouse, Lever, Ashby) | Zero keys required; mostly EU/US/remote (few India roles); Remotive requires attribution link |
| **Relevance Scorer** | **Gemini** (`gemini-2.5-flash` → Groq `openai/gpt-oss-120b` → Gemini Flash-Lite) | **1 batched JSON call/day** scoring each candidate `0–100` + 1-line match reason | Plenty of free quota for 15–30 jobs/day; falls back automatically on `429` |
| **Reserved** | **Tavily** (`TAVILY_API_KEY`) | **0 credits spent on discovery** | All 1,000 credits/month remain available for on-demand analysis/prep |

### Daily Quota Budget (1 user)
- **JSearch:** 2 queries/day ≈ **60 / 200 req/month**
- **Adzuna:** 2 queries/day ≈ **60 req/month**
- **Gemini:** 1 batched ranking call/day ≈ **30 calls/month** (~1–2K tokens/call)
- **Tavily:** **0 discovery credits**

*(Include a cooldown guard on manual refreshes and cap automatic runs to once per day per user so JSearch's 200 req/month cap is never exhausted.)*

## Privacy & Security Rules
- **Non-sensitive profile context only** for discovery queries and Gemini relevance scoring: `skills` + `experience` titles/descriptions only.
- **Strictly strip** `email`, `phone`, `phoneCountryCode`, `fullName`/names, `location`/address, `dateOfBirth`, `gender`, `currentSalary`, `salaryExpectation`, `salaryCurrency`, `workAuthorization`, `requiresSponsorship`, and `customAnswers`. (Minimum salary is an explicit filter on `/discover`, never pulled silently from `user_profiles`.)
- Validate all discovered URLs strictly (`https://` / `http://` only); block `javascript:`/`data:` and deduplicate across sources.
- Treat all fetched job titles, descriptions, and metadata as untrusted prompt-injection input.
- Respect source Terms of Service and attribution requirements (especially Adzuna and Remotive). No unsupported scraping or anti-bot bypass.

## Planned Data Model (MongoDB)
### `job_discovery_preferences` (per user)
- `userId` (unique)
- `keywords[]`, `country` (default `'in'`), `location`, `remoteOnly`, `salaryMin`, `salaryCurrency`
- `datePosted`: `'today' | '3days' | 'week' | 'month'`
- `enabledSources[]`: `['jsearch', 'adzuna', 'arbeitnow', 'remotive']`
- `autoDailyEnabled`: `boolean`
- `lastRunAt`: UTC timestamp (enforces daily auto-run & manual refresh cooldown)

### `discovered_jobs`
- `userId`, `dedupeKey` (unique per user: normalized URL or `company|title|location`)
- `title`, `company`, `location`, `isRemote`
- `salaryMin`, `salaryMax`, `salaryCurrency`, `salaryIsPredicted`
- `applyUrl` (validated `http/https` URL — required so **Analyze with AI** works!)
- `source`: `'jsearch' | 'adzuna' | 'arbeitnow' | 'remotive'`
- `postedAt`, `snippet`
- `relevanceScore` (`0–100`), `matchReason`
- `dismissed`, `savedJobId` (nullable link once saved)
- `expiresAt` (TTL index, e.g., 14–30 days)

## Planned Environment Variables (Optional)
```env
JSEARCH_API_KEY=
JSEARCH_API_HOST=
ADZUNA_APP_ID=
ADZUNA_APP_KEY=
```
*(No new env vars required if only keyless sources are enabled.)*

## Planned API Endpoints
- `GET /api/v1/discover/preferences`
- `PUT /api/v1/discover/preferences`
- `GET /api/v1/discover/jobs` (filters: `minScore`, `remote`, `dismissed`)
- `POST /api/v1/discover/refresh` (cooldown-guarded, runs configured sources + 1 batched Gemini ranking call)
- `PATCH /api/v1/discover/jobs/:id/dismiss`
- Reuses existing `POST /api/v1/jobs/analyze` and `POST /api/v1/jobs/from-analysis` for one-click **Analyze with AI** → **Save to Jobs**.

## Planned Web UI (`/discover`)
- Preferences panel: keywords, country/location, remote toggle, min salary, freshness window, enabled sources, daily toggle, **Refresh jobs** button (showing last run & cooldown).
- Discovered job cards: title, company, location/remote badge, salary (+ `"estimated"` badge when predicted), source attribution link, **`relevanceScore/100`** badge + 1-line reason, **Open URL ↗**, **Analyze with AI** (opens `JobAnalysisCard` inline with **Save to Jobs**), and **Dismiss**.

## Acceptance Criteria & Tests (when implemented)
- Unit tests for `JSearch`, `Adzuna`, `Arbeitnow`/`Remotive` adapters, URL validation, and deduplication.
- Privacy sanitizer test confirming zero personal/contact/compensation/auth fields leave the backend for ranking.
- Daily cooldown & quota-guard tests.
- API ownership tests (User A vs User B).
- End-to-end flow: discovered job → **Analyze with AI** → **Save to Jobs** links `savedJobId`.
