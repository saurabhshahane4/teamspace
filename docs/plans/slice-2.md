# Slice 2 · Messaging core — plan

**Milestone:** towards M6, MVP feature-complete (`docs/roadmap.md`) · **Estimate:** 4–5 working days
**Sources:** `docs/trd.md` §3 (NFR-01, NFR-04), §5, §6, `docs/prd.md` §4 (AC-16 to AC-19, AC-31, AC-41) and §6 (NFR-Reconnect), `docs/api.md` §2, §3.5, §4, §5, §6, `docs/data-model.md` §4.6, §4.8, §5, §7, `docs/hld.md` §4.1, §4.5, `docs/screens.md` SCR-04, `docs/handoff.md` §2 and offline, ADR-0003, ADR-0004, ADR-0007

## 1. Goal

> Messaging you can trust: history loads 50 at a time with older pages on scroll, authors can edit and delete their own messages, a failed send stays visible as "Not sent" with Retry and never duplicates, the composer enforces 4,000 characters, and after a dropped connection the client shows "Reconnecting…" and then every message created, edited or deleted while it was away, with no gaps and no duplicates.

Exit criteria (`docs/trd.md` §6): pagination, edit/delete, idempotent retry and catch-up proven end to end.

## 2. Scope

| In | Out (later slice) |
|---|---|
| AC-16: live delivery stays correct with edits and deletes (`message.updated`, `message.deleted`), gap check on `changeSeq` | AC-16's p95 < 1 s measurement (NFR-01): synthetic run on staging, needs the Slice 0 staging work (`needs-human`) |
| AC-17: oldest to newest with author, **avatar** and time | Presence dot on the avatar (Slice 6, AC-24) |
| AC-18: author edits (inline; Enter saves, Esc cancels; "(edited)") and deletes (confirm dialog) their own messages; `PATCH`/`DELETE /api/messages/:id` | Deleted parent with replies shown as a placeholder (AC-36, Slice 5). In Slice 2 nothing has replies, so a deleted message is hidden (ADR-0007) |
| AC-19: latest 50 on open, older pages on scroll (keyset on `seq`) | Opening at the first unread (AC-27, Slice 6) |
| AC-31: "Not sent" with Retry; Retry reuses `clientMsgId`, so no duplicate; 429 `rate_limited` keeps the message as "Not sent" | Thread replies and mentions in `post_message` (Slice 5) |
| AC-41: counter from 3,500 characters, Send disabled above 4,000; 413 `message_too_long` on post and edit | Markdown subset and mention chips (ADR-0007 A7; no AC in this slice) |
| NFR-Reconnect: "Reconnecting…" banner within 3 s; catch-up by `change_seq` on resubscribe and on a gap; sends queued while offline flush with the same `clientMsgId` | Typing indicator (AC-25, Slice 6); the 80-topic cap (only one channel topic is joined in this slice) |
| `message_revision` table with RLS (not readable by users), `edit_message`, `delete_message`, the `post_message` rate limit, `message.updated` / `message.deleted` broadcasts | Revision retention policy (ADR-0007, Security to confirm) |

Notes:
- `message.updated` is also sent for reply-count changes (data-model §7.2); that use arrives with threads in Slice 5. Slice 2 sends it for edits only.
- The client joins only the open channel's topic in Slice 2. Joining every member channel for live sidebar counts is Slice 6 (AC-26).

---

## 3. Work plan

Six pull requests. Each keeps CI green; tests go in before the code that makes them pass.

### PR 1 · Plan (docs only)

This file, and the Slice 2 rows in `docs/plans/progress.md`.

**Done when:** merged into `dev` with CI green.

### PR 2 · Database

One new migration (`supabase migration new slice2_messaging`); committed migrations are not edited.

| Task | Detail |
|---|---|
| 2.1 | `message_revision (id, message_id, body, editor_id, created_at)` with RLS enabled and **no** select policy (not readable by users, ADR-0007), grants per `CLAUDE.md` rule 2, pgTAP in the same PR |
| 2.2 | `edit_message(actor, message, body, request_id?)`: author only; not deleted; 1–4,000 characters (`message_too_long` above); copies the old body to `message_revision`; sets `body`, `edited_at`; takes the next channel `last_seq` as `change_seq`. Returns `{ ok, message }` (`private.message_json`) |
| 2.3 | `delete_message(actor, message, request_id?)`: author only; revision row with the old body; `deleted_at`; body blanked; new `change_seq`. Deleting twice returns `message_not_found` |
| 2.4 | `post_message` rate limit (ADR-0007 step 2, api.md §5): more than 10 messages by the actor in 10 s → `{ ok: false, code: "rate_limited", retryAfter }`. A repeated `clientMsgId` still returns the existing row first and isn't counted |
| 2.5 | Trigger on `message` update: `message.deleted` when `deleted_at` becomes set, else `message.updated` when `change_seq` changes; payload `{ messageId, parentId, changeSeq, v: 1 }` to `channel:{channel_id}` (ids only) |
| 2.6 | Grants: EXECUTE on `edit_message`, `delete_message` for `service_role` only |
| 2.7 | `pnpm db:types` → commit `database.types.ts` |

