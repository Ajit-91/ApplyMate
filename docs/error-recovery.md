# Error Handling and Resilience

## 1. AI provider fallback chain
Both **AI Job Analysis** (`FallbackJobAnalyzer`) and **Recruiter Outreach** (`FallbackOutreachGenerator`) use bounded timeouts and ordered fallback:
1. Primary: `gemini:gemini-2.5-flash`
2. Secondary: `groq:openai/gpt-oss-120b`
3. Last fallback: `gemini:gemini-2.5-flash-lite` (`GEMINI_FALLBACK_MODELS`)
4. Optional extra: `openrouter:openrouter/free` (when `OPENROUTER_API_KEY` is configured)

Error handling rules:
- Timeouts, `429` rate limits / quota exhaustion, `5xx` outages, and invalid JSON trigger fallback to the next configured provider.
- If Tavily supplies web context, Gemini skips the `google_search` tool to avoid free-tier `limit: 0` quota failures and runs strict JSON mode (`responseMimeType: 'application/json'`).
- API keys (`AIza...`, `gsk_...`, `tvly-...`) are redacted in `detail` before logging or reporting.
- When all providers fail, the API maps `RATE_LIMITED` / `QUOTA_EXHAUSTED` → `429 RATE_LIMITED` and other failures → `502 INTERNAL_ERROR` with a safe message. The UI displays errors inline inside the active card (never fails silently).

## 2. Job URL fetching & SSRF failures
- Non-HTTPS, localhost, private, link-local, loopback, multicast, reserved, or metadata IPs are rejected before fetching.
- Manual redirect handling caps hops at 2 and revalidates every destination.
- Metadata fetch timeouts (5s), non-HTML responses, or upstream errors degrade gracefully to `{}` so analysis can still proceed with Tavily search results.

## 3. Resume storage (Backblaze B2)
- Upload completion verifies `%PDF-` magic bytes and object size; invalid uploads are deleted immediately from B2.
- Permanent deletion enumerates and deletes exact-key versions and delete markers.
- Transient B2 delete failures are retried with bounded attempts; persistent failure marks the resume `DELETE_PENDING` rather than claiming deletion succeeded.

## 4. Chrome Extension autofill & submission safety
- Extension never clicks final Submit buttons; users review the live page and submit directly, eliminating ambiguous server-side submission states.
- Unresolved, low-confidence, sensitive, or `requiresUserApproval` fields stay unchecked by default or are highlighted for manual review.
- Resume attachment failures are surfaced in the side panel so the user can upload manually.

## 5. Authentication & token security
- Refresh token rotation is atomic. Replay of a revoked refresh token revokes the entire token family, forcing clean re-authentication.
- All API errors follow the standard `{ error: { code, message, requestId, details } }` envelope with no stack traces or secrets.

## 6. Telegram bot
- Thin API client with no direct DB or AI credentials.
- Unlinked users receive concise instructions to run `/link <code>` from `/dashboard`.
- Invalid/non-HTTPS URLs and API errors return clear, safe user-facing messages.
