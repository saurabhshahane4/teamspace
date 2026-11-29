# Slice 13 · Profiles, status, pins, saved items, topics — plan

**Milestone:** Release 2, sixth slice (`docs/roadmap.md` row 13) · **Estimate:** 1 week (roadmap)
**Sources:** `docs/trd.md` §5.3, §6, `docs/prd.md` v1.3 §2.2, §4.13 (AC-58 to AC-61, AC-64), `docs/decisions.md` §6, `docs/api.md` §2, §3.3, §3.5, §3.7, §4, §6, `docs/data-model.md` §4, §5, §6, §7, `docs/screens.md` SCR-04, SCR-06, SCR-10, `docs/handoff.md`, ADR-0003, ADR-0004, ADR-0005, ADR-0007, ADR-0017, `docs/plans/slice-9.md` (a DM is a channel; topics are channels only), `docs/plans/slice-11.md` (do not disturb, the user topic hub), `docs/plans/slice-12.md` (stack base)

## 1. Goal

> A person can set a status (an emoji and up to 100 characters) that clears when they choose, and others see it live next to their name. Anyone can open a profile card from a name or avatar to see title, time zone and the person's current local time, and start a direct message from it. Anyone who can post in a conversation can pin and unpin its messages; the header counts the pins and opens the list. A person can save any message they can read to a private Saved list that drops what they can no longer read. Any non-guest channel member can edit the topic, and the change is posted in the channel as a system line that nobody can forge, edit or delete.

Exit criteria (`docs/trd.md` §6): the profile card replaces the Slice 9 stand-in; saved items and profile fields tested as private to those who may read them; pins and the topic live for everyone in the channel.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-58: status picker in SCR-10 (emoji, text, clear after), shown on message rows, the members list and the profile card, live for other people | Several statuses, status presets, a status on search results or the activity list, "status expired" notifications |
| AC-59: `profile.title` and `profile.time_zone`, a minimal editor for both in SCR-10, a profile card opened from names and avatars with local time and "Message" | The Settings page (Slice 14, AC-66), editing the display name, avatar upload, a "pronouns" or phone field |
| AC-60: pin and unpin from a message's actions, header "Pins n" opening the list, live, pins of deleted messages leave | Pinning thread replies, ordering pins, a pins section on the thread panel, who pinned in the list beyond the name and time |
| AC-61: `saved_message` with RLS that hides what the owner can no longer read, Saved in the sidebar, save and unsave from a message, jump to the message (Slice 10 `?at=`) | Collections or tags, reminders, saving whole threads, export |
| AC-64: topic edit stays in SCR-06 (Slice 3); new: a system line in the channel, live in the header and the list for everyone in it | Topic history, topics on direct messages (AC-45 keeps refusing them), other system lines (joined, left, renamed) |
| Fix: `tests/integration/direct-messages.test.ts` AC-45 c4 reads the newest audit row without `ORDER BY` | |

