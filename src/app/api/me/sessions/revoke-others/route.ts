import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { auditAccount } from "@/lib/settings/account";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.1 · POST /api/me/sessions/revoke-others → 204 (AC-69). Signs out every session of
// the caller but this one. Handler order is security rule 1: requireUser → authorize (always
// allowed: the sessions are the caller's own) → Supabase Auth `signOut({ scope: "others" })`, then
// the audit row.
export const POST = mutation(async (request, { requestId, supabase }) => {
  const user = await requireUser(supabase);
  const decision = decideOwnState("sessions.revoke", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  const { error } = await supabase.auth.signOut({ scope: "others" });
  if (error) throw error;
  await auditAccount(createServiceClient(), {
    userId: user.id,
    action: "account.sessions_revoked",
    outcome: "allowed",
    requestId,
    request,
  });
  return new NextResponse(null, { status: 204 });
});
