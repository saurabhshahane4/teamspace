import type { User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { createRouteClient, type ServerSupabase } from "@/lib/supabase/server";
import { ApiFailure, apiError, validationError } from "./errors";
import { isAllowedOrigin } from "./origin";

export interface HandlerContext {
  requestId: string;
  /** Acts as the caller: their session cookie, RLS applies. */
  supabase: ServerSupabase;
}

type Handler<Route> = (
  request: NextRequest,
  context: HandlerContext,
  route: Route,
) => Promise<NextResponse>;

/**
 * Wraps a mutating route handler (docs/api.md §1): checks `Origin`, gives every response an
 * `x-request-id`, copies session cookies onto the response, and turns `ApiFailure`, Zod errors
 * and unexpected errors into the §2 envelope.
 */
export function mutation<Route = unknown>(handler: Handler<Route>) {
  // `route` is Next.js's second argument ({ params }); optional so static routes ignore it.
  return async (request: NextRequest, route?: Route): Promise<NextResponse> => {
    const requestId = crypto.randomUUID();
    if (!isAllowedOrigin(request)) return apiError("forbidden_origin", { requestId });

    const { supabase, applyCookies } = createRouteClient(request);
    let response: NextResponse;
    try {
      response = await handler(request, { requestId, supabase }, route as Route);
    } catch (error) {
      response = errorResponse(error, requestId);
    }
    response.headers.set("x-request-id", requestId);
    return applyCookies(response);
  };
}

/**
 * Wraps a read-only route handler: like `mutation` without the `Origin` check, which applies to
 * mutating requests only (docs/api.md §1).
 */
export function query<Route = unknown>(handler: Handler<Route>) {
  return async (request: NextRequest, route?: Route): Promise<NextResponse> => {
    const requestId = crypto.randomUUID();
    const { supabase, applyCookies } = createRouteClient(request);
    let response: NextResponse;
    try {
      response = await handler(request, { requestId, supabase }, route as Route);
    } catch (error) {
      response = errorResponse(error, requestId);
    }
    response.headers.set("x-request-id", requestId);
    return applyCookies(response);
  };
}

function errorResponse(error: unknown, requestId: string): NextResponse {
  if (error instanceof ApiFailure) return apiError(error.code, { requestId, ...error.options });
  if (error instanceof ZodError) return validationError(error, requestId);
  console.error(JSON.stringify({ requestId, error: String(error) }));
  return apiError("internal_error", { requestId });
}

/** The signed-in user, verified with Supabase Auth (security rule 5); 401 otherwise. */
export async function requireUser(supabase: ServerSupabase): Promise<User> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new ApiFailure("unauthenticated");
  return data.user;
}

/** The JSON body parsed with its contract; 400 validation_failed otherwise. */
export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiFailure("validation_failed", { fields: { "": "Body must be JSON." } });
  }
  return schema.parse(body);
}