Notes:
- **One pull request**, stacked on Slice 12 (#62, on #61, on #60, on #59), commits in the order plan → tests (seen failing) → database → API → app logic → UI.
- **CI is blocked** by a GitHub billing problem at the time of writing, so local runs are the gate.
- **Tests own their data** and every new e2e `describe` is tagged `@smoke`.
- **No new error code** (every refusal reuses a code of `docs/api.md` §2). New audit actions: `pin.denied`, `saved.denied`, `channel.topic_denied`.
- **No new ADR.** The slice adds tables, functions and events of the kinds earlier slices settled (ADR-0004 write functions, ADR-0003 ids-only events, ADR-0017 channels as conversations, Slice 11's workspace-topic and user-topic hub). A message kind for system lines is a column, decided as Q-S13-14.

---

## 3. Work plan

### 3.1 Database (one migration, `supabase migration new slice13_profiles_pins_saved`)

| Task | Detail |
|---|---|
| 1 | `profile.title` (1 to 80 characters) and `profile.time_zone` (an IANA name, checked against `pg_timezone_names` inside `update_profile`); both nullable. `update_profile(actor, patch jsonb)` |
| 2 | `user_status` (RLS as `do_not_disturb`: in force, and the owner or anyone who can read the profile; SELECT-only grant), `set_status`, `clear_status`, the `status.changed` trigger on `workspace:{id}` |
| 3 | `message_pin` (RLS `can_read_channel`), `pin_message`, `unpin_message`, the `pin.changed` trigger on `channel:{id}`; cap of 100 per conversation |
| 4 | `saved_message` (RLS owner and `can_read_channel`), `save_message`, `unsave_message`, the `saved.changed` trigger on `user:{id}`; cap of 500 per person |
| 5 | A trigger that removes a message's pins and saved rows when it is deleted |
| 6 | `message.kind` (`user` or `system`) and `message.system_text`; `update_channel_topic` posts the system line in the same transaction; `post_message`, `edit_message`, `delete_message`, `private.reaction_target` and `sidebar_state` replaced so a system line has no replies, edits, deletes, reactions, pins, saves or unread count; the `message.created` payload carries `kind` |
| 7 | pgTAP for each new table and function per role (see 3.4) |

### 3.2 API (`src/app/api/**`, helpers in `src/lib/{pins,saved,profile}/`)

| Task | Detail |
|---|---|
| 1 | `PUT` / `DELETE /api/messages/:id/pin`, `PUT` / `DELETE /api/messages/:id/saved` (one handler factory, as reactions) |
| 2 | `PUT` / `DELETE /api/me/status`, `PATCH /api/me/profile` |
| 3 | `PATCH /api/channels/:id` (topic) audits a denial as `channel.topic_denied` |
| 4 | Contracts in `src/lib/contracts/profile.ts`, `pins.ts`; `Message.kind` and `Message.system`; `MessageCreated.kind`, `PinChanged`, `StatusChanged`, `SavedChanged` |

### 3.3 App logic and UI

| Task | Detail |
|---|---|
| 1 | `src/lib/profile/time.ts` (local time and offset text, clear-at choices), `status.ts` (expiry), `src/lib/marks/` (pinned and saved sets for the open channel) |
| 2 | `PresenceProvider` also reads `user_status` and listens to `status.changed` (as DND); `ProfileCardProvider` in the workspace layout: one dialog for every name and avatar |
| 3 | SCR-10: status picker and profile editor; SCR-04: Pin and Save actions, "Pins n" header button and list dialog, the system line row; SCR-06 and SCR-05 rows open the card; sidebar "Saved" and `/w/:ws/saved` |
| 4 | `useUserEvents` carries `saved.changed`; the channel screen handles `pin.changed` and system `message.created` (re-reads the view) |

### 3.4 Tests (first, seen failing)

pgTAP: `profile_fields`, `user_status`, `message_pins`, `saved_messages`, `system_messages` (member, non-member of a private channel, admin non-member, invited and uninvited guest, DM participant and outsider; saved list owner-only and filtered by current readability; profile and status fields as visible as the profile, AC-09), plus `grants` and `rls_enabled` extended. Integration: `profile-status.test.ts`, `pins-saved.test.ts`, `topic-system-line.test.ts` (validation limits, 403 and 404 with audit on deny, a guest can't edit the topic, a system line can't be forged through `POST /api/channels/:id/messages`, edited, deleted, reacted to, replied to, pinned or saved). Unit: `profile/time`, `profile/status`, `contracts/profile`, `unreads` (system lines don't count). e2e: `profiles-pins-saved.spec.ts` (`@smoke`, axe at 360 and 1280 px).

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-58 to AC-61 and AC-64 have passing tests at the layers above
- [ ] The new tables ship with RLS, `SELECT`-only grants and pgTAP in the same migration; `pnpm db:check-rls` green
- [ ] A saved item is hidden by RLS (not only by the UI) once its owner can no longer read the message (pgTAP)
- [ ] Profile title, time zone and status are no more visible than the profile (AC-09, pgTAP)
- [ ] A system line can't be created by any route but the topic change, and can't be edited, deleted, reacted to, replied to, pinned or saved (pgTAP and integration)
- [ ] No message content in any Realtime event; no `dangerouslySetInnerHTML`; status text, titles and topics render as text
- [ ] The service-role key still appears only in `src/lib/supabase/service.ts`
- [ ] axe clean on the new states at 360 and 1280 px; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists AC-58 to AC-61 and AC-64 only when each is fully tested; `pnpm trace` green

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| A system line leaks into unread, activity or search | A badge rises for a topic change | The body of a system line is empty (the text is in `system_text`), so search has nothing to match; `sidebar_state` and the client's unread logic skip `kind = 'system'`; no mention rows are made; tested |
| A person forges a system line | A message that looks like "X set the topic" | `post_message` has no kind parameter and always writes `user`; `authenticated` can't insert; a check constraint ties `system` to a top-level message with an empty body; the client renders only `kind = 'system'` rows as system lines and renders user text as text; tested |
| A saved or pinned message outlives access | A private message shows after a member left | RLS on both tables calls `can_read_channel` on every read; deleting a message removes both kinds of row; tested for each role |
| Profile facts leak to people who can't see the profile | A guest sees a stranger's status | `user_status` reads the `profile` table under the caller's RLS; the new profile columns sit on the same row and policy; tested |
| Realtime topic budget (about 100 per connection) | A new subscription per feature | None added: `status.changed` rides `workspace:{id}`, `pin.changed` rides `channel:{id}`, `saved.changed` rides the user hub |
| An invalid time zone crashes rendering | `Intl` throws on a name | The server validates against `pg_timezone_names` and `Intl`; the client formats inside `try`/`catch` and shows "Time zone not set" for a name it can't use |

## 6. Questions and decisions

The owner delegated these: **decided by Claude on the owner's behalf, 2026-11-29.** The "Spec" column says where the spec changed in this pull request.

| # | Question | Decision | Spec |
|---|---|---|---|
| Q-S13-1 | What is a status | An emoji (required, exactly one emoji, the same check as reactions) and text of 0 to 100 characters (trimmed, no control characters), plus when it clears. One per person across workspaces, in `user_status` | `data-model.md` §4.7f, `api.md` §3.7 |
| Q-S13-2 | When can a status clear | Five choices: "Don't clear", "30 minutes", "1 hour", "Today" (the next midnight), "This week" (the next Monday 00:00). The browser works out the time in its own time zone and sends an ISO time, as for do not disturb. The server accepts `null` or a time in the future and at most 8 days away | `api.md` §3.7, `screens.md` SCR-10 |
| Q-S13-3 | How is expiry applied | Lazily, as for `do_not_disturb`: RLS hides a row whose `clear_at` has passed, `set_status` replaces it, no job deletes it. The client drops the status at `clear_at` with a timer | `data-model.md` §4.7f, §6 |
| Q-S13-4 | How is a status shown, and how is the emoji chosen | Emoji next to the name, with the text as its accessible name and tooltip (message rows, members list); emoji and full text on the profile card. Not on the avatar (the moon and the presence dot are there). The picker offers a palette of 16 emoji; the server accepts any single emoji, so a later picker can offer more | `screens.md` SCR-04, SCR-06, SCR-10 |
| Q-S13-5 | Who sees a status, title and time zone | Whoever can read the person's profile (AC-09): `user_status` has the `do_not_disturb` policy, and `title` and `time_zone` are columns of `profile`, so its policy applies. A guest sees them only for people in a shared channel; an outsider sees nothing | `data-model.md` §6 |
| Q-S13-6 | Profile fields | `profile.title` (1 to 80 characters, empty clears) and `profile.time_zone` (an IANA name from `pg_timezone_names`, also checked with `Intl` by the route, null clears). Written only by `update_profile` (a patch: a missing key is unchanged). The display name is not editable here (Slice 14, AC-66) | `data-model.md` §4.1, §5, `api.md` §3.7 |
| Q-S13-7 | "Defaults to the browser's" | The editor starts with the browser's zone when none is saved, and the first time a signed-in person with no saved zone opens the app the browser saves its zone once per tab session (`PATCH /api/me/profile`), so other people can see a local time for everyone who has opened the app. The editor requires a zone ("Choose a time zone."), so a person can change it but not leave it empty; the API still accepts `null`, which the next page load fills in again. A real "hide my time zone" choice, if wanted, is a Slice 14 (Settings) decision | `screens.md` SCR-10 |
| Q-S13-8 | What others see of the time | "9:41 PM" in the person's zone with a note against the viewer's own ("4 h 30 min ahead of you", "same time as you"), re-evaluated every 30 seconds while the card is open. No zone saved: "Time zone not set" | `screens.md` profile card |
| Q-S13-9 | The profile card | One native `dialog` for the whole workspace layout (`ProfileCardProvider`), opened by a button on a name or avatar in message rows, the members list and the participants dialog; keyboard: Enter or Space on the name opens it, Esc closes, focus returns to the opener (an avatar is a pointer shortcut to the same card, without a tab stop of its own); below `tablet` it is a bottom sheet. It reads the person under the viewer's RLS: no row means "This profile isn't available" (a guest looking at a stranger). "Message" (not for oneself) calls `POST /api/workspaces/:wsId/dms` (AC-42); the Slice 9 "Message" buttons on the members list are replaced by it | `screens.md` profile card |
| Q-S13-10 | Which messages can be pinned | Top-level messages that are not deleted and are not system lines. Replies can be saved but not pinned (a pin jumps to the list; a reply's place is a thread). Anyone who can post (channel members of any role, DM participants) pins and unpins, any message of the conversation. Idempotent | `data-model.md` §4.7g, §5, `api.md` §3.5 |
| Q-S13-11 | Pin cap | 100 per conversation (`limit_reached`, 409). Pinning a pinned message is a no-op even at the cap | `data-model.md` §5 |
| Q-S13-12 | Pins UI | A "Pins n" button in the channel and DM header (accessible name from its content: "Pins", or "Pins 3 pinned messages"; shown to anyone who can read it; zero pins shows "Pins" only to members), opening a dialog with the pinned messages newest pin first: author, time, text (plain, a few lines), a "Go to message" link (`?at=`) and, for members, "Unpin". A pinned row shows a pin icon with "Pinned" for screen readers. Live: `pin.changed` on `channel:{id}` re-reads under RLS; a deleted message's pins are removed by a trigger | `screens.md` SCR-04 |
| Q-S13-13 | Saved: who, what, cap | Anyone who can read a message may save it (previewers of a public channel, admins reading public channels, guests in their channels, DM participants), replies included, system lines and deleted messages excluded. 500 per person (`limit_reached`). Unsave works on the person's own row whether or not they can still read the message | `data-model.md` §4.7h, §5 |
| Q-S13-14 | How a system line is represented | `message.kind` (`user` default, or `system`) and `message.system_text`. A system line is a top-level message by the person who made the change, with `body = ''` and the new topic in `system_text` (empty when cleared); the client writes the sentence ("Priya set the topic to …", "Priya cleared the topic"). A check constraint ties `system` to `parent_id is null` and `body = ''`. Only `update_channel_topic` writes one (service role); `post_message` has no kind parameter | `data-model.md` §4.6, §5 |
| Q-S13-15 | What a system line may not do | No reply (`invalid_parent`), edit or delete (`forbidden_role` even for its author), reaction, pin or save (`message_not_found`); no mention rows; not in search (empty body); not counted unread (`sidebar_state`, the client's `applyUnreadEvent`), so no badge, no activity item, no notification; ↑ in the composer skips it; shown with a centred, muted, text-only look | `data-model.md` §5, `screens.md` SCR-04 |
| Q-S13-16 | When is a system line posted | When the topic actually changes, in the transaction of `update_channel_topic` (set, change or clear). Saving the same text posts nothing. The topic function keeps its checks (member, not a guest, not a DM, 250 characters) and its codes | `data-model.md` §5, `api.md` §3.3 |
| Q-S13-17 | Live topic | The system line arrives as `message.created` (now with `kind`), which the channel screen applies like any message and also uses to re-read the channel view, so the header topic changes for everyone in the channel without a new event or topic | `api.md` §6 |
| Q-S13-18 | Audit of denials | `PATCH /api/channels/:id` writes `channel.topic_denied` when `authorize()` refuses a person who belongs to the workspace (Slice 3 left this unaudited; rule 1 asks for it). Pin and save refusals write `pin.denied` and `saved.denied` with the reason code, the channel and the message id, never text. Refusals with no workspace to scope (an outsider) aren't audited, as for reactions. Status and profile writes are the person's own: nothing to deny, nothing audited | `contracts/audit.ts`, `api.md` §3 |
| Q-S13-19 | Realtime | `status.changed` `{ userId }` on `workspace:{id}` for each workspace of the person, `pin.changed` `{ messageId }` on `channel:{id}`, `saved.changed` `{ messageId }` on `user:{id}` (joins the user hub list). No new topic: the budget of about 100 per connection is untouched | `data-model.md` §7.2, `api.md` §6 |
| Q-S13-20 | Saved list view | `/w/:ws/saved`, a sidebar link "Saved" above Search, newest saved first, 20 per page with "Show more"; each row: author, place (#channel or the people of a conversation), time, plain-text excerpt, a link that opens the message (`activityHref`, Slice 10's jump) and "Remove from saved". Empty: "Nothing saved yet. Use the bookmark on a message." Re-read on `saved.changed`, on `membership.changed` and when the tab regains focus; a message the person can no longer read is simply absent | `screens.md` SCR-15, `api.md` §4 |
| Q-S13-21 | A saved row after leaving a private channel | The row stays and is hidden by RLS; if the person is added back it shows again. Deleting the message removes it for good. Nothing is stored about why a row is hidden | `data-model.md` §6 |
| Q-S13-22 | Error codes | None new. Reused: `validation_failed` (400), `message_not_found` (404), `not_a_member` (403), `forbidden_role` (403), `invalid_parent` (422), `limit_reached` (409) | `api.md` §3 |
| Q-S13-23 | Endpoints for status and profile | `PUT`/`DELETE /api/me/status`, `PATCH /api/me/profile`. `PATCH /api/me` (display name) stays reserved for Slice 14 | `api.md` §3.7 |
| Q-S13-24 | Not in this slice | Display-name and avatar editing, the Settings page, pronouns, topic history, pinning replies, a pinned bar above the list | — |

## 7. Results

Local, 2026-11-29, owner's Mac; CI is blocked by GitHub billing.

| Command | Result |
|---|---|
| `pnpm lint && pnpm typecheck` | green |
| `pnpm test` | 55 files, 510 tests passed (the new unit files also pass under `TZ=Pacific/Auckland`) |
| `supabase db reset` then `supabase test db` | 54 files, 1265 tests passed (new: `profile_fields` 24, `user_status` 29, `message_pins` 43, `saved_messages` 39, `system_messages` 47; `grants` 167) |
| `pnpm test:integration` (fresh seed) | 20 files, 239 tests passed (new: `profile-status` 7, `pins-saved` 11, `topic-system-line` 9); a second run on the same database, with the earlier runs' rows still in it, passed 20 files, 239 tests, so the AC-45 c4 ordering fix holds |
| `pnpm db:check-rls` | passed |
| `pnpm trace` | green; AC-58 49 tests, AC-59 31, AC-60 33, AC-61 40, AC-64 20 |
| `pnpm exec playwright test e2e/profiles-pins-saved.spec.ts --workers=1` on a production build | 12 of 12 passed (axe at 360 and 1280 px included) once the machine was quiet; one earlier attempt on the same build lost four tests to a 16-minute stall under a load average above 20 and went green when they were re-run |
| the whole e2e suite, 213 tests, `--workers=2`, production build, fresh seed | 200 passed, 13 failed (activity-notifications 1, drafts 1, files 1, formatting 2, join-requests 1, presence 1, profiles-pins-saved 1, reactions 2, shortcuts 1, threads 2), none a defect of the code: re-running those ten files one at a time with `--workers=1` passed 80 and failed 9, and all nine (formatting at 360 px and eight in shortcuts) were `privateChannel` answers of 409 because the runs had filled the workspace's 200-channel cap with their own channels (counted: 200 live); after soft-deleting those channels, `formatting` (6) and `shortcuts` (11, one of which timed out once under load and passed alone) pass |

What the e2e runs found in this slice's own code, all fixed: the reaction picker opened to the left of its button and went off screen once a row's actions moved under the text on narrow screens; the pins button's accessible name didn't contain its visible word (axe `label-content-name-mismatch`); the do-not-disturb tests of Slice 11 looked up "30 minutes" and "1 hour" in the whole profile dialog, which now also holds the status picker's choices (they look inside the "Do not disturb" group now).

Not done here: the keyboard and VoiceOver pass, a staging smoke test, and a real-browser check of the profile card on Safari (focus return on click).

Notes from the build:
- **Migration name.** `supabase migration new slice13_profiles_pins_saved` named the file from the clock (`20261129003129`), which sorts before Slice 12's hand-set `20261129120000` and `20261129130000`; migrations apply in name order and this one replaces functions Slice 12 replaced, so the file is `20261129140000_slice13_profiles_pins_saved.sql`.
- **Narrow message rows.** With pin and save added, a row's actions (always visible below `tablet`) took the whole width and squeezed the text to nothing at 360 px (found by the axe test, then by a screenshot). Below `tablet` a row is now a two-column grid and its actions sit on a line of their own under the text.
