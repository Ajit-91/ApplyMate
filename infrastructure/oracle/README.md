# Oracle Cloud Ubuntu VM — Browser Worker Guide

Target environment: Oracle Cloud Always Free Ubuntu VM (**1 GB RAM**), **PM2** process supervisor, **no Docker**.

Do **not** run MongoDB, Redis, or the Express API on this VM.

## 1. Prerequisites
- Dedicated non-root OS user (e.g., `applymate`).
- Node.js `>=22.12.0` and npm.
- PM2 already installed globally.
- Restrictive firewall rules: **never** expose VNC (`5999`), websockify (`6099`), or Chromium DevTools ports publicly. Allow only SSH and required outbound HTTPS traffic.

## 2. Bootstrap
From the repository root on the VM:
```bash
chmod +x infrastructure/oracle/bootstrap.sh infrastructure/oracle/remote-view.sh
./infrastructure/oracle/bootstrap.sh
```
The bootstrap script checks `Xvfb`, `x11vnc`, `websockify`, and `/usr/share/novnc` and skips installing them if they are already present (preventing conflicts with other apps on the VM). Pass `INSTALL_REMOTE_VIEW=true` only if any of those packages are missing and you want them installed.

## 3. Benchmark Headless Chromium
```bash
npm run benchmark --workspace=@applymate/browser-worker
```
Monitor total memory (including Chromium child processes) during benchmarking:
```bash
free -m
ps -eo pid,ppid,rss,comm --sort=-rss | head -n 15
```
If the 1 GB VM hits memory pressure, configure a small swapfile (e.g. 1–2 GB) as an emergency OOM buffer — not as a substitute for concurrency. Keep `MAX_CONCURRENT_SESSIONS=1`.

## 4. Run with PM2
```bash
pm2 start infrastructure/oracle/ecosystem.config.cjs
pm2 logs applymate-browser-worker
pm2 save
```
Check status/memory:
```bash
pm2 status
pm2 monit
```

## 5. Optional Remote-View Prototype (Disabled by Default)
Only use for temporary human intervention behind an authenticated HTTPS/WSS reverse proxy or SSH tunnel:
- Uses dedicated display `:99`, VNC port `5999`, and websockify port `6099` (configurable via `REMOTE_VIEW_DISPLAY`, `REMOTE_VIEW_VNC_PORT`, `REMOTE_VIEW_WEBSOCKIFY_PORT`) so it does not collide with existing VNC/noVNC apps on `:0`/`:1`/`5900`/`6080`.
- Binds strictly to `127.0.0.1`.
- Requires `REMOTE_VIEW_ENABLED=true` and `VNC_PASSWORD` in the environment.
