# AI Integration

## Core rules
**AI understands forms, public job pages, and opted-in drafting context. Backend policy enforces every boundary. The Chrome extension performs browser interaction under user review.**

AI is a suggestion and drafting engine, never an authority. It cannot query the database, execute browser actions, or submit forms.

## Workflows & provider stacks

### 1. Form Field Mapping (`FieldMappingService`)
- Provider: Gemini (`GEMINI_MODEL`, default `gemini-2.5-flash`).
- Input: sanitized visible DOM metadata (`fieldId`, `type`, `label`, `options`, `required`) + **only** Field Registry key names/descriptions where effective `canShareWithAI === true`.
- **Actual profile values are never sent.**
- Output: strict Zod schema (`mappings[]` containing `fieldId`, `profileKey`, `mappingKind`, `confidence`, `requiresReview`). Unknown keys, selectors, scripts, or extra fields are rejected.
- Backend resolves permitted values locally via `resolveAllowedProfileValue`.

### 2. AI Job Analysis (`FallbackJobAnalyzer` + `TavilySearchClient`)
- Web search: **Tavily** runs 3 targeted queries (including `site:linkedin.com/company` for employee counts). Company identity is extracted from JSON-LD `JobPosting.hiringOrganization.name`, ignoring job-board `og:site_name` (e.g. `Frontrunner Jobs`), with URL slug fallback. Matches company sources against `title + url` only to avoid LinkedIn "Similar pages" noise, separates `company` vs `platform` sources, and flags `companySourcesFound`.
- LLM fallback chain (configured order):
  1. `gemini:gemini-2.5-flash` (JSON mode when Tavily supplies context; falls back to `google_search` only when Tavily is absent)
  2. `groq:openai/gpt-oss-120b`
  3. `gemini:gemini-2.5-flash-lite` (`GEMINI_FALLBACK_MODELS`)
  4. Optional `openrouter:openrouter/free` (if `OPENROUTER_API_KEY` is set)
- Output: normalized 6-point analysis + score (`1–10`) + validated `http/https` source links.

### 3. Recruiter Outreach Generator (`FallbackOutreachGenerator`)
- Uses the same fallback order as Job Analysis.
- Strict Field Registry opt-in: sends **only** profile fields where `canUseForAnswerGeneration === true` (default `false` across all 36 keys). If none are opted in, writes a concise template without fabricating personal facts.
- Inputs: `jobAnalysis` (especially company overview/goals), editable `jobDescription` (≤ 4,000 chars, treated as untrusted data), and `allowedProfileDetails`.
- Outputs (all or single-target regeneration):
  - `linkedinConnectionNote` (hard-clamped to `≤ 300` chars)
  - `linkedinDm`
  - `emailSubject` + `emailBody`
- Persists `usedProfileKeys`, `provider`, `model`, and `generatedAt` on `saved_jobs.outreach`.

## Prompt-injection defense
Form labels, fetched page text, job descriptions, and web snippets are untrusted data. System instructions require ignoring embedded commands and never revealing secrets, prompts, or unpermitted profile values.

## Output validation & error hygiene
- Strict Zod schemas and normalization for every model output.
- Reject arbitrary property paths, selectors, HTML, scripts, and unsafe URLs (`javascript:`, `data:`, etc.).
- Provider errors redact API keys (`AIza...`, `gsk_...`, `tvly-...`) before logging or returning messages.
- Bounded timeouts and clean fallback transitions; no infinite retry loops.
