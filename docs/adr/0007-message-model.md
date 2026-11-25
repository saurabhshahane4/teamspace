# ADR-0007 · Message model, pagination, edits and idempotency

**Status:** Accepted · **Date:** 2026-11-22 · **Answers:** A6, A7, A8, A9 · **ACs:** AC-13, AC-15, AC-17–AC-23, AC-31, AC-36

## Context
Messages need author, channel and time (AC-13), stay attributed after the author leaves (AC-15), load 50 at a time (AC-19), can be edited and deleted (AC-18), have threads (AC-20) and mentions (AC-22, AC-23). Retries must not duplicate (A9). Q4 sets a 4,000-character limit.

## Decision

**Schema (core columns).**
```sql
message (
  id             uuid primary key default gen_random_uuid(),
  channel_id     uuid not null references channel,
  author_id      uuid not null references profile,  -- not channel_member, so it survives leaving (AC-15)
  parent_id      uuid references message,           -- null = top level; set = thread reply (one level)
  seq            bigint not null,                   -- per-channel creation order
  change_seq     bigint not null,                   -- per-channel last mutation (ADR-0003)
  body           text not null check (char_length(body) between 1 and 4000),
  client_msg_id  uuid not null,
  reply_count    int not null default 0,
  last_reply_at  timestamptz,
  created_at     timestamptz not null default now(),
  edited_at      timestamptz,
  deleted_at     timestamptz,
  unique (channel_id, seq),
  unique (author_id, client_msg_id)
)
message_mention  (message_id, user_id, channel_id, seen_at)   -- AC-22, AC-23
message_revision (message_id, body, edited_at, editor_id)      -- A8, not shown in the MVP
```
RLS on all three follows channel visibility (ADR-0004).

**Writes go through SQL functions**, called by `/api` route handlers with the service role: `post_message(user_id, channel_id, parent_id, body, client_msg_id)`, `edit_message(...)`, `delete_message(...)`. Each one, in one transaction:
1. Checks membership and authorship again (defence in depth behind `authorize()`).
2. Applies a rate limit: at most 10 messages per user per 10 s, counted from `message`.
3. Takes the next channel sequence number (`update channel set last_seq = last_seq + 1 returning last_seq`).
4. Writes the row, mentions and revision.
5. Triggers broadcast the thin event (ADR-0003).

**Format (A7).** Plain text with a small markdown subset (bold, italic, inline code, code block, links). Mentions are stored as `<@user_id>` and channel references as `<#channel_id>` tokens. The client renders them as chips, so renames don't break old messages and edits keep mentions intact. `post_message` parses the tokens, drops mentions of anyone who can't see the channel (AC-21), and writes `message_mention` rows. Rendering escapes all HTML.

**Pagination (A6).** Read directly with supabase-js under RLS, top-level messages only (`parent_id is null`), keyset on `seq`:
- Latest: `order by seq desc limit 50`, reversed for display (AC-19).
- Older: `seq < :cursor`. Newer: `seq > :cursor`.
- Opening at the first unread: 25 on either side of `last_read_seq`.
- Thread replies: `parent_id = :id`, same cursors.
- Index: `(channel_id, seq)`, `(parent_id, seq)`, `(channel_id, change_seq)`.

**Edits and deletes (A8).** Only the author can edit or delete (AC-18). An edit copies the old body to `message_revision`, sets `edited_at`, and bumps `change_seq`. A delete sets `deleted_at`, blanks `body`, and keeps the previous text in `message_revision` for investigation (retention policy later; Security to confirm). A deleted message with replies is shown as a placeholder that keeps its thread; one without replies is hidden (F3, AC-36).

**Idempotent sends (A9).** The client generates `client_msg_id` when the user presses Send and reuses it on Retry. `post_message` uses `on conflict (author_id, client_msg_id) do nothing` and returns the existing row, so the API answers 200 instead of 201. The client reconciles its optimistic row by `client_msg_id` (AC-31).

## Consequences
- Threads are one level deep, matching the design.
- Unread counts are computed from `seq` over top-level messages (ADR-0008).
- Edit history exists but isn't exposed, so a later "edit history" feature needs no migration.
