# Deployment Guide (Target Architecture)

This is a deployment direction, not a claim that the infrastructure has already been provisioned.

## Services
| Service | Host |
|---|---|
| React frontend | Render |
| Express API | Render |
| MongoDB | MongoDB Atlas |
| Queue | Upstash Redis |
| Resume storage | Backblaze B2 |
| Browser worker | Oracle Cloud Ubuntu VM, 1 GB |
| AI | Gemini API |
| Telegram bot | Render or another small Node host, later phase |

## Environment configuration
Use validated environment variables. Maintain `.env.example` with placeholders only.

Likely variables:
- `NODE_ENV`, `PORT`, `PUBLIC_APP_URL`, `API_BASE_URL`
- `MONGODB_URI`
- `REDIS_URL`
- `JWT_*` or session secrets (depending on approved auth design)
- No Google OAuth credentials are required.
- `GEMINI_API_KEY`, `GEMINI_MODEL`
- `B2_ENDPOINT`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APPLICATION_KEY`
- worker service credentials / signing keys
- remote-view gateway configuration, only if enabled

Never commit real values.

## Oracle browser worker
- Ubuntu minimal installation.
- Dedicated non-root worker account.
- Install supported Node.js LTS; use the npm version bundled with Node.js.
- Install Playwright Chromium dependencies and browser.
- Configure systemd or another process supervisor.
- Configure firewall to allow only required outbound and authenticated inbound traffic.
- Do not expose VNC or DevTools ports.
- Enforce one active browser session initially.
- Monitor memory, CPU, disk, and OOM events.
- Add swap only as an emergency buffer; it is not a substitute for RAM.

## Remote viewer prototype
Only enable after headless automation is stable:
- Xvfb
- x11vnc bound to localhost/private interface
- noVNC + websockify
- authenticated HTTPS/WSS gateway
- short-lived per-task token and ownership validation
- cleanup on timeout/cancel
Benchmark memory before production use. If resource consumption is too high, disable remote streaming and use a different human-intervention design.

## Render
- Deploy API and frontend separately or as a deliberate combined service.
- Configure health/readiness endpoints.
- Keep worker credentials separate.
- Configure CORS narrowly.
- Use HTTPS.
- Do not run long browser jobs inside the web/API process.

## MongoDB and Redis
- Network/access restrictions and least-privilege credentials.
- Redis is queue/coordination, not durable task truth.
- Persist task state/checkpoints in MongoDB.
- Use queue retry settings carefully; task-level state machine is authoritative.

## CI/CD
- GitHub Actions: install, lint, typecheck, unit tests, integration tests, build.
- Deploy only after required checks.
- Keep production secrets in host secret management.
- Use separate development/staging/production resources where feasible.
