#!/usr/bin/env bash
# Prints the Supabase settings of the local stack (`supabase start`) as KEY=value lines, for CI
# (`>> "$GITHUB_ENV"`) and the integration tests. By default only public values (the anon key is
# meant for browsers). `--server` adds the local stack's service-role key, which the server reads
# in src/lib/supabase/service.ts. Local stacks use fixed development keys; never point this at a
# hosted project.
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

# The mail catcher's web API (tests read invitation and reset emails from it). Newer CLIs name it
# MAILPIT_URL; older ones INBUCKET_URL.
mail="$(value MAILPIT_URL)"
[ -n "$mail" ] || mail="$(value INBUCKET_URL)"
[ -z "$mail" ] || echo "MAIL_CATCHER_URL=$mail"
# The app's own emails (invitations) go to the mail catcher's SMTP port (local_smtp.smtp_port).
echo "EMAIL_PROVIDER=smtp"
echo "EMAIL_SMTP_URL=smtp://127.0.0.1:54325"

if [ "${1:-}" = "--server" ]; then
  server_key="$(value SERVICE_ROLE_KEY)"
  [ -n "$server_key" ] || server_key="$(value SECRET_KEY)"
  [ -n "$server_key" ] || { echo "local-supabase-env: no service-role key in 'supabase status'." >&2; exit 1; }
  echo "SUPABASE_SERVICE_ROLE_KEY=$server_key"
fi
