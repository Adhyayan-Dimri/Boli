#!/usr/bin/env bash
set -euo pipefail

# Always run from the project root regardless of where start.sh is invoked from
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

PUBLIC_TUNNEL="${PUBLIC_TUNNEL:-false}"
for arg in "$@"; do
  case "$arg" in
    --public|--tunnel)
      PUBLIC_TUNNEL="true"
      ;;
  esac
done

OPENER_PID=""
SERVER_PID=""
TUNNEL_PID=""

cleanup() {
  if [ -n "$TUNNEL_PID" ]; then
    kill "$TUNNEL_PID" >/dev/null 2>&1 || true
  fi
  if [ -n "$OPENER_PID" ]; then
    kill "$OPENER_PID" >/dev/null 2>&1 || true
  fi
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT INT TERM

echo "============================================================"
echo "  BOLI (बोली) - Uttarakhand AI Voice Assistant Launcher"
echo "============================================================"
echo

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  echo "[INFO] Creating .env from .env.example..."
  cp .env.example .env
fi

mkdir -p data

find_free_port() {
  local start_port="${1:-8000}"
  python3 - "$start_port" <<'PY'
import socket, sys
base = int(sys.argv[1])
for p in range(base, base + 25):
    ok = True
    for host in ("127.0.0.1", "0.0.0.0"):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((host, p))
            except OSError:
                ok = False
                break
    if ok:
        print(p)
        sys.exit(0)
print(base)
PY
}

open_browser_when_ready() {
  local url="$1"
  local py_bin="${2:-python3}"
  if ! command -v "$py_bin" >/dev/null 2>&1; then
    return 0
  fi

  local ready=0
  for _ in $(seq 1 120); do
    if "$py_bin" -c "import urllib.request; urllib.request.urlopen('${url}/health', timeout=1)" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 0.5
  done

  if [ "$ready" -eq 1 ]; then
    echo "[INFO] Opening browser at $url ..."
    case "$(uname -s)" in
      Darwin)
        open "$url" >/dev/null 2>&1 || true
        ;;
      Linux)
        if command -v xdg-open >/dev/null 2>&1; then
          xdg-open "$url" >/dev/null 2>&1 || true
        fi
        ;;
      MINGW*|MSYS*|CYGWIN*)
        cmd.exe /c start "" "$url" >/dev/null 2>&1 || true
        ;;
    esac
  fi
}

REQUESTED_PORT="${PORT:-8000}"
if command -v python3 >/dev/null 2>&1; then
  FREE_PORT="$(find_free_port "$REQUESTED_PORT")"
  if [ "$FREE_PORT" != "$REQUESTED_PORT" ]; then
    echo "[WARN] Port $REQUESTED_PORT is already in use; switching to port $FREE_PORT."
  fi
  export PORT="$FREE_PORT"
else
  export PORT="$REQUESTED_PORT"
fi

APP_URL="http://127.0.0.1:${PORT}"

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "[INFO] Docker is running. Starting BOLI via Docker Compose..."
  echo "[INFO] Local URL: $APP_URL (browser will open automatically once ready)"
  open_browser_when_ready "$APP_URL" "python3" &
  OPENER_PID=$!

  if [ "$PUBLIC_TUNNEL" = "true" ]; then
    echo "[INFO] Public Cloudflare Tunnel enabled (*.trycloudflare.com URL will print below)."
    echo "[INFO] Press Ctrl+C to stop."
    echo
    docker compose --profile tunnel up --build &
  else
    echo "[INFO] Tip: run './start.sh --public' to expose a free Cloudflare Tunnel URL."
    echo "[INFO] Press Ctrl+C to stop."
    echo
    docker compose up --build &
  fi
  SERVER_PID=$!
  wait "$SERVER_PID"
  exit 0
fi

echo "[WARN] Docker is not running or not installed. Using local Python environment..."

if [ ! -x ".venv/bin/python" ]; then
  if command -v uv >/dev/null 2>&1; then
    echo "[INFO] Creating .venv with uv..."
    uv venv --python 3.11
    uv pip install -e ".[dev]"
  elif command -v python3 >/dev/null 2>&1; then
    echo "[INFO] Creating .venv with python3..."
    python3 -m venv .venv
    .venv/bin/pip install --upgrade pip
    .venv/bin/pip install -r requirements.txt
  else
    echo "[ERROR] Neither Docker, uv, nor python3 was found on PATH."
    exit 1
  fi
fi

if ! .venv/bin/python -c "import uvicorn" >/dev/null 2>&1; then
  echo "[INFO] Installing missing dependencies into .venv..."
  if command -v uv >/dev/null 2>&1; then
    uv pip install -e ".[dev]"
  else
    .venv/bin/pip install -r requirements.txt
  fi
fi

echo "[INFO] Starting BOLI server at $APP_URL (browser will open automatically once ready)"
if [ "$PUBLIC_TUNNEL" = "true" ]; then
  if command -v cloudflared >/dev/null 2>&1; then
    echo "[INFO] Starting free Cloudflare Quick Tunnel..."
    cloudflared tunnel --no-autoupdate --url "$APP_URL" &
    TUNNEL_PID=$!
  else
    echo "[WARN] 'cloudflared' CLI not found. Install it free with: brew install cloudflared"
    echo "[WARN] Continuing locally without public tunnel..."
  fi
fi
echo "[INFO] Press Ctrl+C to stop."
echo

open_browser_when_ready "$APP_URL" ".venv/bin/python" &
OPENER_PID=$!
.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --proxy-headers --forwarded-allow-ips="*" &
SERVER_PID=$!
wait "$SERVER_PID"
