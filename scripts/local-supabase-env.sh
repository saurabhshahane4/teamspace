#!/usr/bin/env bash
# Prints the public Supabase settings of the local stack (`supabase start`) as KEY=value lines,
# for CI (`>> "$GITHUB_ENV"`) and the integration tests. Only public values: the anon key is
# meant for browsers. It never prints the server-only key.
set -euo pipefail

status="$(supabase status -o env)"
value() { printf '%s\n' "$status" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -n 1; }

url="$(value API_URL)"
key="$(value ANON_KEY)"
[ -n "$key" ] || key="$(value PUBLISHABLE_KEY)"

if [ -z "$url" ] || [ -z "$key" ]; then
  echo "local-supabase-env: couldn't read API_URL and ANON_KEY from 'supabase status'. Is it running?" >&2
  exit 1
fi

echo "NEXT_PUBLIC_SUPABASE_URL=$url"
echo "NEXT_PUBLIC_SUPABASE_ANON_KEY=$key"