pgTAP tests (written first):

| File | Tests |
|---|---|
| `edit_message.test.sql` | `AC-18 · Priya edits her own #general message: body, edited_at and a higher change_seq`; `AC-18 · the old body is kept in message_revision`; `AC-18 · Vikram can't edit Priya's message`; `AC-41 · an edit over 4,000 characters returns message_too_long`; editing a deleted message → `message_not_found` |
| `delete_message.test.sql` | `AC-18 · Priya deletes her own message: deleted_at set, body blank, revision kept`; `AC-18 · Vikram can't delete Priya's message`; second delete → `message_not_found` |
| `message_revision.test.sql` | RLS enabled; 0 rows for every seed user and anonymous; no write grants |
| `post_message.test.sql` (extend) | `AC-31 · the 11th message in 10 s returns rate_limited with retryAfter`; `AC-31 · a repeated clientMsgId inside the limit returns the existing row, not rate_limited` |
| `realtime.test.sql` (extend) | `AC-18 · an edit sends one message.updated with the new changeSeq`; `AC-18 · a delete sends one message.deleted`; payloads carry no body |
| `grants.test.sql` (extend) | `edit_message`, `delete_message` not executable by `anon` or `authenticated` |

**Done when:** `supabase db reset && pnpm db:check-rls && supabase test db` pass in CI's `database` job.

### PR 3 · API

