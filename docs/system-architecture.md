# System Architecture

## 1. High-level shape
Use a modular monolith for the API plus independently deployed browser worker and Telegram adapter. Do not split into microservices without evidence and user approval.

```text
                 +----------------------+
                 | React Web Application|
                 +----------+-----------+
                            |
                 HTTPS / authenticated API
                            |
                 +----------v-----------+
                 | Express API          |
                 | Auth, Profile, Tasks |
                 | Approval, Dashboard  |
                 +----+-----------+-----+
                      |           |
                MongoDB Atlas   BullMQ / Upstash
                      |           |
                 Backblaze B2     |
                                  |
                        +---------v----------+
                        | Browser Worker     |
                        | Engine + Playwright|
                        | Chromium           |
                        +---------+----------+
                                  |
                             Target website

Telegram Bot (grammY) ---> authenticated Automation API
```

## 2. Monorepo proposal

Use npm workspaces (not pnpm). The root `package.json` declares `apps/*` and `packages/*` as workspaces. Commit the root `package-lock.json` and use `npm install` / `npm ci` consistently across development and deployment.
```text
applymate/
├── AGENTS.md
├── README.md
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── apps/
│   ├── web/
│   ├── api/
│   ├── browser-worker/
│   └── telegram-bot/
├── packages/
│   ├── shared-types/
│   ├── database/
│   ├── validation/
│   ├── ai-provider/
│   ├── storage/
│   ├── queue/
│   └── logger/
├── infrastructure/
│   ├── oracle/
│   ├── render/
│   └── scripts/
└── docs/
```
Create packages only when they have a real consumer. Telegram app may be scaffolded later, not necessarily in Phase 0.

## 3. Component responsibilities
- **Web:** user experience, profile/resume management, task submission, progress, review and approval.
- **API:** authentication, authorization, validation, orchestration, task lifecycle, profile data resolution, approval recording.
- **Browser worker:** queue consumer, browser lifecycle, form inspection, field interaction, checkpoint reporting. It does not own user authentication.
- **Automation engine:** reusable domain/application logic with no dependency on HTTP, React, Telegram, or a specific queue.
- **AI provider package:** provider interface and Gemini adapter; AI receives sanitized form metadata.
- **Storage package:** private Backblaze B2 operations.
- **Queue package:** BullMQ producer/consumer helpers and job contracts.
- **Telegram bot:** a client of the Automation API, not an alternate implementation of automation.
- **MongoDB:** durable user/profile/task/checkpoint metadata.
- **Redis:** queue and short-lived coordination only; not source of truth.

## 4. Engine boundary
Suggested interface (refine with types during implementation):
```ts
interface FormAutomationEngine {
  start(input: AutomationInput): Promise<AutomationTask>;
  getStatus(taskId: string): Promise<AutomationTask>;
  pause(taskId: string): Promise<void>;
  resume(taskId: string): Promise<void>;
  cancel(taskId: string): Promise<void>;
}
```
Engine should depend on interfaces for repository, browser, AI, storage, and event publishing. API/Telegram call through an application service or API contract.

## 5. Task lifecycle
Suggested task states:
`QUEUED -> STARTING -> INSPECTING -> MAPPING -> FILLING -> VERIFYING -> READY_FOR_REVIEW`
Other states: `PAUSED_FOR_USER`, `RECOVERING`, `FAILED`, `CANCELLED`, `EXPIRED`, `SUBMITTING`, `VERIFYING_SUBMISSION`, `SUBMITTED`, `SUBMISSION_UNKNOWN`.

Transitions must be explicit and validated. `READY_FOR_REVIEW` is not equivalent to submitted.

## 6. Infrastructure
- Render: frontend and API.
- MongoDB Atlas: persistent application data.
- Upstash Redis: BullMQ.
- Backblaze B2: private resume and controlled screenshot/artifact storage.
- Oracle Ubuntu VM (1 GB): browser worker only initially.
- Gemini: initial AI provider behind an abstraction.

Do not host Redis, MongoDB, or the main API on the Oracle VM.

## 7. Browser modes
- Normal automation: headless Chromium to reduce overhead.
- Human intervention: launch Chromium in a visible Xvfb display and attach noVNC viewer through x11vnc + websockify.
- Do not launch a second browser for streaming. The viewer and Playwright must use the same browser/display.
- A headless browser cannot be assumed convertible into a visible session. Start the appropriate mode when intervention is known/required.
- Remote viewing is optional and must be benchmarked. Never expose raw VNC or DevTools ports.

## 8. Events
Publish task events such as `task.status_changed`, `step.detected`, `field.updated`, `task.needs_user_action`, `task.ready_for_review`, `task.submission_result`, and `task.failed`.
Events should contain identifiers and safe summaries, never raw profile values.
Use polling initially if it reduces operational complexity; add Socket.IO only when the UX requires it. Keep transport replaceable.
