# Error Recovery, Checkpoints, and Submission Safety

## 1. Design goal
A browser is disposable. Durable task progress must survive browser and worker restarts. Never rely on an open tab remaining alive indefinitely.

## 2. Field status
```ts
type FieldExecutionStatus =
  | "PENDING"
  | "MAPPED"
  | "FILLED"
  | "VERIFIED"
  | "FAILED"
  | "NEEDS_USER_ACTION";
```

## 3. Submission status
```ts
type SubmissionStatus =
  | "NOT_STARTED"
  | "APPROVED"
  | "SUBMITTING"
  | "VERIFYING"
  | "SUBMITTED"
  | "UNKNOWN"
  | "FAILED";
```

## 4. Error categories and bounded recovery
| Category | Safe recovery |
|---|---|
| Element not found | Wait, re-detect, remap once |
| Interaction failure | Inspect actual state, retry only if safe |
| Validation error | Read constraint/message; correct deterministically only if safe, else ask user |
| Mapping error | Remap once with sanitized metadata |
| Navigation error | Inspect current page before one bounded retry |
| Session expired | Pause and ask user to log in |
| CAPTCHA/anti-bot | Pause; user handles it |
| Website/server error | Pause or fail with actionable message |
| Submission ambiguous | Set `UNKNOWN`; inspect before any retry |

Illustrative retry budgets: wait 3, re-detect 2, remap 1, formatting correction 1, navigation 1. Tune with evidence. Never retry indefinitely.

## 5. Checkpoint contents
Persist:
- taskId and checkpoint version
- currentStep and totalSteps if known
- task status
- application URL
- step statuses
- field IDs, mappings, completion statuses
- completedFieldIds
- browserSessionId metadata (opaque)
- lastCheckpointAt and expiresAt
- safe error/recovery metadata

Do not persist raw PII values, passwords, OTPs, cookies, page HTML, or unencrypted browser state.

Checkpoint after:
- meaningful field progress where useful;
- every completed step;
- user intervention state;
- before releasing browser;
- before and after critical state transitions.

## 6. Inactivity and browser disposal
Suggested initial tunable defaults (not guarantees):
- Login/MFA inactivity warning: 15 minutes.
- Final approval browser grace period: 15–30 minutes.
- After grace period: checkpoint and terminate browser to release scarce RAM.
- Checkpoint expiry: 24 hours, then mark task expired and notify user.

If user returns while browser is alive, reconnect to the same page/context. Do not refill blindly.

## 7. Resume after browser loss
1. Acquire task lease and prevent concurrent workers.
2. Load latest valid checkpoint.
3. Restore encrypted authentication state only if approved, valid, and not expired.
4. Launch a fresh browser/context.
5. Navigate to the application URL.
6. Inspect whether the site has a server-side draft and whether session is valid.
7. Re-detect current step and fields.
8. Compare actual page state with checkpoint.
9. Reconstruct missing values by re-resolving current profile values under policy.
10. Fill only fields confirmed missing; verify every restored field.
11. If site state cannot be restored, ask user to relogin or restart.
12. Return to `READY_FOR_REVIEW` only after complete verification.

Important: browser storage state can preserve cookies/localStorage, but it does **not** preserve DOM form values. Checkpoint mappings/statuses and reinspection are required.

## 8. Authentication state
If browser storage state is persisted:
- encrypt at rest with managed key/versioning;
- bind it to user and task;
- restrict access to worker only;
- set short retention and revocation;
- never log or expose it;
- never store in normal task/checkpoint documents in plaintext.
A site may invalidate sessions at any time. Do not promise restoration.

## 9. Submission protocol
1. Task reaches `READY_FOR_REVIEW`.
2. User reviews values and unresolved fields.
3. User approves this exact task and review version.
4. Persist approval actor, timestamp, version, and audit event.
5. Transition to `SUBMITTING` once, guarded by atomic compare-and-set/lease.
6. Click submit once.
7. Transition to `VERIFYING`.
8. Inspect confirmation state, URL, receipt/reference, or site-specific success evidence.
9. Set `SUBMITTED` only with sufficient evidence.
10. If worker crashes or outcome is ambiguous, set `UNKNOWN`.
11. Inspect site before any retry. Never blindly click submit again.

“Exactly once” cannot be guaranteed across arbitrary websites and distributed failures. Design for one controlled attempt plus outcome verification and safe ambiguity handling.

## 10. Resume button and notifications
Provide “Resume application” in dashboard. Telegram notification may later point to the task. Notifications must not contain personal values or long-lived viewer tokens.