| Task | Detail |
|---|---|
| 3.1 | Contracts: `EditMessageBody` (`{ body }`, strict, min 1; the 4,000 limit is the function's, so it answers 413 not 400, as in Slice 0), `MessageUpdated`, `MessageDeleted` in `realtime.ts` |
| 3.2 | `authorize()`: `message.edit`, `message.delete` (author only; the caller must still be able to read the message) |
| 3.3 | `PATCH /api/messages/[id]` → `rpc('edit_message')` → 200 `Message`; `DELETE /api/messages/[id]` → `rpc('delete_message')` → 204. Handler order from `CLAUDE.md` rule 1 |
| 3.4 | `POST /api/channels/[id]/messages`: map `rate_limited` to 429 with `retryAfter` (api.md §2) |

Integration tests (written first):

| Test | AC |
|---|---|
| `AC-18 · PATCH /api/messages/:id as the author returns 200 with editedAt set` | AC-18 |
| `AC-18 · PATCH as another member returns 403 and changes nothing` | AC-18 |
| `AC-18 · DELETE as the author returns 204; the message then reads deleted with an empty body` | AC-18 |
| `AC-18 · DELETE as another member returns 403` | AC-18 |
| `AC-18 · PATCH or DELETE of a message in a channel the caller can't read returns 404 message_not_found` | AC-18, AC-37 |
| `AC-41 · PATCH with 4,001 characters returns 413 message_too_long` | AC-41 |
| `AC-31 · the 11th post in 10 s returns 429 rate_limited with retryAfter` | AC-31 |
| `AC-31 · retrying with the same clientMsgId returns 200 and the same id; one row` (exists from Slice 0; kept) | AC-31 |

**Done when:** `pnpm test` and `pnpm test:integration` pass in CI.

### PR 4 · History, avatars, edit and delete (UI)

| Task | Detail |
|---|---|
| 4.1 | Message row (handoff §2): avatar (`avatar-1`–`avatar-6` tokens by `avatarColor`, initials), author, time, body as plain text, "(edited)" when `editedAt` (AC-17, AC-18) |
| 4.2 | Older pages on scroll: an observer at the top loads `seq < oldest` (50), keeps the scroll position, spinner while loading, stops at the first message (AC-19; api.md §4) |
| 4.3 | Own-message actions (hover, focus and a keyboard-reachable menu; long-press on narrow): Edit turns the row into an inline editor (Enter saves, Esc cancels), Delete opens a confirm dialog (focus trapped, Esc cancels) |
| 4.4 | Live `message.updated` → refetch by id and replace; `message.deleted` → remove the row (no replies yet). Apply by id and `changeSeq` so an older event never overwrites a newer row |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-17 · each row shows author, avatar and time, oldest first` | E2E | AC-17 |
| `AC-19 · opening #general shows the latest 50; scrolling up loads the previous 50 in order` (seeds 120 messages through the API) | E2E | AC-19 |
| `AC-18 · Priya edits her message; Vikram sees the new text and "(edited)" without reload` | E2E (two contexts) | AC-18, AC-16 |
| `AC-18 · Priya deletes her message after confirming; it disappears for Vikram` | E2E (two contexts) | AC-18, AC-16 |
| `AC-18 · no Edit or Delete on someone else's message` | E2E | AC-18 |
| `applyChange` ignores an event whose `changeSeq` is not newer than the row's | Unit | AC-16 |
| axe on the editing state and the delete dialog at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green.

### PR 5 · Send reliability (UI)

| Task | Detail |
|---|---|
| 5.1 | "Not sent" rows get a Retry button that resends the same body and `clientMsgId` (AC-31; hld §4.1). 429 shows "Not sent" too |
| 5.2 | Composer counter "n / 4,000" from 3,500 characters; Send disabled and Enter blocked above 4,000 (AC-41; SCR-04 "Near length limit") |
| 5.3 | A 413 from the server (a client that skipped the check) keeps the text in the composer and shows the counter state |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-31 · a send that fails (network blocked) shows "Not sent" with Retry; Retry posts once and the row confirms` | E2E (route interception) | AC-31 |
| `AC-31 · a retry after a lost response (request reached the server) does not create a duplicate` | E2E: the first response is dropped by interception after the server stored the row | AC-31 |
| `AC-41 · the counter appears at 3,500 characters and Send is disabled at 4,001` | E2E | AC-41 |
| `composerLimit` states for 3,499 / 3,500 / 4,000 / 4,001 characters | Unit | AC-41 |

**Done when:** all CI jobs green.

### PR 6 · Reconnect and catch-up

| Task | Detail |
|---|---|
| 6.1 | `src/lib/realtime/catch-up.ts`: tracks the highest `changeSeq` per channel; detects a gap (`changeSeq > last + 1`); on a gap or on resubscribe, reads `message where channel_id and change_seq > n order by change_seq` under RLS and applies the rows by id (ADR-0003, api.md §4) |
| 6.2 | Connection status from the socket and the topic: "Reconnecting…" banner (handoff Banner, offline variant, `role="status"`) within 3 s of leaving `SUBSCRIBED`; hidden after catch-up |
| 6.3 | Sends while offline stay "Sending" (queued) and flush in order with the same `clientMsgId` after catch-up (hld §4.5) |
| 6.4 | `docs/plans/done-acs.json` gains AC-17, AC-18, AC-19, AC-31, AC-41 |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `NFR-Reconnect · catch-up applies created, edited and deleted rows once each, in change_seq order` | Unit | AC-16 |
| `NFR-Reconnect · a gap in changeSeq triggers one catch-up read` | Unit | AC-16 |
| `NFR-Reconnect · Vikram goes offline: "Reconnecting…" within 3 s; Priya posts, edits and deletes; back online, Vikram sees exactly the result, no duplicates` | E2E (`context.setOffline`, two contexts) | AC-16, AC-18 |
| `AC-31 · a message sent while offline is posted once after reconnecting` | E2E | AC-31 |
| axe on the reconnecting banner at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green; `pnpm trace` passes with the new `done-acs.json`.

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-17, AC-18, AC-19, AC-31, AC-41 have passing tests at the layers above; AC-16 keeps its Slice 0 e2e and gains the edit/delete and reconnect cases
- [ ] `message_revision` ships with RLS, grants and pgTAP in the same migration; `db:check-rls` green
- [ ] Edit and delete are author-only at both layers (`authorize()` unit, pgTAP, integration)
- [ ] NFR-Reconnect e2e passes: banner within 3 s, no gaps, no duplicates
- [ ] axe clean on the new states; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists AC-01, AC-07, AC-12–AC-19, AC-31, AC-41
- [ ] Staging deploy and NFR-01 / NFR-04 measured on staging (needs the Slice 0 staging work, still `needs-human`)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| `context.setOffline` doesn't drop the Realtime WebSocket in Chromium promptly | Banner test times out | Also close the socket through `supabase.realtime.disconnect()` from the page under a test-only hook, or wait on the heartbeat timeout; decide in PR 6 and record it |
| Scroll anchoring jumps when an older page is prepended | Flaky AC-19 e2e | Measure `scrollHeight` before and after and restore the offset; assert by message text, not pixel positions |
| An edit event arrives before the client has the row (paged out) | Row appears out of order | Apply updates only to rows in memory; catch-up never inserts rows older than the loaded window |
| Rate limit counts retries of the same `clientMsgId` | False 429 on AC-31 Retry | The existing-row check runs before the rate limit (task 2.4, pgTAP case) |

## 6. Open questions for the owner

| # | Question | Effect on this slice |
|---|---|---|
| Q-S2-1 | api.md §3.5 lists 403 for `PATCH`/`DELETE /api/messages/:id` by someone other than the author, but no code. `forbidden_role` ("caller's role can't do this") is the closest in §2. Use it, or add a `not_author` code? | Slice 2 uses `forbidden_role` and audits nothing (no audit event is listed for edits in trd §4.3). One-line change if a new code is wanted |
| Q-S2-2 | Editing or deleting an already-deleted message: `message_not_found` (404) or a 409? | Slice 2 returns 404 `message_not_found` |
| Q-S2-3 | The rate limit (api.md §5, ADR-0007) has no AC of its own. Slice 2 tests it under AC-31 because the UI rule ("keep the message as Not sent") lives there. OK, or should it get its own AC? | Tests are named `AC-31 · …` |
| Q-S2-4 | NFR-Reconnect is not an `AC-nn` id, so `pnpm trace` can't enforce it. Tests are named `NFR-Reconnect · …`. Should `trace` learn NFR ids? | No effect on the build |

## 7. What Slice 3 inherits

The message row and its actions, keyset pagination, `applyChange` and catch-up by `change_seq`, the connection banner, the Retry path, and the route-interception pattern for failure e2e tests.
