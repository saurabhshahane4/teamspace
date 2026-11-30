# ADR-0017 · Direct messages are channels with a kind

**Status:** Accepted · **Date:** 2026-11-28 · **Answers:** — (Release 2, `docs/decisions.md` §6 R2-4 to R2-6) · **ACs:** AC-42 to AC-45

## Context
Release 2 adds one-to-one and group conversations (2 to 8 people). They need what a channel has: members, messages with one counter (`seq`), threads, unread and mention counts, reactions, drafts and the `channel:{id}` Realtime topic with its policy. They need two things a channel must never have: no admin override (R2-4, AC-45) and no way to join, browse, preview or request access. The decision was delegated to Claude by the owner.

## Options
1. **A separate `conversation` family of tables** (conversation, participant, dm_message, …). Nothing can leak through channel code, but messages, threads, mentions, reactions, read state, catch-up, Realtime policies and the whole UI would be written twice, and every later feature (search, files, saved items) would need two paths.
2. **A `kind` on `channel`** (`channel`, `dm`, `group_dm`). Everything keyed on `channel_id` works unchanged. The risk is the reverse: every place that treats channels generically (browse, join, add member, requests, invitations, the sidebar list, the landing page) must say "channels only" explicitly.

## Decision
Option 2.

- `channel.kind channel_kind not null default 'channel'` and `channel.dm_key text`. A check constraint makes every non-`channel` row `private`; another ties `dm_key` to `kind = 'dm'`. A DM is never `public`, so `can_read_channel` (members only for private channels) already gives participants-only reads, and admins get nothing: there is no admin branch to remove.
- **One-to-one uniqueness** is a unique index, not application logic: `dm_key = least(a, b) || ':' || greatest(a, b)` with `unique (workspace_id, dm_key) where dm_key is not null`. `start_dm` inserts with `on conflict do nothing` and reads the winner, so two people starting a conversation at the same moment get the same one. Group conversations aren't de-duplicated (Q-S9-4).
- **Names.** A DM's stored `name` is `dm-` plus the id without hyphens, to satisfy the existing name check. Channel-name uniqueness (AC-35) becomes a partial unique index on `kind = 'channel'`, so DMs never take a channel name or block one. The stored name is never shown: `ChannelView.name` and the sidebar carry the other participants' display names, and only to participants.
- **Every generic channel function says "channels only".** Functions that act for a caller (`join_channel`, `add_channel_member`, `request_join`, `channel_view`) answer `channel_not_found` for a DM the caller isn't in (an admin included); for a participant they answer `forbidden_role` or `already_member`. `update_channel_topic` refuses DMs. `create_invitation` accepts only `kind = 'channel'` channels for a guest's invitation. `sidebar_state` lists channels only (the previous release's client must not see DMs as channels); a new `dm_state` lists conversations with the same unread and mention counts, and the client reads both.
- **Who may talk to whom** is one helper, `private.may_message(a, b)`: both in the workspace; if either is a guest, they share a live channel (`kind = 'channel'`). A group needs it for every pair that includes a guest, so a guest in a group never meets someone they couldn't DM (AC-09). Someone the caller may not message is `channel_not_found`, the same answer as for a conversation that doesn't exist (AC-44, AC-37).
- Writes are two new functions, `start_dm` and `add_dm_participants`, plus `leave_channel` handling DMs; all `service_role` only, called from `/api` handlers after `authorize()`.

## Consequences
- Messages, threads, mentions (candidates are the participants), reactions, drafts, unread counts, catch-up and the Realtime topic need no change.
- The audit list for "generic channel code" is part of the slice's tests: pgTAP asserts that every channel write function refuses a DM it shouldn't touch, and that an admin who isn't a participant can neither read, post, join, add themselves nor be invited into one.
- People added to a group conversation see its earlier messages, as in a channel (Q-S9-7); a one-to-one can't be extended, so its history stays between two people.
- `sidebar_state` keeps its signature (expand, don't change), so the previous release keeps working during a deploy.
- Slice 10 (search) must restrict by `can_read_channel`, which already excludes DMs the searcher isn't in (AC-48); Slice 12 (files) keys Storage policies on the same helper.
