# ADR-0008 · Presence and read state

**Status:** Accepted; the "none" rule superseded by ADR-0014, which also adds how a status chosen in SCR-10 behaves · **Date:** 2026-11-22 · **Answers:** A3, A5 · **ACs:** AC-23, AC-24, AC-26, AC-27

## Context
Members show online or away, away after 10 minutes of inactivity (AC-24). Unread channels are bold with a count (AC-26). Opening a channel marks it read and shows a "New messages" line (AC-27). Mentions raise a badge until viewed (AC-23). Workspaces have up to 500 people.

## Decision

**Presence: Supabase Realtime Presence (A3, Q3).**
- Each signed-in client joins the private topic `workspace:{id}` (RLS: workspace members only) and tracks `{ userId, status: "online" | "away" }`.
- **Away is computed on the client.** The client watches keyboard, pointer and focus events. After 10 minutes with none it updates its tracked state to `away`, and back to `online` on the next input.
- When the last tab closes or the connection drops, Supabase removes that presence entry, which is shown as away. The PRD has only online and away; avatars show "none" for people who have never signed in.
- Presence isn't security-sensitive, so trusting the client's own status is acceptable.
- Expected latency: online and away changes show within a few seconds. A dropped connection shows once Realtime times out the socket, typically under a minute.

**Read state (A5).**
- `channel_member.last_read_seq`, stored in Postgres per user per channel.
- Unread count = top-level messages with `seq > last_read_seq`, not your own and not deleted. Shown as "99+" above 99. One SQL function, `sidebar_state(workspace_id)`, returns every channel's unread and mention counts on load. After that, the client updates counts from `message.created` events.
- Opening a channel calls `POST /api/channels/:id/read { seq }`, which only ever moves the value forward (Slice 18: "Mark unread" moves it back through its own function, ADR-0026). A trigger sends `read_state.updated` to `user:{id}`, so every tab and device clears the count.
- The "New messages" line is placed at the first `seq > last_read_seq`, using the value from when the visit started. The client keeps that value for the whole visit (AC-27).
- Mentions: `message_mention.seen_at` is set when the message comes into view, in the channel or the thread. The mention badge counts unseen mentions and syncs through `user:{id}`.

## Consequences
- No server-side presence code or timers.
- Thread replies don't count as channel unreads; mentions in threads do count towards the badge.
- Tests: away after 10 minutes with a fake clock (unit); read state syncing across two browser contexts (Playwright).
