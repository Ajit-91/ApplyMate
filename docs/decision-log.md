# Decision Log

| Decision | Current choice | Notes |
|---|---|---|
| Product priority | Direct URL form automation | Job discovery deferred |
| Package manager | npm workspaces | Use npm consistently; no pnpm/Yarn lockfiles |
| Auth | Email/password only | Short-lived HS256 JWT + rotating SHA-256-hashed refresh token in MongoDB |
| Password hashing | bcrypt (`bcryptjs`) | Standard `$2b$` hashes, configurable cost (default 12), no native addon required |
| MongoDB client | Mongoose ODM (`^9.13.6`) | Wrapped behind repository interfaces in `@applymate/database` |
| API versioning | `/api/v1/*` | Auth and profile endpoints versioned under `/api/v1` |
| AI | Gemini first, provider abstraction | Free quotas may change |
| Resume | No parsing; PDF only (max 5 MB) | Direct presigned upload/download to private Backblaze B2 via S3 SDK (`@aws-sdk/client-s3`) |
| Browser | Playwright + Chromium | One active session initially |
| Browser worker supervisor | PM2 (`instances: 1`) | No Docker; conditional remote-view package check in `bootstrap.sh`, dedicated display `:99` / ports `5999`/`6099` |
| Remote view | Xvfb + x11vnc + noVNC + websockify prototype | Optional, not guaranteed to fit |
| Queue | BullMQ + Upstash Redis | MongoDB remains source of truth |
| Hosting | Render API/web | Worker separate |
| Bot | grammY | API client only |
| User submission | Explicit approval required | Never auto-submit |
| Recovery | Durable checkpoint + reinspection | Browser DOM state is not checkpointed by storageState |
| Docker | Not required initially | Can reconsider only with approval |
