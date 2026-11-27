import { NextRequest } from "next/server";

export const APP_URL = "http://localhost:3000";
export const SEED_PASSWORD = "teamspace-local-only";
export const ACME = "b0000000-0000-4000-8000-000000000001";
export const GENERAL = "c0000000-0000-4000-8000-000000000001";

interface RequestOptions {
  headers?: Record<string, string>;
  cookies?: string[];
}

/** A same-origin JSON POST, as the app's own pages send it. */
export function post(path: string, body?: unknown, options: RequestOptions = {}) {
  return send("POST", path, body, options);
}

/** A same-origin JSON request with any method (PATCH, DELETE, …). */
export function send(
  method: string,
  path: string,
  body?: unknown,
  { headers = {}, cookies = [] }: RequestOptions = {},
) {
  const all: Record<string, string> = {
    "content-type": "application/json",
    origin: APP_URL,
    ...headers,
  };
  if (cookies.length) all.cookie = cookies.join("; ");
  return new NextRequest(new URL(path, APP_URL), {
    method,
    headers: all,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** `name=value` pairs of the cookies a response sets (skipping ones it deletes). */
export function sessionCookies(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .filter((cookie) => !/max-age=0\b/i.test(cookie))
    .map((cookie) => cookie.split(";")[0]);
}

export const FINANCE = "c0000000-0000-4000-8000-000000000002";
export const PRIYA = "a0000000-0000-4000-8000-000000000002";

/** Session cookies for a seed user, from the real sign-in handler. */
export async function sessionFor(email: string): Promise<string[]> {
  const { POST: signIn } = await import("@/app/api/auth/sign-in/route");
  const response = await signIn(post("/api/auth/sign-in", { email, password: SEED_PASSWORD }));
  if (response.status !== 200) throw new Error(`sign-in as ${email} failed: ${response.status}`);
  return sessionCookies(response);
}

/** The second argument Next.js passes to a dynamic route handler. */
export const params = <T extends Record<string, string>>(value: T) => ({
  params: Promise.resolve(value),
});
