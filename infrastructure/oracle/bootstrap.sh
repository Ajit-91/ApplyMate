#!/usr/bin/env bash
set -euo pipefail

# ApplyMate browser-worker bootstrap script for Oracle Cloud Ubuntu VM (1 GB RAM).
# Does NOT require Docker and does NOT run MongoDB, Redis, or the Express API.
# Conditionally installs Xvfb/x11vnc/noVNC/websockify ONLY if missing so existing
# apps sharing the VM are left undisturbed.

INSTALL_REMOTE_VIEW="${INSTALL_REMOTE_VIEW:-false}"

if [[ "${EUID}" -eq 0 ]]; then
  echo "Run this script as a non-root user (it uses sudo only when installing missing OS packages)." >&2
  exit 1
fi

echo "[1/5] Checking Node.js and npm..."
node -v
npm -v

echo "[2/5] Checking PM2..."
if command -v pm2 >/dev/null 2>&1; then
  echo "PM2 already installed: $(pm2 -v)"
else
  echo "PM2 not found. Install globally with: npm install -g pm2" >&2
  exit 1
fi

echo "[3/5] Installing workspace dependencies and building browser worker..."
npm ci
npm run build:packages
npm run build --workspace=@applymate/browser-worker

echo "[4/5] Installing Playwright Chromium browser..."
npx --workspace=@applymate/browser-worker playwright install chromium
echo "If Chromium system shared libraries are missing, run:"
echo "  sudo npx --workspace=@applymate/browser-worker playwright install-deps chromium"

echo "[5/5] Checking optional remote-view packages..."
MISSING_PKGS=()
command -v Xvfb >/dev/null 2>&1 || MISSING_PKGS+=("xvfb")
command -v x11vnc >/dev/null 2>&1 || MISSING_PKGS+=("x11vnc")
command -v websockify >/dev/null 2>&1 || MISSING_PKGS+=("websockify")
[[ -d /usr/share/novnc ]] || MISSING_PKGS+=("novnc")

if [[ "${#MISSING_PKGS[@]}" -eq 0 ]]; then
  echo "Xvfb, x11vnc, websockify, and noVNC are already available. Skipping apt install."
elif [[ "${INSTALL_REMOTE_VIEW}" == "true" ]]; then
  echo "Installing missing remote-view packages: ${MISSING_PKGS[*]}"
  sudo apt-get update
  sudo apt-get install -y --no-install-recommends "${MISSING_PKGS[@]}"
else
  echo "Missing optional remote-view packages (${MISSING_PKGS[*]}). Skipping (set INSTALL_REMOTE_VIEW=true to install)."
fi

echo "Bootstrap complete."
echo "Next steps:"
echo "  1. Configure .env with worker settings (never commit .env)."
echo "  2. Run benchmark: npm run benchmark --workspace=@applymate/browser-worker"
echo "  3. Start with PM2: pm2 start infrastructure/oracle/ecosystem.config.cjs"
