# ADR-0026 · Thread follows and moving the read position back

**Status:** Accepted · **Date:** 2026-12-02 · **Answers:** `docs/decisions.md` §8 (FF-5) · **ACs:** AC-86 to AC-90, AC-51 · **Builds on:** ADR-0008 (presence and read state), ADR-0019 (browser notifications), ADR-0004 (authorization) · **Supersedes:** the "only ever moves the value forward" sentence of ADR-0008 (for "Mark unread" only)

## Context
Slice 18 adds an Unreads view, a Threads view, following threads and "Mark unread" (PRD §4.18). Two existing decisions don't fit as they stand:

- **Who is "in" a thread** was computed on read: the thread's author and everyone who replied (Slice 11, `activity_feed` and the `activity.created` trigger). FF-5 adds people mentioned in a thread and lets anyone who can read a thread follow or unfollow it. A computed rule can't remember an unfollow.
- **The read position only moves forward** (ADR-0008, `mark_read`, Q-S6-3). "Mark unread" (AC-88) has to move it back, and every tab has to notice: a tab whose count is 0 ignores `read_state.updated` today, because the event doesn't say which way the position moved.

The Unreads and Threads views also need reads that show only what the reader can read now (AC-21), like Activity and search.

## Options
1. **Keep computing followers** from authorship, replies and mentions, with a separate "unfollowed" table. Two sources for one fact; every reader (feed, trigger, Threads view, counts) must combine them the same way.
2. **A `thread_follow` row per person and thread** (`following` true or false, plus a per-thread read mark), written by triggers when a person starts, replies in or is mentioned in a thread, and by `set_thread_follow` for explicit follows. Everything that asks "who follows" reads one table.
3. For "Mark unread": **a second column** (a "marked unread from" seq) next to `last_read_seq`. Every count (`sidebar_state`, `dm_state`, `activity_feed`, the client's unread maths) would have to learn it.
4. For "Mark unread": **let `last_read_seq` move back** through one new function, and say so in the event (`back: true`). The counts stay as they are.

## Decision
Options 2 and 4.

- **`thread_follow (user_id, message_id, channel_id, following, last_read_seq, updated_at)`**, RLS `user_id = auth.uid() and private.can_read_channel(channel_id)`, SELECT-only for `authenticated` (security rule 2). An unfollow is kept as `following = false`, so a later reply by someone else doesn't follow the starter again; the person's own reply or a new mention of them does (FF-5: they took part again).
- **Automatic follows** are triggers: `thread_follow_on_reply` on `message` (the replier, read up to their reply; the starter unless they unfollowed) and `thread_follow_on_mention` on `message_mention`. Existing threads are backfilled from starters and repliers, read up to their newest reply.
- **Activity and notifications follow follows** (AC-51, AC-90): `activity_feed`'s reply branch and `activity.created`'s recipients read `thread_follow` instead of computing authors and repliers. They are replaced in a migration of their own (`20261203210000_slice18_activity_follows.sql`) so Slice 19's Activity change can be reconciled against exactly that file.
- **"Mark unread"** is `mark_unread(actor, message)`: it sets `last_read_seq` to the message's seq minus one (back or forward), for a member, on a live top-level message. `mark_read` stays forward-only. `read_state.updated` carries `back: true` when the position moved back, and only then, so the Slice 6 payload is unchanged for every other move. A client that sees `back` re-reads its counts and, for the open conversation, moves its "New messages" line.
- **The views' reads are `security invoker`** (`unread_conversations`, `followed_threads`, `thread_unread_count`): the caller's RLS on `channel_member`, `channel`, `message`, `message_mention`, `channel_mute` and `thread_follow` decides what they return, as for `activity_feed`. There is no definer function, so no second rule to test for equivalence; the pgTAP matrix compares `followed_threads` with the caller's own selects anyway.

## Consequences
- One place answers "who follows this thread", and an unfollow sticks until the person takes part again.
- The Threads view and the Threads mark get a per-thread read mark for free (`last_read_seq` on the row); opening a thread (`mark_thread_read`) or replying moves it.
- A re-follow brings the thread's earlier replies (within Activity's 30 days) back into Activity, because the feed lists replies of followed threads whenever they were sent. Accepted: they are real replies in a thread the person follows again.
- `read_state.updated` now has an optional key. Old clients ignore it (the parsers read contract keys only).
- The read position can now go back, so anything that assumed "only forward" must re-read on `back` instead of applying the event; `applyUnreadEvent` does.
