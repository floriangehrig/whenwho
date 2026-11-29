#!/bin/sh
# Claude Code Stop hook: when the Worker, page or migrations have uncommitted
# changes, run `npm run check` and keep the turn going (exit 2) if it fails.
input=$(cat)
[ "$(printf '%s' "$input" | jq -r '.stop_hook_active // false')" = "true" ] && exit 0
cd "$(git rev-parse --show-toplevel 2>/dev/null || echo .)" || exit 0
git status --porcelain -- src public migrations scripts | grep -q . || exit 0
out=$(npm run --silent check 2>&1) && exit 0
printf 'npm run check failed. Fix this before finishing:\n%s\n' "$out" >&2
exit 2
