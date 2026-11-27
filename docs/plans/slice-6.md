# Slice 6 · Presence, typing, unreads — plan

**Milestone:** M6, MVP feature-complete (`docs/roadmap.md`) · **Estimate:** 1 week (roadmap)
**Sources:** `docs/trd.md` §5, §6, `docs/prd.md` §4.6 (AC-24, AC-25, AC-26, AC-27), §5 (Person, Channel), §6 (Presence, NFR-Reconnect), Q3, `docs/api.md` §2, §3.3, §4, §5 (typing rate), §6 (events), `docs/data-model.md` §4.5, §5, §7, `docs/hld.md` §4.6, `docs/screens.md` SCR-02, SCR-04, SCR-06, SCR-10, `docs/handoff.md` (Avatar, ChannelListItem, NewMessagesDivider, TypingIndicator; interaction notes), `docs/appflow.md` J-12, J-13, E-05, ADR-0003, ADR-0007, ADR-0008, ADR-0011, ADR-0012

## 1. Goal

> People know who's around and what they've missed. Every member shows online or away on their avatars, away after 10 minutes without input. "Arjun is typing…" shows under the message list while someone else types in the same channel. Channels with unread messages are bold in the sidebar with a count. Opening one lands at a "New messages" line, marks the channel read, and clears the count in every tab and on every device.

