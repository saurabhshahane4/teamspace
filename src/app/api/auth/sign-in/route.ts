import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody } from "@/lib/api/handler";
import { landingPath } from "@/lib/auth/landing";
import { SignInInput, type SignInResult } from "@/lib/contracts/auth";
import {
  COOKIE_MAX_AGE,
  DENSITY_COOKIE,
  THEME_COOKIE,
  parseDensity,
  parseTheme,
} from "@/lib/settings/theme";

// docs/api.md §3.1 · AC-01, AC-02, AC-68 (theme cookies). Supabase Auth answers the same way for an unknown email and a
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
  const response = NextResponse.json(body);

  // AC-68 (ADR-0021): a new browser starts with the person's own theme and spacing, so the first
  // page it loads is right. The profile is the source of truth; the cookies only mirror it.
  const { data: profile } = await supabase
    .from("profile")
    .select("theme, density")
    .eq("id", data.user.id)
    .maybeSingle();
  const cookie = { path: "/", maxAge: COOKIE_MAX_AGE, sameSite: "lax" as const };
  response.cookies.set(THEME_COOKIE, parseTheme(profile?.theme), cookie);
  response.cookies.set(DENSITY_COOKIE, parseDensity(profile?.density), cookie);
  return response;
});
