# Slice 18 · Unreads and Threads — plan

**Milestone:** Phase F, after Release 2 (`docs/roadmap.md` row 18) · **Estimate:** 1 week
**Sources:** `docs/prd.md` v1.5 §4.18 (AC-86 to AC-90), AC-21, AC-26, AC-27, AC-51 (now worded for follows), AC-52, AC-53, §5 "Followed thread"; `docs/decisions.md` §8 (FF-4, FF-5); ADR-0026 (new), ADR-0008, ADR-0019, ADR-0004; `docs/data-model.md` §4.5, §4.7n, §5, §6, §7.2, §8; `docs/api.md` §2, §3.5d, §4, §6; `docs/screens.md` SCR-02, SCR-04, SCR-05, SCR-19, SCR-20; `docs/trd.md` §4.3, §5.3, §6 row 18

## 1. Goal

> A person catches up on everything unread in one place and clears it, keeps up with the threads they're part of and answers them inline, follows or unfollows any thread they can read, and marks a message unread to come back to it. **Nothing they can't read now ever appears, and an unfollowed thread stops sending reply items and notifications while mentions still arrive.**

Exit criteria (`docs/trd.md` §6): the views return only what the reader can read now (RLS matrix rows per role, §5.3); follow rules tested in pgTAP; mark unread syncs across tabs e2e. `pnpm trace` is green with AC-86 to AC-90 in `done-acs.json`.

## 2. Scope

