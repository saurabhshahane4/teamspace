import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { UpdatePasswordBody } from "@/lib/contracts/auth";

// docs/api.md §3.1 · POST /api/auth/update-password { password } → 204 (AC-40). The caller holds
// the session the reset link's /auth/callback exchange created; getUser() verifies it (security
// rule 5). Supabase Auth's own password rules (length, same as before) come back as
// validation_failed on the password field.
export const POST = mutation(async (request, { supabase }) => {
  await requireUser(supabase);
  const { password } = await parseBody(request, UpdatePasswordBody);

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    const status = error.status ?? 500;
    if (status === 401 || status === 403) throw new ApiFailure("unauthenticated");
    if (status === 429) throw new ApiFailure("rate_limited");
    if (status >= 400 && status < 500)
      throw new ApiFailure("validation_failed", {
        fields: { password: "This password can't be used. Choose a longer, different one." },
      });
    throw error;
  }
  return new NextResponse(null, { status: 204 });
});
