# ADR-0003 · Real-time transport and catch-up (Supabase Realtime)

**Status:** Accepted; `typing` on `channel:{id}` superseded by ADR-0015 (typing has its own `typing:{id}` topic and `channel:{id}` is listen-only for clients) · **Date:** 2026-11-22 · **Answers:** A1, A2, A4 · **ACs:** AC-14 (5), AC-16, AC-25, AC-27, NFR-Reconnect

## Context
- Messages must reach every channel member within 1 s p95 (AC-16).
- "Reconnecting…" must be able to promise nothing is lost, and the "New messages" line must be right after a reconnect (A1).
- A member added while the channel is open gets messages and an enabled composer without reloading; a removed member loses them immediately (AC-14 (5), J-07 X6).
- Typing indicators appear and clear promptly (AC-25).

## Options
1. **Postgres Changes** (Supabase streams table changes, checking RLS per subscriber) — simplest to wire, but checks every change against every subscriber, and Supabase recommends Broadcast for scale.
2. **Broadcast from the database on private topics** — a trigger sends an event to a topic; who may listen is controlled by RLS policies on `realtime.messages`.
3. Own WebSocket service — rejected in ADR-0002.

## Decision
Use **Supabase Realtime Broadcast on private topics**, sending **thin events** (ids and sequence numbers, not message text), plus sequence-based catch-up.

**Topics and who may join them** (RLS policies on `realtime.messages` using `realtime.topic()`):
| Topic | Who may listen | Who may send | Events |
|---|---|---|---|
| `channel:{id}` | Anyone who can read the channel (members; non-guest workspace members for public channels) | Database triggers; members for `typing` only | `message.created`, `message.updated`, `message.deleted`, `typing`, `join_request.created` |
| `user:{id}` | That user only | Database triggers | `membership.changed`, `read_state.updated`, `mention.created`, `join_request.decided` |
| `workspace:{id}` | Workspace members | Presence only (ADR-0008) | presence |

**How a message travels.**
1. The client calls `POST /api/channels/:id/messages`.
2. The route handler checks permission and calls the SQL function `post_message()` (ADR-0007), which inserts the row and takes the next channel sequence number.
3. A trigger calls `realtime.send()` with `{ type: "message.created", messageId, seq, changeSeq }` to `channel:{id}`.
4. Each subscribed client fetches the message by id through supabase-js (under RLS) and adds it to the list. The sender's own client already shows it optimistically and reconciles by `client_msg_id`.

**Why thin events.** Supabase checks a private topic's RLS policy when a client joins it (and again when its access token refreshes), not on every message. A removed member whose client doesn't leave the topic could keep receiving events for a while. With thin events they receive only ids, and fetching the content fails under RLS. Content stays protected even in that window (RULE-4). The extra fetch costs one indexed read per member per message, well within the 1 s budget at 500 members.

**Which topics a client joins.** Every channel the user belongs to, so sidebar counts stay live, plus the channel on screen if it's a public preview. Supabase limits topics per connection (100 on standard plans; check the current quota). If a user is in more than 80 channels, the client joins the 80 most recently active ones and refreshes the rest with `sidebar_state()` every 60 s and when the tab regains focus.

**Ordering and catch-up (A1).** Each channel has `channels.last_seq`. Every mutation in the channel (create, edit, delete, reply count change) takes the next number in the same transaction. Messages store `seq` (creation order) and `change_seq` (latest mutation), and every event carries `changeSeq`.
- The client tracks the highest `changeSeq` per channel.
- On a gap (received `n+2` after `n`), or when the socket reconnects, it fetches `messages where channel_id = … and change_seq > n` and applies the results by message id.
- Result: no gaps and no duplicates after "Reconnecting…". The unread line comes from `last_read_seq` (ADR-0008), not from what arrived on the socket.

**Membership changes (A2).** A trigger on `channel_member` insert or delete sends `membership.changed { channelId, change: "added" | "removed" }` to `user:{id}`.
- Added: the client joins `channel:{id}`, loads messages and enables the composer without a reload (AC-14 (5)).
- Removed: the client leaves the topic, hides messages and disables the composer with the reason (J-07 X6). RLS already blocks any fetch.

**Typing (A4).** The client sends a `typing` broadcast on `channel:{id}` at most once every 3 s while the composer has text (RLS allows sending only for members). Receivers drop the indicator after 5 s without a refresh, or when that person's message arrives. Nothing is stored.

**Connection.** supabase-js handles the socket and heartbeats. The app shows "Reconnecting…" within 3 s of the channel status leaving `SUBSCRIBED`. On resubscribe it runs catch-up for every subscribed channel. The client refreshes its access token before expiry so topic authorization stays current.

## Consequences
- No WebSocket server or Redis to run.
- One extra fetch per received message. If that becomes a cost, public channels could carry the full message, since their content isn't private within the workspace.
- Check Supabase Realtime plan limits (concurrent connections, messages per second) against 500 members per workspace before launch.
- Tests: RLS on `realtime.messages` (pgTAP); gap detection and catch-up (unit); added or removed while viewing (Playwright with two browser contexts, AC-14 (5)); offline then online (Playwright).
