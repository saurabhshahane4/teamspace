# Slice 5 · Threads and mentions — plan

**Milestone:** towards M6, MVP feature-complete (`docs/roadmap.md`) · **Estimate:** 4–5 working days
**Sources:** `docs/trd.md` §5, §6, `docs/prd.md` §2.2, §4.5 (AC-20, AC-21, AC-22, AC-23, AC-36), §5 (Thread, Message), `docs/api.md` §2, §3.5, §4, §6, `docs/data-model.md` §4.6, §4.7, §5, §6, §7, `docs/screens.md` SCR-02, SCR-04, SCR-05, §5, `docs/handoff.md` (Composer, MentionMenu, MessageRow, ThreadPanel, Mention; responsive), `docs/appflow.md` E-06, J-09 X3, J-10, J-11, `docs/hld.md` §4.1, ADR-0003, ADR-0004, ADR-0007, ADR-0008, ADR-0011, ADR-0012

## 1. Goal

> Side discussions don't flood the channel, and people see what's meant for them. Anyone who can post in a channel replies to a message in a thread that opens beside the channel; the parent shows its reply count. Replies are visible only to people who can see the channel. Typing @ in either composer lists matching channel members; a picked person is stored as a mention, and the message is highlighted for them. Mentions raise the mentioned person's badge until they view the message. Deleting a message that has replies leaves "This message was deleted." and keeps the thread and its count.

Exit criteria (`docs/trd.md` §6): thread panel; mention menu scoped.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-20: `post_message` takes a parent (top level, same channel, not deleted, else `invalid_parent`); parent `reply_count` and `last_reply_at`; "Reply in thread" and the reply count on SCR-04; SCR-05 Thread panel (default, empty, loading, error) docked, overlay and full screen | Replies "also sent to channel" (no AC) |
| AC-21: replies follow the channel's RLS (no new policy; pgTAP and integration prove it); the thread composer shows SCR-04's disabled-with-reason state for non-members; the mention menu offers only channel members | |
| AC-22: migration `slice5_threads_mentions`: `message_mention` (data-model §4.7), RLS, grants, index; `post_message` and `edit_message` derive mentions from `<@user_id>` tokens (ADR-0007), dropping anyone who can't read the channel; `mention_candidates`; MentionMenu in both composers; mention chips in message rows; the "mentions you" highlight | Channel references (`<#channel_id>`) and the markdown subset (ADR-0007 A7; no AC names them) |
| AC-23: `mention.created` on `user:{id}`; `sidebar_state.mention_count`; `mark_mentions_seen`; `POST /api/mentions/seen`; sidebar mention badge (live); seen when the message comes into view, in the channel or the thread; E-06 entry opens at the mention | Notification centre (PRD §3.3); unread counts and the "new messages" divider (Slice 6) |
| AC-36: `delete_message` on a reply lowers the parent's `reply_count`; a deleted parent with replies shows "This message was deleted." in SCR-04 and SCR-05 "Parent deleted" ("The original message was deleted"), replies kept | Retention of deleted text (`docs/trd.md` §9, security) |

Notes:
- Thread replies use the same `seq` / `change_seq` counter as the channel (ADR-0003). A reply takes one value for its `seq` and the parent takes the next as its `change_seq`, so the reply's `message.created` and the parent's `message.updated` arrive with consecutive `changeSeq` values and the gap check in `catch-up.ts` keeps working.
- Thread replies don't count as channel unreads (ADR-0008). Mentions in threads do count towards the badge.
- Every test that creates threads or mentions creates its own parent message with a random suffix; no seed message changes (Slice 3 risk carried over). Meera's `#project-x` rate-limit lesson from Slice 2 applies: e2e posts stay well under 10 per 10 s per user.
- A thread is addressed as `?thread=<messageId>` on the channel URL, so the panel survives a reload and E-06 can open it. No spec names the URL; it's a design detail, not a behaviour.

