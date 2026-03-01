#!/usr/bin/env bash
set -euo pipefail

SERVICE_NAME="openclaw-gateway.service"

if command -v systemctl >/dev/null 2>&1; then
  echo "[1/3] service status"
  systemctl --user --no-pager status "$SERVICE_NAME" | sed -n "1,25p"
else
  echo "systemctl not found, skip service status"
fi

echo

echo "[2/3] config key check (~/.openclaw/openclaw.json)"
python3 - <<PY
import json, pathlib
p = pathlib.Path.home() / ".openclaw" / "openclaw.json"
if not p.exists():
    raise SystemExit(f"missing config: {p}")
with p.open("r", encoding="utf-8") as f:
    cfg = json.load(f)
base = cfg.get("models", {}).get("providers", {}).get("codex", {}).get("baseUrl")
entry = cfg.get("plugins", {}).get("entries", {}).get("responses-compat", {})
print("codex.baseUrl:", base)
print("responses-compat enabled:", entry.get("enabled"))
print("responses-compat config:", entry.get("config"))
PY

echo

echo "[3/3] recent logs"
if command -v journalctl >/dev/null 2>&1; then
  journalctl --user -u "$SERVICE_NAME" -n 120 --no-pager | rg "responses-compat|listening on http://127.0.0.1:18796|Config invalid|plugin not found" || true
else
  echo "journalctl not found, skip log check"
fi
