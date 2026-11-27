# ADR-0015 · Typing on its own Realtime topic

**Status:** Accepted · **Date:** 2026-11-28 · **Answers:** A4 (part), Q-S6-9 · **ACs:** AC-25 · **Supersedes:** the `typing` part of `channel:{id}` in ADR-0003

## Context
ADR-0003 puts the client-sent `typing` broadcast on `channel:{id}`, the topic that database triggers use for `message.created`, `message.updated`, `message.deleted` and `join_request.created`. Data-model §7.1 lets members send there only when the event is `typing` (policy `channel_topic_typing_send`, migration `slice6_read_state`), so a member can't fake a server event.

That policy never passes. Supabase Realtime doesn't check each broadcast: it decides a client's send permission once, when the client joins the topic (and again when its token refreshes), with `realtime.authorize()`. That check inserts a probe row into `realtime.messages` that has only `topic` and `extension`, with no `event`, under the user's JWT. With `event = 'typing'` in the policy the probe is refused, so every member joins `channel:{id}` without send rights and every `typing` broadcast is dropped. Slice 6 PR 5 (#41) found this when its AC-25 e2e tests failed on CI (`docs/plans/slice-6.md` Q-S6-9). The pgTAP tests had inserted rows with an event, so they passed.

The owner delegated the decision; it was taken on the owner's behalf on 2026-11-28.

## Options
1. **Drop the event condition on `channel:{id}`**: one policy change, no new topic. But members could then send any event on the topic their clients trust for server events: a fake `message.created`, `message.deleted` or `join_request.created` with ids they choose. Payloads are ids only and clients refetch under RLS, so content stays safe, but forged events would trigger refetches, gap checks and catch-up runs, and spoofed `join_request.created` events would bump other people's request counts. Rejected.
2. **Send typing through an `/api` route** that the server rebroadcasts: the server could check the payload's `userId` against the caller. But it costs one HTTP request per throttled event per typist, and it puts a cosmetic, unstored signal on the write path. Rejected.
3. **A topic of its own, `typing:{channelId}`**: listen when the user can read the channel, send when the user is a channel member, no event condition. `channel:{id}` becomes listen-only for clients. Chosen.

## Decision
Option 3.
- Topic `typing:{uuid}` (private), where the uuid is the channel id.
  - `SELECT` (listen): `private.can_read_channel(uuid)`.
  - `INSERT` (send): `extension = 'broadcast'` and `private.is_channel_member(uuid)`. No condition on `event`.
- `channel:{uuid}` has no client `INSERT` policy: only database triggers send there. The old `channel_topic_typing_send` policy is dropped in a new migration (`slice6_typing_topic`); the committed one isn't edited.
- The client joins `typing:{id}` for the open channel while it is a member, sends `typing` with `{ userId }` there (throttled, ADR-0003 A4) and listens for others' `typing` there. Expiry and the "Several people are typing…" rules stay as in ADR-0003.
- pgTAP tests check each policy with the probe's shape (`topic` and `extension` only) and run `realtime.authorize()` itself, so a policy that only works for rows with an event can't pass again.

## Consequences
- **Accepted residual risk:** a channel member can send a `typing` payload naming someone else, or send other events on `typing:{id}`. Receivers parse only `{ userId }` (`parseTyping`), payloads carry ids only and nothing is stored, so the worst case is a false "X is typing…" line in a channel the sender already belongs to. This is cosmetic, like the presence case in ADR-0008.
- One more topic per open channel (two for the open one: `channel:{id}` and `typing:{id}`). The sidebar's per-channel listeners don't join typing topics, so the per-connection budget in ADR-0003 moves by one.
- Data-model §7.1 and §7.2 and api.md §6 name the new topic; ADR-0003's status line points here (its body is left as written).
