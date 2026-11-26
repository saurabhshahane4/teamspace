import { NextResponse } from "next/server";
import { query } from "@/lib/api/handler";
import { safeNextPath } from "@/lib/auth/next-path";

// AC-40 · The reset email's link returns here with a one-time `code` (PKCE: the verifier cookie
// was set when the reset was requested in this browser). The exchange creates the recovery
// session that POST /api/auth/update-password needs, then opens `next` (docs/plans/slice-4.md 5.2).
// A missing, used or expired code goes back to sign-in.
export const GET = query(async (request, { supabase }) => {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNextPath(url.searchParams.get("next"));

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL("/sign-in", url.origin));
});
