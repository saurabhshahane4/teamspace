# ADR-0009 · Invitations and email

**Status:** Accepted · **Date:** 2026-11-22 · **Answers:** A16 · **ACs:** AC-28, AC-29, AC-30, AC-38

## Context
Only admins invite (RULE-2), by email, as member or guest. A guest invitation names at least one channel (AC-29). Invitations expire after 7 days and can be resent (RULE-7, AC-30). Invitees may already have an account (AC-38). Supabase Auth's built-in `inviteUserByEmail` creates an auth user but knows nothing about workspaces, roles, channels or a 7-day expiry, so it isn't enough on its own.

## Decision
- **Own tables:** `invitation (id, workspace_id, email, role, invited_by, token_hash, status, expires_at, accepted_at, created_at)` and `invitation_channel (invitation_id, channel_id)`. Status is `pending | accepted | revoked | expired`. One pending invitation per workspace and email. RLS: only that workspace's admins can read them, and never `token_hash`.
- **Tokens:** 256-bit random, sent only in the email link; only a SHA-256 hash is stored. Links work **once**.
- **Resend** revokes the old token and issues a new one with a fresh 7-day expiry. The old link then shows "invalid link".
- **Accepting** (`/invite/[token]` page plus `POST /api/invitations/accept`):
  - Expired → 410 `invitation_expired`. Used, revoked or unknown → 404 `invitation_not_found`.
  - An account with that email already exists → sign in, then join. No second account (AC-38).
  - A new person sets their name and password. The route handler creates the user with the Supabase Auth admin API, marking the email as confirmed (the link proves they own it), then signs them in.
  - Workspace membership and, for guests, the named channel memberships are created in one SQL function, with audit rows.
- **Checks when inviting:** email format; already a member → 409 `already_member`; guest with no channel → 400 `validation_failed` (AC-29).
- **Email:** one transactional provider (Resend or Postmark) for both invitation emails, sent from the route handler, and Supabase Auth emails, through custom SMTP. Locally, Supabase's built-in mail catcher.

## Consequences
- An expired invitation can be resent from SCR-12 without re-entering its details.
- No email address is shown to anyone who isn't an admin.