---

## 3. Work plan

Five pull requests. Each keeps CI green; tests go in before the code that makes them pass.

### PR 1 · Plan (docs only)

This file, and the Slice 5 rows in `docs/plans/progress.md`.

**Done when:** merged into `dev` with CI green.

### PR 2 · Database

One new migration (`supabase migration new slice5_threads_mentions`); committed migrations are not edited.

| Task | Detail |
|---|---|
| 2.1 | `message_mention` as in data-model §4.7: `(message_id, user_id)` PK, `message_id references message on delete cascade`, `user_id references profile`, `channel_id` not null, `seen_at`; index `(user_id) where seen_at is null`. RLS: `user_id = auth.uid() and private.can_read_channel(channel_id)` (§6). Grants: SELECT only for `authenticated`, nothing for `anon` |
| 2.2 | `private.mention_ids(body)`: the distinct user ids in `<@uuid>` tokens. `post_message` (replaced with `create or replace`): a non-null parent must be top level, in the same channel and not deleted, else `invalid_parent`; inserts the reply, then sets the parent's `reply_count = reply_count + 1`, `last_reply_at = now()` and a new `change_seq`; writes `message_mention` rows for the ids that can read the channel (`private.actor_can_read_channel`), excluding the author (Q-S5-3). An idempotent repeat (same `client_msg_id`) changes nothing |
| 2.3 | `edit_message`: re-derives mentions. Kept ids keep `seen_at`; removed ids lose their row; new ids get a row (and so a `mention.created`) |
| 2.4 | `delete_message`: on a reply, the parent's `reply_count - 1` and a new parent `change_seq`; the deleted message's `message_mention` rows are removed (Q-S5-2). A deleted parent keeps its replies and count |
| 2.5 | `mark_mentions_seen(actor, message_ids[])`: sets `seen_at = now()` on the actor's own unseen rows only; others' ids and unknown ids are ignored. Returns `{ ok, seen }` (count) |
| 2.6 | `mention_candidates(channel, prefix)`: `security invoker`, members of the channel whose display name starts with the prefix (case-insensitive, `%`/`_` escaped), ordered by name, max 8; EXECUTE for `authenticated` (§6 grants) |
| 2.7 | `sidebar_state`: `mention_count` = the caller's unseen mentions in that channel on messages that aren't deleted. The unread count stays 0 until Slice 6 |
| 2.8 | Realtime: `message_mention` insert → `mention.created` `{ messageId, channelId, v: 1 }` on `user:{user_id}` (§7.2). The existing `message.updated` trigger covers the parent's reply-count change |
| 2.9 | `private.message_json` gains `mentions` (the ids in the body's tokens, Q-S5-6) so `post_message` / `edit_message` return them. Grants: new write functions `service_role` only. `pnpm db:types` → commit `database.types.ts` |

pgTAP tests (written first):

| File | Tests |
|---|---|
| `threads.test.sql` | `AC-20 · a reply is stored with its parent_id and the parent's reply_count becomes 1`; `AC-20 · the reply takes seq n and the parent change_seq n+1`; `AC-20 · replying to a reply returns invalid_parent`; `AC-20 · replying to a deleted message returns invalid_parent`; `AC-20 · replying with a parent from another channel returns invalid_parent`; `AC-20 · a repeated clientMsgId doesn't count the reply twice`; `AC-36 · deleting a reply lowers the parent's reply_count`; `AC-36 · deleting a parent with replies keeps its replies and reply_count` |
| `rls_threads.test.sql` | `AC-21 ·` replies in `#finance` are 0 rows for Priya and Arjun (not joined); replies in `#general` are 0 rows for Meera; replies in `#project-x` read by Priya and Meera |
| `mentions.test.sql` | `AC-22 · a <@id> token in a post writes a message_mention row`; `AC-22 · a mention of someone who can't read the channel is dropped` (Meera in `#general`, Priya in `#finance`); `AC-22 · mentioning yourself writes no row`; `AC-22 · edit adds and removes mentions and keeps seen_at`; `AC-23 · mark_mentions_seen sets seen_at on the caller's rows only`; `AC-23 · deleting a message removes its mentions` |
| `mention_candidates.test.sql` | `AC-22 · "pr" in #general returns Priya`; `AC-21 · Meera is never a candidate in #general and Priya never in #finance`; `AC-22 · at most 8 rows`; `AC-21 · a caller who can't read the channel gets 0 rows` |
| `sidebar_state.test.sql` (extend) | `AC-23 · mention_count counts unseen mentions and drops to 0 after mark_mentions_seen` |
| `rls_mentions.test.sql` | `AC-23 · a user reads only their own mention rows`; `AC-21 · a mention row in a channel the user left isn't readable` |
| `realtime.test.sql` (extend) | `AC-23 · a mention sends mention.created to user:{id} with ids only`; `AC-20 · a reply sends message.updated for the parent` |
| `grants.test.sql` (extend) | `mark_mentions_seen` not executable by `anon` or `authenticated`; `mention_candidates` executable by `authenticated`, not `anon`; `message_mention` not writable by `authenticated` |

**Done when:** `supabase db reset && pnpm db:check-rls && supabase test db` pass in CI's `database` job.

### PR 3 · API and message parts

| Task | Detail |
|---|---|
| 3.1 | `POST /api/channels/:id/messages` with `parentId`: `invalid_parent` → 422 (already in api.md §2 and `errors.ts`; check); the response `Message` carries `mentions` |
| 3.2 | `POST /api/mentions/seen` (signed in): `MarkMentionsSeenBody` (`{ messageIds: uuid[] }`, 1–100, strict) → `rpc('mark_mentions_seen')` → 204; 400 `validation_failed`. `authorize()` gains `mention.seen` (any signed-in user; the function scopes to the caller's rows) |
| 3.3 | `src/lib/messages/read.ts`: `threadReplies(db, parentId)` (`parent_id = :id order by seq`, keyset as ADR-0007); `mentions` filled from the body's `<@uuid>` tokens (Q-S5-6) |
| 3.4 | `src/lib/messages/parts.ts`: `toParts(body)` splits a body into text and mention parts (`<@uuid>` → `{ type: "mention", userId }`); `toBody(parts)`; never produces HTML. Unit tests |
| 3.5 | Contracts: `MentionSeenEvent` / `mention.created` payload in `src/lib/contracts/realtime.ts` (`v: 1`) with a Zod parser |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-20 · a reply returns 201 with parentId and the parent reads replyCount 1` | Integration | AC-20 |
| `AC-20 · a reply to a reply returns 422 invalid_parent and inserts nothing` | Integration | AC-20 |
| `AC-21 · Priya replying in #finance gets 403 not_a_member and one channel.post_denied audit row` | Integration | AC-21, AC-14 (2) (3) |
| `AC-21 · Meera's direct read of #general replies returns 0 rows` | Integration | AC-21 |
| `AC-22 · posting "<@priya>" returns mentions [priya] and Priya reads one mention row` | Integration | AC-22 |
| `AC-23 · POST /api/mentions/seen returns 204 and sidebar_state's mention_count drops` | Integration | AC-23 |
| `AC-23 · POST /api/mentions/seen with 101 ids returns 400 validation_failed` | Integration | AC-23 |
| `AC-36 · deleting a parent with replies returns 204; the parent reads deleted with replyCount kept` | Integration | AC-36 |
| `AC-22 · toParts splits mention tokens and leaves angle brackets in text as text` | Unit | AC-22 |
| `AC-23 · mention.created payload parses and rejects extra content` | Unit | AC-23 |

**Done when:** all CI jobs green.

### PR 4 · UI: thread panel and deleted placeholder

| Task | Detail |
|---|---|
| 4.1 | SCR-04 message row: "Reply in thread" in the action bar (and the narrow always-visible actions from Slice 2); the reply summary ("n replies") on parents with replies opens the thread |
| 4.2 | SCR-05 ThreadPanel at `?thread=<id>`: header "Thread · #[channel]" with close; parent; replies oldest to newest; states default, empty ("No replies yet"), loading (skeleton), error ("Couldn't load replies" with Retry), parent deleted ("The original message was deleted"), can't post (the SCR-04 disabled-with-reason composer). Docked 380 px (`size-thread`) on desktop, overlay on tablet, full screen with a back button on narrow |
| 4.3 | Compact composer in the panel: same send path as SCR-04 (`clientMsgId`, retry, "Not sent", counter, offline queue) with `parentId` |
| 4.4 | Live: a reply's `message.created` (parentId set) appends to an open thread; the parent's `message.updated` refreshes its count in the channel; catch-up on reconnect refetches the open thread |
| 4.5 | AC-36: a deleted top-level message with `replyCount > 0` stays in the list as "This message was deleted." with its reply summary; with no replies it's removed (as today) |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-20 · Priya replies in a thread; the panel shows the reply and the parent shows "1 reply"` | E2E | AC-20 |
| `AC-20 · Vikram sees the count rise live and opens the thread from it` | E2E (two contexts) | AC-20 |
| `AC-20 · a parent with no replies shows "No replies yet"` | E2E | AC-20 |
| `AC-21 · Arjun (not joined) can't open #finance threads; the thread URL shows the admin-not-joined state without replies` | E2E | AC-21 |
| `AC-36 · deleting a parent with replies leaves "This message was deleted." with its reply count, and the thread shows "The original message was deleted"` | E2E | AC-36 |
| axe on SCR-05 (default, empty, parent deleted) at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green.

### PR 5 · UI: mentions and badge

| Task | Detail |
|---|---|
| 5.1 | MentionMenu in both composers: typing `@` then letters calls `mention_candidates` (debounced); arrow keys, Enter/Tab pick, Esc closes; highlighted row; "No one by that name in this channel" (J-11 X1); a pick inserts a mention chip, sent as `<@id>` |
| 5.2 | Mention parts in message rows: `@Display Name` chip (you / other), from `toParts`, rendered as text nodes only (`CLAUDE.md` rule 7). Unknown or unreadable ids render as `@unknown` |
| 5.3 | "Mentions you" row treatment (`mention-me-bg`) on messages and replies whose mentions include the viewer and are unseen at the start of the visit (Q-S5-4) |
| 5.4 | Sidebar mention badge from `sidebar_state.mention_count`; `mention.created` on `user:{id}` bumps it live; seen messages (IntersectionObserver, in channel or thread) batch to `POST /api/mentions/seen` and clear it |
| 5.5 | E-06: opening a channel that has unseen mentions scrolls to the earliest; when that is a reply, the thread opens with the reply highlighted |
| 5.6 | `docs/plans/done-acs.json` gains AC-20, AC-21, AC-22, AC-23, AC-36 |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-22 · typing "@pr" in #general offers Priya; picking her sends a mention` | E2E | AC-22 |
| `AC-21 · typing "@me" in #general offers no Meera; "No one by that name in this channel"` | E2E | AC-21, AC-22 |
| `AC-22 · Priya sees the message that mentions her highlighted` | E2E (two contexts) | AC-22 |
| `AC-23 · Priya's mention badge rises live, and opening the message clears it in every tab` | E2E (two contexts) | AC-23 |
| `AC-23 · a mention in a thread raises the badge; opening the channel opens the thread at the reply` | E2E | AC-23 |
| axe on the composer with the mention menu open and on a highlighted row at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green; `pnpm trace` passes with the new `done-acs.json`.

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-20, AC-21, AC-22, AC-23, AC-36 have passing tests at the layers above
- [ ] `message_mention` has RLS, SELECT-only grants and pgTAP in the same migration; `db:check-rls` passes
- [ ] New write functions are `service_role`-only (pgTAP grants) and mirrored by `authorize()` (unit)
- [ ] Events stay ids only (`mention.created`, reply `message.created` / `message.updated`)
- [ ] Message bodies and mention chips render as text, never HTML
- [ ] Guest RLS matrix (`rls_guest.test.sql`) still passes with replies and mentions in the seed-free tests
- [ ] axe clean on SCR-05 and the mention menu; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists the Slice 5 ACs
- [ ] Deployed to staging and smoke-tested there (needs a human; Slice 0 staging work)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| A reply's two `change_seq` values (reply, parent) look like a gap to clients | Resync storms; duplicate rows | Consecutive values, in the order the triggers fire; unit test in `catch-up.test.ts` for a reply event followed by the parent update |
| The channel list treats replies as top-level messages | Replies appear in the channel | Every channel read and the live handler filter `parent_id is null` (already the case); a test posts a reply and asserts the channel list is unchanged |
| Mention tokens leak names of people the reader can't see (a guest reading `<@id>` of someone outside their channels) | A guest sees a name they shouldn't | Names come from `profile` under RLS; an unreadable id renders `@unknown` |
| The mention menu leaks members of channels the caller can't read | AC-21 fails | `mention_candidates` is `security invoker` over `channel_member` (RLS); pgTAP covers outsiders |
| IntersectionObserver marks mentions seen in a background tab | Badge clears unseen | Only while `document.visibilityState === "visible"` |
| e2e mention tests collide on badge counts across workers | Flaky AC-23 counts | Assert on the badge change for the test's own channel and message, not absolute totals; each test creates its own message |

## 6. Open questions for the owner

| # | Question | Effect on this slice |
|---|---|---|
| Q-S5-1 | ADR-0007 keeps a mention of anyone who can *see* the channel, but the mention menu (data-model §5, `mention_candidates`) offers only channel *members*. In a public channel a non-member workspace member can be mentioned by a typed token, gets a `message_mention` row, but `sidebar_state` lists only their channels, so no badge shows. | Follows the spec as written: the row is kept, the menu lists members only. If mentions should be limited to members (or should surface for non-members), data-model §5 changes |
| Q-S5-2 | Nothing says what happens to mentions when the message is deleted. The badge counts "until they view the message", but a deleted message can't be viewed. | `delete_message` removes the message's mention rows, so the badge drops |
| Q-S5-3 | Does mentioning yourself raise your own badge? | No row for the author's own id |
| Q-S5-4 | AC-22 says a mention "highlights the message for that person"; handoff.md says the yellow row lasts "until viewed". Does the highlight end once seen, or stay on the message for good? | Highlighted while unseen at the start of the visit, for that whole visit; plain on later visits |
| Q-S5-5 | A deleted parent whose replies are all deleted later has `reply_count = 0`. Placeholder or hidden? | Hidden, like any deleted message without replies (AC-36 talks about messages "that have replies") |
| Q-S5-6 | `Message.mentions` (api.md §3.5) lists user ids, but RLS on `message_mention` lets each user read only their own rows, so a reader can't rebuild the list from that table. | `mentions` is the set of ids in the body's `<@uuid>` tokens, on write and on read. It may include someone whose row was dropped (Q-S5-1); the row, not this list, drives the badge and the highlight |
| Q-S5-7 | The 4,000-character limit (AC-41) counts the stored body, in which a mention is a 39-character `<@uuid>` token. Should the composer counter count the stored or the displayed length? | Stored length, so the counter matches the server's 413 |

## 7. What Slice 6 inherits

`message_mention` and its badge (unread counts sit next to it in `sidebar_state`), the rule that thread replies don't count as unreads, the thread panel's own read path, and the IntersectionObserver used for "seen" that read state can reuse.