| In | Out (later, or no AC) |
|---|---|
| AC-86: `unread_conversations`, `mark_conversations_read`, `POST /api/workspaces/:wsId/unreads/read`, SCR-19 | Sorting or filtering Unreads; Unreads for replies (they're Threads) |
| AC-87: `thread_follow.last_read_seq`, `followed_threads`, `mark_thread_read`, `POST /api/threads/:id/read`, SCR-20 with the existing composer inline | A "Later" list (FF-7) |
| AC-88: `mark_unread`, `POST /api/messages/:id/unread`, `read_state.updated` `back` flag, the hover action and the moved "New messages" line | Mark unread on a reply (replies aren't counted unread, ADR-0008) |
| AC-89: Unreads and Threads sidebar entries and rail entries (`RAIL_ENTRIES`, `RailMarks.unreadsCount` / `threadsCount`) with marks; `thread_unread_count`; the layout's live counts | — |
| AC-90: `thread_follow`, automatic follows (triggers), backfill, `set_thread_follow`, `PUT`/`DELETE /api/messages/:id/follow`, Follow in SCR-05 and in the message's More menu; AC-51 items and AC-52 notifications follow follows | Muting a single thread beyond unfollowing |

Notes:
- **One pull request to `dev`**, stacked on the familiar-feel spec (#80), built in parallel with Slices 16, 17 and 19 (FF-3).
- **Migrations (range `20261203200000`–`20261203299999`):** `20261203200000_slice18_thread_follows.sql` (everything new) and `20261203210000_slice18_activity_follows.sql` (only the two Activity functions replaced, so Slice 19's "Reminder" change to Activity can be reconciled against exactly that file). `database.types.ts` additions are hand-written in the generated format (Q-S18-12).
- **Collision rules (FF-4):** "Mark unread" and "Follow thread" are two entries in Slice 16's `MESSAGE_MENU_ITEMS` (E-1), with their rules in `mark-unread-action.ts(x)` / `thread-follow-action.tsx` and five fields on `MessageActionContext` filled in `LiveRow`; Unreads and Threads are two entries in `RAIL_ENTRIES` (E-2); the sidebar entries are standalone (`unreads-link.tsx`, `threads-link.tsx`) inserted next to `activity-link.tsx` with a three-line edit; `composer.tsx` is not touched; `authorize()` additions live in `src/lib/authz/follows.ts`.

## 3. Work plan

### 3.1 Database

| Task | Detail |
|---|---|
| 1 | `thread_follow (user_id, message_id, channel_id, following, last_read_seq, updated_at)`, PK `(user_id, message_id)`, partial indexes on `user_id` and `message_id` where following. RLS `user_id = auth.uid() and private.can_read_channel(channel_id)`, SELECT-only grant, in the same migration |
| 2 | Backfill: starters of threads with replies and repliers follow, read up to the newest reply (Q-S18-4) |
| 3 | Triggers `thread_follow_on_reply` (`message`) and `thread_follow_on_mention` (`message_mention`) — FF-5 |
| 4 | Write functions (service role only): `set_thread_follow`, `mark_thread_read`, `mark_unread`, `mark_conversations_read` |
| 5 | Reads (`security invoker`, `authenticated` only): `unread_conversations`, `followed_threads`, `thread_unread_count` |
| 6 | Events: `thread.changed` on `user:{id}` (`threadId` only); `private.read_state_updated_broadcast` replaced to add `back: true` when the position moved back, and only then |
| 7 | Second migration: `public.activity_feed` and `private.activity_created_broadcast` replaced (same signatures, grants and triggers) so thread replies follow `thread_follow` |

### 3.2 API

| Task | Detail |
|---|---|
| 1 | Contracts `src/lib/contracts/catch-up.ts` (`MarkConversationsRead`, `ThreadChanged`); `ReadStateUpdated` gains optional `back` |
| 2 | `authorizeThread` / `decideThread` in `src/lib/authz/follows.ts` (mirrors the functions); `OwnStateAction` gains `thread.read` |
| 3 | `PUT`/`DELETE /api/messages/:id/follow`, `POST /api/messages/:id/unread` (denials audited: `thread.follow_denied`, `message.unread_denied`), `POST /api/threads/:id/read` (own state, nothing audited), `POST /api/workspaces/:wsId/unreads/read` (workspace member) |

### 3.3 UI

| Task | Detail |
|---|---|
| 1 | `CatchUpProvider` in the workspace layout: the Unreads and Threads counts, re-read on the person's own events; `version` drives the screens |
| 2 | Sidebar `UnreadsLink`, `ThreadsLink` next to Activity; on a conversation page the Unreads mark comes from the sidebar's live counts (`liveUnreadConversations`) |
| 3 | SCR-19 `/w/[ws]/unreads` and SCR-20 `/w/[ws]/threads`: server components read the first render; client screens re-read on `version`; the frame wraps the sidebar in the live count providers so Mark as read clears it at once |
| 4 | `ThreadFollowsProvider` in the channel screen (one wrapper); "Mark unread" and "Follow thread" items in the More menu (`MESSAGE_MENU_ITEMS`); `ThreadPanelFollow` in SCR-05's header marks the thread read on open and per new reply |
| 5 | Channel screen: the visit's `lastReadSeq` becomes settable; `read_state.updated` with `back` for this conversation (here or in another tab) moves the "New messages" line |

### 3.4 Tests (named by AC)

| AC | Database (pgTAP) | Integration | Unit | E2E |
|---|---|---|---|---|
| AC-86 | `unreads_threads.test.sql`: each role's conversations (member, admin not in #finance or a DM, guest, author with nothing unread, anonymous refused), order, muted left out unless mentioned, Mark as read (forward only, capped at the last message, mentions seen, other conversations ignored, workspace and list checks), lost access | `catch-up.test.ts`: 204, ignores conversations not joined, caps at last seq, 400, 404 `workspace_not_found`, 401 | `catch-up.test.ts`: mark-all items, more line, body contract | `catch-up.spec.ts`: list + axe; Mark all as read clears the sidebar in a second tab; Mark as read for one leaves the other |
| AC-87 | `unreads_threads.test.sql`: followed threads per role equal the caller's own selects, unread counts (replier reads to own reply), order, muted not unread, lost access, admin's unreadable follow hidden; `thread_follows.test.sql`: `mark_thread_read` | `POST /api/threads/:id/read` 204/400/401 | — | Threads list + axe; inline reply shows and clears the unread mark and the Threads badge |
| AC-88 | `mark_unread`: position, counts from there (`unread_conversations` and `sidebar_state`), `back` payload, forward payload unchanged, refusals | 200 body and position; 400 reply; 403 not joined; 404 guest; audit rows; 401 | `applyUnreadEvent` re-reads on `back` at count 0; parser; row rule | Mark unread moves the line and makes the channel bold with count 2 in another tab |
| AC-89 | `thread_unread_count` per person, after unfollow | — | `liveUnreadConversations` (muted, mentions) | Unreads badge and Threads badge appear and clear |
| AC-90 | `thread_follows.test.sql`: table, grants, triggers; follow on reply, on mention (reply and parent), starter on first reply, explicit unfollow sticks, own reply and new mention re-follow, explicit follow starts read; who may follow (public not joined, admin, guest, DM, reply, unknown, system line, null); RLS private and per access; `thread.changed` ids only. `activity_follows.test.sql`: unfollow stops `activity.created` and reply items, mention still arrives, starter who unfollowed first, follow by hand | follow/unfollow idempotent; 404 + audit; 400 + audit; 404/401 | `decideThread` matrix; row rule; `thread.changed` parser | Unfollow in SCR-05 stops thread-reply Activity; a mention still arrives |

`grants.test.sql` lists `thread_follow` among the public tables.

## 4. Definition of done (`docs/trd.md` §5.6)

1. Every AC has passing tests at the layers above, named by AC.
2. RLS and grants tests updated for `thread_follow`.
3. axe clean on SCR-19 and SCR-20 (e2e); keyboard: every action is a button or link in tab order, the hover actions show on focus (`group-focus-within`).
4. `docs/` updated: this plan, ADR-0026, data-model, api, screens SCR-19 and SCR-20, trd §4.3 and §5.3.
5. Staging smoke after merge (deploy is the owner's step).

## 5. Risks

| Risk | Mitigation |
|---|---|
| Trigger order: `activity_created_broadcast` fires before `thread_follow_on_reply` (names sort), so on a thread's first reply the starter's follow row doesn't exist yet | The broadcast implies the starter's follow unless they unfollowed (tested: "the first reply tells the thread's author") |
| Moving `last_read_seq` back breaks "only forward" assumptions | Only `mark_unread` does it; `read_state.updated` says `back`; `applyUnreadEvent` re-reads on it (ADR-0026) |
| A re-follow (own reply, new mention) brings the thread's earlier replies back into Activity | Accepted and recorded (ADR-0026 consequences); they are real replies in a thread the person follows |
| Unreads mark on non-conversation pages doesn't rise for a new message in a channel (no user-topic event for channel messages, Q-S9-20) | Same limit as the sidebar counts on those pages today; it updates on visibility and every user-topic event; on conversation pages it is live |
| Parallel slices change the same files | Standalone components and minimal insertions (§2 notes); the PR lists every shared file |
| Slice 19 replaces `activity_feed` too | Our change is alone in `20261203210000_slice18_activity_follows.sql`; Slice 19 must start from that body |

## 6. Questions and decisions

Each decided by Claude on the owner's behalf, 2026-12-02.

| # | Question | Decision |
|---|---|---|
| Q-S18-1 | Where does follow state live? | A `thread_follow` table, one row per person and thread (ADR-0026) |
| Q-S18-2 | When is a message "a thread"? | Once it has a reply. A starter follows from the first reply; a person mentioned in a top-level message follows it straight away (it lists once it has replies) |
| Q-S18-3 | Does an unfollow stick? | Yes, against others' replies (`following = false` kept). The person's own reply, or a new mention of them, follows again: they took part again (FF-5) |
| Q-S18-4 | Backfill: are existing threads unread? | No: starters and repliers follow, read up to the newest reply |
| Q-S18-5 | Following by hand: read or unread? | Read up to the newest reply: you follow what comes next |
| Q-S18-6 | Activity: which replies are items? | Replies in threads the person follows (any time in the 30 days), not their own; a mention stays a mention whatever the follow |
| Q-S18-7 | Unreads: which messages, and how many? | Top-level messages after the read position (others' and the person's own, for context; counts are others' only), the newest 50 shown oldest first, with a link to the rest in the conversation |
| Q-S18-8 | Muted channels in Threads? | Listed with "Muted", never marked or counted unread (AC-53: no bold for unreads) |
| Q-S18-9 | Mark as read: up to what? | The newest message shown, never beyond (a message that arrived meanwhile stays unread), and the person's unseen mentions in those messages are marked seen so the badge clears too |
| Q-S18-10 | New error codes? | None: refusals reuse `message_not_found`, `validation_failed`, `not_a_member`, `workspace_not_found` |
| Q-S18-11 | Mark unread: back only, or exactly before? | Exactly before the message (back or forward), as other tools do; replies can't be marked |
| Q-S18-12 | `database.types.ts` | Hand-written in the generated format, because the shared local stack can't be reset while other slices run; CI's "Generated types are current" step checks it against `pnpm db:types` |
| Q-S18-13 | Rail entries and More menu items | Built after Slice 16 merged, through its extension points: E-1 (`MESSAGE_MENU_ITEMS`, the items sit before Pin) and E-2 (`RAIL_ENTRIES` after Activity, marks from `useUnreadsMark` / `useThreadsMark` through `useRailMarks`) |

## 7. Results

See the pull request for the test results and CI status of this slice.
