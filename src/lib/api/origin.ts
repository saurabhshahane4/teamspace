/**
 * CSRF check for mutating requests (docs/api.md §1): the `Origin` header must be the app's own
 * origin, either the one the request was sent to or the configured NEXT_PUBLIC_APP_URL.
 */
export function isAllowedOrigin(request: Request, appUrl = process.env.NEXT_PUBLIC_APP_URL) {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;
  const allowed = new Set([new URL(request.url).origin]);
  if (appUrl) allowed.add(new URL(appUrl).origin);
  return allowed.has(origin);
}

/** The app's base URL for links in emails: NEXT_PUBLIC_APP_URL, else the request's origin. */
export function appBaseUrl(request: Request, appUrl = process.env.NEXT_PUBLIC_APP_URL) {
  return (appUrl ? new URL(appUrl).origin : new URL(request.url).origin).replace(/\/$/, "");
}
