import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import type { Database } from "./database.types";
import { supabaseEnv } from "./env";

/**
 * Supabase client for server components, acting as the signed-in user (RLS applies).
 * Server components can't set cookies; the proxy (src/proxy.ts) refreshes the session instead.
 */
export async function createClient() {
  const store = await cookies(); // first, so pages using this client render per request
  const { url, anonKey } = supabaseEnv();
  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a server component: the proxy has already refreshed the session.
        }
      },
    },
  });
}

/**
 * Supabase client for a route handler, built from the request itself. Cookies the client sets
 * (sign-in, refresh, sign-out) are visible to its later calls and copied onto the response
 * by `applyCookies`.
 */
export function createRouteClient(request: NextRequest) {
  const { url, anonKey } = supabaseEnv();
  const pending: { name: string; value: string; options: object }[] = [];
  const headers: Record<string, string> = {};
  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, cacheHeaders) {
        for (const cookie of list) {
          request.cookies.set(cookie.name, cookie.value);
          pending.push(cookie);
        }
        Object.assign(headers, cacheHeaders);
      },
    },
  });

  function applyCookies(response: NextResponse) {
    for (const { name, value, options } of pending) response.cookies.set(name, value, options);
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
    return response;
  }

  return { supabase, applyCookies };
}

export type ServerSupabase = ReturnType<typeof createRouteClient>["supabase"];
