# Deployment Guide (Oracle Cloud VM + DuckDNS + Vercel)

This guide deploys ApplyMate with **zero disruption to existing PM2 apps** (such as SecureBuddy) on a free **1 GB RAM Oracle Cloud VM**.

## Architecture

- **Frontend (`apps/web`) → Vercel (recommended)**
  - Zero RAM/CPU load on your 1 GB VM, global CDN, automatic HTTPS, and instant PR/production deploys.
  - `vercel.json` at the repo root proxies `/api/*`, `/health`, and `/ready` to your DuckDNS backend URL so the browser only talks to your Vercel origin. This keeps ApplyMate's `HttpOnly; SameSite=Lax` auth cookies **first-party and same-origin** (works reliably across Chrome, Safari, Firefox, and Brave without weakening cookies to `SameSite=None`).
- **Backend (`apps/api`, including embedded Telegram bot) → Oracle Cloud VM (1 PM2 process)**
  - Single Express server (`applymate-api`) serves both the API and the Telegram bot webhook at `/bot<TELEGRAM_BOT_TOKEN>` (matching SecureBuddy's pattern — no separate bot process or webhook secret env var needed).
  - In production (`NODE_ENV=production`), it automatically switches to **webhook mode** and registers `${API_BASE_URL}/bot<TELEGRAM_BOT_TOKEN>` with Telegram on startup. In development, it uses long polling automatically.
  - GitHub Actions builds TypeScript and installs **pure-JS production dependencies on the runner**, then uploads a slim tarball over SSH and unzips it directly into `~/applymate` (preserving `.env`). Your 1 GB VM **never runs `npm install` or `tsc`**.
- **Chrome Extension (`apps/extension`) → Built locally / distributed via GitHub Releases**
  - Uses stateless Bearer-token auth (`chrome-extension://` CORS), so it calls `https://<your-subdomain>.duckdns.org` directly.

---

## 1. One-time Oracle Cloud VM setup

SSH into your VM and verify Node.js **>= 20.19** and PM2:

```bash
node -v
pm2 -v
free -h
```

### Add swap (strongly recommended on 1 GB RAM)

Skip if `free -h` already shows swap >= 1 GB:

```bash
sudo fallocate -l 1G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### Create the deploy directory & `.env`

```bash
mkdir -p ~/applymate
nano ~/applymate/.env
chmod 600 ~/applymate/.env
```

Minimum production `.env` checklist (copy full list of keys from `.env.example`):

- `NODE_ENV=production`
- `PORT=3001` *(pick a port NOT used by SecureBuddy — check `pm2 list` / `ss -tulpn`)*
- `PUBLIC_APP_URL=https://<your-app>.vercel.app` *(exact Vercel URL, no trailing slash — required for CSRF origin checks)*
- `API_BASE_URL=https://<your-subdomain>.duckdns.org` *(used for CORS and automatic Telegram webhook registration)*
- `VITE_API_BASE_URL=` *(leave blank on VM; only needed when building the extension)*
- `MONGODB_URI=...`
- `JWT_ACCESS_SECRET=...` *(at least 32 random chars: `openssl rand -hex 32`)*
- `BCRYPT_COST=12`
- `GEMINI_API_KEY=...` (plus optional `TAVILY_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`)
- `B2_*` keys for resume storage (optional if resumes aren't enabled yet)
- `TELEGRAM_BOT_TOKEN=...` *(if set, Express embeds the bot automatically and registers `/bot<token>` in production — no `TELEGRAM_WEBHOOK_URL` or `TELEGRAM_WEBHOOK_SECRET` needed)*
- `TELEGRAM_MODE=` *(optional; defaults to `webhook` when `NODE_ENV=production` and `polling` in development)*

> **Never commit `.env`.** CI/CD replaces `apps/`, `packages/`, and `node_modules/` in `~/applymate` and never touches `.env`.

---

## 2. Map `applymate.duckdns.org` with Caddy (auto HTTPS)

1. In [DuckDNS](https://www.duckdns.org/), enter your Oracle Cloud VM's **public IP only** (no port — DNS never uses ports) in the `current ip` box for `applymate` and click **update ip**.
2. Verify ports **80** and **443** are open in Oracle Cloud Console → VCN → Security List → Ingress Rules (`TCP 80`, `TCP 443` from `0.0.0.0/0`). *(Already done if SecureBuddy works over HTTPS with Caddy.)*
3. Edit your existing Caddyfile (leave SecureBuddy's block untouched) and add ApplyMate at the bottom:

```bash
sudo nano /etc/caddy/Caddyfile
```

```caddyfile
applymate.duckdns.org {
    reverse_proxy 127.0.0.1:3001
}
```

*(Ensure `3001` matches `PORT` in `~/applymate/.env` and differs from SecureBuddy's port. Caddy automatically obtains and renews HTTPS certificates and forwards `X-Forwarded-For` / `X-Forwarded-Proto`.)*

4. Validate and reload Caddy (zero downtime for SecureBuddy):

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

*(Optional: if you enable Caddy `log` directives, add `@telegram_webhook path /bot*` and `log_skip @telegram_webhook` on Caddy v2.7+ so the bot token path isn't written to access logs.)*

---

## 3. Configure GitHub Actions CI/CD (`.github/workflows/deploy.yml`)

Add these **Repository Secrets** in GitHub → **Settings → Secrets and variables → Actions**:

| Secret | Value |
| --- | --- |
| `VM_IP` | VM public IP or DuckDNS domain |
| `VM_USER` | SSH username (e.g. `ubuntu`) |
| `SSH_PRIVATE_KEY` | Private SSH key authorized in `~/.ssh/authorized_keys` on the VM |

Every push to `prod` touching backend/shared paths runs one job that:
1. Checks formatting, lint, types, unit tests, and Node integration tests.
2. Builds `packages/*` and `apps/api` on the GitHub runner.
3. Packs compiled `dist/` + pure-JS prod `node_modules` into one `.tar.gz` archive.
4. Uploads it via `scp` to `~/applymate`, replaces code (leaving `.env` untouched), and restarts `applymate-api` via `npm run start:prod`.
5. Reads `PORT` from `~/applymate/.env` (default `3000`) and polls `http://127.0.0.1:<PORT>/health` for up to 30 seconds (fails the run loudly if unhealthy).

Memory limit configured in the `start:prod` script in `apps/api/package.json` (invoked by root `npm run start:prod`):
- `applymate-api`: `--max-old-space-size=256`, `--max-memory-restart 300M` (single process running both Express API and embedded Telegram bot webhook).

---

## 4. Deploy frontend (`apps/web`) to Vercel

1. [vercel.json](../vercel.json) at the repo root is already configured to proxy `/api/*`, `/health`, and `/ready` to `https://applymate.duckdns.org`.
2. Push to `prod` and import the repo in **Vercel**:
   - **Production Branch:** `prod`
   - **Framework Preset:** `Vite`
   - **Root Directory:** leave **empty / repo root** (so `npm run build:web` can build `packages/*` first)
   - **Install Command:** `npm ci`
   - **Build Command:** `npm run build:web`
   - **Output Directory:** `apps/web/dist`
   - **Environment Variables:** leave `VITE_API_BASE_URL` **unset/empty** so requests go through `vercel.json` same-origin rewrites.
3. Copy your deployed Vercel URL (e.g. `https://applymate.vercel.app`) into `PUBLIC_APP_URL` inside `~/applymate/.env` on the VM and reload PM2:

```bash
pm2 reload applymate-api --update-env
```

---

## 5. Build the Chrome Extension for production

In your local `.env`, temporarily set (or pass inline when building):

```powershell
$env:VITE_API_BASE_URL = "https://YOUR-SUBDOMAIN.duckdns.org"
npm.cmd run build --workspace=@applymate/extension
```

Zip `apps/extension/dist/` and upload it to a GitHub Release matching `VITE_EXTENSION_DOWNLOAD_URL` (default: `https://github.com/Ajit-91/ApplyMate/releases/latest`).

---

## 6. Operations & troubleshooting

```bash
pm2 status
pm2 logs applymate-api --lines 50
curl -i https://YOUR-SUBDOMAIN.duckdns.org/health
curl -i https://YOUR-SUBDOMAIN.duckdns.org/ready
```

If a bad deploy ships, revert the commit and push to `prod`, or inspect logs with `pm2 logs applymate-api --lines 100`.

> **Note on Telegram webhook:** In production (`NODE_ENV=production`), `applymate-api` automatically mounts `POST /bot<TELEGRAM_BOT_TOKEN>` inside Express and registers `${API_BASE_URL}/bot<TELEGRAM_BOT_TOKEN>` with Telegram on startup (`drop_pending_updates: false`). Restarting/reloading PM2 does **not** delete the webhook so updates aren't lost during deploys.
