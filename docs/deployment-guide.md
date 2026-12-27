# Deployment Guide

## Services
| Service | Recommended Host |
|---|---|
| React frontend (`apps/web`) | Render (Static Site) |
| Express API (`apps/api`) | Render (Web Service) |
| Telegram bot (`apps/telegram-bot`) | Render (Background Worker) or small Node host (optional) |
| MongoDB | MongoDB Atlas |
| Resume storage | Backblaze B2 (private bucket) |
| AI & search | Gemini API, Groq API, Tavily Search API (optional OpenRouter) |
| Chrome Extension (`apps/extension`) | Built locally (`apps/extension/dist`) and loaded in Chrome |

No Redis, Upstash, separate browser worker host, or Docker containers are required.

## Environment configuration
Copy `.env.example` to `.env` locally (never commit `.env`), or configure equivalent variables in Render:

- **Core:** `NODE_ENV`, `LOG_LEVEL`, `PORT`, `PUBLIC_APP_URL`, `API_BASE_URL`, `VITE_API_BASE_URL`
- **Database:** `MONGODB_URI`
- **Auth:** `JWT_ACCESS_SECRET` (min 32 chars in production), `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_SECONDS`, `BCRYPT_COST` (min 10 in production), `AUTH_RATE_LIMIT_WINDOW_MS`, `AUTH_RATE_LIMIT_MAX`
- **AI & Search:** `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, `GEMINI_TIMEOUT_MS`, `GEMINI_MAX_RETRIES`, `AI_MAPPING_CONFIDENCE_THRESHOLD`, `TAVILY_API_KEY`, `GROQ_API_KEY`, `GROQ_MODEL`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`
- **Storage (Backblaze B2):** `B2_ENDPOINT`, `B2_REGION`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APPLICATION_KEY`, `RESUME_UPLOAD_URL_TTL_SECONDS`, `RESUME_DOWNLOAD_URL_TTL_SECONDS`
- **Telegram (optional):** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_SERVICE_TOKEN`, `TELEGRAM_LINK_TTL_SECONDS`

No Google OAuth credentials are used or supported.

## Render
- Configure `/health` and `/ready` health checks on the API service.
- Set `PUBLIC_APP_URL` and `API_BASE_URL` accurately for CSRF/CORS checks.
- Enable HTTPS and keep `NODE_ENV=production` so secure cookies and strict env checks are enforced.
- Build command: `npm ci && npm run build`.
- Start API: `npm run start:api`.
- Configure Backblaze B2 Native CORS rules to allow `PUT` uploads from `PUBLIC_APP_URL`.

## Chrome Extension
- Build with `npm run build --workspace=@applymate/extension`.
- Load `apps/extension/dist` unpacked at `chrome://extensions`.
- Set the API base URL in the extension sign-in screen to your local or deployed API URL.

## CI/CD
GitHub Actions (`.github/workflows/ci.yml`) runs on push/PR to `main`:
1. `npm ci`
2. `npm run format:check`
3. `npm run lint`
4. `npm run typecheck`
5. `npm run test`
6. `npm run build`
