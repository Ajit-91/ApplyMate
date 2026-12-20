# Browser Automation

## Worker responsibilities
- Consume task jobs.
- Create and own browser contexts/pages.
- Inspect forms and report sanitized metadata.
- Execute approved field mappings.
- Upload the selected resume.
- Verify fields and transitions.
- Pause for human intervention.
- Emit safe progress and checkpoints.
- Clean up browser resources.

## Browser lifecycle
Normal mode:
- Headless Chromium.
- One active browser session initially on the 1 GB VM.
- Strict timeout, memory, and process limits.
- Close context/browser on completion, cancellation, or idle expiry.

Human-intervention mode:
- Start Chromium in a visible Xvfb display.
- Attach x11vnc to that same display.
- Expose through noVNC + websockify behind a secure gateway/reverse proxy.
- Playwright continues controlling the same Chromium instance.
- Viewer is temporary and task-scoped.
- Disable remote viewer when not needed.

Do not create a second browser just for remote viewing. Do not expose VNC, x11vnc, or DevTools ports directly to the public internet.

## Form inspection
Capture only what is needed:
- stable generated field ID
- visible label and nearby descriptive text
- input/control type
- required/disabled/read-only state
- options for select/radio
- current step identifier
- visibility and enabled state
- file input presence
- safe validation message
Avoid hidden inputs, scripts, cookies, password values, and unrelated page content.

## Field interaction
- Prefer accessible role/label locators.
- Use stable DOM attributes only as fallback.
- Do not accept arbitrary AI-generated selectors.
- Check visibility, enabled state, and uniqueness before interaction.
- Fill, then read back/inspect state to verify.
- For custom controls, use a controlled adapter with explicit supported patterns.
- Never use coordinates as the default interaction strategy.
- Never use evaluate to execute untrusted model instructions.

## Multi-step forms
1. Detect visible step and fields.
2. Map and fill current step.
3. Verify each field.
4. Check safe validation messages.
5. Checkpoint.
6. Click Next only when current step is valid and Next is not final submission.
7. Wait for transition and re-detect.
8. Detect loops and repeated steps.
9. Persist progress.
10. On final review page, transition to `READY_FOR_REVIEW`, not submitted.

`totalSteps` may be unknown or dynamic.

## Login and user intervention
If login, MFA, CAPTCHA, anti-bot challenge, or consent interaction is needed:
- pause task and notify user;
- do not bypass challenge;
- expose remote viewer only through secure, short-lived access if supported;
- wait for explicit user completion signal or detect successful navigation;
- continue inspection after intervention.

## URL and navigation safety
- Validate URL before queueing and again in worker.
- Block local/private/link-local/metadata IPs and unsafe schemes.
- Revalidate redirects and DNS results.
- Limit downloads, file access, and navigation.
- Prevent browser from accessing worker secrets, local filesystem, and cloud metadata.
- Consider network egress restrictions and domain allowlists.

## Resource constraints
- One active browser session initially.
- Keep screenshots, traces, and video off by default; enable selectively.
- Close unused pages and contexts.
- Set navigation/action timeouts.
- Track memory and process count.
- Benchmark simple, medium, and complex forms.
- If worker is under memory pressure, pause/reject new jobs rather than crash unpredictably.
