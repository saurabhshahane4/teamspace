# Slice 11 · Activity and notifications — plan

**Milestone:** Release 2, fourth slice (`docs/roadmap.md` row 11) · **Estimate:** 1 week (roadmap)
**Sources:** `docs/trd.md` §5.3, §6, `docs/prd.md` v1.3 §2.2, §4.5, §4.6, §4.11 (AC-51 to AC-54), `docs/decisions.md` §6 (R2-9), `docs/api.md` §3, §4, §6, `docs/data-model.md` §4, §5, §6, §7, `docs/screens.md` SCR-02, SCR-10, SCR-11, `docs/handoff.md`, ADR-0003, ADR-0008, ADR-0010, ADR-0011, ADR-0014, ADR-0017, ADR-0018, ADR-0019 (new), `docs/plans/slice-9.md` (Q-S9-20: per-person signals on `user:{id}`), `docs/plans/slice-10.md` (the `?at=` jump)

## 1. Goal

> One place lists what needs me: mentions of me, new direct messages, and replies in threads I started or replied in, newest first, unread marked; opening one marks it read and takes me to the message. If I opt in, the browser tells me about a mention or a direct message while I'm not looking at the app, without ever carrying message text in a Realtime event. I can mute a channel (or a conversation) so it stops being bold and stops notifying, though mentions still count and notify, and I can switch on do-not-disturb so nothing pops up, while teammates see a mark on my avatar.

