# teamspace · Data model

**Version:** 1.0 · **Date:** 22 November 2026 · **Owner:** Engineering
**Sources:** `docs/prd.md` v1.2, `docs/decisions.md`, ADR-0002 to ADR-0010
**Implements in:** `supabase/migrations/*.sql` · **Tested by:** `supabase/tests/*.sql` (pgTAP)

This file is the contract for the database: tables, constraints, row-level security (RLS), write functions, triggers and Realtime topics. If a migration and this file disagree, fix one of them in the same pull request.

---

## 1. Principles

1. **RLS is on for every table in `public`.** CI fails if any table has it off (`pnpm db:check-rls`).
2. **Users only read.** The `authenticated` role has `SELECT` only. `INSERT`, `UPDATE` and `DELETE` are revoked on every app table. All writes go through the write functions in §5, called by Next.js `/api` route handlers with the service role (ADR-0002, ADR-0004).
3. **`anon` gets nothing.** Signed-out pages (sign-in, accept invitation) go through route handlers.
4. **Write functions check again.** Each write function re-checks permission inside its transaction, even though `authorize()` already did. A missed TypeScript check still can't write.
5. **Helpers live in a `private` schema** that the Supabase Data API doesn't expose. They are `SECURITY DEFINER` with `search_path = ''`, so policies don't recurse into RLS.
6. **Every rule carries its AC.** Each constraint and policy below cites the AC it enforces; pgTAP test names use the same ID.

---

## 2. Entity-relationship diagram

```mermaid
erDiagram
  auth_users ||--|| profile : "1:1"
  profile ||--o{ workspace_member : "belongs to"
  workspace ||--o{ workspace_member : has
  workspace ||--o{ channel : has
  channel ||--o{ channel_member : has
  profile ||--o{ channel_member : "is in"
  channel ||--o{ message : contains
  profile ||--o{ message : authors
  message ||--o{ message : "replies (parent_id)"
  message ||--o{ message_mention : mentions
  message ||--o{ message_revision : "earlier versions"
  channel ||--o{ join_request : receives
  workspace ||--o{ invitation : sends
  invitation ||--o{ invitation_channel : "names (guests)"
  channel ||--o{ channel_invite_link : "invite links (admins)"
  channel_invite_link ||--o{ invitation : "newcomers (AC-76)"
  workspace ||--o{ audit_event : records
```

---

## 3. Types

```sql
create type workspace_role       as enum ('member', 'admin', 'guest');          -- RULE-1
create type channel_visibility   as enum ('public', 'private');
create type channel_kind         as enum ('channel', 'dm', 'group_dm');         -- ADR-0017
create type join_request_status  as enum ('pending', 'approved', 'declined', 'expired', 'cancelled');
create type invitation_status    as enum ('pending', 'accepted', 'revoked', 'expired');
create type audit_outcome        as enum ('allowed', 'denied');
```

---

## 4. Tables

All ids are `uuid default gen_random_uuid()` unless noted. All timestamps are `timestamptz`.

### 4.1 `profile` — one per `auth.users` row

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | `references auth.users on delete cascade` | |
| `display_name` | text | not null, 1–80 chars | AC-17 |
| `avatar_color` | smallint | 1–6, derived from name at creation | |
| `last_workspace_id` | uuid | `references workspace on delete set null` | AC-03 |
| `title` | text | Slice 13: null or 1-80 chars, no control characters; written by `update_profile` | AC-59 |
| `time_zone` | text | Slice 13: null or an IANA name that exists in `pg_timezone_names` (checked by `update_profile`, at most 64 chars here); null = not set | AC-59 |
| `avatar_path` | text | Slice 14: null, or the object path in bucket `avatars` (`{id}/{uuid}.{ext}`); set by `set_avatar` | AC-66 |
| `avatar_updated_at` | timestamptz | Slice 14: null without an avatar; the cache-busting version of the picture | AC-66 |
| `theme` | text | Slice 14: `system` (default), `light` or `dark`; mirrored in the cookie `ts-theme` (ADR-0021) | AC-68 |
| `density` | text | Slice 14: `comfortable` (default) or `compact`; mirrored in the cookie `ts-density` | AC-68 |
| `notify_dms`, `notify_mentions`, `notify_replies` | boolean | Slice 14: default true; which kinds of browser notification the person wants (Q-S14-4). Activity is unaffected | AC-67 |
| `created_at` | timestamptz | default `now()` | |

`title` and `time_zone` are columns of `profile`, so the `profile` policy (§6) decides who reads them (AC-09). Created by the route handler that creates the auth user (sign-up or accept invitation), in the same request.

### 4.2 `workspace`

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | | |
| `name` | text | not null, 1–80 chars | |
| `created_by` | uuid | `references profile` | AC-39 |
| `created_at` | timestamptz | | |

### 4.3 `workspace_member`

| Column | Type | Rules | AC |
|---|---|---|---|
| `workspace_id` | uuid | PK part, `references workspace on delete cascade` | |
| `user_id` | uuid | PK part, `references profile on delete cascade` | |
| `role` | workspace_role | not null | RULE-1 |
| `joined_at` | timestamptz | default `now()` | |

Max 500 members per workspace (BRD §8), checked in `accept_invitation`.

Slice 14 adds `last_active_at timestamptz` (null until the first heartbeat; written by `touch_member` at most every 5 minutes; Q-S14-11). **A row here means "active member".** An admin's deactivation moves the row to `workspace_member_deactivated` (§4.3a), so every policy and function that reads this table denies a deactivated person without being edited (`docs/plans/slice-14.md` §5).

### 4.3a `workspace_member_deactivated` (Slice 14, AC-71)

| Column | Type | Rules |
|---|---|---|
| `workspace_id`, `user_id` | uuid | PK; same references as `workspace_member` |
| `role` | workspace_role | the role they had; restored on reactivation |
| `joined_at`, `last_active_at` | timestamptz | copied from the live row |
| `deactivated_at` | timestamptz | default `now()` |
| `deactivated_by` | uuid | `references profile`, the admin |

RLS: SELECT for the person themselves, for non-guest members of the workspace, and for a guest who shares a (dormant) channel with them, so names can be labelled "deactivated" (§6). SELECT-only grant. Written only by `set_member_status`.

### 4.4 `channel`

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | | |
| `workspace_id` | uuid | not null, `references workspace on delete cascade` | |
| `name` | text | not null, `check (name ~ '^[a-z0-9_-]{1,80}$')` | AC-35 |
| `visibility` | channel_visibility | not null | AC-05 |
| `topic` | text | max 250 chars | AC-11 |
| `created_by` | uuid | `references profile` | |
| `created_at` | timestamptz | | |
| `deleted_at` | timestamptz | null = live; a deleted channel reads as "not found" | AC-37 |
| `last_seq` | bigint | not null default 0; per-channel counter (ADR-0003) | |
| `kind` | channel_kind | not null default `channel`; `dm` (one to one) and `group_dm` (3 to 8 people) are direct messages (ADR-0017); **check: `kind <> 'channel'` ⇒ `visibility = 'private'`** | AC-42, AC-43, AC-45 |
| `dm_key` | text | set only for `kind = 'dm'` (check): `least(a, b) \|\| ':' \|\| greatest(a, b)` of the two user ids | AC-42 |

- Unique `(workspace_id, name) where kind = 'channel'`. Names are stored lowercase, so this is case-insensitive (AC-35). A direct message is stored as `dm-` plus its id without hyphens, which is never shown or unique-checked against channels (Q-S9-2).
- Unique `(workspace_id, dm_key) where dm_key is not null`: one one-to-one per pair, whatever the timing (Q-S9-3, AC-42).
- Max 200 live channels (`kind = 'channel'`) per workspace (BRD §8), checked in `create_channel`.
- A direct message has no topic, no join requests and no public branch: it is `private`, so `private.can_read_channel` lets only its participants read it, and no admin branch exists to remove (AC-45).

### 4.5 `channel_member`

| Column | Type | Rules | AC |
|---|---|---|---|
| `channel_id` | uuid | PK part, `references channel on delete cascade` | |
| `user_id` | uuid | PK part, `references profile on delete cascade` | |
| `workspace_id` | uuid | not null; copied from the channel to make policies cheap | |
| `added_by` | uuid | null when the user joined themselves | AC-08 |
| `joined_at` | timestamptz | | |
| `last_read_seq` | bigint | not null default 0; moves forward through `mark_read` and `mark_conversations_read`; only `mark_unread` sets it back (Slice 18, AC-88, ADR-0026) | AC-26, AC-27, AC-88 |

Leaving deletes the row. Messages keep `author_id` (AC-15).

### 4.5a `channel_member_dormant` (Slice 14, AC-71)

The `channel_member` rows of a deactivated person, same columns plus `set_aside_at`; PK `(channel_id, user_id)`. RLS on with no policy for `authenticated` (nobody reads it from the browser; the visibility helper in §6 is a definer function); SELECT-only grant. `set_member_status` moves rows here and back, so unread position, join date and `added_by` return on reactivation. DM rows move too and return through `teamspace.dm_members` (ADR-0017). A channel deleted meanwhile cascades its dormant rows away.

