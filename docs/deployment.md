# Deployment Guide (Oracle Cloud VM + DuckDNS + Vercel)

This guide deploys ApplyMate with **zero disruption to existing PM2 apps** (such as SecureBuddy) on a free **1 GB RAM Oracle Cloud VM**.

## Architecture

- **Frontend (`apps/web`) → Vercel (recommended)**
  - Zero RAM/CPU load on your 1 GB VM, global CDN, automatic HTTPS, and instant PR/production deploys.
  - `apps/web/vercel.json` proxies `/api/*`, `/health`, and `/ready` to your DuckDNS backend URL so the browser only talks to your Vercel origin. This keeps ApplyMate's `HttpOnly; SameSite=Lax` auth cookies **first-party and same-origin** (works reliably across Chrome, Safari, Firefox, and Brave without weakening cookies to `SameSite=None`).
- **Backend (`apps/api`, including embedded Telegram bot) → Oracle Cloud VM (1 PM2 process)**
  - Single Express server (`applymate-api`) serves both the API and the Telegram bot webhook at `/bot<TELEGRAM_BOT_TOKEN>` (matching SecureBuddy's pattern — no separate bot process or webhook secret env var needed).
  - In production (`NODE_ENV=production`), it automatically switches to **webhook mode** and registers `${API_BASE_URL}/bot<TELEGRAM_BOT_TOKEN>` with Telegram on startup. In development, it uses long polling automatically.
  - GitHub Actions builds TypeScript and installs **pure-JS production dependencies on the runner**, then uploads a slim tarball over SSH. Your 1 GB VM **never runs `npm install` or `tsc`**.
  - Releases are deployed atomically via `releases/<sha>` → `current` symlink with automatic rollback if `/health` fails.
- **Chrome Extension (`apps/extension`) → Built locally / distributed via GitHub Releases**
  - Uses stateless Bearer-token auth (`chrome-extension://` CORS), so it calls `https://<your-subdomain>.duckdns.org` directly.

---

## 1. One-time Oracle Cloud VM setup

SSH into your VM and verify Node.js **>= 22.12** and PM2:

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
mkdir -p ~/applymate/releases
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

> **Never commit `.env`.** CI/CD symlinks `~/applymate/.env` into each new release and never overwrites it.

---

## 2. Map your DuckDNS domain to the ApplyMate backend

1. In [DuckDNS](https://www.duckdns.org/), point `<your-subdomain>.duckdns.org` to your Oracle Cloud VM's **public IP**.
   *(Oracle public IPs are static by default when reserved; if dynamic, run a cron job on the VM calling DuckDNS's update URL every 5 minutes using your DuckDNS token stored only on the VM.)*
2. Verify ports **80** and **443** are open in:
   - **Oracle Cloud Console** → VCN → Security List → Ingress Rules (`TCP 80`, `TCP 443` from `0.0.0.0/0`).
   - **VM firewall** (if using `ufw`): `sudo ufw allow 'Nginx Full'` (or `iptables` if using default Oracle Ubuntu rules).
3. Install Nginx + Certbot (skip if already installed for SecureBuddy):

```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx
```

4. Create a **separate** Nginx server block for ApplyMate so SecureBuddy's config is untouched:

```bash
sudo nano /etc/nginx/sites-available/applymate
```

```nginx
server {
    listen 80;
    server_name YOUR-SUBDOMAIN.duckdns.org;

    client_max_body_size 2m;

    # Disable access logs on Telegram webhook route so the bot token path is not logged
    location ~ ^/bot {
        access_log off;
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        # AI job analysis / prep calls can take 20-60s
        proxy_read_timeout 90s;
        proxy_send_timeout 90s;
    }
}
```

Enable it, validate, reload, and issue a free HTTPS certificate:

```bash
sudo ln -s /etc/nginx/sites-available/applymate /etc/nginx/sites-enabled/applymate
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d YOUR-SUBDOMAIN.duckdns.org
```

*(Ensure `PORT` in `~/applymate/.env` matches the port in `proxy_pass` above.)*

---

## 3. Configure GitHub Actions CI/CD (`.github/workflows/deploy.yml`)

Add these **Repository Secrets** in GitHub → **Settings → Secrets and variables → Actions**:

| Secret | Value |
| --- | --- |
| `ORACLE_HOST` | VM public IP or DuckDNS domain |
| `ORACLE_USER` | SSH username (e.g. `ubuntu`) |
| `ORACLE_SSH_KEY` | Private SSH key authorized in `~/.ssh/authorized_keys` on the VM |
| `ORACLE_SSH_PORT` | Optional (defaults to `22`) |
| `ORACLE_DEPLOY_PATH` | Optional (defaults to `/home/<ORACLE_USER>/applymate`) |
| `API_PORT` | Optional (defaults to `3001`; must match `PORT` in VM `.env`) |
| `ORACLE_KNOWN_HOSTS` | Optional pinned output of `ssh-keyscan -H <ORACLE_HOST>` |

Every push to `main` touching backend/shared paths (or a manual `workflow_dispatch`) will:
1. Run format, lint, typecheck, unit tests, and Node integration tests.
2. Build `packages/*` and `apps/api` on the GitHub runner.
3. Package compiled `dist/` + pure-JS prod `node_modules` into a slim tarball.
4. Upload to `~/applymate/releases/<sha>`, symlink `.env`, switch `current`, and start `applymate-api` via `npm run start:prod`.
5. Poll `http://127.0.0.1:<API_PORT>/health` and **automatically roll back** to the previous release if it fails.
6. Prune old releases (keeps the latest 3).

Memory limit configured in the `start:prod` script in `apps/api/package.json` (invoked by root `npm run start:prod`):
- `applymate-api`: `--max-old-space-size=256`, `--max-memory-restart 300M` (single process running both Express API and embedded Telegram bot webhook).

---

## 4. Deploy frontend (`apps/web`) to Vercel

1. Edit [apps/web/vercel.json](../apps/web/vercel.json) and replace `YOUR-APPLYMATE-SUBDOMAIN.duckdns.org` with your real DuckDNS domain.
2. Push to GitHub and import the repo in **Vercel**:
   - **Framework Preset:** Vite
   - **Root Directory:** `apps/web`
   - **Install Command:** `npm ci` (run from repo root — or leave default if Vercel auto-detects npm workspaces)
   - **Build Command:** `npm run build:packages && npm run build --workspace=@applymate/web`
   - **Output Directory:** `dist`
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

Manual rollback (re-point `current` to a previous release in `~/applymate/releases/`):

```bash
ls -lt ~/applymate/releases
ln -sfn ~/applymate/releases/<previous-sha> ~/applymate/current
cd ~/applymate/current
pm2 delete applymate-api || true
npm run start:prod
pm2 save
```

> **Note on Telegram webhook:** In production (`NODE_ENV=production`), `applymate-api` automatically mounts `POST /bot<TELEGRAM_BOT_TOKEN>` inside Express and registers `${API_BASE_URL}/bot<TELEGRAM_BOT_TOKEN>` with Telegram on startup (`drop_pending_updates: false`). Restarting/reloading PM2 does **not** delete the webhook so updates aren't lost during deploys.
