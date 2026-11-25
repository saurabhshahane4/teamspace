#!/usr/bin/env bash
# PreToolUse: block edits to secrets, generated files and committed migrations.
# Exit 2 blocks the tool call and shows the message to Claude.
set -euo pipefail
file=$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("tool_input",{}).get("file_path",""))')
[ -z "$file" ] && exit 0
rel="${file#"$CLAUDE_PROJECT_DIR"/}"

case "$rel" in
  .env.example) ;;
  .env|.env.*|*/.env|*/.env.*)
    echo "Blocked: $rel holds secrets. List variable names in infra/README.md and .env.example instead." >&2; exit 2 ;;
  src/styles/tokens.css|src/styles/theme.css)
    echo "Blocked: $rel is generated. Edit design/tokens.json and run 'pnpm tokens'." >&2; exit 2 ;;
  src/lib/supabase/database.types.ts)
    echo "Blocked: $rel is generated. Change the migration and run 'pnpm db:types'." >&2; exit 2 ;;
  supabase/migrations/*.sql)
    if git -C "$CLAUDE_PROJECT_DIR" ls-files --error-unmatch "$rel" >/dev/null 2>&1; then
      echo "Blocked: $rel is already committed. Migrations are append-only: run 'supabase migration new <name>'." >&2; exit 2
    fi ;;
esac
exit 0
