# Security Guidelines

## Threat model
Protect user accounts, profile data, resumes, saved jobs, Telegram links, and API credentials. Treat all fetched web pages, job descriptions, form labels, and AI model outputs as untrusted input.

## Authentication and authorization
- Email/password authentication only; no OAuth or social login.
- Hash passwords with `bcryptjs` (configurable `BCRYPT_COST`, default `12`, min `10` in production).
- Short-lived HS256 JWT access tokens (`am_access` `HttpOnly; SameSite=Lax; Secure` cookie for web; `Authorization: Bearer` for the Chrome extension).
- Rotating opaque refresh tokens stored as SHA-256 hashes in MongoDB with TTL expiry and family revocation on replay.
- Origin/Referer CSRF protection on cookie-authenticated mutations.
- Rate limiting on authentication endpoints.
- Enforce user ownership on every API, resume, saved-job, outreach, and Telegram query. Never trust client-supplied `userId` or Telegram usernames.

## SSRF protection (Job Analysis URL fetching)
- Accept `https://` URLs only.
- Resolve all DNS A/AAAA records; block localhost, private, link-local, loopback, multicast, reserved, and cloud metadata IP ranges.
- Handle redirects manually (max 2 hops) and revalidate every target URL.
- Enforce fetch timeout (5s) and max response body size (256 KB).
- Never pass user URLs or fetched content to shells or eval.

## Secrets
- Keep secrets in environment variables / host secret stores.
- Never commit `.env` files. Maintain `.env.example` with placeholders only.
- Redact API keys (`AIza...`, `gsk_...`, `tvly-...`) in AI fallback error details.
- Never log secrets, auth headers, cookies, refresh tokens, or profile values.

## Backblaze B2 (Resume Storage)
- Private bucket and narrowly scoped application key.
- Random object keys; never use user filenames as storage paths.
- PDF only (`application/pdf`), max 5 MB, `%PDF-` magic-byte verification.
- Short-lived presigned upload/download URLs only; never public permanent URLs.
- Permanent deletion removes exact-key object versions and delete markers.

## Chrome Extension (MV3)
- Stateless Bearer tokens; `chrome-extension://` CORS never enables credentialed cookies.
- On-demand DOM extraction only; ignores hidden/password values and script contents.
- Never executes AI-generated selectors, code, or scripts.
- Approval-required fields start unchecked.
- Never clicks final Submit buttons automatically.

## AI safety
- Treat form metadata, job descriptions, web snippets, and URLs as untrusted prompt-injection input.
- Validate all AI output strictly with Zod and allowlists.
- Form mapping and job analysis receive zero profile values.
- Recruiter Outreach sends only fields explicitly opted in via `canUseForAnswerGeneration === true`.
- Sanitize all source URLs to safe `http/https` links only.

## Privacy and testing
- Minimize stored data; use synthetic data exclusively in tests and fixtures.
- Redact PII, tokens, and secrets in Pino logs.
- Keep dependencies audited (`npm audit`) and patched.