Exit criteria (`docs/trd.md` §6): cross-tab read sync E2E.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-24: Realtime Presence on the private topic `workspace:{id}` (ADR-0008), `{ userId, status }` tracked by each signed-in client; away computed on the client after 10 minutes without keyboard, pointer or focus input, online again on the next input; a person with no presence entry shows away; online/away on avatars in SCR-04 message rows, SCR-05 replies and the SCR-06 member list; SCR-10 status (online / away) from the user avatar in the SCR-02 header (J-12 step 3); presence greyed while "Reconnecting…" (J-12 X3) | Name and avatar editing in SCR-10 (handoff: "not designed"); SCR-10 "Saving" / "Error" states (marked NEW, no AC, and status isn't stored on the server); "last seen" times |
| AC-25: `typing` broadcast on `channel:{id}` (members only, RLS on `realtime.messages`), sent at most once every 3 s while the composer has text (ADR-0003, api.md §5); receivers show "Arjun is typing…" (or "Several people are typing…", screens.md SCR-04) and drop a person after 5 s without a refresh or when their message arrives; the line keeps its 20 px height when empty (handoff). Both the channel composer and the thread composer | Typing in threads shown separately from the channel (no AC; one indicator per channel) |
| AC-26: `sidebar_state.unread_count` = top-level messages with `seq > last_read_seq`, not the caller's own and not deleted (ADR-0008); channel list items bold with an unread badge, "99+" above 99; counts rise live from `message.created` and clear from `read_state.updated` | Muting (handoff lists a `muted` state; no AC) |
| AC-27: migration `slice6_read_state`: `mark_read`, `read_state.updated` trigger; `POST /api/channels/:id/read`; SCR-04 opens at the first unread (25 before and 25 after `last_read_seq`, api.md §4); "New messages" divider above the first `seq > last_read_seq` as it was at the start of the visit, kept for the visit; marking read once the newest message is in view (hld §4.6), and again for messages that arrive while the newest is in view and the tab is visible; every tab and device clears the count | Read receipts (no AC); "mark all read" (no AC) |

Notes:
- Thread replies don't count as channel unreads (ADR-0008). They share the channel's `seq` counter, so `last_read_seq` may sit on a reply's `seq`; the unread count filters `parent_id is null`, so that's harmless.
- Unread tests must not depend on seed messages: seed memberships start at `last_read_seq = 0` and so read as unread. Every unread test creates its own private channel (with a random suffix) and its own messages, and asserts on that channel only. The Slice 5 lesson applies: another worker's page can mark things read, so each test owns its channel.
- No new table. `channel_member` already has `last_read_seq` (data-model §4.5) and its RLS; the migration adds functions, a trigger and Realtime policies only.
- Presence and typing are client-sent and not security-sensitive (ADR-0008, ADR-0003); RLS on `realtime.messages` decides who may listen and send. Nothing is stored.

---

## 3. Work plan

Five pull requests. Each keeps CI green; tests go in before the code that makes them pass.

### PR 1 · Plan (docs only)

This file, and the Slice 6 rows in `docs/plans/progress.md`.

**Done when:** merged into `dev` with CI green.

### PR 2 · Database

One new migration (`supabase migration new slice6_read_state`); committed migrations are not edited.

| Task | Detail |
|---|---|
| 2.1 | `mark_read(actor, channel, seq)`: `security definer`, returns `{ ok: true, lastReadSeq }` or `{ ok: false, code }`. Caller must be a channel member, else `not_a_member` (`channel_not_found` when the channel doesn't exist or is deleted). Sets `last_read_seq = greatest(last_read_seq, least(seq, channel.last_seq))`: only forward, never past the channel's counter (Q-S6-3). A negative `seq` is `validation_failed`. EXECUTE for `service_role` only |
| 2.2 | Trigger on `channel_member` update of `last_read_seq` (only when the value changes) → `read_state.updated` `{ channelId, lastReadSeq, v: 1 }` on `user:{user_id}` (data-model §7.2). Ids and numbers only |
| 2.3 | `sidebar_state`: `unread_count` = top-level (`parent_id is null`) messages in the channel with `seq > last_read_seq`, `author_id <> auth.uid()`, `deleted_at is null`. Still `security invoker`. The exact count is returned; "99+" is the UI's job |
| 2.4 | Realtime policies (data-model §7.1): `channel:{uuid}` INSERT when `extension = 'broadcast'`, `event = 'typing'` and `private.is_channel_member(uuid)`; `workspace:{uuid}` SELECT when `private.ws_role(uuid) is not null`, and INSERT when `extension = 'presence'` and the same check. A `private.topic_workspace_id(topic)` helper like `topic_channel_id` |
| 2.5 | Index check: the unread count reads `message (channel_id, seq)`; confirm the existing index covers it (ADR-0007) or add one. `pnpm db:types` → commit `database.types.ts` |

pgTAP tests (written first):

| File | Tests |
|---|---|
| `read_state.test.sql` | `AC-27 · mark_read moves last_read_seq forward`; `AC-27 · mark_read with a lower seq leaves last_read_seq unchanged`; `AC-27 · mark_read past the channel's last_seq stops at last_seq`; `AC-27 · a non-member gets not_a_member and nothing changes`; `AC-27 · an unknown channel gets channel_not_found` |
| `sidebar_state.test.sql` (extend) | `AC-26 · unread_count counts top-level messages after last_read_seq`; `AC-26 · the caller's own messages, deleted messages and thread replies don't count`; `AC-26 · unread_count drops to 0 after mark_read at the newest seq` |
| `realtime.test.sql` (extend) | `AC-27 · mark_read sends one read_state.updated to user:{id} with channelId and lastReadSeq only`; `AC-27 · a mark_read that doesn't move the value sends nothing`; `AC-25 · a member may send typing on channel:{id}`; `AC-25 · a non-member (Priya on #finance, Meera on #general) may not send typing`; `AC-25 · a member may not send other broadcast events on channel:{id}`; `AC-24 · a workspace member, guest included, may listen and track presence on workspace:{id}`; `AC-24 · someone outside the workspace may not` |
| `grants.test.sql` (extend) | `mark_read` not executable by `anon` or `authenticated` |

**Done when:** `supabase db reset && pnpm db:check-rls && supabase test db` pass in CI's `database` job.

### PR 3 · API, contracts and client logic

| Task | Detail |
|---|---|
| 3.1 | `POST /api/channels/:id/read`: `requireUser()` → `MarkReadBody` (`{ seq: int ≥ 0 }`, strict) → `authorize()` with a new `channel.read` action (channel member) → on deny `writeAudit(channel.read_denied)` + 403 `not_a_member` (Q-S6-4) → `rpc('mark_read')` → 204. 400 `validation_failed`, 404 `channel_not_found` |
| 3.2 | Contracts (`src/lib/contracts/realtime.ts`): `ReadStateUpdated` (`{ channelId, lastReadSeq, v: 1 }`), `Typing` (`{ userId }`), `PresenceState` (`{ userId, status: "online" \| "away" }`), each with a parser that checks only the contract's keys (the Slice 5 `parseMentionCreated` lesson: Realtime adds an `id` to database broadcasts) |
| 3.3 | `src/lib/messages/read.ts`: `messagesAroundUnread(db, channelId, lastReadSeq)`: 25 top-level messages with `seq <= last_read_seq` and 25 with `seq > last_read_seq`, under RLS (api.md §4, ADR-0007); `ChannelView` (or the page's first load) carries the caller's `lastReadSeq` |
| 3.4 | `src/lib/unreads/`: `formatUnread(n)` ("99+" above 99); `firstUnreadIndex(messages, lastReadSeq)` for the divider; `applyUnreadEvent(counts, event, { viewerId, openChannelId })` (a `message.created` from someone else, top level, in another channel or a hidden tab → +1; `read_state.updated` → 0 when `lastReadSeq` reaches the counted messages, else re-read) |
| 3.5 | `src/lib/presence/idle.ts`: an idle timer (10 minutes, injectable clock) that reports `online` / `away` and goes back to `online` on input; `src/lib/presence/typing.ts`: a throttle (one send per 3 s while text is non-empty) and an expiry map (drop after 5 s, or on that person's `message.created`); the label: one person → "Arjun is typing…", two or more → "Several people are typing…" (screens.md SCR-04) |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-27 · POST /read returns 204 and sidebar_state's unread_count for that channel drops to 0` | Integration | AC-27, AC-26 |
| `AC-27 · POST /read with a lower seq returns 204 and last_read_seq doesn't move back` | Integration | AC-27 |
| `AC-27 · Priya's POST /read on #finance returns 403 not_a_member and writes one channel.read_denied row` | Integration | AC-27 |
| `AC-27 · POST /read with seq -1 or extra keys returns 400 validation_failed` | Integration | AC-27 |
| `AC-26 · a message from Vikram raises Priya's unread_count; her own message doesn't` | Integration | AC-26 |
| `AC-27 · messagesAroundUnread returns 25 before and 25 after last_read_seq, top level only` | Integration | AC-27 |
| `AC-26 · formatUnread shows 99+ above 99` | Unit | AC-26 |
| `AC-26 · applyUnreadEvent counts others' top-level messages only` | Unit | AC-26 |
| `AC-27 · read_state.updated payload parses with the Realtime id and rejects message content` | Unit | AC-27 |
| `AC-24 · the idle timer reports away after 10 minutes without input and online on the next input` (fake clock, ADR-0008) | Unit | AC-24 |
| `AC-25 · typing sends at most once every 3 s and a person drops off after 5 s or when their message arrives` (fake clock) | Unit | AC-25 |
| `authorize() · channel.read allows channel members only` | Unit | — |

**Done when:** all CI jobs green.

### PR 4 · UI: unreads and the "New messages" line

| Task | Detail |
|---|---|
| 4.1 | Sidebar (SCR-02): ChannelListItem `unread` state, bold name and the unread badge from `sidebar_state.unread_count`; "99+" |
| 4.2 | Live counts: the sidebar listens for `message.created` on `channel:{id}` for each of its channels (ADR-0008: counts update from events after the first load) and for `read_state.updated` on `user:{id}`; the open channel doesn't count while its newest message is in view in a visible tab. After a reconnect (catch-up) or a membership change it re-reads `sidebar_state` |
| 4.3 | SCR-04 opens at the first unread when there are unreads (`messagesAroundUnread`), else at the newest as today; the NewMessagesDivider ("New messages") sits above the first message with `seq >` the visit's starting `last_read_seq`, and stays for the visit (handoff; AC-27). Scrolling down loads newer pages after the 25 |
| 4.4 | Mark read: once the newest message is in view in a visible tab, `POST /read { seq }` with the newest top-level `seq`; again for live arrivals while that holds. The existing IntersectionObserver from 5.5 is reused |
| 4.5 | Every tab and device: `read_state.updated` clears the count wherever the sidebar is mounted (live on channel pages; Browse, Invite and home re-read on focus, as the mention badge does) |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-26 · Vikram posts in a channel Priya isn't viewing; it turns bold with a count of 1, then 2` | E2E (two contexts) | AC-26 |
| `AC-26 · Priya's own message doesn't make the channel bold` | E2E | AC-26 |
| `AC-27 · opening a channel with unreads lands at the "New messages" line above the first unread` | E2E | AC-27 |
| `AC-27 · opening the channel clears the bold and the count, and the line stays for the visit` | E2E | AC-27 |
| `AC-27 · reading in one tab clears the count in a second tab and in a second browser` (cross-tab, exit criterion) | E2E (two pages + second context) | AC-27 |
| axe on the sidebar with unread items and on SCR-04 with the divider at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green.

### PR 5 · UI: presence, typing and SCR-10

| Task | Detail |
|---|---|
| 5.1 | `PresenceProvider` in the workspace layout: joins `workspace:{id}` (private), tracks `{ userId, status }` from the idle timer, exposes `statusOf(userId)`; no entry → away (ADR-0008). Greyed (`none` look) while the frame shows "Reconnecting…" (J-12 X3) |
| 5.2 | Avatar presence: `online` / `away` (hollow ring, so not by colour alone; handoff) on message rows, thread replies and the SCR-06 member list, with an accessible name ("online" / "away") |
| 5.3 | SCR-10: the user avatar with presence in the SCR-02 header opens a popover/modal with avatar, display name, status (segmented control: online / away) and "Sign out" (the existing sign-out). A chosen "away" holds until they choose "online" (ADR-0014); the idle timer still sets away after 10 minutes. Narrow: full-screen sheet |
| 5.4 | TypingIndicator under the SCR-04 message list (20 px when empty): composer input with text → throttled `typing` broadcast; receivers show "Name is typing…" / "Several people are typing…", names from `profile` under RLS; the line is `aria-live="polite"` |
| 5.5 | `docs/plans/done-acs.json` gains AC-24, AC-25, AC-26, AC-27 |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-24 · Priya sees Vikram online on his message and in the member list while his page is open` | E2E (two contexts) | AC-24 |
| `AC-24 · when Vikram's page closes he shows away` | E2E (two contexts) | AC-24 |
| `AC-24 · after 10 minutes without input Vikram shows away to Priya, and online again when he moves the mouse` (Playwright clock on Vikram's page) | E2E (two contexts) | AC-24 |
| `AC-24 · choosing away in SCR-10 shows Priya away to Vikram` | E2E (two contexts) | AC-24 |
| `AC-25 · Vikram typing in the channel shows "Vikram is typing…" to Priya, and it clears after he stops` | E2E (two contexts) | AC-25 |
| `AC-25 · Meera (guest) never sees typing from #general` (she can't listen there; covered by pgTAP, guarded here) | E2E | AC-25, AC-07 |
| axe on SCR-10 and on SCR-04 with the typing line at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green; `pnpm trace` passes with the new `done-acs.json`.

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-24, AC-25, AC-26, AC-27 have passing tests at the layers above
- [ ] No new table; Realtime topic policies for `typing` and presence have pgTAP; `db:check-rls` passes
- [ ] `mark_read` is `service_role`-only (pgTAP grants) and mirrored by `authorize()` (unit)
- [ ] Events stay ids only (`read_state.updated`, `typing`, presence)
- [ ] Cross-tab read sync E2E passes (exit criterion)
- [ ] axe clean on the sidebar unread state, the divider, the typing line and SCR-10; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists the Slice 6 ACs
- [ ] Deployed to staging and smoke-tested there, including presence latency (PRD §6 Presence: a few seconds; a dropped connection away within a minute) (needs a human; Slice 0 staging work)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| Listening on `channel:{id}` for every sidebar channel hits Realtime's per-connection channel limit (up to 200 channels per workspace, BRD §8) | Some channels never update; `CHANNEL_ERROR` on join | Measure locally with the configured limit; if it bites, listen only on the open channel plus `user:{id}` and re-read `sidebar_state` on focus and on a slow timer. Raise it in the log rather than changing ADR-0008 silently |
| Playwright's clock also slows supabase-js heartbeats, so the 10-minute e2e drops the socket | Vikram shows away for the wrong reason, or the test flakes | Install the clock on Vikram's page only and fast-forward in one step; the unit test with a fake clock (ADR-0008) is the main proof; if the e2e can't be made reliable, keep the unit test and log it |
| Seed memberships read as unread (`last_read_seq = 0`) | Bold seed channels in existing e2e screenshots and axe runs | Existing tests don't assert on boldness; new tests use their own channels |
| A page in another worker marks a shared channel read | Flaky AC-26/27 counts | Each test creates its own private channel and asserts on it only |
| The typing payload's `userId` isn't checked against the sender (Realtime policies see only the topic and extension at join time, not the event or payload; Q-S6-9) | A member could show someone else as typing | Accepted as not security-sensitive (ADR-0008 says the same of presence; ADR-0015 records it); only channel members can send on `typing:{id}`. Logged for the owner |
| Presence on `workspace:{id}` tells a guest which user ids are online across the workspace | Guests learn of people they share no channel with | Names resolve from `profile` under RLS; the guest UI only shows presence for people it already renders. Logged as Q-S6-5 |

## 6. Questions for the owner (Q-S6-1 to Q-S6-8 answered 2026-11-26, Q-S6-9 on 2026-11-28)

The owner chose the recommended answer for Q-S6-1 to Q-S6-8. Q-S6-9 came up in PR 5; the owner delegated it and it was answered by Claude on the owner's behalf. Where an answer sharpened the spec, the spec changed in the same pull request; the "Decision" column says where.

| # | Question | Effect on this slice | Decision |
|---|---|---|---|
| Q-S6-1 | `last_read_seq` defaults to 0 (data-model §4.5), so someone who joins or is added to a channel sees its whole history as unread (often "99+"). Should joining start at the channel's `last_seq`? | Follows the spec as written: no change to `join_channel` / `add_channel_member`; everything before joining counts as unread | Accepted as recommended: spec as written, no spec change |
| Q-S6-2 | J-12 step 3 lets people set their own status in SCR-10, but ADR-0008 only describes away from inactivity. Does a chosen "away" stick when they type or move the mouse, and does it survive a reload? | A chosen "away" holds for the tab session until they choose "online" (not stored: there's no column and SCR-10's saving states have no AC); the idle timer still applies | Accepted as recommended: ADR-0014 |
| Q-S6-3 | `mark_read` is `greatest(current, seq)` with no upper bound. Clamp to the channel's `last_seq`? | Clamped, so a bad client can't hide future messages from its own count | Accepted as recommended: data-model §5 `mark_read` row |
| Q-S6-4 | Is a non-member's `POST /read` a denial to audit (CLAUDE.md: "on deny `writeAudit()`"), and with which action? ADR-0005 has `channel.read_denied`, which fits | Audited as `channel.read_denied`, like other channel denials | Accepted as recommended: api.md §3.3 and data-model §5 |
| Q-S6-5 | Guests join `workspace:{id}` presence (data-model §7.1), which exposes the ids of everyone online in the workspace. Should guests' presence be scoped to their channels? | Follows §7.1; guests' UI shows presence only for people it already shows | Accepted as recommended: data-model §7.1 as written, no spec change |
| Q-S6-6 | ADR-0008 says people who have never signed in show "none", but Presence can't tell "never signed in" from "signed out", and nothing stores sign-in history for clients. | Everyone without a presence entry shows away; the `none` look is used only while reconnecting | Accepted as recommended: ADR-0014 supersedes ADR-0008's "none" rule |
| Q-S6-7 | AC-27 says opening a channel marks it read; hld §4.6 says the client marks read once the newest message is in view. With more than 25 unreads the newest isn't in view on open. | Follows hld §4.6: marked read when the newest message is in view; until then the count stays | Accepted as recommended: hld §4.6 as written, no spec change |
| Q-S6-8 | "Several people are typing…" is mapped to AC-25 in screens.md SCR-04 but marked NEW (no AC) in appflow J-12 X2. | Built, as screens.md puts it under AC-25's Typing state | Accepted as recommended: appflow J-12 X2 now maps to AC-25 |
| Q-S6-9 | Realtime decides a client's broadcast send permission once, at join, with a probe row that has only `topic` and `extension` (no `event`). The `channel_topic_typing_send` policy (data-model §7.1) requires `event = 'typing'`, so it never passes and every `typing` broadcast is refused (PR 5 e2e). Drop the event check on `channel:{id}`, or move typing elsewhere? | Typing moves to `typing:{channelId}`: listen when `can_read_channel`, send when `extension = 'broadcast'` and `is_channel_member`, no event condition; `channel:{id}` becomes listen-only for clients. Dropping the event check was rejected: any member could broadcast fake `message.created` and other server events on the channel topic | Answered by Claude on the owner's behalf, 2026-11-28: ADR-0015 (supersedes typing on `channel:{id}` in ADR-0003); migration `slice6_typing_topic` drops the old policy; data-model §7.1/§7.2, api.md §6, decisions.md A4 updated. Accepted residual risk: a member can send a typing payload naming someone else (ids only, nothing stored: cosmetic) |

## 7. What Slice 7 inherits

`read_state.updated` and the sidebar's live counts, the workspace presence topic, and the Realtime policy pattern for client-sent events (ADR-0015: a send policy can only use the topic and extension, since Realtime checks it once at join with a probe that has no event; give a client-sent event its own topic, and pgTAP it with `realtime.authorize()`). Join requests (`join_request.created` on `channel:{id}`) can reuse the sidebar's per-channel listeners.
