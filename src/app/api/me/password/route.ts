import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { ChangePasswordBody } from "@/lib/contracts/settings";
import { auditAccount, passwordRetryAfter, verifyCurrentPassword } from "@/lib/settings/account";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.1 · POST /api/me/password { currentPassword, newPassword } → 204 (AC-69, Q-S14-14).
// Handler order is security rule 1: requireUser → Zod → authorize (always allowed: the account is
// the caller's own) → verify the current password, because Supabase's updateUser doesn't → set the
// new one → sign out every other session. A wrong password is audited as account.password_failed
// (never the password), and five in 15 minutes answer 429 whatever is typed next.
export const POST = mutation(async (request, { requestId, supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, ChangePasswordBody);
  const decision = decideOwnState("password.change", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);
  if (!user.email) throw new ApiFailure("validation_failed");

  const db = createServiceClient();
  const retryAfter = await passwordRetryAfter(db, user.id);
  if (retryAfter > 0) {
    await auditAccount(db, {
      userId: user.id,
      action: "account.password_failed",
      outcome: "denied",
      reason: "rate_limited",
      requestId,
      request,
    });
    throw new ApiFailure("rate_limited", { retryAfter });
  }

  const verified = await verifyCurrentPassword(user.email, input.currentPassword);
  if (verified === null) throw new ApiFailure("rate_limited", { retryAfter: 60 });
  if (!verified) {
    await auditAccount(db, {
      userId: user.id,
      action: "account.password_failed",
      outcome: "denied",
      reason: "invalid_credentials",
      requestId,
      request,
    });
    throw new ApiFailure("invalid_credentials", {
      fields: { currentPassword: "Current password is incorrect." },
    });
  }

  const { error } = await supabase.auth.updateUser({ password: input.newPassword });
  if (error) {
    const status = error.status ?? 500;
    if (status === 401 || status === 403) throw new ApiFailure("unauthenticated");
    if (status === 429) throw new ApiFailure("rate_limited");
    if (status >= 400 && status < 500)
      throw new ApiFailure("validation_failed", {
        fields: { newPassword: "This password can't be used. Choose a longer, different one." },
      });
    throw error;
  }
  // The other devices still hold the old password's sessions: end them, keep this one.
  const revoked = await supabase.auth.signOut({ scope: "others" });
  if (revoked.error) throw revoked.error;

  await auditAccount(db, {
    userId: user.id,
    action: "account.password_changed",
    outcome: "allowed",
    requestId,
    request,
  });
  return new NextResponse(null, { status: 204 });
});
