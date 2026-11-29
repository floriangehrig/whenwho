#!/bin/sh
# Claude Code PreToolUse hook (Bash): pushing main deploys to production, so only the owner pushes.
# Matches `git … push` only where a command starts (line start or after ; & | ( ), not inside text.
cmd=$(jq -r '.tool_input.command // ""')
if printf '%s\n' "$cmd" | grep -Eq '(^|[;&|(])[[:space:]]*([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*git([[:space:]]+(-[Cc][[:space:]]+[^[:space:]]+|-[^[:space:]]+))*[[:space:]]+push([[:space:]);&|]|$)'; then
  echo "Blocked: git push deploys to production. Commit only; the owner pushes." >&2
  exit 2
fi
exit 0
