#!/usr/bin/env bash
set -euo pipefail

CONFIG_FILE="${VEVOR_AGENT_SKILLS_CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/vevor-agent-skills/credentials.env}"
mkdir -p "$(dirname "$CONFIG_FILE")"
chmod 700 "$(dirname "$CONFIG_FILE")"

KEY="${VEVOR_AGENT_API_KEY:-}"
if [ -z "$KEY" ]; then
  read -r -s -p 'VEVOR Agent key（输入不可见）: ' KEY
  printf '\n'
fi
if [ -z "$KEY" ]; then
  printf '未输入 VEVOR Agent key，未修改配置。\n' >&2
  exit 1
fi

umask 077
{
  printf 'VEVOR_AGENT_API_KEY=%s\n' "$KEY"
  if [ -n "${VEVOR_STUDIO_URL:-}" ]; then printf 'VEVOR_STUDIO_URL=%s\n' "$VEVOR_STUDIO_URL"; fi
} > "$CONFIG_FILE"
chmod 600 "$CONFIG_FILE"
printf 'VEVOR Agent key 已保存到 %s（权限 600），后续调用会自动加载。\n' "$CONFIG_FILE"
