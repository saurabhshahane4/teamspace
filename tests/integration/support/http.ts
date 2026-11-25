import { NextRequest } from "next/server";

export const APP_URL = "http://localhost:3000";
export const SEED_PASSWORD = "teamspace-local-only";
export const ACME = "b0000000-0000-4000-8000-000000000001";
export const GENERAL = "c0000000-0000-4000-8000-000000000001";

/** A same-origin JSON POST, as the app's own pages send it. */
export function post(
  path: string,
  body?: unknown,
  {
    headers = {},
    cookies = [] as string[],
  }: { headers?: Record<string, string>; cookies?: string[] } = {},
) {
  const all: Record<string, string> = {
    "content-type": "application/json",
    origin: APP_URL,
    ...headers,
  };
  if (cookies.length) all.cookie = cookies.join("; ");
  return new NextRequest(new URL(path, APP_URL), {
    method: "POST",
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
