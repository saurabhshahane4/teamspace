import { createHash, randomBytes } from "node:crypto";

// ADR-0009: invitation tokens are 256-bit random, sent only in the email link. Only their SHA-256
// hash reaches SQL; the token itself is never stored or logged.

/** A new token: 32 random bytes, base64url (43 characters). */
export function newInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Whether `value` could be a token; anything else is invitation_not_found without a query. */
export function isTokenShape(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** SHA-256 of the token text, as the `\x…` hex literal PostgREST takes for a bytea argument. */
export function tokenHashParam(token: string): string {
  return `\\x${createHash("sha256").update(token).digest("hex")}`;
}
