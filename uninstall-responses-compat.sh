#!/usr/bin/env bash
set -euo pipefail

CONFIG_PATH="${HOME}/.openclaw/openclaw.json"
PLUGIN_DIR="${HOME}/.openclaw/extensions/responses-compat"

python3 - <<PY
import json
import pathlib
import shutil
import time

config_path = pathlib.Path(${CONFIG_PATH@Q})
plugin_dir = pathlib.Path(${PLUGIN_DIR@Q})
if not config_path.exists():
    raise SystemExit(f"missing config: {config_path}")

ts = time.strftime("%Y%m%d-%H%M%S")
backup = config_path.with_suffix(config_path.suffix + f".bak.before-uninstall.responses-compat.{ts}")
shutil.copy2(config_path, backup)

with config_path.open("r", encoding="utf-8") as f:
    cfg = json.load(f)

entries = cfg.setdefault("plugins", {}).setdefault("entries", {})
compat = entries.get("responses-compat") or {}
upstream = (
    compat.get("config", {}).get("upstreamBaseUrl")
    if isinstance(compat, dict)
    else None
)

if isinstance(upstream, str) and upstream.strip():
    providers = cfg.setdefault("models", {}).setdefault("providers", {})
    codex = providers.get("codex")
    if isinstance(codex, dict):
        codex["baseUrl"] = upstream.strip()

entries.pop("responses-compat", None)
cfg.setdefault("plugins", {}).setdefault("installs", {}).pop("responses-compat", None)

with config_path.open("w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, indent=2)
    f.write("\n")

if plugin_dir.exists():
    plugin_backup = plugin_dir.with_name(f"responses-compat.removed.{ts}")
    shutil.move(str(plugin_dir), str(plugin_backup))
    print("plugin moved to:", plugin_backup)

print("config backup:", backup)
print("done")
PY

echo "Now restart gateway: systemctl --user restart openclaw-gateway.service"