### 4.6 `message`

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | | |
| `channel_id` | uuid | not null, `references channel` | AC-13 |
| `author_id` | uuid | not null, `references profile` (not `channel_member`) | AC-13, AC-15 |
| `parent_id` | uuid | `references message`; null = top level. A reply's parent must be top level (one level of threads) | AC-20 |
| `seq` | bigint | not null; per-channel creation order | AC-17, AC-19 |
| `change_seq` | bigint | not null; per-channel last mutation | NFR-Reconnect |
| `body` | text | not null, `check (char_length(body) between 0 and 4000)` (Slice 12: empty is allowed because a message may be files only; `post_message` and `edit_message` refuse an empty body unless the message has files, Q-S12-5); blanked on delete | AC-41, AC-55 |
| `client_msg_id` | uuid | not null | AC-31 |
| `reply_count` | int | not null default 0; replies that aren't deleted | AC-20 |
| `last_reply_at` | timestamptz | | |
| `created_at` | timestamptz | default `now()` | AC-13 |
| `edited_at` | timestamptz | set on edit; shows "(edited)" | AC-18 |
| `deleted_at` | timestamptz | soft delete | AC-18, AC-36 |
| `kind` | text | Slice 13: `user` (default) or `system`; `check (kind in ('user', 'system'))` | AC-64 |
| `system_text` | text | Slice 13: for a system line the new topic (empty when the topic was cleared); null for `user` | AC-64 |

- A system line (Slice 13, Q-S13-14): `check ((kind = 'user' and system_text is null) or (kind = 'system' and parent_id is null and body = ''))`. Only `update_channel_topic` inserts one, as the person who changed the topic, with a random `client_msg_id`. It has no mention rows, matches no search (its body is empty), isn't counted by `sidebar_state`, and `post_message`, `edit_message`, `delete_message` and `private.reaction_target` refuse it.
- `unique (channel_id, seq)`, `unique (author_id, client_msg_id)` (AC-31).
- Indexes: `(channel_id, seq desc) where parent_id is null`, `(parent_id, seq)`, `(channel_id, change_seq)`.
- Search (Slice 10, ADR-0018): `message_search_idx`, a GIN expression index `to_tsvector('simple', body) where deleted_at is null` (no stored column: no table rewrite), and `message_created_idx` on `(created_at desc, id desc) where deleted_at is null` for the newest-first scan. A deleted message has its body blanked and leaves the partial indexes; an edit replaces `body`, so only the current text is searchable (AC-48).

### 4.7 `message_mention`

| Column | Type | Rules | AC |
|---|---|---|---|
| `message_id` | uuid | PK part, `references message on delete cascade` | AC-22 |
| `user_id` | uuid | PK part, `references profile` | AC-22 |
| `channel_id` | uuid | not null | |
| `seen_at` | timestamptz | null until the mentioned person sees it | AC-23 |

Index: `(user_id) where seen_at is null` for the badge count.

### 4.7a `reaction`

| Column | Type | Rules | AC |
|---|---|---|---|
| `message_id` | uuid | PK part, `references message on delete cascade` | AC-46 |
| `user_id` | uuid | PK part, `references profile on delete cascade` | AC-46 |
| `emoji` | text | PK part, 1 to 32 characters (the API checks it is one emoji, Q-S8-3) | AC-46 |
| `channel_id` | uuid | not null, `references channel on delete cascade`; copied from the message so RLS is one helper call (as `message_mention`) | AC-46 |
| `created_at` | timestamptz | not null default `now()` | |

Index: `(message_id)` for the per-message read. Counts are computed on read; there's no counter column. Rows of a soft-deleted message stay but nothing shows them (Q-S8-7).

### 4.7b `activity_read` (Slice 11, AC-51)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK part, `references profile on delete cascade` | AC-51 |
| `message_id` | uuid | PK part, `references message on delete cascade` | AC-51 |
| `read_at` | timestamptz | not null default `now()` | AC-51 |

The activity items the person has opened (Q-S11-3). It stores no text and no channel; whether an item is still visible is decided by RLS on `message` when the feed is read. Index: the primary key.

### 4.7c `channel_mute` (Slice 11, AC-53)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK part, `references profile on delete cascade` | AC-53 |
| `channel_id` | uuid | PK part, `references channel on delete cascade`; a channel or a direct message | AC-53 |
| `created_at` | timestamptz | not null default `now()` | |

A trigger deletes the row when the person leaves the channel (`channel_member` delete), so a later rejoin starts unmuted. Private to its owner.

### 4.7d `do_not_disturb` (Slice 11, AC-54)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK, `references profile on delete cascade` | AC-54 |
| `until` | timestamptz | null = until turned off; otherwise the end, which `set_dnd` requires to be in the future and at most 72 hours away | AC-54 |
| `created_at` | timestamptz | not null default `now()` | |

A row in force is `until is null or until > now()`. There is no job that deletes expired rows: RLS hides them, and `set_dnd` replaces them. One row per person, whatever the number of workspaces (Q-S11-13 to Q-S11-16).

### 4.7e `attachment` and `attachment_cleanup` (Slice 12, AC-55 to AC-57, ADR-0020)

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | default `gen_random_uuid()` | |
| `workspace_id` | uuid | not null, `references workspace on delete cascade` | |
| `channel_id` | uuid | not null, `references channel on delete cascade`; the channel the upload was made for (RLS is one helper call) | AC-57 |
| `uploader_id` | uuid | not null, `references profile` | AC-55 |
| `message_id` | uuid | `references message on delete cascade`; null until the message is posted | AC-55 |
| `position` | smallint | order within the message, from 0; null until attached | AC-55 |
| `name` | text | not null, 1 to 255 characters, no path separators or control characters | AC-56 |
| `size_bytes` | bigint | not null, `check (size_bytes between 1 and 26214400)` | AC-55 |
| `declared_type` | text | what the client said (at most 255 characters); informational | |
| `kind` | text | null until `ready`; then `image` (sniffed PNG, JPEG, GIF or WebP) or `file` | AC-56 |
| `content_type` | text | null until `ready`; the sniffed MIME type for images, `application/octet-stream` otherwise | AC-56 |
| `status` | text | `pending` (row made, bytes may be missing) → `ready` (bytes present at the declared size and sniffed) → `attached` (claimed by a message). `check (status <> 'attached' or message_id is not null)` | AC-55 |
| `storage_path` | text | not null, unique; `{workspace_id}/{channel_id}/{id}` in the private bucket `attachments` | AC-57 |
| `created_at` | timestamptz | not null default `now()`; the sweep's clock | |

Indexes: `(message_id) where message_id is not null` for the per-message read; `(created_at) where status <> 'attached'` for the sweep; `(uploader_id) where status <> 'attached'` for the 30-upload cap.

`attachment_cleanup (storage_path text primary key, queued_at timestamptz default now())`: object paths whose row is gone and whose bytes still need removing from Storage. RLS on with no policy; no grant to `authenticated`. Written by `delete_message`, `discard_attachment` and `sweep_attachments`; drained by `finish_attachment_cleanup` after the route has removed the objects.

The bucket `attachments` is created by the migration: private, 26214400 bytes. `storage.objects` has RLS on and no policy for `anon` or `authenticated`.

### 4.7f `user_status` (Slice 13, AC-58)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK, `references profile on delete cascade` | AC-58 |
| `emoji` | text | not null, 1 to 32 characters (the API checks it is one emoji) | AC-58 |
| `text` | text | not null default `''`, at most 100 characters | AC-58 |
| `clear_at` | timestamptz | null = doesn't clear; otherwise the end, which `set_status` requires to be in the future and at most 8 days away | AC-58 |
| `updated_at` | timestamptz | not null default `now()` | |

One row per person, whatever the number of workspaces. A row in force is `clear_at is null or clear_at > now()`; no job deletes expired rows (RLS hides them, `set_status` replaces them), as for `do_not_disturb`.

### 4.7g `message_pin` (Slice 13, AC-60)

| Column | Type | Rules | AC |
|---|---|---|---|
| `message_id` | uuid | PK, `references message on delete cascade`: a message is pinned once | AC-60 |
| `channel_id` | uuid | not null, `references channel on delete cascade`; copied from the message so RLS is one helper call | AC-60 |
| `pinned_by` | uuid | not null, `references profile` | AC-60 |
| `created_at` | timestamptz | not null default `now()` | |

Index: `(channel_id, created_at desc)`. At most 100 per channel or conversation (`pin_message`). Only top-level, live messages of kind `user`. A trigger on `message` deletes the pin when `deleted_at` is set.

### 4.7h `saved_message` (Slice 13, AC-61)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK part, `references profile on delete cascade` | AC-61 |
| `message_id` | uuid | PK part, `references message on delete cascade` | AC-61 |
| `channel_id` | uuid | not null, `references channel on delete cascade`; copied from the message so RLS is one helper call | AC-61 |
| `created_at` | timestamptz | not null default `now()`; the list's order | |

Index: `(user_id, created_at desc)`. At most 500 per person (`save_message`). Replies can be saved. The same `message` trigger deletes the rows of a deleted message; a row whose channel the owner can no longer read stays but is invisible (§6) and shows again if access returns.

### 4.7i `dnd_schedule` (Slice 14, AC-67)

| Column | Type | Rules |
|---|---|---|
| `user_id` | uuid | PK, `references profile on delete cascade` |
| `enabled` | boolean | not null |
| `days` | smallint[] | values 0 (Sunday) to 6, no duplicates, at least one when enabled |
| `start_minute`, `end_minute` | smallint | minutes after midnight, 0 to 1439, different; a window with `end < start` crosses midnight and belongs to its start day |
| `updated_at` | timestamptz | |

