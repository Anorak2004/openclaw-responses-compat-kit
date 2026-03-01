#!/usr/bin/env bash
set -euo pipefail

PLUGIN_SRC_DIR="$(cd "$(dirname "$0")" && pwd)/responses-compat-plugin"
PLUGIN_DST_DIR="${HOME}/.openclaw/extensions/responses-compat"
CONFIG_PATH="${HOME}/.openclaw/openclaw.json"

python3 - <<PY
import json
import pathlib
import shutil
import time
from urllib.parse import urlparse

plugin_src = pathlib.Path(${PLUGIN_SRC_DIR@Q})
plugin_dst = pathlib.Path(${PLUGIN_DST_DIR@Q})
config_path = pathlib.Path(${CONFIG_PATH@Q})

if not plugin_src.exists():
    raise SystemExit(f"missing plugin source: {plugin_src}")
if not config_path.exists():
    raise SystemExit(f"missing config: {config_path}")

ts = time.strftime("%Y%m%d-%H%M%S")

if plugin_dst.exists():
    backup = plugin_dst.with_name(f"responses-compat.backup.{ts}")
    shutil.copytree(plugin_dst, backup)
    shutil.rmtree(plugin_dst)

shutil.copytree(plugin_src, plugin_dst)

cfg_backup = config_path.with_suffix(config_path.suffix + f".bak.auto.responses-compat.{ts}")
shutil.copy2(config_path, cfg_backup)

with config_path.open("r", encoding="utf-8") as f:
    cfg = json.load(f)

providers = cfg.setdefault("models", {}).setdefault("providers", {})
if "codex" not in providers:
    raise SystemExit("models.providers.codex not found")

codex = providers["codex"]
old_base = str(codex.get("baseUrl", "")).strip()
if not old_base:
    raise SystemExit("models.providers.codex.baseUrl is empty")

if old_base.startswith("http://127.0.0.1:18796"):
    upstream = cfg.get("plugins", {}).get("entries", {}).get("responses-compat", {}).get("config", {}).get("upstreamBaseUrl", "").strip()
    if upstream:
        old_base = upstream

path_part = urlparse(old_base).path or "/v1"
codex["baseUrl"] = f"http://127.0.0.1:18796{path_part}"

plugins = cfg.setdefault("plugins", {})
entries = plugins.setdefault("entries", {})
entries["responses-compat"] = {
    "enabled": True,
    "config": {
        "listenHost": "127.0.0.1",
        "listenPort": 18796,
        "upstreamBaseUrl": old_base,
        "forceStore": True,
        "stripIds": True,
        "dropItemReferences": False,
        "debugLog": False,
    },
}

installs = plugins.setdefault("installs", {})
installs["responses-compat"] = {
    "source": "path",
    "sourcePath": str(plugin_dst),
    "installPath": str(plugin_dst),
    "installedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
}

with config_path.open("w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, indent=2)
    f.write("\n")

print("installed plugin:", plugin_dst)
print("updated config:", config_path)
print("config backup:", cfg_backup)
PY

echo "Done. Restart gateway: systemctl --user restart openclaw-gateway.service"
