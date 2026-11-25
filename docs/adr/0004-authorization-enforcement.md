# ADR-0004 · Authorization enforcement and error contract

**Status:** Accepted · **Date:** 2026-11-22 · **Answers:** A10, A12, A13 · **ACs:** AC-07, AC-09, AC-14 (1–6), AC-21, AC-22

## Context
- Every permission check is enforced on the server (BRD §8, PRD §6). BO-4: zero unauthorised reads or posts.
- AC-14 (2): a direct API call by a non-member returns 403. AC-14 (3): the attempt is audited.
- Guests see only invited channels (RULE-3, AC-09). Threads and mention suggestions follow channel visibility (AC-21, AC-22).
- With Supabase, the browser holds a token that can call the Supabase Data API directly. Hiding a button is never enough.

## Decision
Two layers, each tested against the PRD §2.2 matrix.

**Layer 1: RLS for every read (A13).**
- RLS is enabled on every table in the `public` schema. A CI check fails if any table has it off.
- Helper functions (`SECURITY DEFINER`, `STABLE`): `is_workspace_member(ws)`, `workspace_role(ws)`, `is_channel_member(ch)`.
- `channel`: visible if you're a member, or it's public and you're a non-guest member of its workspace.
- `message`, `message_mention`, threads: visible only if `is_channel_member(channel_id)`, or the channel is public and you're a non-guest workspace member. Guests have no path to public channels they aren't in.
- Mention suggestions (AC-22) are a query on `channel_member`, so they're scoped automatically.
- `audit_event`, `invitation` token hashes, and similar: no SELECT policy for `authenticated`.

**Layer 2: `authorize()` for every write (A10).**
- `src/lib/authz` exports `authorize(actor, action, resource)` returning `allow` or `deny(code)`. Actions mirror PRD §2.2: `channel.post`, `channel.join`, `channel.add_member`, `channel.request_join`, `workspace.invite`, `message.edit`, `message.delete`, and so on.
- Every `/api` route handler: get the user from the session cookie (`supabase.auth.getUser()` or `getClaims()`, never trusting `getSession()` on the server), call `authorize()`, then write. A denial writes an audit row (ADR-0005) and returns the error below.
- The write SQL functions (ADR-0007) check membership again inside the transaction, so a missed check in TypeScript still can't write.
- Direct writes to the Supabase Data API are refused by Postgres grants (ADR-0002). The product API that AC-14 (2) tests is `/api/*`.

**Private channel visibility (A12).** `GET /api/channels/:id` uses a function `channel_preview(id)` that returns only what each caller may see:
| Caller | Opens a private channel they're not in | Response |
|---|---|---|
| Workspace member | name and lock only | 200 `{ id, name, visibility: "private", membership: "none", joinRequest }`: no topic, members or messages |
| Workspace admin | name, lock, Join | as above with `canJoin: true`; no content until joined (Q2) |
| Guest | treated as not existing | 404 `channel_not_found` |
| Not in the workspace | treated as not existing | 404 `channel_not_found` |

**Error envelope (all `/api` endpoints).**
```json
{ "error": { "code": "not_a_member", "message": "You're not a member of #finance.", "requestId": "…" } }
```
| HTTP | code | When |
|---|---|---|
| 400 | `validation_failed` (+ `fields`) | Body fails the Zod schema |
| 401 | `unauthenticated` | No or expired session |
| 403 | `not_a_member` | Not in the channel (AC-14 (2)) |
| 403 | `forbidden_role` | Role can't do this (guest creating a channel, member inviting) |
| 404 | `channel_not_found`, `message_not_found`, `invitation_not_found` | Doesn't exist, or caller may not know it exists |
| 409 | `channel_name_taken`, `already_member`, `request_pending` | Conflicts |
| 410 | `invitation_expired` | AC-30 |
| 413 | `message_too_long` | Over 4,000 characters |
| 429 | `rate_limited` (+ `retryAfter`) | Send limits |

Codes are an exported enum in `src/lib/contracts`. The client maps codes, never message strings.

**Permission changes mid-action.** On 403 `not_a_member` the client keeps the unsent text, refetches the channel, and switches to the non-member state with the reason (AC-14 (1)).

## Consequences
- AC-14 (2) and (3) are integration tests that call `/api` directly as a non-member, a guest, and an admin before and after joining. The RLS policies get pgTAP tests per role (AC-09, AC-21).
- Every new feature adds its action to the matrix, its RLS policy, and their tests first.
