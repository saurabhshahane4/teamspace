import { NextResponse } from "next/server";
import { mutation, parseBody } from "@/lib/api/handler";
import { appBaseUrl } from "@/lib/api/origin";
import { ResetPasswordBody, type ResetPasswordResult } from "@/lib/contracts/auth";

// docs/api.md §3.1, §5 · AC-40. The answer never says whether the email has an account: the same
// 200 body whether Supabase sent an email, found no account, or refused with its own rate limit
// (a per-user limit would otherwise tell known emails apart). Only an unreachable Auth server is
// a 500, which doesn't depend on the email. The link comes back to /auth/callback, which opens
// the set-new-password step (docs/plans/slice-4.md 3.5, Q-S4-3).
export const POST = mutation(async (request, { requestId, supabase }) => {
  const { email } = await parseBody(request, ResetPasswordBody);
  const appUrl = appBaseUrl(request);

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${appUrl}/auth/callback?next=/reset-password`,
  });
  if (error) {
    const status = error.status ?? 500;
    if (status >= 500) throw error;
    // Logged without the email (privacy); the code is enough to spot a misconfiguration.
    console.warn(JSON.stringify({ requestId, resetPassword: error.code ?? status }));
  }

  const body: ResetPasswordResult = { ok: true };
  return NextResponse.json(body);
});