Evaluated by clients in the person's `profile.time_zone` (Q-S14-15; `src/lib/settings/schedule.ts`). RLS as `do_not_disturb`: the person and anyone who can see the profile (`private.can_see_person`); SELECT-only grant; written by `set_dnd_schedule`; its changes send `dnd.changed` (§7.2).

### 4.7j `sidebar_section` (Slice 17, AC-83, AC-85, ADR-0024)

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | default `gen_random_uuid()` | |
| `user_id` | uuid | not null, `references profile on delete cascade`; the owner | AC-85 |
| `workspace_id` | uuid | not null, `references workspace on delete cascade` | AC-85 |
| `name` | text | not null, 1 to 40 characters, trimmed, no control characters | AC-85 |
| `collapsed` | boolean | not null default false | AC-83 |
| `created_at` | timestamptz | not null default `now()`; the sidebar's order | |

Unique `(user_id, workspace_id, lower(name))`: names are unique per person and workspace regardless of case. Unique `(id, user_id)` is the target of `sidebar_placement`'s foreign key. At most 20 per person and workspace (`create_sidebar_section`, under an advisory lock per person and workspace). Index `(user_id, workspace_id, created_at)`.

### 4.7k `sidebar_star` (Slice 17, AC-84)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK part, `references profile on delete cascade` | AC-84 |
| `channel_id` | uuid | PK part, `references channel on delete cascade`; a channel or a direct message | AC-84 |
| `created_at` | timestamptz | not null default `now()` | |

### 4.7l `sidebar_placement` (Slice 17, AC-85)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK part, `references profile on delete cascade` | AC-85 |
| `channel_id` | uuid | PK part, `references channel on delete cascade`; a channel or a direct message | AC-85 |
| `section_id` | uuid | not null; `(section_id, user_id) references sidebar_section (id, user_id) on delete cascade`, so it names only its owner's section and deleting the section puts the conversation back in Channels or Direct messages | AC-85 |
| `created_at` | timestamptz | not null default `now()` | |

One section per conversation. Index `(section_id)`. A starred conversation shows in Starred whatever its placement (Q-S17-4).

### 4.7m `sidebar_collapsed` (Slice 17, AC-83)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK part, `references profile on delete cascade` | AC-83 |
| `workspace_id` | uuid | PK part, `references workspace on delete cascade` | AC-83 |
| `section` | text | PK part, `starred`, `channels` or `dms` | AC-83 |
| `created_at` | timestamptz | not null default `now()` | |

A row means that built-in section is collapsed; a personal section keeps its own `collapsed` flag. No trigger removes stars or placements when the person leaves a conversation: RLS hides them while the conversation can't be read, and they show again if access returns, as for `saved_message` (Q-S17-5).

### 4.7n `thread_follow` (Slice 18, AC-87, AC-90, ADR-0026)

| Column | Type | Rules | AC |
|---|---|---|---|
| `user_id` | uuid | PK part, `references profile on delete cascade` | AC-90 |
| `message_id` | uuid | PK part, `references message on delete cascade`: the thread's parent, a top-level message | AC-90 |
| `channel_id` | uuid | not null, `references channel on delete cascade`; copied from the message so RLS is one helper call | AC-21 |
| `following` | boolean | not null default true; false is an explicit unfollow, kept so a later reply by someone else doesn't follow the starter again (Q-S18-3) | AC-90 |
| `last_read_seq` | bigint | not null default 0, `>= 0`; the highest reply seq the person has read in this thread | AC-87 |
| `updated_at` | timestamptz | not null default `now()` | |

Indexes: `(user_id) where following`, `(message_id) where following`. Written only by triggers and write functions (FF-5):
- `thread_follow_on_reply` (`message` insert of a reply): the replier follows (again, after an unfollow) with the thread read up to their reply; the thread's starter follows unless they have a row already.
- `thread_follow_on_mention` (`message_mention` insert): a person mentioned in a reply follows its thread (again, after an unfollow); one mentioned in a top-level message follows it unless they have a row.
- `set_thread_follow` (explicit follow or unfollow), `mark_thread_read` (§5).
- Backfill in the migration: every starter of a thread with replies and every replier, read up to the thread's newest reply (Q-S18-4).

A row whose channel the person can no longer read stays but is invisible (§6) and shows again if access returns, as `saved_message`. Changes send `thread.changed` (§7.2).
### 4.7o `scheduled_message` (Slice 19, AC-93, ADR-0025)

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | | |
| `author_id` | uuid | not null, references `profile` on delete cascade | AC-93 |
| `workspace_id`, `channel_id` | uuid | not null, references `workspace`, `channel` (cascade) | AC-93 |
| `parent_id` | uuid | a thread reply's parent (top level, same channel), checked when scheduling and again by `post_message` | AC-20 |
| `body` | text | 1 to 4,000 characters; the stored form with `<@id>` mention tokens | AC-41 |
| `request_id` | uuid | not null; `unique (author_id, request_id)`: a repeated schedule request makes nothing new | AC-31 |
| `client_msg_id` | uuid | not null default `gen_random_uuid()`: the post's id, fixed here so a retried run can't post twice | AC-31 |
| `send_at` | timestamptz | not null; after now and at most 120 days away (`schedule_message`, `update_scheduled_message`) | AC-93 |
| `status` | text | `pending` (default), `sent` or `failed` | AC-93 |
| `failure_code` | text | the `post_message` code that stopped it; set exactly when `failed` (check) | AC-93 |
| `message_id` | uuid | the posted message, references `message` on delete set null | AC-93 |
| `attempts` | int | runs that tried it (a `rate_limited` run leaves it pending) | |
| `created_at`, `updated_at`, `sent_at` | timestamptz | `sent_at` set exactly when `sent` (check) | |

Indexes: `(send_at) where status = 'pending'` for the timer, `(author_id, send_at)` for SCR-21. At most 100 `pending` per person (Q-S19-3). The timer deletes `sent` rows older than 30 days.

### 4.7p `reminder` (Slice 19, AC-94, ADR-0025)

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | | |
| `user_id` | uuid | not null, references `profile` on delete cascade | AC-94 |
| `message_id` | uuid | not null, references `message` on delete cascade | AC-94 |
| `channel_id`, `workspace_id` | uuid | not null; copied from the message so RLS is one helper call (as `saved_message`) | AC-94 |
| `remind_at` | timestamptz | not null; after now and at most 120 days away | AC-94 |
| `status` | text | `pending` (default) or `fired`; `fired_at` set exactly when `fired` (check) | AC-94 |
| `read_at` | timestamptz | set when the Activity item is opened | AC-51, AC-94 |
| `created_at` | timestamptz | | |

`unique (user_id, message_id) where status = 'pending'`: setting a reminder again on the same message moves it (Q-S19-6). Indexes: `(remind_at) where status = 'pending'`, `(user_id, fired_at desc, id desc) where status = 'fired'`. At most 100 `pending` per person. A due reminder whose owner can't read the message any more, or whose message was deleted, is **deleted** by the timer without notice (AC-94). Fired rows older than 30 days are deleted.

### 4.8 `message_revision`

| Column | Type | Rules |
|---|---|---|
| `id` | uuid PK | |
| `message_id` | uuid | `references message` |
| `body` | text | the text before this edit or delete |
| `editor_id` | uuid | |
| `created_at` | timestamptz | |

Not readable by users in the MVP (ADR-0007).

### 4.9 `join_request`

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | | |
| `channel_id` | uuid | not null, `references channel` | AC-32 |
| `workspace_id` | uuid | not null | |
| `requester_id` | uuid | not null, `references profile` | AC-32 |
| `status` | join_request_status | not null default `pending` | AC-33 |
| `decided_by` | uuid | | AC-33 |
| `decided_at` | timestamptz | | AC-33 |
| `created_at` | timestamptz | | |
| `expires_at` | timestamptz | not null default `now() + interval '14 days'` | AC-34 |

