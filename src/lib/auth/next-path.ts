/**
 * The path /auth/callback opens after the code exchange: only a path on this app, never another
 * origin (`//host`, `/\host`) or a full URL (open-redirect guard). Anything else is `/`.
 */
export function safeNextPath(next: string | null) {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
