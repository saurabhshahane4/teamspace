# ADR-0005 · Append-only audit log

**Status:** Accepted · **Date:** 2026-11-22 · **Answers:** A11 · **ACs:** AC-14 (3), AC-14 (6), BR-09

## Context
Permission-related events must be written to an append-only log for later investigation (BR-09, PRD §6). It isn't browsable in the MVP, but Security reviews it. Successful changes (an admin joins) and denials (a non-member posts) are both recorded.

## Decision
A table in Supabase Postgres:
```sql
audit_event (
  id            uuid primary key default gen_random_uuid(),
  occurred_at   timestamptz not null default now(),
  workspace_id  uuid not null,
  actor_id      uuid,                      -- auth.users id; null for anonymous
  action        text not null,             -- enum in src/lib/contracts
  outcome       text not null,             -- 'allowed' | 'denied'
  target_type   text not null,             -- 'channel' | 'message' | 'invitation' | 'member'
  target_id     uuid,
  channel_id    uuid,
  reason        text,                      -- error code for denials
  request_id    text,
  ip            inet,
  user_agent    text,
  metadata      jsonb not null default '{}'
)
```
MVP actions: `channel.post_denied`, `channel.read_denied`, `channel.admin_joined`, `channel.member_added`, `channel.member_removed`, `channel.left`, `channel.created`, `channel.visibility_changed`, `join_request.created|approved|declined`, `invitation.created|resent|accepted|expired`, `member.role_changed`.

**Append-only.**
- RLS is on, with no policies for `anon` or `authenticated`, so users can't read or write it.
- INSERT only through `writeAudit()` on the server (service role) or from inside the write SQL functions.
- A trigger raises on any `UPDATE` or `DELETE`, whatever the role. `TRUNCATE` is revoked.

**When rows are written.**
- **Successful changes** are written inside the same SQL function and transaction as the change (e.g. `join_channel()` writes `channel.admin_joined`), so neither exists without the other (AC-14 (6)).
- **Denials** are written by the route handler before it returns 403. This is a separate call, so it isn't lost when the request fails (AC-14 (3)).

**Sign-in failures** are already recorded in Supabase Auth's own logs; we don't copy them.

**No message text** goes in audit rows, only ids.

## Consequences
- Tests assert exactly one row for each AC-14 (3) and (6) case, and that UPDATE and DELETE fail.
- Retention and an admin history screen come later (BRD §5.2).