- `unique (channel_id, requester_id) where status = 'pending'`: one pending request (AC-32).
- Indexes: `(channel_id) where status = 'pending'` (Requests list and count), `(requester_id, created_at desc)` (rate limit, cooldown).
- Expiry is applied lazily: functions and reads treat `pending` past `expires_at` as `expired` (lists and counts leave it out, deciding it is `join_request_expired`, a new request is allowed), and `request_join` / `decide_join_request` set the stored status to `expired` when they meet one. There is no scheduled job: `pg_cron` isn't enabled (`docs/plans/slice-7.md` Q-S7-9).
- When the requester becomes a channel member by another path ("Add people", an admin's join), a trigger on `channel_member` insert sets their pending request to `cancelled` (Q-S7-5).

### 4.10 `invitation` and `invitation_channel`

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | | |
| `workspace_id` | uuid | not null | AC-28 |
| `email` | text | not null, stored lowercase | AC-28 |
| `role` | workspace_role | `member` or `guest` (admins are promoted later, not invited as admins) | AC-28 |
| `invited_by` | uuid | not null | RULE-2 |
| `token_hash` | bytea | not null, SHA-256 of the link token; **not selectable by users** | |
| `status` | invitation_status | not null default `pending` | AC-30 |
| `expires_at` | timestamptz | not null default `now() + interval '7 days'` | RULE-7, AC-30 |
| `accepted_at` | timestamptz | | |
| `created_at` | timestamptz | | |

- `unique (workspace_id, email) where status = 'pending'`.
- `invitation_channel (invitation_id, channel_id)`, PK on both. A guest invitation needs at least one row (AC-29), checked in `create_invitation`.
- Slice 15: `invite_link_id uuid null references channel_invite_link` (expand only). Set when the invitation was requested through an invite link (AC-76); its one `invitation_channel` row is the link's channel, for either role.

### 4.10a `channel_invite_link` (Slice 15, AC-73 to AC-77, ADR-0022)

| Column | Type | Rules | AC |
|---|---|---|---|
| `id` | uuid PK | | |
| `workspace_id` | uuid | not null, references `workspace` | AC-73 |
| `channel_id` | uuid | not null, references `channel`; a live channel with `kind = 'channel'`, checked in `create_invite_link` | AC-73 |
| `role` | workspace_role | not null default `guest`; `member` or `guest` (check). Applies only to people new to the workspace | AC-73, AC-75 |
| `token_hash` | bytea | not null, unique, SHA-256 of the link token; **not selectable by users** | AC-73 |
| `created_by` | uuid | not null | AC-74 |
| `created_at` | timestamptz | not null default `now()` | AC-74 |
| `expires_at` | timestamptz | not null; `created_at` + 1, 7 or 30 days | AC-73, AC-77 |
| `max_uses` | int | null (no limit) or 1 to 500 (check) | AC-73, AC-77 |
| `use_count` | int | not null default 0; at most `max_uses` (check) | AC-74 |
| `revoked_at`, `revoked_by` | timestamptz, uuid | null until revoked | AC-74 |

- A link is **active** when `revoked_at is null and expires_at > now() and (max_uses is null or use_count < max_uses)`. There's no job; the state is worked out when it's read (as join requests, Q-S7-9).
- Index on `(channel_id) where revoked_at is null` for the admin list.

### 4.11 `audit_event`

Schema as in ADR-0005. Append-only: RLS on with no policies, `UPDATE`, `DELETE` and `TRUNCATE` revoked, and a `before update or delete` trigger that raises. Index: `(workspace_id, occurred_at desc)`, `(channel_id, occurred_at desc)`.

---

## 5. Write functions

All are `security definer`, `set search_path = ''`, `EXECUTE` granted to `service_role` only. Each takes `p_actor uuid` (from the verified session in the route handler) and returns `jsonb`: either `{ "ok": true, ... }` or `{ "ok": false, "code": "<error code>" }`. They **return** errors rather than raise them, so the route handler can audit a denial and map the code to HTTP (ADR-0004).

| Function | Does | Checks | Audit | AC |
|---|---|---|---|---|
| `create_workspace(actor, name)` | Creates workspace; actor becomes `admin` | — | — | AC-04, AC-39 |
| `create_channel(actor, ws, name, visibility, topic)` | Creates channel; creator becomes member | Role is member or admin; name rule and uniqueness; ≤ 200 channels | `channel.created` | AC-05, AC-35 |
| `update_channel_topic(actor, channel, topic)` | Sets topic; when it changed (or was cleared), inserts the system line in the same transaction (Slice 13, Q-S13-16) | Channel member; not a guest (`forbidden_role`); not a direct message (`forbidden_role`, or `channel_not_found` for a non-participant); at most 250 characters (`validation_failed`) | — (denials audited by the route as `channel.topic_denied`) | AC-11, AC-45, AC-64 |
| `join_channel(actor, channel)` | Adds actor | Public: member or admin role. Private: admin only. A direct message is never joinable: `channel_not_found` unless the actor is in it (then `already_member`) | Private: `channel.admin_joined` | AC-06, AC-14 (6), AC-45 |
| `leave_channel(actor, channel)` | Removes actor. A `group_dm` whose last participant leaves is soft-deleted | Is a member; a one-to-one can't be left (`forbidden_role`) | `channel.left`; `dm.left` for a group DM | AC-10, AC-15, AC-43 |
| `add_channel_member(actor, channel, user)` | Adds a workspace member | Actor is a channel member (private) or admin; target is a workspace member; a guest target must already have been invited to this channel (J-05 X2). Never for a direct message: `channel_not_found` unless the actor is in it, then `forbidden_role` (use `add_dm_participants`) | `channel.member_added` | AC-08, AC-45 |
| `remove_channel_member(actor, channel, user)` | Removes someone else | Admin only (assumption: no AC names who may remove; J-07 X6 needs it to exist) | `channel.member_removed` | AC-14 (1) |
| `post_message(actor, channel, parent, body, client_msg_id, attachments uuid[] default '{}')` | Inserts message; next `seq`; mentions; parent `reply_count` | Channel member; parent is top level, in the same channel and not deleted; ≤ 4,000 chars; ≤ 10 messages per 10 s; same `client_msg_id` returns the existing row (before attachments are looked at). Slice 12: at most 10 attachment ids (`too_many_files`); each is the actor's, `ready`, unattached, in this channel and its object exists at the declared size (`attachment_not_found` / `attachment_not_ready`); an empty body needs at least one; a parent that is a system line is `invalid_parent`. It has no `kind` parameter: it always writes `user` | — (denials audited by the route handler) | AC-13, AC-14, AC-20, AC-22, AC-31, AC-41, AC-55 |
| `edit_message(actor, message, body)` | Revision row; new body; `edited_at`; new `change_seq`; mentions re-derived | Author; not deleted; not a system line (`forbidden_role`); body not empty unless the message has attachments | — | AC-18, AC-55 |
| `delete_message(actor, message)` | Revision row; Slice 13: also deletes the message's pins and saved rows (trigger); a system line can't be deleted (`forbidden_role`); `deleted_at`; body blanked; new `change_seq`; parent `reply_count`; Slice 12: deletes the message's `attachment` rows and queues their objects in `attachment_cleanup` | Author | — | AC-18, AC-36, AC-57 |
| `mark_read(actor, channel, seq)` | `last_read_seq = greatest(current, least(seq, channel.last_seq))`: only forward, never past the channel's counter (Q-S6-3) | Member; `seq >= 0` | — (denials audited by the route handler as `channel.read_denied`, Q-S6-4) | AC-27 |
| `mark_mentions_seen(actor, message_ids[])` | Sets `seen_at` | Mentions belong to actor | — | AC-23 |
| `add_reaction(actor, message, emoji, request_id)` | Inserts the reaction (idempotent: `changed: false` when it exists) | Message exists and isn't deleted and the actor can read its channel (else `message_not_found`); actor is a channel member (`not_a_member`); emoji 1–32 characters (`validation_failed`); ≤ 20 distinct emoji on the message (`limit_reached`) | — (denials audited by the route handler as `reaction.denied`, Q-S8-6) | AC-46 |
| `remove_reaction(actor, message, emoji)` | Deletes the actor's own reaction (idempotent) | Same visibility and membership checks | — | AC-46 |
| `request_join(actor, channel, request_id)` | Creates pending request | Not a direct message (`channel_not_found`, even for admins; `already_member` for a participant); workspace role member or admin (not guest: `channel_not_found`); private channel (`forbidden_role`); not a member; no pending request; last decline ≥ 7 days ago (`request_cooldown` + `retryAfter`); ≤ 10 requests per user per hour (`rate_limited` + `retryAfter`) | `join_request.created` | AC-32, AC-33 |
| `decide_join_request(actor, request, approve, request_id)` | Approves (adds member through `add_channel_member`) or declines | Actor is a channel member and not a guest; request still pending (`join_request_not_found`) and not expired (`join_request_expired`) | `join_request.approved` / `declined` (+ `channel.member_added`) | AC-33, AC-34, AC-14 (5) |
| `start_dm(actor, ws, users[], request_id)` | One other person: the existing one-to-one, or a new `dm` (`created: false` / `true`; unique `dm_key`, `on conflict do nothing`). 2 to 7 others: a new `group_dm`. Every participant becomes a member | Actor is in the workspace (`workspace_not_found`); 1 to 7 distinct people other than the actor (`validation_failed`); `private.may_message` for each person, and for every pair that includes a guest in a group (`channel_not_found`) | `dm.created` (new only) | AC-42, AC-43, AC-44 |
| `add_dm_participants(actor, channel, users[], request_id)` | Adds people to a `group_dm` | Actor is a participant (else `channel_not_found`, admins included); the conversation is a group (`forbidden_role` for a one-to-one); pair rule for each new person against everyone present (`channel_not_found`); already in (`already_member`); ≤ 8 in all (`limit_reached`) | `dm.participant_added` per person | AC-43, AC-44 |
| `create_attachment(actor, channel, name, size, declared_type)` | Inserts a `pending` row with its `storage_path` | Actor is a channel member or DM participant (as `post_message`: `channel_not_found`, `not_a_member`); size 1 to 26214400 (`file_too_large`, `validation_failed`); fewer than 30 unattached uploads (`limit_reached`; at the cap the actor's own unattached uploads over an hour old are discarded and queued first) | — (the route audits denials as `attachment.denied`) | AC-55 |
| `complete_attachment(actor, attachment, kind, content_type)` | Marks the actor's `pending` or `ready` row `ready` with the sniffed kind | Row is the actor's and unattached (`attachment_not_found`); the object exists at the declared size (`attachment_not_ready`). The route sniffs the bytes first | — | AC-55, AC-56 |
| `discard_attachment(actor, attachment)` | Deletes the actor's unattached row and queues its object | Row is the actor's and not attached | — | AC-55 |
| `sweep_attachments(older_than interval default '24 hours', limit int default 50)` | Deletes unattached rows older than the interval, queues their objects, and returns up to `limit` queued paths | — | — | AC-57 |
| `finish_attachment_cleanup(paths text[])` | Deletes the queue rows for objects the route has removed | — | — | AC-57 |
| `update_profile(actor, patch jsonb)` | Applies `title` and/or `timeZone` from the patch (a missing key is unchanged; null or an empty title clears it); returns the stored values | Title trimmed, at most 80 characters, no control characters; time zone null or a name in `pg_timezone_names` (`validation_failed`) | — | AC-59 |
| `set_status(actor, emoji, text, clear_at)` | Upserts the actor's `user_status` | Emoji 1 to 32 characters, text at most 100 (`validation_failed`); `clear_at` null, or after now and at most 8 days away | — | AC-58 |
| `clear_status(actor)` | Deletes the actor's row (idempotent) | — | — | AC-58 |
| `pin_message(actor, message)` | Inserts the pin (idempotent: `changed: false` when pinned) | Message exists, isn't deleted, isn't a system line and the actor can read its channel (`message_not_found`); actor is a channel member or DM participant (`not_a_member`); top level (`validation_failed`); fewer than 100 pins in the conversation (`limit_reached`) | — (denials audited by the route as `pin.denied`) | AC-60 |
| `unpin_message(actor, message)` | Deletes the pin (idempotent) | Same visibility and membership checks | — | AC-60 |
| `save_message(actor, message)` | Inserts the actor's saved row (idempotent) | Message exists, isn't deleted, isn't a system line and the actor can read its channel (`message_not_found`); fewer than 500 saved (`limit_reached`) | — (denials audited by the route as `saved.denied`) | AC-61 |
| `unsave_message(actor, message)` | Deletes the actor's own row (idempotent; no readability check, so a person can always clear what they saved) | — | — | AC-61 |
| `mark_activity_read(actor, message_ids[])` | Inserts `activity_read` rows (idempotent) for the messages the actor can read; ignores the rest and the first 100 are used | Only messages the actor can read (`private.actor_can_read_channel`) | — (nothing is refused) | AC-51 |
| `set_thread_follow(actor, message, following)` (Slice 18) | Inserts or updates the actor's `thread_follow` row (idempotent: `changed`). Following starts the thread read up to its newest reply (Q-S18-5) | The message exists and the actor can read its channel (`message_not_found`, admins outside a private channel or DM too); kind `user`, and not deleted unless it has replies (`message_not_found`); top level (`validation_failed`); `following` not null (`validation_failed`) | — (denials audited by the route as `thread.follow_denied`) | AC-90 |
| `mark_thread_read(actor, message)` (Slice 18) | Moves the actor's following row's `last_read_seq` up to the thread's newest reply (`changed`) | Only a row the actor has, is following and can still read; anything else is ignored | — (nothing is refused) | AC-87 |
| `mark_unread(actor, message)` (Slice 18) | Sets `last_read_seq` to the message's seq minus one, back or forward; returns `channelId`, `lastReadSeq` | The actor can read the channel (`message_not_found`); a live message of kind `user` (`message_not_found`); top level (`validation_failed`); the actor is a member (`not_a_member`) | — (denials audited by the route as `message.unread_denied`) | AC-88 |
| `mark_conversations_read(actor, ws, channels[], seqs[])` (Slice 18) | For each conversation the actor is in: `last_read_seq = greatest(current, least(seq, channel.last_seq))`, and the actor's unseen mentions in its top-level messages up to that seq are marked seen; returns `marked` | The actor is in the workspace (`workspace_not_found`); lists of equal length, at most 500, seqs `>= 0` (`validation_failed`); conversations the actor isn't in, or of another workspace, are ignored | — | AC-86, AC-23 |
| `set_channel_mute(actor, channel, muted)` | Inserts or deletes the actor's `channel_mute` row (idempotent: `changed`) | The channel exists and the actor can read it (else `channel_not_found`, for a direct message too); the actor is a member of it (`not_a_member`) | — (denials audited by the route handler as `channel.mute_denied`) | AC-53 |
| `set_dnd(actor, until)` | Upserts the actor's `do_not_disturb` row | `until` null, or after now and at most 72 hours away (`validation_failed`) | — | AC-54 |
| `clear_dnd(actor)` | Deletes the actor's row (idempotent) | — | — | AC-54 |
| `update_profile(actor, patch)` | Slice 14: patch may also hold `displayName` (trimmed, 1 to 80, no control characters) | `validation_failed` | — | AC-66 |
| `set_avatar(actor, path)` / `clear_avatar(actor)` | Sets or clears `avatar_path` and bumps `avatar_updated_at`; returns the previous path for the route to delete | path starts with the actor's id | — | AC-66 |
| `update_preferences(actor, patch)` | Writes `theme`, `density`, `notify_*` | values in their sets (`validation_failed`) | — | AC-67, AC-68 |
| `set_dnd_schedule(actor, patch)` | Upserts the actor's `dnd_schedule` | shape in §4.7i (`validation_failed`) | — | AC-67 |
| `rename_workspace(actor, ws, name, request_id)` | Renames | Actor is admin (`forbidden_role`); 1 to 80 characters after trimming | `workspace.renamed` | AC-70 |
| `set_member_role(actor, ws, user, role, request_id)` | Changes member to admin or back | Actor is admin; target is a member or admin of the workspace (not a guest, not deactivated); locks the workspace's admin set, then refuses a change that leaves no admin (`last_admin`) | `member.role_changed` | AC-71 |
| `set_member_status(actor, ws, user, active, request_id)` | Deactivates (moves `workspace_member` and `channel_member` rows aside, cancels the person's pending join requests, clears `last_workspace_id`, sends `access.changed`) or reactivates (moves them back; cap of 500) | Actor is admin; not oneself when deactivating; same lock and `last_admin` rule | `member.deactivated`, `member.reactivated` | AC-71 |
| `touch_member(actor, ws)` | Sets `last_active_at` when older than 5 minutes; returns the role | Actor is an active member | — | AC-71 |
| `list_members(actor, ws, q)` | Everyone in the workspace, with email (from `auth.users`), role, status, last active; matches name or email; service role only | Actor is admin | — | AC-71 |
| `create_invitation(actor, ws, email, role, channel_ids[], token_hash)` | Creates invitation | Actor is admin; not already a member; guest has ≥ 1 channel, each a live **`kind = 'channel'`** channel (a DM can't be named, ADR-0017) | `invitation.created` | RULE-2, AC-28, AC-29 |
| `resend_invitation(actor, invitation, token_hash)` | Revokes old, creates new with a fresh 7-day expiry | Actor is admin | `invitation.resent` | AC-30 |
| `accept_invitation(user, token_hash)` | Adds workspace member and a channel member for every `invitation_channel` row (Slice 15: for any role, not only guests). For an invitation with `invite_link_id`, locks the link and counts one use | Pending, not expired, email matches the user's; Slice 15: a link invitation's link isn't revoked or used up (`invite_link_expired`) | `invitation.accepted`; `invite_link.redeemed` (`via: invitation`) | AC-28, AC-30, AC-38, AC-76 |
| `create_invite_link(actor, channel, role, expires_in_days, max_uses, token_hash, request_id)` (Slice 15) | Creates a link | Actor is an admin of the channel's workspace (`forbidden_role`); live channel with `kind = 'channel'` (`channel_not_found`); `role` in `member`, `guest`; `expires_in_days` in 1, 7, 30 and `max_uses` null or 1 to 500 (`validation_failed`); 50 per workspace per hour (`rate_limited`) | `invite_link.created` | AC-73 |
| `revoke_invite_link(actor, link, request_id)` (Slice 15) | Sets `revoked_at`, `revoked_by`; revokes the link's pending invitations in the same transaction. Revoking a revoked link is a no-op success | Actor is an admin of the link's workspace (`forbidden_role`); unknown link `invite_link_not_found` | `invite_link.revoked` | AC-74 |
| `invite_link_lookup(token_hash, actor)` (Slice 15; `actor` may be null) | Returns `workspaceName`, `channelName`, `visibility`, `role`, and for a signed-in actor `inWorkspace`, `inChannel` | Unknown or revoked `invite_link_not_found`; expired or used up `invite_link_expired`; nothing about the channel is returned for either | — | AC-75, AC-77 |
| `redeem_invite_link(actor, token_hash, request_id)` (Slice 15) | Locks the link (`for update`). Already in the channel: returns it, no use counted. In the workspace: adds the channel member. Not in the workspace: adds a `workspace_member` with the link's role, then the channel member. Counts one use | Link active (404 / 410 codes as above); actor not deactivated in that workspace (`member_deactivated`); 500-member cap when joining the workspace (`limit_reached`) | `invite_link.redeemed` (`via: direct`); `channel.member_added` is not written (the link row is the record) | AC-75, AC-76, AC-77 |
| `request_link_invitation(token_hash, email, invitation_token_hash, request_id)` (Slice 15; no actor, called for a signed-out person) | Creates an `invitation` (`invite_link_id`, the link's role, `invited_by` = the link's creator, one `invitation_channel` row for the link's channel) and returns `{ ok, send }`. `send` is false, and nothing is created, when the email already belongs to a member of the workspace, a deactivated one, or has a pending invitation from an admin; or when this link sent to this email less than 10 minutes ago. A pending invitation from a link is replaced (revoked, then a new one) | Link active (404 / 410); 100 requests per link per hour (ADR-0030) and the invitation limit (`rate_limited`) | `invitation.created` (`metadata.inviteLinkId`) when `send` | AC-76, AC-77 |
| `set_sidebar_star(actor, channel, starred)` (Slice 17) | Inserts or deletes the actor's `sidebar_star` row (idempotent: `changed`) | The actor can read the conversation (`channel_not_found`, admins included for a DM they aren't in) and is in it (`not_a_member`) | — (the route audits denials as `sidebar.denied`) | AC-84 |
| `create_sidebar_section(actor, ws, name)` (Slice 17) | Creates a personal section; returns `{ id, name, collapsed }` | Actor is in the workspace (`workspace_not_found`); name trimmed, 1 to 40, no control characters (`validation_failed`); not one of the actor's names in this workspace in any case (`section_name_taken`); fewer than 20 (`limit_reached`), under an advisory lock per person and workspace | — (denials: `sidebar.denied`) | AC-85 |
| `rename_sidebar_section(actor, section, name)` (Slice 17) | Renames it | The actor's own section in a workspace they're still in (`section_not_found`); the name rules above, ignoring the section itself | — | AC-85 |
| `delete_sidebar_section(actor, section)` (Slice 17) | Deletes it; its placements cascade, so its conversations return to Channels or Direct messages | `section_not_found` as above | — | AC-85 |
| `move_to_sidebar_section(actor, channel, section)` (Slice 17) | Upserts the actor's `sidebar_placement`; `section` null deletes it (idempotent: `changed`) | As `set_sidebar_star` for the conversation; the section is the actor's, in the conversation's workspace (`section_not_found`) | — | AC-85 |
| `set_sidebar_collapsed(actor, ws, section, collapsed)` (Slice 17) | `starred`, `channels`, `dms`: inserts or deletes the `sidebar_collapsed` row; a section id: sets its `collapsed` (idempotent: `changed`) | Actor is in the workspace (`workspace_not_found`); any other value, or a section that isn't the actor's in this workspace, `section_not_found` | — | AC-83 |
| `schedule_message(actor, channel, parent, body, send_at, request_id)` (Slice 19) | Inserts a `pending` row (a repeated `request_id` returns it: `created: false`) | The same membership answer as `post_message` (`channel_not_found`, `not_a_member`); parent as `post_message` (`invalid_parent`); body not blank (`validation_failed`), ≤ 4,000 (`message_too_long`); `send_at` after now and ≤ 120 days (`validation_failed`); < 100 pending per person (`limit_reached`) | — (the route audits denials as `scheduled.denied`) | AC-93 |
| `update_scheduled_message(actor, id, body, send_at)` (Slice 19) | Edits the text and/or the time (null leaves it) | The author's row (`scheduled_not_found`); still `pending` (`scheduled_not_pending`); same text and time checks | — (route: `scheduled.denied`) | AC-93 |
| `send_scheduled_now(actor, id)` (Slice 19) | Locks the row and posts it through `post_message` as the author; a sent row returns its message (`created: false`) | The author's row (`scheduled_not_found`); a `failed` row can only be deleted (`scheduled_not_pending`); every `post_message` check, now: a refusal marks the row `failed` with the code and returns it | — (route: `scheduled.denied`) | AC-93 |
| `delete_scheduled_message(actor, id)` (Slice 19) | Deletes a `pending` or `failed` row | The author's row (`scheduled_not_found`); not `sent` (`scheduled_not_pending`) | — | AC-93 |
| `set_reminder(actor, message, remind_at)` (Slice 19) | Inserts a `pending` reminder, or moves the actor's pending one on that message (`created: false`) | A live user message the actor can read (`message_not_found`); time after now, ≤ 120 days (`validation_failed`); < 100 pending (`limit_reached`) | — (route: `reminder.denied`) | AC-94 |
| `cancel_reminder(actor, id)` (Slice 19) | Deletes the actor's own reminder (idempotent: `changed`) | — | — | AC-94 |
| `mark_reminders_read(actor, ids[])` (Slice 19) | Sets `read_at` on the actor's own fired reminders (first 100) | — | — | AC-94 |
| `run_timers(limit default 200)` (Slice 19, ADR-0025; pg_cron every minute) | Due scheduled messages (`for update skip locked`, one subtransaction each) are posted with `post_message` as the author: `sent`, `failed` with the code, or left `pending` on `rate_limited`. Due reminders fire (`reminder.fired`) if the owner can still read a live message, otherwise are deleted. Deletes sent and fired rows older than 30 days. Returns counts | Exactly the checks of `post_message`, at send time | — | AC-93, AC-94 |
| `channel_preview(actor, channel)` | Returns what the actor may see of one channel (ADR-0004 A12 table) | Guest or outsider without access → `channel_not_found` | — | AC-07, AC-37 |

Read helpers callable by `authenticated` (`security invoker`, so RLS applies):

| Function | Returns | AC |
|---|---|---|
| `sidebar_state(ws)` | Per **channel** (`kind = 'channel'`) the caller belongs to: id, name, visibility, unread count (system lines don't count, Slice 13), unseen mention count | AC-12, AC-23, AC-26 |
| `dm_state(ws)` | Per direct message the caller is in, most recent activity first: id, kind, unread count, unseen mention count, the other participants (id, display name, avatar colour, role) | AC-23, AC-26, AC-45 |
| `dm_candidates(ws, prefix)` | People the caller may message (`private.may_message`), name starts with prefix, max 20 | AC-42, AC-44 |
| `mention_candidates(channel, prefix)` | Channel members whose name starts with prefix, max 8 | AC-22, AC-21 |
| `search_messages(ws, words, phrases, prefix, in, authors, before_at, before_id, limit)` | Messages and thread replies in the workspace whose current text matches, newest first (keyset on `(created_at, id)`), max 51. **`security definer`, `authenticated` only**: it lists the channels `private.can_read_channel` allows for `auth.uid()` and searches only those (see §6); no actor argument. Returns ids, body, times, channel name (channels only), kind and visibility, not author names (read under `profile` RLS) | AC-48, AC-07, AC-21, AC-45 |
| `activity_feed(ws, before_at, before_id, limit, unread_only)` | The caller's activity items in a workspace (Q-S11-1 to Q-S11-4): mentions of them, top-level messages in their conversations, replies in threads they follow (`thread_follow`, Slice 18, AC-90; before it, threads they started or replied in); not their own, not deleted, the last 30 days, newest first (keyset on `(created_at, id)`). Returns the message's id, channel, parent, kind (`mention`, `dm`, `reply`), body, author, time, the channel's name, kind and visibility, `muted` and `unread`. **`security invoker`**: `message`, `channel` and `message_mention` are read under the caller's RLS, so what they can't read isn't listed | AC-51, AC-07, AC-21, AC-45 |
| `activity_unread_count(ws)` | How many feed items are unread (counted up to 100). Unread: not in `activity_read` and, for a mention, `seen_at` null; for a conversation message, newer than `last_read_seq`; for a reply, nothing else. Items of a muted channel or conversation never count unless they are mentions (AC-53) | AC-51, AC-53 |
| `unread_conversations(ws)` (Slice 18) | Per conversation (channel or DM) the caller is in with others' unread top-level messages (system lines and deleted ones don't count, as `sidebar_state`): id, kind, name (channels only), visibility, `last_read_seq`, unread count, unseen mention count, `muted`, the newest unread message's time; most recently active first. Muted ones only with an unseen mention (AC-53). **`security invoker`** | AC-86, AC-53 |
| `followed_threads(ws, before_at, before_id, limit)` (Slice 18) | The threads the caller follows (with replies), most recent reply first (keyset on `(last_reply_at, id)`, max 100): thread id, channel id, kind, name, visibility, `last_reply_at`, reply count, unread count (others' live replies after the row's `last_read_seq`; 0 in a muted channel, Q-S18-8), `muted`. **`security invoker`**: `thread_follow`, `message` and `channel` are read under RLS (AC-21) | AC-87 |
| `thread_unread_count(ws)` (Slice 18) | How many followed threads have unread replies, outside muted channels (counted up to 100) | AC-89 |
| `reminder_feed(ws, before_at, before_id, limit)` (Slice 19) | The caller's fired reminders in a workspace, the last 30 days, for live messages they can read now, newest first (keyset on `(fired_at, id)`, the same cursor shape as `activity_feed`): reminder and message ids, parent, body, author, time, the channel's name, kind and visibility, `unread`. **`security invoker`**. The app merges it with `activity_feed`, which is unchanged | AC-94, AC-51 |
| `reminder_unread_count(ws)` (Slice 19) | Unread items of `reminder_feed` (up to 100); the app adds it to `activity_unread_count` | AC-94 |
| `find_people(ws, q)` | People the caller may message (`private.can_message`) whose name or any word of it starts with `q`, never the caller, max 8 (`security invoker`) | AC-50, AC-44 |

---

## 6. Row-level security

Helpers in `private` (all `stable security definer`, `search_path = ''`, using `auth.uid()`):

| Helper | True when |
|---|---|
| `private.ws_role(ws)` | Returns the caller's role in workspace `ws`, or null |
| `private.is_channel_member(ch)` | Caller has a `channel_member` row for `ch` |
| `private.can_read_channel(ch)` | Channel not deleted, and caller is a member, **or** the channel is public (`kind = 'channel'` only) and the caller's role in its workspace is `member` or `admin`. A direct message therefore reads for its participants alone: no admin branch (AC-45) |
| `private.shares_channel(user)` | Caller and `user` are members of at least one common channel (a direct message counts, so participants can read each other's profile; the pair rule below decides who may start one) |
| `private.may_message(a, b)` | `a` and `b` are different people in one workspace and, if either is a guest, they are members of a common live channel with `kind = 'channel'` (a DM never counts) — AC-44, R2-5 |

**`private.can_see_person(user)` (Slice 14)** is the profile rule without the deactivated exception: the caller is `user`, shares a workspace as a non-guest, or shares a channel. `user_status`, `do_not_disturb` and `dnd_schedule` use it, so a deactivated person's status and hours stop showing while their name stays on past messages.

**Search is not a second rule.** `search_messages` is a `security definer` function because under RLS Postgres can't use the text index (the `@@` operator isn't leakproof; ADR-0018). It calls `private.can_read_channel` for every channel of the workspace and searches only the channels that pass, so it returns a message exactly when the `message` policy would (private channels the caller isn't in, direct messages they aren't part of, admins who aren't members, and channels they left all give nothing). `supabase/tests/search.test.sql` asserts that equivalence for every role. Anything that changes `can_read_channel` changes search with it.

`SELECT` policies for `authenticated` (no other policies exist):

| Table | Readable when | AC |
|---|---|---|
| `profile` | Own row; or `private.shares_channel(id)`; or a common workspace where the caller's role isn't `guest`; or (Slice 14) `private.sees_deactivated(id)`: the person was deactivated in a workspace where the caller is an active non-guest member, or shares a (dormant) channel with them, so past messages keep a name | AC-09 (guests only see people in their channels) |
| `workspace_member_deactivated` | Own row; or the caller is an active `member` or `admin` of that workspace; or a guest who shares a dormant channel with the person (Slice 14) | AC-71 |
| `channel_member_dormant` | never (read only by definer helpers) | AC-71 |
| `dnd_schedule` | `user_id = auth.uid()` or `private.can_see_person(user_id)` (Slice 14: whoever may see the profile; Q-S14-15) | AC-67 |
| `workspace` | `private.ws_role(id) is not null` | |
| `workspace_member` | Caller's role in that workspace isn't `guest`; or own row; or `private.shares_channel(user_id)` | AC-09 |
| `channel` | `private.can_read_channel(id)` (a direct message: its participants only, whatever their role) | AC-07, AC-09, AC-12, AC-45 |
| `channel_member` | `private.can_read_channel(channel_id)` | AC-11 |
| `message` | `private.can_read_channel(channel_id)` | **AC-14**, AC-21, RULE-4 |
| `message_mention` | `user_id = auth.uid() and private.can_read_channel(channel_id)` | AC-23 |
| `message_revision` | never | ADR-0007 |
| `activity_read` | `user_id = auth.uid()` (own rows; the feed itself is limited by `message` RLS) | AC-51 |
| `channel_mute` | `user_id = auth.uid()` and `private.can_read_channel(channel_id)`: the mute list is private to its owner | AC-53 |
| `do_not_disturb` | In force (`until is null or until > now()`) **and** (`user_id = auth.uid()` or the caller can read that person's `profile`): teammates see the mark, guests only for people they share a channel with, outsiders nothing, and only `until` is exposed (Q-S11-14) | AC-54, AC-09 |
| `user_status` | In force (`clear_at is null or clear_at > now()`) **and** (`user_id = auth.uid()` or the caller can read that person's `profile`): the same rule as `do_not_disturb`, so teammates see it, guests only for people they share a channel with, outsiders nothing | AC-58, AC-09 |
| `message_pin` | `private.can_read_channel(channel_id)`: whoever can read the conversation sees its pins | AC-60 |
| `saved_message` | `user_id = auth.uid() and private.can_read_channel(channel_id)`: private to the owner, and a message the owner can no longer read drops out of the list by RLS, not by the UI | AC-61 |
| `sidebar_star`, `sidebar_placement` (Slice 17) | `user_id = auth.uid() and private.can_read_channel(channel_id)`: private to the owner, no admin override, and a conversation the owner can no longer read drops out of every section by RLS (ADR-0024) | AC-84, AC-85 |
| `sidebar_section`, `sidebar_collapsed` (Slice 17) | `user_id = auth.uid() and private.ws_role(workspace_id) is not null`: the owner's own, while they are an active member of the workspace | AC-83, AC-85 |
| `thread_follow` | `user_id = auth.uid() and private.can_read_channel(channel_id)`: private to the person; a thread they can no longer read drops out of the Threads view, its count and Activity by RLS (Slice 18) | AC-87, AC-90, AC-21 |
| `attachment` | `status = 'attached' and private.can_read_channel(channel_id)`: whoever can read the message sees its files; unattached uploads are visible to nobody through the API (the composer shows a local preview) | AC-57 |
| `attachment_cleanup` | never | AC-57 |
| `reaction` | `private.can_read_channel(channel_id)`: whoever can read the message sees who reacted (guests see names under the `profile` rule, Q-S8-16) | AC-46 |
| `join_request` | `requester_id = auth.uid()`, or `private.is_channel_member(channel_id)` and the caller's role in the workspace isn't `guest` (guests can't decide and see only people in their channels: Q-S7-1) | AC-32, AC-33, AC-09 |
| `invitation`, `invitation_channel` | Caller is an admin of the workspace; `token_hash` excluded by column grants | RULE-2 |
| `channel_invite_link` (Slice 15) | `private.ws_role(workspace_id) = 'admin'`; `token_hash` excluded by column grants | AC-74 |
| `scheduled_message` (Slice 19) | `author_id = auth.uid()`: private to the author until it posts (then the message is read under the `message` policy); a `failed` row stays visible to them with its reason | AC-93 |
| `reminder` (Slice 19) | `user_id = auth.uid() and private.can_read_channel(channel_id)`: private, and gone from view when the owner can't read the message | AC-94 |
| `audit_event` | never | ADR-0005 |

A non-member can't learn a private channel's name through `SELECT`. The name and lock shown for AC-07 come only from `channel_preview`, through `GET /api/channels/:id`.

**Grants** (in the first migration and re-asserted in a CI check):
```sql
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;           -- filtered by RLS
revoke select (token_hash) on invitation from authenticated;
revoke select (token_hash) on channel_invite_link from authenticated;   -- Slice 15
revoke execute on all functions in schema public from anon, authenticated;
grant execute on function sidebar_state, mention_candidates to authenticated;
```

---

## 7. Realtime

### 7.1 Topic policies (on `realtime.messages`)

All topics are **private** (clients join with `config: { private: true }`).

| Topic | `SELECT` (listen) when | `INSERT` (send) when |
|---|---|---|
| `channel:{uuid}` | `private.can_read_channel(uuid)` | never (server only) |
| `typing:{uuid}` (uuid = channel id) | `private.can_read_channel(uuid)` | `extension = 'broadcast'` and `private.is_channel_member(uuid)` |
| `user:{uuid}` | `uuid = auth.uid()` | never (server only) |
| `workspace:{uuid}` | `private.ws_role(uuid) is not null` | `extension = 'presence'` and same check |

`dnd.changed` (Slice 11), `status.changed` (Slice 13) and `workspace.renamed` (Slice 14) are sent by the database to `workspace:{uuid}`; clients still can't send there except presence. `user:{uuid}` also carries `activity.created`, `activity.read`, `mute.changed`, `saved.changed`, `access.changed` (Slice 14) and `thread.changed` (Slice 18).

Realtime checks these once, when a client joins a topic (and when its token refreshes), with a probe row that has only `topic` and `extension`. A send policy therefore can't depend on `event` or `payload`; that is why typing has its own topic (ADR-0015).

### 7.2 Triggers that send events

Sent with `realtime.send(payload, event, topic, true)` after the row change. Payloads carry ids only (ADR-0003).

| Trigger on | Event | Topic | Payload |
|---|---|---|---|
| `message` insert | `message.created` | `channel:{channel_id}` | `messageId, parentId, authorId, seq, changeSeq` |
| `message` update (edit, delete, reply count) | `message.updated` / `message.deleted` | `channel:{channel_id}` | `messageId, parentId, changeSeq` |
| `channel_member` insert / delete | `membership.changed` | `user:{user_id}` | `channelId, change: added \| removed` |
| `channel_member` update of `last_read_seq` | `read_state.updated` | `user:{user_id}` | `channelId, lastReadSeq`, plus `back: true` only when the position moved back ("Mark unread", Slice 18, ADR-0026) |
| `message_mention` insert | `mention.created` | `user:{user_id}` | `messageId, channelId` |
| `reaction` insert / delete | `reaction.changed` | `channel:{channel_id}` | `messageId` |
| `channel_member` insert / delete of a direct message | `participants.changed` | `channel:{channel_id}` | `channelId` |
| `message` insert in a direct message | `dm.message.created`, once per other participant | `user:{participant_id}` | `channelId, messageId, parentId, authorId, seq, changeSeq` (the sidebar can't subscribe to every conversation: Q-S9-20) |
| `message` insert of a reply | `activity.created`, once per person following the thread (`thread_follow`; the thread's author unless they unfollowed it, Slice 18) other than the replier; before Slice 18, its author and everyone who replied | `user:{person_id}` | `messageId, channelId` (the feed is re-read under RLS; a person who can no longer read the channel gets an id and nothing else) |
| `thread_follow` insert, update or delete (Slice 18) | `thread.changed` | `user:{user_id}` | `threadId` (the Threads view, its count and the Follow buttons re-read under RLS) |
| `activity_read` insert | `activity.read` | `user:{user_id}` | `messageId` |
| `channel_mute` insert / delete | `mute.changed` | `user:{user_id}` | `channelId, muted` |
| `do_not_disturb` insert / update / delete, and `dnd_schedule` insert / update | `dnd.changed` | `workspace:{id}` for each workspace the person belongs to | `userId` |
| `workspace` update of `name` (Slice 14) | `workspace.renamed` | `workspace:{id}` | `workspaceId` |
| `set_member_status` (Slice 14) | `access.changed` | `user:{person_id}` | `workspaceId, change` |
| `message` insert (kind `user` or `system`) | `message.created` also carries `kind` (Slice 13): clients skip a `system` line for unread counts and re-read the channel view for it (the topic changed) | `channel:{channel_id}` | as above plus `kind` |
| `message_pin` insert / delete | `pin.changed` | `channel:{channel_id}` | `messageId` |
| `saved_message` insert / delete | `saved.changed` | `user:{user_id}` | `messageId` |
| `set_sidebar_star`, `create_sidebar_section`, `rename_sidebar_section`, `delete_sidebar_section`, `move_to_sidebar_section`, `set_sidebar_collapsed` when something changed (Slice 17; sent by the function, not a trigger, so a section delete sends one event, not one per placement) | `sidebar.changed` | `user:{actor}` | `workspaceId` |
| `user_status` insert / update / delete | `status.changed` | `workspace:{id}` for each workspace the person belongs to | `userId` |
| `reminder` fired by `run_timers` (Slice 19) | `reminder.fired` | `user:{user_id}` | `reminderId, messageId, channelId` (the tab reads the message under RLS before a notification, ADR-0019) |
| `scheduled_message` or `reminder` insert / update / delete (Slice 19) | `timers.changed` | `user:{owner}` | `kind: scheduled \| reminder, timerId` |
| `join_request` insert | `join_request.created` | `channel:{channel_id}` | `requestId` |
| `join_request` update of `status` | `join_request.decided` | `user:{requester_id}` | `requestId, channelId, status` |

Client-sent: `typing` on `typing:{channel_id}` (`{ userId }`; ADR-0015), presence on `workspace:{id}` (`{ userId, status }`).

---

## 8. Migration order

| # | Migration | Contents |
|---|---|---|
| 0001 | `base` | types, `private` schema, grants, `audit_event` + append-only trigger |
| 0002 | `identity` | `profile`, `workspace`, `workspace_member`, RLS |
| 0003 | `channels` | `channel`, `channel_member`, helpers, RLS |
| 0004 | `messages` | `message`, `message_mention`, `message_revision`, RLS, indexes |
| 0005 | `write_functions` | all §5 functions |
| 0006 | `realtime` | topic policies, broadcast triggers |
| 0007 | `join_requests` | table, RLS, functions, triggers (lazy expiry, no job: Q-S7-9) |
| 0008 | `invitations` | tables, RLS, column grants, functions |
| R2-8 | `slice8_reactions` | `reaction`, RLS, `add_reaction` / `remove_reaction`, `reaction.changed` trigger (Release 2, Slice 8) |
| R2-9 | `slice9_direct_messages` | `channel_kind`, `channel.kind` / `dm_key`, `may_message`, `start_dm`, `add_dm_participants`, `dm_state`, `dm_candidates`, `participants.changed`; generic channel functions made "channels only" (Release 2, Slice 9, ADR-0017) |
| R2-10 | `slice10_search` | `message_search_idx`, `message_created_idx`, `private.search_tsquery`, `search_messages`, `find_people` (Release 2, Slice 10, ADR-0018; expand only, no table rewrite) |

| R2-11 | `slice11_activity_notifications` | `activity_read`, `channel_mute`, `do_not_disturb` (each with RLS and SELECT-only grants), `mark_activity_read`, `set_channel_mute`, `set_dnd`, `clear_dnd`, `activity_feed`, `activity_unread_count`, `message_mention_user_idx`, the Slice 11 events (Release 2, Slice 11, ADR-0019; expand only) |
| R2-12 | `slice12_files` | bucket `attachments`, `attachment` and `attachment_cleanup` (RLS, SELECT-only grant), `message_body_length` relaxed, `create_attachment`, `complete_attachment`, `discard_attachment`, `sweep_attachments`, `finish_attachment_cleanup`; `post_message`, `edit_message`, `delete_message` replaced (Release 2, Slice 12, ADR-0020; expand only) |
| R2-13 | `slice12_upload_cap` | `create_attachment` replaced: at the cap of 30 waiting uploads the person's own ones over an hour old are discarded first (Release 2, Slice 12; expand only) |
| R2-14 | `slice13_profiles_pins_saved` | `profile.title` / `time_zone`, `user_status`, `message_pin`, `saved_message` (RLS, SELECT-only grants), `message.kind` / `system_text`, `update_profile`, `set_status`, `clear_status`, `pin_message`, `unpin_message`, `save_message`, `unsave_message`; `update_channel_topic`, `post_message`, `edit_message`, `delete_message`, `private.reaction_target`, `sidebar_state` and the `message.created` trigger replaced; cleanup and broadcast triggers (Release 2, Slice 13; expand only: new columns have defaults) |
| R2-15 | `slice14_settings` | `profile` avatar, theme, density and notification columns, `workspace_member.last_active_at`, `workspace_member_deactivated`, `channel_member_dormant`, `dnd_schedule`, bucket `avatars`, `set_member_role`, `set_member_status`, `touch_member`, `list_members`, `rename_workspace`, `set_avatar`, `clear_avatar`, `update_preferences`, `set_dnd_schedule`, `private.can_see_person`, `private.sees_deactivated`, policy changes, `accept_invitation` guard (Release 2, Slice 14; file `20261129150000`) |
| R2-16 | `slice15_invite_links` | `channel_invite_link` (RLS, SELECT-only grant without `token_hash`), `invitation.invite_link_id`, `create_invite_link`, `revoke_invite_link`, `invite_link_lookup`, `redeem_invite_link`, `request_link_invitation`; `accept_invitation` replaced (channels for any role, link use counted) (Slice 15, ADR-0022; expand only) |
| R2-17 | `slice17_sidebar_sections` | `sidebar_section`, `sidebar_star`, `sidebar_placement`, `sidebar_collapsed` (each with RLS and SELECT-only grants), `set_sidebar_star`, `create_sidebar_section`, `rename_sidebar_section`, `delete_sidebar_section`, `move_to_sidebar_section`, `set_sidebar_collapsed`, `private.sidebar_changed` (Slice 17, ADR-0024; file `20261203100000`; expand only) |
| F-18a | `slice18_thread_follows` | `thread_follow` (RLS, SELECT-only grant, backfill), `thread_follow_on_reply` and `thread_follow_on_mention` triggers, `set_thread_follow`, `mark_thread_read`, `mark_unread`, `mark_conversations_read`, `unread_conversations`, `followed_threads`, `thread_unread_count`, `thread.changed`; `private.read_state_updated_broadcast` replaced (adds `back`) (Slice 18, ADR-0026; file `20261203200000`; expand only) |
| F-18b | `slice18_activity_follows` | `activity_feed` and `private.activity_created_broadcast` replaced: thread replies follow `thread_follow` (AC-51, AC-90; file `20261203210000`; same signatures) |
| F-19 | `slice19_timers` (file `20261203300000`) | `scheduled_message`, `reminder` (RLS, SELECT-only grants), `schedule_message`, `update_scheduled_message`, `send_scheduled_now`, `delete_scheduled_message`, `set_reminder`, `cancel_reminder`, `mark_reminders_read`, `run_timers`, `reminder_feed`, `reminder_unread_count`, `private.fire_scheduled`, the `timers.changed` triggers; `pg_cron` enabled and two jobs scheduled. **No existing function replaced** (Slice 19, ADR-0025; expand only) |
| F-19b | `slice19_timers_event_key` (file `20261203300100`) | `private.timers_broadcast` replaced: the event's row id is `timerId`, because the app reads a broadcast's `id` as Realtime's delivery id |

Slice 0 needs only parts of 0001–0006. The rest arrive with their slices (`docs/trd.md` §6). Every migration is backward compatible with the previous app release (ADR-0013).

## 9. Seed data (`supabase/seed.sql`)

One workspace "Acme" with **Arjun** (admin), **Priya** (member), **Meera** (guest, invited to `#project-x`) and **Vikram** (member). Channels: `#general` (public: Arjun, Priya, Vikram), `#finance` (private: Vikram only; Priya and Arjun are not members), `#project-x` (private: Priya and Meera). Password for all local seed users: set in `seed.sql` for local use only, never used in staging or production. This set covers every AC-14 condition.
