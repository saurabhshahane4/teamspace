import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody } from "@/lib/api/handler";
import { landingPath } from "@/lib/auth/landing";
import { SignInInput, type SignInResult } from "@/lib/contracts/auth";

// docs/api.md §3.1 · AC-01, AC-02. Supabase Auth answers the same way for an unknown email and a
// wrong password; every client-side auth failure maps to invalid_credentials (ADR-0006).
export const POST = mutation(async (request, { supabase }) => {
  const input = await parseBody(request, SignInInput);
  const { data, error } = await supabase.auth.signInWithPassword(input);

  if (error) {
    if (error.status === 429) throw new ApiFailure("rate_limited");
    if (error.status !== undefined && error.status >= 400 && error.status < 500)
      throw new ApiFailure("invalid_credentials");
    throw error;
  }

  const body: SignInResult = { redirectTo: await landingPath(supabase, data.user.id) };
  return NextResponse.json(body);
});
