# Security Guidelines

## Threat model
Protect user accounts, profile values, resumes, browser sessions, task approvals, worker infrastructure, and third-party websites. Treat form content and model output as untrusted.

## Authentication and authorization
- Hash passwords with an appropriate bcrypt work factor.
- Use secure, HttpOnly, SameSite cookies if cookie-based sessions are selected; implement CSRF protection.
- Use email/password authentication only; do not add OAuth flows or social-login providers.
- Enforce resource ownership in every API and worker operation.
- Use rate limits and abuse controls.
- Do not trust client-provided user IDs or Telegram usernames.

## SSRF and browser isolation
- Accept only intended URL schemes.
- Resolve and validate all DNS records; block private, loopback, link-local, reserved, multicast, and metadata IPs.
- Revalidate redirects and DNS changes.
- Restrict worker network egress where practical.
- Do not expose cloud metadata or worker filesystem to target pages.
- Do not let user/model input become shell commands or arbitrary browser scripts.

## Secrets
- Use environment/secret management.
- Separate secrets by environment.
- Rotate credentials and use least privilege.
- Never commit `.env` files.
- Never log secrets, auth headers, cookies, OTPs, or storage state.
- Avoid passing long-lived credentials in queue payloads.

## Backblaze B2
- Private bucket.
- Narrow-scoped application key.
- Random object keys; do not use user filenames as storage paths.
- Validate extension, MIME, file signature, size, and ownership.
- Short-lived download/upload authorization.
- Delete object and metadata safely.
- Never expose permanent public resume URLs.

## Browser and remote view
- Never expose DevTools or VNC ports publicly.
- Use HTTPS/WSS through a secure proxy/gateway.
- Short-lived, revocable, task-scoped access token.
- Check user ownership on viewer connection.
- Isolate browser contexts and profiles per task/user.
- Terminate stale sessions.
- Protect auth state at rest.
- Remote viewer must not grant host shell or filesystem access.

## AI safety
- Form/page content is untrusted prompt-injection input.
- Model output is untrusted and schema-validated.
- Allowlist profile keys.
- Never execute model-generated code, selectors, commands, or scripts.
- Do not send resume content or profile values by default.
- Enforce policies in backend code.

## Submission safety
- Explicit task-specific approval.
- Atomic state transition and audit log.
- No automatic final submit.
- No blind retry after ambiguous result.
- Sensitive fields require review.

## Privacy and retention
- Minimize collected and stored data.
- Redact logs.
- Encrypt sensitive data at rest and in transit.
- Restrict screenshots and set retention.
- Define deletion behavior for user, resume, task, and auth state.
- Use synthetic test data.

## Operational security
- Patch OS/browser/dependencies.
- Run worker with least-privilege OS account.
- Keep firewall restrictive.
- Monitor disk, memory, CPU, process count, and queue depth.
- Keep backups and test restoration.
- Document incident response and credential rotation.
