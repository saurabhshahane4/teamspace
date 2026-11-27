#!/usr/bin/env bash
# SEC-04, security rule 4: the service-role key is read only in src/lib/supabase/service.ts.
# Fails if SUPABASE_SERVICE_ROLE_KEY appears in any other source file, tracked or new (files
# ignored by .gitignore, such as node_modules/ and .next/, are skipped).
#
# Usage: scripts/check-service-role.sh [repo-root]   (default: the current repository)
set -euo pipefail

name="SUPABASE_SERVICE_ROLE_KEY"
allowed="src/lib/supabase/service.ts"
root="${1:-$(git rev-parse --show-toplevel)}"

cd "$root"
git rev-parse --git-dir >/dev/null

checked=0
found=0
while IFS= read -r -d '' file; do
  [ -f "$file" ] || continue # listed in the index but deleted from the working tree
  checked=$((checked + 1))
  [ "$file" = "$allowed" ] && continue
  if grep -q -F "$name" -- "$file"; then
    [ "$found" -eq 0 ] && echo "check:service-role: $name may appear only in $allowed (security rule 4, SEC-04). Found in:" >&2
    found=$((found + 1))
    grep -n -F "$name" -- "$file" | sed "s|^|  $file:|" >&2
  fi
done < <(git ls-files -z --cached --others --exclude-standard -- \
  '*.ts' '*.tsx' '*.mts' '*.cts' '*.js' '*.jsx' '*.mjs' '*.cjs')

if [ "$found" -gt 0 ]; then
  echo "Read the key only in $allowed and import the service client from there, in server code only." >&2
  exit 1
fi
echo "check:service-role: $name appears in no source file other than $allowed ($checked files checked)."
