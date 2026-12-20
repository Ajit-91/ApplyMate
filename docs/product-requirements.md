# Product Requirements

## 1. Vision
ApplyMate automates repetitive web-form completion using a user's manually maintained profile. It accepts a direct form URL and works regardless of whether the task originated from the web app, Telegram, or a future API client.

The product is not initially a job-search engine. Job discovery and job-board integrations are deferred.

## 2. Primary user journey
1. User registers and signs in using email/password.
2. User maintains profile data manually: contact details, education, work experience, skills, projects, and other reusable answers.
3. User optionally uploads one or more resumes.
4. User submits a form URL and chooses a resume if relevant.
5. ApplyMate validates the URL and creates an automation task.
6. Browser worker opens the site and inspects the currently visible form.
7. AI proposes mappings from form fields to allowed profile keys.
8. Backend validates mappings and resolves values under policy.
9. Browser fills fields and verifies results.
10. For multi-step forms, the engine processes one step at a time and checkpoints progress.
11. If login, MFA, CAPTCHA, or a site-specific interaction is required, task pauses for the user.
12. User reviews the completed form in the dashboard/remote browser when available.
13. User explicitly approves final submission.
14. ApplyMate submits once, verifies the result, and records the outcome.

## 3. Functional requirements
### Authentication and account
- Email/password registration and login.
- Email/password registration, login, and logout only.
- Secure password hashing (bcrypt or a reviewed equivalent).
- Authenticated ownership checks on every user-owned resource.
- Authentication and authorization must prevent account takeover and cross-user data access.

### Profile
- CRUD for profile sections and reusable answers.
- User controls which data is reusable and which fields require approval.
- No automatic resume parsing.
- Profile values are not sent to AI by default.

### Resume management
- Upload, list, select, set default, and delete resumes.
- Private Backblaze B2 objects; MongoDB stores metadata and object key only.
- Resume bytes are used for upload controls only and never sent to the LLM.
- Support task-specific resume selection.

### Direct URL automation
- Accept a user-supplied URL.
- Validate protocol, host, redirects, DNS/IP resolution, and block private, loopback, link-local, metadata-service, and otherwise prohibited destinations to mitigate SSRF.
- Browser worker must revalidate destination after redirects and DNS changes.
- Do not assume a website is supported merely because it renders.
- Respect site terms and access controls.

### Form understanding and mapping
- Detect visible labels, field types, required status, options, grouping, and stable field identifiers.
- AI returns structured mapping suggestions only.
- Backend enforces allowlisted profile keys and field policies.
- Low-confidence and sensitive mappings require user review.
- Unknown fields remain unresolved; do not fabricate answers.

### Execution
- Fill text, select, checkbox, radio, date, and supported custom controls.
- Upload selected resume through a file input.
- Verify field state after filling.
- Support dynamic and conditional fields where practical.
- Support multi-step forms and re-detection after each transition.
- Pause safely when user action is required.

### Review and submission
- Provide a clear review state and unresolved-field list.
- User must approve the specific task's final submission.
- Record approver, timestamp, task, and approval version.
- Submit once and verify success.
- If outcome is ambiguous, mark `UNKNOWN`; inspect before any retry.

### Recovery
- Persist progress after meaningful field/step changes.
- Reuse a live browser page when available.
- Release idle browser resources after a configurable grace period.
- On resume, restore authentication if still valid, revisit the form, inspect server-side draft state, reconstruct fields from mappings and current profile values, then verify.
- If the site cannot restore state, ask the user to relogin or restart.

### Notifications and interfaces
- Web dashboard for profile, resumes, task creation, progress, review, and history.
- Telegram bot as an optional adapter in its roadmap phase.
- Notifications must not expose sensitive field values.

## 4. Non-functional requirements
- Privacy by design and least privilege.
- Explicit, auditable user approval before submission.
- Resilient to worker restarts and browser loss.
- Bounded retries and timeouts.
- Single active browser session on initial 1 GB VM.
- Observable task lifecycle without logging personal values.
- Testable engine independent of UI and Telegram.
- Clear failure messages and resumability.

## 5. Out of scope initially
- Job discovery, job recommendations, and job-board crawling.
- Automatic final submission.
- CAPTCHA or anti-bot bypass.
- Resume parsing or AI extraction from resume files.
- Guaranteed support for every website or custom widget.
- Multi-browser concurrency on the 1 GB VM.
- Unattended login/MFA handling.

## 6. Product success measures
- Percentage of supported forms completed without manual field correction.
- Field-level verification success rate.
- Recovery success after worker/browser restart.
- Duplicate/accidental submission count (target: zero).
- Median time to complete a supported form.
- Resource use and crash rate on the browser VM.
- Percentage of tasks ending with a clear, actionable status.
