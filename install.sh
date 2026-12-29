#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
TARGET="${1:-$HOME/.agents/skills}"
mkdir -p "$TARGET"
for name in shared vevor-ads vevor-marketing-image vevor-obs vevor-sem vevor-product-scraper vevor-product-images; do
  rm -rf "${TARGET:?}/$name"
  cp -R "$ROOT/$name" "$TARGET/$name"
done
cp "$ROOT/version.json" "$TARGET/version.json" 2>/dev/null || true
printf 'Installed VEVOR skills to %s\n' "$TARGET"
CONFIG_FILE="${VEVOR_AGENT_SKILLS_CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/vevor-agent-skills/credentials.env}"
if [ -z "${VEVOR_AGENT_API_KEY:-}" ] && [ ! -f "$CONFIG_FILE" ]; then
  if [ "${VEVOR_AGENT_SKILLS_SKIP_CONFIGURE:-0}" = 1 ]; then
    printf 'Next: bash %s/shared/configure.sh\n' "$TARGET"
  else
    bash "$TARGET/shared/configure.sh"
  fi
else
  printf 'VEVOR Agent key 已配置，可直接使用。管理员写操作另需 VEVOR_STUDIO_ADMIN_JWT。\n'
fi
