# Technical Decisions

These are the current approved direction. Do not silently replace them.

| Area | Decision |
|---|---|
| Monorepo | npm workspaces |
| Language | TypeScript, strict mode |
| Frontend | React + TypeScript |
| Styling | Tailwind CSS |
| Backend | Node.js + Express + TypeScript |
| Database | MongoDB Atlas |
| Authentication | Email/password only |
| Password hashing | bcrypt (review parameters and current guidance) |
| File storage | Backblaze B2, private buckets/objects |
| AI | Gemini initially, provider abstraction |
| Browser automation | Playwright |
| Browser | Chromium |
| Queue | BullMQ |
| Redis | Upstash Redis |
| Main hosting | Render |
| Browser worker | Oracle Cloud Ubuntu VM, 1 GB RAM |
| Telegram | grammY |
| Validation | Zod |
| Logging | Pino |
| Testing | Vitest + Playwright Test |
| CI/CD | GitHub Actions |
| Remote display prototype | Xvfb + x11vnc + noVNC + websockify |
| Containers | Not required for initial deployment |

## Constraints and caveats
- The 1 GB VM is a hard constraint. Initially allow one active browser session. Benchmark actual target pages, memory, CPU, and crash behavior before claiming capacity.
- noVNC stack is a prototype and may still be too heavy. Keep it optional and disabled in normal operation.
- KasmVNC was considered and rejected for this VM because its resource expectations are unsuitable for the available memory.
- Do not run MongoDB, Redis, or the primary API on the Oracle VM.
- Gemini free-tier availability and quotas can change. Make provider/model configurable, handle rate limits, and never assume unlimited free usage.
- Backblaze B2 was selected by the user. Verify current pricing, free allowances, egress, and API terms before production cost claims.
- Job discovery is deferred to Phase 10.
- Resume parsing is not required.
- Do not introduce Docker as a deployment prerequisite for the initial browser worker.

## Resolved decisions (updated during implementation)
- **Authentication strategy (Phase 1):** Short-lived HS256 JWT access tokens (`jose`) delivered via `HttpOnly; SameSite=Lax` cookie (`am_access`, `Secure` in production; `Authorization: Bearer` also supported for non-cookie API clients) + opaque random 256-bit refresh tokens stored as SHA-256 hashes in MongoDB (`refresh_tokens` collection with TTL expiry, atomic rotation, and full token-family revocation on replay). Origin/Referer CSRF check protects cookie-authenticated state-changing requests.
- **Password hashing (Phase 1):** `bcryptjs` (pure JS `$2b$` bcrypt, configurable `BCRYPT_COST`, default `12`, min `10` enforced in production; avoids native addon WDAC issues on Windows while producing standard bcrypt hashes).
- **MongoDB client (Phase 1):** Mongoose ODM (`mongoose@^9.13.6`) in `@applymate/database`, decoupled behind repository interfaces.
- **API versioning (Phase 1):** `/api/v1/auth/*` and `/api/v1/profile/*`.
- **Backblaze B2 upload strategy (Phase 2):** Direct presigned upload/download to private B2 via S3-compatible SDK (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`) in `@applymate/storage` with `requestChecksumCalculation`/`responseChecksumValidation: 'WHEN_REQUIRED'`. Deletes enumerate and remove exact-key versions and delete markers via `ListObjectVersionsCommand` + `VersionId` for permanent deletion. PDF only, max 5 MB, validated by extension, MIME, B2 `HeadObject` metadata consistency, and server-side `%PDF-` magic-byte range read.
- **Browser worker supervisor & remote view (Phase 3):** PM2 (`infrastructure/oracle/ecosystem.config.cjs`, `instances: 1`, `max_memory_restart: '550M'`), no Docker. Conditional install of `Xvfb`/`x11vnc`/`noVNC`/`websockify` only when missing; isolated disabled-by-default defaults (`:99`, `127.0.0.1:5999`/`6099`).

## Open decisions to resolve in the relevant phase
- Polling vs Socket.IO for progress.
- Worker-to-API authentication and job claim protocol.
- Exact checkpoint retention and browser idle timeouts.
- Browser worker OS hardening and process supervisor.
- Per-site support policy and URL allow/deny configuration.

Resolve each with a documented rationale and tests. Ask the user when the choice changes cost, security, product behavior, or an approved technology.
