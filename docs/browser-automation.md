# Browser Autofill (Chrome Extension MV3)

ApplyMate performs form autofill directly inside the user's live, authenticated Google Chrome tab via **`apps/extension`** (Manifest V3).

## Responsibilities
- Authenticate with the API using stateless Bearer JWTs (`/api/v1/extension/auth/{login,refresh,logout}`).
- Inspect the active tab's visible form controls on user demand (`dom-extractor.ts`).
- Send sanitized metadata only to `POST /api/v1/extension/map-and-resolve`.
- Display proposed mappings with per-field approval checkboxes (`checkedByDefault` derived from each user's Field Registry `requiresUserApproval` policy).
- Fill only the fields the user leaves checked (`form-filler.ts`), including repeating Experience/Education sections and PDF resume attachment via `DataTransfer`.
- Highlight unresolved or manual fields for user attention.
- Never click final Submit buttons automatically.
- Provide **Mark Applied** to record an `APPLIED` entry (`source: 'extension'`) in `saved_jobs`.

## Form inspection & privacy
Captured per visible field:
- stable generated `fieldId` (`fld_<16 hex>`)
- visible label and nearby description / humanized bracket-name fallback
- control type (`text`, `email`, `tel`, `select`, `radio`, `checkbox`, `date`, `textarea`, `file`, etc.)
- required / disabled / read-only state and select/radio options
- locator hints used locally by the content script (never sent to AI)

Excluded:
- hidden inputs, password values, cookies, session tokens, scripts, and unrelated page content.

## Field interaction rules
- Dispatches native `input` / `change` / `blur` events so React/Vue/ATS frameworks detect updated values cleanly.
- Does not accept or execute AI-generated selectors, code, or coordinates.
- Attaches the selected resume PDF using `DataTransfer` into compatible `<input type="file">` controls.
- Leaves login, MFA, CAPTCHA, anti-bot checks, and final review/submission strictly to the user.

## Queue tab
The side panel's Queue tab reads the user's saved jobs from `GET /api/v1/jobs` so users can quickly open saved roles and autofill them in one click.
