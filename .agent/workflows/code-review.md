# Workflow: ApplyMate Code Review

Review every change against `AGENTS.md` and these checks.

## Scope and architecture
- Is the change limited to the approved phase?
- Are engine, API, worker, web, and Telegram responsibilities separated?
- Are dependencies injected at useful boundaries?
- Were approved technologies changed without approval?

## Security and privacy
- Are inputs validated with Zod?
- Are authorization and ownership checked server-side?
- Any SSRF, path traversal, unsafe redirects, arbitrary selector/script, or command-injection risk?
- Any secret, profile value, resume content, cookie, OTP, or auth state in logs/queue payloads?
- Does AI receive only sanitized, permitted metadata?
- Is model output strictly validated and allowlisted?
- Are files private and ownership-scoped?
- Are remote viewer and DevTools ports protected?

## Task safety
- Are task state transitions explicit and valid?
- Are retries bounded?
- Are checkpoints durable and free of raw PII?
- Does resume inspect actual page state before refilling?
- Is final submission impossible without explicit task-specific approval?
- Can a crash cause a duplicate submission? Is ambiguous outcome represented as UNKNOWN?

## Reliability
- Are timeouts and cleanup paths present?
- Are browser processes and contexts closed?
- Is one-session VM constraint respected?
- Are failures actionable?
- Are operations idempotent where appropriate?

## Quality
- TypeScript strictness preserved?
- Tests cover success, failure, and authorization boundaries?
- No flaky timing assumptions?
- Docs and roadmap updated?
- Are known limitations honestly documented?

## Review outcome
Return:
- Blockers (must fix)
- High/medium/low risks
- Missing tests
- Documentation gaps
- Verdict: approve / changes requested
