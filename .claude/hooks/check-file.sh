#!/usr/bin/env bash
# PostToolUse: enforce the service-role rule, then format the file.
# Exit 2 reports the problem back to Claude so it fixes it.
set -uo pipefail
file=$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("tool_input",{}).get("file_path",""))')
[ -z "$file" ] || [ ! -f "$file" ] && exit 0
rel="${file#"$CLAUDE_PROJECT_DIR"/}"

case "$rel" in
  *.ts|*.tsx)
    if [ "$rel" != "src/lib/supabase/service.ts" ]; then
      if grep -q "SUPABASE_SERVICE_ROLE_KEY" "$file"; then
        echo "Security rule 4: only src/lib/supabase/service.ts may read SUPABASE_SERVICE_ROLE_KEY ($rel)." >&2; exit 2
      fi
      if grep -qE "^['\"]use client['\"]" "$file" && grep -qE "lib/supabase/service" "$file"; then
        echo "Security rule 4: client component $rel imports the service-role client." >&2; exit 2
      fi
      if grep -q "dangerouslySetInnerHTML" "$file"; then
        echo "Security rule 7: dangerouslySetInnerHTML is not allowed ($rel)." >&2; exit 2
      fi
    fi ;;
esac

# Format when the toolchain exists (after Slice 0). Never block on formatting.
if [ -f "$CLAUDE_PROJECT_DIR/node_modules/.bin/prettier" ]; then
  case "$rel" in
    *.ts|*.tsx|*.js|*.mjs|*.json|*.css|*.md|*.yml|*.yaml)
      "$CLAUDE_PROJECT_DIR/node_modules/.bin/prettier" --write --log-level silent "$file" || true ;;
  esac
fi
exit 0
