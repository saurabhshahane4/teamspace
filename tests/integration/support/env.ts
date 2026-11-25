import { execFileSync } from "node:child_process";
import path from "node:path";

// Integration tests talk to the local Supabase stack. CI exports its public settings before the
// tests run; locally they're read from `supabase status` when .env.local didn't provide them.
// The route handlers also need the server key, so the script runs with --server.
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  const script = path.resolve(import.meta.dirname, "../../../scripts/local-supabase-env.sh");
  const output = execFileSync("bash", [script, "--server"], { encoding: "utf8" });
  for (const line of output.split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) process.env[line.slice(0, at)] = line.slice(at + 1);
  }
}
process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000";
