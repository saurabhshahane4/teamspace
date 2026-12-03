import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/supabase/env";

/**
 * Runs before every page and API request (Next.js 16 "proxy", formerly middleware):
 * refreshes the Supabase session cookie (ADR-0006) and sends signed-out visitors to /sign-in.
 * API routes are never redirected: their handlers answer 401 unauthenticated (docs/api.md §1).
 */
export async function proxy(request: NextRequest) {
  const { url, anonKey } = supabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, headers) {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Verifies the token (security rule 5) and refreshes it when it has expired.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);
  const path = request.nextUrl.pathname;

  if (!signedIn && !isPublic(path)) {
    const redirect = NextResponse.redirect(new URL("/sign-in", request.url));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }
  return response;
}

function isPublic(path: string) {
  // /auth/callback creates the session from the reset email's link (AC-40); /invite/ is SCR-14,
  // opened from the invitation email before the invitee has an account (AC-28, AC-38); /join/ is
  // SCR-18, an invite link opened signed out (Slice 15, AC-76).
  return (
    path === "/sign-in" ||
    path === "/auth/callback" ||
    path.startsWith("/invite/") ||
    path.startsWith("/join/") ||
    path.startsWith("/api/") ||
    isAppMetadata(path)
  );
}

/**
 * AC-109: the web app manifest and the icons it names. Browsers fetch them without the session
 * (and the home screen keeps them), so they must not redirect to /sign-in. They hold no data.
 */
function isAppMetadata(path: string) {
  return (
    path === "/manifest.webmanifest" ||
    path === "/apple-icon" ||
    path.startsWith("/apple-icon/") ||
    path.startsWith("/icon/")
  );
}

export const config = {
  // Everything except static files and images.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
