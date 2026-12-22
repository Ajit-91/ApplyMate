#!/usr/bin/env bash
set -euo pipefail

# Optional, disabled-by-default remote-view prototype for ApplyMate browser worker.
# Uses a dedicated display (:99) and localhost-only ports (5999/6099) so it does not
# conflict with existing Xvfb/x11vnc/noVNC processes on the VM.
# NEVER expose VNC or websockify ports directly to the public internet.

if [[ "${REMOTE_VIEW_ENABLED:-false}" != "true" ]]; then
  echo "Remote viewing is disabled (REMOTE_VIEW_ENABLED != true). Exiting."
  exit 0
fi

DISPLAY_NUM="${REMOTE_VIEW_DISPLAY:-:99}"
VNC_PORT="${REMOTE_VIEW_VNC_PORT:-5999}"
WS_PORT="${REMOTE_VIEW_WEBSOCKIFY_PORT:-6099}"
SCREEN_GEOMETRY="${REMOTE_VIEW_GEOMETRY:-1280x800x16}"
NOVNC_DIR="/usr/share/novnc"

for cmd in Xvfb x11vnc websockify; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    echo "Missing required command: ${cmd}. Run bootstrap.sh with INSTALL_REMOTE_VIEW=true." >&2
    exit 1
  fi
done

if [[ ! -d "${NOVNC_DIR}" ]]; then
  echo "Missing noVNC web assets at ${NOVNC_DIR}." >&2
  exit 1
fi

if [[ -z "${VNC_PASSWORD:-}" ]]; then
  echo "VNC_PASSWORD must be set in environment for x11vnc." >&2
  exit 1
fi

PIDS=()
cleanup() {
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "${pid}" >/dev/null 2>&1; then
      kill "${pid}" >/dev/null 2>&1 || true
    fi
  done
}
trap cleanup EXIT INT TERM

echo "Starting isolated Xvfb on ${DISPLAY_NUM} (${SCREEN_GEOMETRY})..."
Xvfb "${DISPLAY_NUM}" -screen 0 "${SCREEN_GEOMETRY}" -nolisten tcp &
PIDS+=("$!")
sleep 1

echo "Starting x11vnc bound to 127.0.0.1:${VNC_PORT}..."
x11vnc -display "${DISPLAY_NUM}" -localhost -rfbport "${VNC_PORT}" -passwd "${VNC_PASSWORD}" -shared -forever -quiet &
PIDS+=("$!")
sleep 1

echo "Starting websockify + noVNC bound to 127.0.0.1:${WS_PORT}..."
websockify --web="${NOVNC_DIR}" "127.0.0.1:${WS_PORT}" "127.0.0.1:${VNC_PORT}" &
PIDS+=("$!")

echo "Remote-view prototype active on localhost only (127.0.0.1:${WS_PORT}). Press Ctrl+C to stop."
wait -n "${PIDS[@]}"