Exit criteria (`docs/trd.md` §6): activity view; notifications E2E with permissions granted; muted and DND states.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-51: SCR-11 at `/w/:ws/activity`, `activity_feed` and `activity_unread_count`, `activity_read`, `POST /api/activity/read`, a sidebar entry with a live unread count, jump with Slice 10's `?at=` | A "mark all as read" button, filters by type, a "saved" or "later" list, email digests |
| AC-52: the opt-in prompt, the Notification API from open tabs, one tab shows each notification, text fetched under RLS, ADR-0019 | Web Push, a service worker, VAPID keys, a push server, anything while no tab is open, notifications for thread replies, sound |
| AC-53: `channel_mute`, `PUT` / `DELETE /api/channels/:id/mute`, header button, muted look in the sidebar | A sidebar context menu (the header button is keyboard-reachable; a right-click menu isn't), a muted list (Slice 14, AC-67) |
| AC-54: `do_not_disturb`, `PUT` / `DELETE /api/me/dnd`, the profile dialog, the avatar mark | DND schedules by day and hour (Slice 14, AC-67), a custom end time, per-workspace DND |
| Out of scope: the settings page (Slice 14), email notifications, files (Slice 12) | |

Notes:
- **One pull request**, stacked on Slice 10 (#60, which is stacked on #59), commits in the order plan → tests (seen failing) → database → API → app logic → UI.
- **CI is blocked** by a GitHub billing problem at the time of writing, so local runs are the gate.
- **Tests own their data** (as Slices 8 to 10). Every new e2e `describe` is tagged `@smoke`.
- **No new error code.** Refusals reuse `not_a_member`, `channel_not_found`, `validation_failed`.

---

## 3. Work plan

### 3.1 Database (one migration, `supabase migration new slice11_activity_notifications`)

| Task | Detail |
|---|---|
| 1 | `activity_read (user_id, message_id, read_at)`: which activity items a person has opened. RLS: own rows; `SELECT` only for `authenticated` |
| 2 | `channel_mute (user_id, channel_id, created_at)`: RLS own rows in channels they can still read; a trigger removes the row when the person leaves the channel |
| 3 | `do_not_disturb (user_id, until, created_at)`: `until` null means "until turned off". RLS: a row is readable only while it is in force (`until is null or until > now()`) and only by its owner or by someone who can read that person's `profile` (Q-S11-14) |
| 4 | Write functions, `service_role` only, each returning `{ ok, … }` or `{ ok: false, code }`: `mark_activity_read(actor, message_ids[])`, `set_channel_mute(actor, channel, muted)`, `set_dnd(actor, until)`, `clear_dnd(actor)` |
| 5 | Read functions, `security invoker`, `authenticated`: `activity_feed(ws, before_at, before_id, limit, unread_only)` and `activity_unread_count(ws)` |
| 6 | Events, ids only: `activity.created` (a reply in a thread you're in) and `activity.read` and `mute.changed` on `user:{id}`; `dnd.changed` on `workspace:{id}` for each workspace the person belongs to |
| 7 | `message_mention_user_idx (user_id)`; `pnpm db:types`, committed |

pgTAP (written first): `supabase/tests/activity.test.sql`, `activity_events.test.sql`, `rls_notifications.test.sql`; `grants.test.sql` and `rls_enabled.test.sql` extended.

| Case | Test |
|---|---|
| Mention | the mentioned member sees it; unread until seen or opened; read once `activity_read` has it |
| DM | a participant sees top-level messages of their one-to-one and group conversations from when they joined; not their own; unread follows `last_read_seq`; an outsider, an admin who isn't a participant and a guest outside it see nothing |
| Reply | the thread's author and anyone who replied see later replies by others; someone who never took part sees none; a reply of their own is never listed |
| Removed | a member removed from a private channel (or who left it) loses its items at once, the count included |
| Guest | an invited guest sees mentions and replies in their channel and DMs they are in; never another channel |
| Admin non-member | no private-channel or DM items |
| Deleted | a deleted message never appears |
| Equivalence | every message the feed lists is one `select` on `message` returns as that person |
| Window and order | items older than 30 days don't appear; newest first; keyset paging with no gaps or repeats |
| Muted | a muted channel's replies and DMs don't raise the count, a mention in it still does (AC-53) |
| `activity_read` | readable only by its owner; direct writes refused; `mark_activity_read` ignores messages the actor can't read |
| `channel_mute` | owner only; a member can mute; a non-member and outsider can't; leaving clears it; a muted DM is allowed |
| `do_not_disturb` | owner reads own; a co-member who can see the profile reads it; a guest who shares no channel with the person doesn't; an outsider doesn't; an expired row reads as absent; `set_dnd` refuses a past time and more than 72 hours; direct writes refused |
| Events | each event is sent once, to the right topic, with ids only |

### 3.2 API (`src/app/api/**`, `src/lib/activity`, `src/lib/notifications`)

| Method · Path | Does | Handler order |
|---|---|---|
| `POST /api/activity/read` | `{ messageIds }` (1 to 100) → 204: marks those items read for the caller | `requireUser` → Zod → `decideOwnState` (always allowed for a signed-in caller: it only touches the caller's own rows and ignores what they can't read, as `POST /api/mentions/seen`) → `mark_activity_read` |
| `PUT /api/channels/:id/mute` | → 204, idempotent | `requireUser` → Zod → `authorize("channel.mute")` → on deny `writeAudit("channel.mute_denied")` + `apiError` → `set_channel_mute` |
| `DELETE /api/channels/:id/mute` | → 204, idempotent | same |
| `PUT /api/me/dnd` | `{ until: ISO time \| null }` → 200 `{ until }` | `requireUser` → Zod → `decideOwnState` → `checkDndUntil` (a past time or one more than 72 hours away is `validation_failed`) → `set_dnd` |
| `DELETE /api/me/dnd` | → 204 | `requireUser` → `decideOwnState` → `clear_dnd` |

### 3.3 Client logic

| Task | Detail |
|---|---|
| 1 | `UserEventsProvider` in `src/lib/realtime/provider.tsx`: **one** subscription to `user:{id}` for the whole workspace layout; `useUserTopic` registers on it (supabase-js allows one channel object per topic, so a second subscriber would break the first) |
| 2 | `src/lib/activity/`: `read.ts` (`readActivity`, `toItem`), `plain.ts` (a message body as plain text), `href.ts` (where an item opens), `counts.tsx` (`ActivityCountProvider`: the unread count, live) |
| 3 | `src/lib/notifications/`: `decide.ts` (pure: should this event show?), `tomorrow.ts` (the DND end times), `settings.ts` (opt-in in `localStorage`), `focus.ts` (does any tab have focus?), `claim.ts` (one tab shows it: Web Locks, with a BroadcastChannel fallback), `provider.tsx` (events → fetch text under RLS → `new Notification`), `mutes.tsx` (`MuteProvider`) |
| 4 | `PresenceProvider` gains DND: `dndOf(userId)`, `ownDnd`, `setDnd`, from `dnd.changed` on `workspace:{id}` |

### 3.4 UI

| Task | Detail |
|---|---|
| 1 | SCR-11 `/w/:ws/activity` (server component for the first page, client component for live updates and "Show more"); sidebar "Activity" link with its unread badge above "Search" |
| 2 | The opt-in prompt (banner, `role="region"`), shown on workspace pages until answered; a "Browser notifications" switch in the profile dialog and on SCR-11 |
| 3 | The channel and conversation header: a "Mute" / "Unmute" button (`aria-pressed`); the sidebar's muted look (normal weight, no unread badge, a bell-off icon, mention badge kept) |
| 4 | Profile dialog: "Do not disturb" (30 minutes, 1 hour, Until tomorrow, Until I turn it off, Turn off); the moon mark on every avatar of a person in DND |

### 3.5 Tests

| Test | Layer | AC |
|---|---|---|
| pgTAP (above) | pgTAP | AC-51, AC-53, AC-54, AC-07, AC-21, AC-45, AC-09 |
| Unit: `decideNotification` (focused tab, other tab focused, muted, DND on / expired, own message, mention in a muted channel, DM, dedupe, opt-out, permission), `tomorrow`, `plain`, `href`, `settings`, contracts | Unit | AC-51 to AC-54 |
| Integration: each route as member, non-member (403 `not_a_member` with an audit row), outsider (404 `channel_not_found`, audited), guest, admin who isn't a DM participant; DND past, far future, off; `mark` of unreadable ids; `anon` refused; the read functions as each role | Integration | AC-51 to AC-54, AC-45 |
| E2E (`@smoke`): activity live update and mark-read and jump; removed from a private channel loses items; mute behaviour; DND mark seen from another browser; notifications with `permissions: ['notifications']` and a recording `window.Notification` (shown when unfocused, not when focused, not for own, not in DND, not for a muted channel unless mentioned, one of two tabs, click opens the message) | E2E | AC-51 to AC-54 |
| axe on SCR-11 (list, empty), the prompt, the profile dialog and the muted header at 360 and 1280 px | E2E | NFR-06 |

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-51 to AC-54 have passing tests at the layers above
- [ ] Every new table ships with RLS, `SELECT`-only grants and pgTAP in the same migration; `pnpm db:check-rls` green
- [ ] No message text in any Realtime event (the new events carry ids and flags only); the notification text is read under RLS in the browser
- [ ] No `dangerouslySetInnerHTML`; activity and notification text is plain text
- [ ] The service-role key still appears only in `src/lib/supabase/service.ts`
- [ ] axe clean on the new states at 360 and 1280 px; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists AC-51 to AC-54 only when each is fully tested; `pnpm trace` green
- [ ] Deployed to staging and smoke-tested there (needs a human); real-browser notification check on Chrome, Firefox and Safari (needs a human)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| A second subscriber breaks the `user:{id}` topic | A page loses its membership or read-state events | One `UserEventsProvider` owns the subscription; `useUserTopic` registers on it; existing e2e re-run |
| Notifications for what the person can't read | A removed member is told about a private channel | The text is read in the browser under RLS; no row, no notification; tested |
| Two tabs both notify | Two pop-ups for one message | Web Locks claim per message id, held ten seconds; a BroadcastChannel fallback; tested with two tabs |
| The feed scans too much | Slow count at 1M messages | Three index-driven branches (mentions of me, my conversations, my threads), a 30-day window, the count asks for at most 100; measured in §7 if time allows |
| Local Auth throttling and load | e2e sign-in timeouts | Tests make few users; run spec files singly; report what still fails |

## 6. Questions and decisions

The owner delegated these: **decided by Claude on the owner's behalf, 2026-11-29.** The "Spec" column says where the spec changed in this pull request.

| # | Question | Decision | Spec |
|---|---|---|---|
| Q-S11-1 | What is an activity item | One per message, of three kinds, in this priority when a message qualifies for several: **mention** (a `message_mention` row for me), **dm** (a top-level message in a conversation I'm in, not mine, sent after I joined it), **reply** (a reply by someone else in a thread I started or replied in). My own messages never appear. Deleted messages never appear. Replies inside a conversation are "reply" items | `screens.md` SCR-11, `data-model.md` §5 |
| Q-S11-2 | How far back | 30 days. There is no scheduled job, so the window is applied when reading. Older items are not deleted, they just don't list | `data-model.md` §5 |
| Q-S11-3 | Read and unread | `activity_read` records the items a person opened. A mention is unread until it was seen anywhere (`message_mention.seen_at`, AC-23) or opened; a dm until the person has read the conversation past it (`last_read_seq`, AC-27) or opened it; a reply until opened. So reading a DM in its own page clears its items, as reading a channel clears its bold | `data-model.md` §4.7b, §5 |
| Q-S11-4 | Who may see an item | Nobody beyond the caller's own reading rights: the feed is a `security invoker` function over `message`, `channel` and `message_mention`, all under RLS. A person removed from a private channel (or who left) stops seeing its items at once, the count included; an admin who isn't a participant sees no DM item; a guest only items in channels and conversations they're in (AC-07, AC-09, AC-21, AC-45). **Security-relevant**: there is no definer function and no admin override | `data-model.md` §5, §6 |
| Q-S11-5 | Opening an item | The item is a link to the message: `/w/:ws/c/:channel?at=<message>` (a reply: `?at=<parent>&thread=<parent>&reply=<id>`), Slice 10's jump. Before navigating, the page sends `POST /api/activity/read` with `keepalive`, so a slow network never blocks the jump; a failure leaves the item unread and the jump still works | `screens.md` SCR-11, `api.md` §3.5a |
| Q-S11-6 | Count in the sidebar | "Activity" above "Search", badge = unread items, "99+" above 99 (the function counts at most 100). Muted conversations and channels' non-mention items don't add to it (Q-S11-11). Live: `mention.created`, `dm.message.created`, `activity.created`, `activity.read`, `read_state.updated`, a seen batch in any tab, and the tab becoming visible re-read `activity_unread_count`; events never carry the text | `screens.md` SCR-02, SCR-11, `api.md` §6 |
| Q-S11-7 | Mark all read | Not built: no AC asks for it. With the 30-day window, an old backlog ages out | `screens.md` SCR-11 |
| Q-S11-8 | Notification API or Web Push | The Notification API from an open tab (ADR-0019). No service worker, no push server, no VAPID secrets. Closed tabs get nothing, and the prompt says so | ADR-0019, `decisions.md` §6 |
| Q-S11-9 | Opt-in | Per browser, stored in `localStorage` (`teamspace:notifications:{userId}` = `on` or `off`), because the permission itself is per browser. The prompt is a banner on workspace pages while the person hasn't answered and the browser hasn't blocked notifications: "Get notified about mentions and direct messages. This works while teamspace is open in a tab; you won't be notified when it's closed." with **Turn on** and **Not now**. Only **Turn on** (a click) calls `Notification.requestPermission()`. "Not now" is remembered per person and browser; the switch in the profile dialog and on SCR-11 still turns it on later. A blocked browser shows how to unblock instead of a button | `screens.md` SCR-02, SCR-10, SCR-11 |
| Q-S11-10 | What notifies, and the text | A new mention (`mention.created`) or a message in one of my conversations (`dm.message.created`, replies included), by someone else, while no teamspace tab has focus. Never my own messages (the event's author and the fetched row are both checked). The client reads the message, author and channel under RLS; no row (not readable, deleted) means no notification. Title: "Priya in #general", or "Priya" in a one-to-one, "Priya in a group conversation"; body: the text as plain text (`<@id>` becomes "@Name"), cut at 140 characters; `tag` = message id. No sound, no icon beyond the default | ADR-0019, `api.md` §6 |
| Q-S11-11 | Mute: scope and effect | A member (any role, a guest too) mutes a channel they're in, and a conversation they're in. Muted: the name isn't bold and shows no unread count in the sidebar, no browser notification for ordinary messages, its replies and DMs don't add to the Activity count; **mentions still show their badge, count and notify** (AC-53). The channel keeps working otherwise. Leaving a channel clears the mute. Muting a group conversation: a mention in it still notifies | `data-model.md` §4.7c, `screens.md` SCR-02, SCR-04, SCR-09 |
| Q-S11-12 | Where mute is set | A "Mute" / "Unmute" button with a bell icon in the channel and conversation header (`aria-pressed`, label changes). Not a right-click menu: it can't be reached by keyboard. The sidebar shows the result (bell-off icon, normal weight) | `screens.md` SCR-02, SCR-04 |
| Q-S11-13 | DND: durations and "tomorrow" | 30 minutes, 1 hour, until tomorrow, until turned off. **"Tomorrow" is 09:00 the next calendar day in the browser's time zone**, computed in the browser (`tomorrow.ts`) and sent as an ISO time; the server doesn't know zones. The API accepts a time in the future and at most 72 hours away (a DST change can't make "tomorrow" fall outside it); "until turned off" is `until: null`. DND schedules are Slice 14 | `api.md` §3.7, `screens.md` SCR-10 |
| Q-S11-14 | Who sees DND | The person, and anyone who can read their `profile` (the existing rule: workspace members, guests only for people they share a channel with). The state is `until` and nothing else; an expired row reads as absent. The mute list is private to its owner | `data-model.md` §4.7d, §6 |
| Q-S11-15 | DND effect and the mark | While on, no browser notifications (own tabs read their own row and the `dnd.changed` event). In-app badges and counts keep working: DND stops interruptions, not information. Others see a moon icon on the avatar next to the presence dot, accessible name "Do not disturb". It ends by itself at `until` (the client clears the mark when the time passes; the row is invisible after that even without a job) | `screens.md` SCR-10, handoff Avatar |
| Q-S11-16 | How the other tab and person hear of DND | `dnd.changed` `{ userId }` broadcast on `workspace:{id}` for each workspace of the person (ids only; the topic already carries presence for everyone in it); listeners re-read `do_not_disturb` under RLS, so a guest who can't see the person learns nothing | `data-model.md` §7.2, `api.md` §6 |
| Q-S11-17 | Only one tab notifies | Each tab asks `navigator.locks` for `notify:<messageId>` with `ifAvailable`; the one that gets it shows the notification and holds the lock ten seconds. Without Web Locks a `BroadcastChannel` claim with a random tab id, lowest wins after 150 ms. And no tab notifies while another tab of the same browser has focus: tabs tell each other when they gain or lose focus | ADR-0019 |
| Q-S11-18 | Clicking a notification | `window.focus()`, close the notification, go to the message with the same link as an Activity item (the first tab that showed it handles the click). It also marks the activity item read | ADR-0019 |
| Q-S11-19 | One subscription for `user:{id}` | A `UserEventsProvider` in the workspace layout owns it; `useUserTopic` (channel screen) registers on it. Realtime counts topics per connection and supabase-js keeps one channel object per topic, so a second subscriber would break the first | ADR-0019, `data-model.md` §7.2 |
| Q-S11-20 | Endpoints, audit, errors | Four routes (§3.2). A refused mute (not a member, or can't see the channel) is audited as `channel.mute_denied` with the code as the reason; outsiders to the workspace get 404 with no audit row (nothing to audit it against, Q-S7-8). Activity read and DND have no refusal path beyond validation, so nothing is audited. No new error code | `api.md` §2, §3 |
| Q-S11-21 | Rate limits | None beyond the existing ones: every call is idempotent and touches only the caller's own row | `api.md` §5 |
| Q-S11-22 | Tab focus, defined | A tab is "focused" when `document.hasFocus()` and the page is visible. Any focused tab of this browser suppresses notifications | ADR-0019 |

---

## 7. Results (local, 2026-11-29, owner's Mac; CI is blocked by GitHub billing)

| Command | Result |
|---|---|
| `pnpm lint && pnpm typecheck` | green |
| `pnpm test` | 47 files, 462 tests passed |
| `supabase db reset` then `supabase test db` | 48 files, 981 tests passed (the suite assumes the pristine seed: run it straight after a reset, as the other files do) |
| `pnpm test:integration` | 16 files, 181 tests passed |
| `pnpm db:check-rls` | passed |
| `pnpm trace` | green; AC-51 45 tests, AC-52 23, AC-53 31, AC-54 42 |
| `pnpm exec playwright test e2e/activity-notifications.spec.ts --workers=2` on a production build | 18 of 18 passed (axe at 360 and 1280 px included) |
| the whole e2e suite, 193 tests, `--workers=2` | two full runs each ended with 10 failures (182 and 178 passed), a different set each time, none in a file that failed in both runs; every failing file passed when re-run alone with `--workers=1` (shortcuts 11, threads 7, formatting 6, members 8, reconnect 4, messages 9, private-channel 8, unreads 7, mentions 7). Causes seen: the local Auth limit (30 password sign-ins per 5 minutes, "Received /sign-in" after a slow sign-in), seed users shared between parallel workers, and, once, the 200-channel cap reached by many earlier runs (409 `limit_reached` on `POST /channels`, fixed by `supabase db reset`) |

Not done here: the keyboard and VoiceOver pass, a notification check in real Chrome, Firefox and Safari (the tests replace `window.Notification`; focus-on-click and OS settings need a person), a staging smoke test.

## 8. After this slice

Slice 14 (settings, AC-67) can list muted channels and add DND schedules and per-kind notification choices on the same tables; the opt-in moves to the Notifications tab. Web Push could be added later with its own ADR superseding ADR-0019's "closed tabs get nothing".
