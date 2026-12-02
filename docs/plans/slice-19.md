# Slice 19 · Composer and timers — plan

**Milestone:** Phase F, after Release 2 (`docs/roadmap.md` row 19) · **Estimate:** 1–2 weeks
**Sources:** `docs/prd.md` v1.5 §2.2, §4.19 (AC-91 to AC-94), §5, AC-41, AC-47, AC-51 to AC-54, AC-59, AC-62, AC-63, AC-71, `docs/decisions.md` §8 (FF-6, FF-7), ADR-0025, ADR-0004, ADR-0007, ADR-0019, `docs/data-model.md` §4.7o, §4.7p, §5, §6, §7.2, §8, `docs/api.md` §2, §3.5e, §4, §5, §6, `docs/screens.md` SCR-04, SCR-11, SCR-21, `docs/trd.md` §5, §6 row 19

## 1. Goal

> Writing feels quick: a formatting toolbar and shortcuts, an emoji picker and `:shortcode` suggestions. A person can send a message later or be reminded about one. **A scheduled message posts only if its author could post it right then, through exactly the checks of a normal post, once; a reminder never shows a message its owner can no longer read; nothing about either is visible to anyone else.**

Exit criteria (`docs/trd.md` §6): ADR-0025; the timer posts through the same checks as a normal post (pgTAP: a removed, left or deactivated author's message isn't posted and is marked); reminders dropped after access is lost; composer toolbar and emoji list keyboard and axe checks. `pnpm trace` is green with AC-91 to AC-94 in `done-acs.json`.

## 2. Scope

| In | Out (later, or no AC) |
|---|---|
| AC-91: toolbar (8 buttons) on every composer, Ctrl/⌘+B, I, Shift+X, the `?` list | Rich-text (WYSIWYG) editing; formatting in the inline message editor |
| AC-92: emoji picker and `:shortcode` suggestions from a standard Unicode dataset (`gemoji`) | Custom emoji (§3.4), skin-tone choice, "frequently used" |
| AC-93: send-button menu (3 presets + custom), `scheduled_message`, the timer, SCR-21 (edit, send now, reschedule, delete, Not sent) | Scheduling files (Q-S19-4); scheduling for the recipient's time zone; recurring messages (FF-7) |
| AC-94: "Remind me" (5 presets + custom), `reminder`, Activity "Reminder" item, browser notification, cancel on SCR-21 | Recurring reminders (FF-7); snooze from the notification; reminders on whole conversations |

Notes:
- **One pull request to `dev`**, stacked on the spec PR #80. Commits: tests and database → API → UI → docs.
- **Migration:** `20261203300000_slice19_timers.sql`, inside the slice's range. Expand only. **It replaces no existing function**: Activity's reminder items come from a new `reminder_feed`, merged in the app, because Slice 18 changes `activity_feed` in parallel (Q-S19-2).
- **Parallel slices:** Slice 16 owns `message-list.tsx` (its More menu), Slice 17 the sidebar, Slice 18 Activity and thread follows. This slice touches them with one-line insertions only (§6).

## 3. Work plan

### 3.1 Database (one migration)

| Task | Detail |
|---|---|
| 1 | `scheduled_message` and `reminder` with their checks and indexes; RLS on, SELECT-only grants, owner-only policies (a reminder also needs `private.can_read_channel`) |
| 2 | `private.fire_scheduled(id)`: calls `public.post_message` as the author with the row's fixed `client_msg_id`; `sent`, `failed` with the code, or `pending` again on `rate_limited` |
| 3 | `public.run_timers(limit)`: due scheduled messages and due reminders, each `for update skip locked`; one subtransaction per scheduled row; reminders fire only for a readable live message, else are deleted; 30-day housekeeping |
| 4 | Write functions for the routes: `schedule_message`, `update_scheduled_message`, `send_scheduled_now`, `delete_scheduled_message`, `set_reminder`, `cancel_reminder`, `mark_reminders_read` (service role only) |
| 5 | Reads: `reminder_feed`, `reminder_unread_count` (`security invoker`, `authenticated`) |
| 6 | `timers.changed` triggers on both tables; `reminder.fired` from the timer (ids only) |
| 7 | `create extension if not exists pg_cron` and `cron.schedule('teamspace-run-timers', '* * * * *', …)` plus a daily history trim, in a block that warns instead of failing where pg_cron can't be enabled |

### 3.2 API

| Task | Detail |
|---|---|
| 1 | Contracts in `src/lib/contracts/timers.ts`: bodies, limits (`MAX_TIMER_DAYS`, `MAX_PENDING_TIMERS`), `checkTimerTime`, `notSentReason`, the two events |
| 2 | `scheduled_not_found` (404) and `scheduled_not_pending` (409) in `errors.ts` and `docs/api.md` §2 together |
| 3 | `POST /api/scheduled` (`authorize("channel.post")`), `PATCH`/`DELETE /api/scheduled/:id`, `POST /api/scheduled/:id/send` (`authorizeScheduled`: the author only), `POST /api/reminders` (`authorizeReminder` = the save rule), `DELETE /api/reminders/:id`, `POST /api/reminders/read` |
| 4 | Audit actions `scheduled.denied` and `reminder.denied`, written for every refusal (authorize or function) with the code and no text |

### 3.3 UI

| Task | Detail |
|---|---|
| 1 | Pure transforms `src/lib/messages/toolbar.ts` (wrap, prefix lines, fence, toggle off, shortcut matcher); the toolbar in `composer.tsx` with a roving tab stop; the three shortcuts in `src/lib/shortcuts/keys.ts` for `?` |
| 2 | `src/lib/emoji/shortcodes.ts` (query, match, insert, lazy `import("gemoji")`); suggestions in the composer (listbox like the mention menu); `emoji-picker.tsx` |
| 3 | `src/lib/timers/presets.ts` (zone-aware presets, custom input, DST-safe); `useViewerTimeZone` (profile zone, else the browser's); `components/timers/time-menu.tsx` (menu button with presets and a custom form) shared by the send menu, Remind me and Reschedule |
| 4 | Send menu in the composer (text only; clears the draft); "Remind me about this" as an entry of Slice 16's `MESSAGE_MENU_ITEMS` (`canRemind`, `remindMe` on `MessageActionContext`, filled in `LiveRow`), opening the `RemindMe` dialog in `remind-action.tsx` |
| 5 | SCR-21 `/w/[workspaceId]/scheduled` (`scheduled-screen.tsx`, reads in `src/lib/timers/read.ts`); `sidebar/scheduled-link.tsx` inserted with one line |
| 6 | Activity: `readActivity` merges `reminder_feed` (`src/lib/timers/merge.ts`), the count adds `reminder_unread_count`, a "Reminder" row (lucide `AlarmClock`) read through `/api/reminders/read`; notifications handle `reminder.fired` (`decide.ts`: a reminder ignores own-author, kind switches and mutes, never DND) |

### 3.4 Tests

pgTAP (`supabase/tests/timers.test.sql`, 93 assertions; `grants.test.sql` lists the two tables):
- `AC-93 c1 ·` RLS on, SELECT-only grants, anon nothing, write functions and `run_timers` service-role only; schedule in one's channel, repeat request is not new, `not_a_member` for #finance, `channel_not_found` for a guest outside #general, empty / over 4,000 / past / over 120 days refused, the 101st refused
- `AC-93 c2 ·` only the author reads their rows (not a channel-mate, not an admin, not anon); no direct insert
- `AC-93 c3 ·` the timer posts once, as the author, sends the usual `message.created`, `timers.changed` carries ids only, a second run posts nothing; `AC-31 c1 ·` a post that already exists with the row's `client_msg_id` is adopted, not duplicated
- `AC-93 c4 ·` removed from a private channel → `failed: not_a_member`, nothing posted; left → `failed`; `AC-71 c9 ·` deactivated → `failed: channel_not_found`, nothing posted; `AC-14 c4 ·` an invited guest's message posts; `AC-37 c1 ·` a guest's row for a channel she isn't in never posts
- `AC-93 c5 ·` edit, reschedule, send now (twice: once), not by someone else, no edit after sending, a failed one can only be deleted
- `AC-94 c1–c5 ·` set, move, refusals for unreadable messages and past times; private to the owner; fires once with one ids-only event to the owner; dropped after leaving the channel or after the message is deleted; in `reminder_feed` unread, counted, marked read; cancel only one's own
- `ADR-0025 ·` pg_cron has the `teamspace-run-timers` job

Integration (`tests/integration/timers.test.ts`): 401, 400 (past, > 120 days, blank), 201/200 idempotent, 403 `not_a_member` audited without text and nothing stored, 404 guest audited, 404 `scheduled_not_found` for every action by someone else (three audit rows), edit / reschedule / send now 201 then 200 / 409 after sending, send now after losing access (403, row `failed`, audited, nothing posted), **three overlapping `run_timers` calls post once** (real concurrent connections), reminders 401/400/201/200/404 audited, fired → read 204 → cancel 204 twice.

Unit: toolbar transforms round-trip through `parseMessage` (`AC-91 c1–c3`); shortcuts in the `?` list (`AC-91 c4`); shortcode query, ranking, insertion and the dataset (`AC-92 c1–c4`); presets in Kolkata, Los Angeles, New York and London across DST, Monday and Sunday rules, custom input, the 120-day check (`AC-93 c6–c7`, `AC-94 c6`); `decideScheduled`; feed merge (`AC-94 c3`); reminder notification rules (`AC-94 c7`).

Playwright plus axe (`e2e/timers.spec.ts`, all `@smoke`): toolbar by keyboard and Ctrl/⌘+B (axe); `:tad` → 🎉 and the picker by search (axe); schedule from the send menu by keyboard, then Send now on SCR-21 (axe); a due message posts when the timer runs and one whose author left shows "Not sent"; Remind me → fires → "Reminder" item in Activity, unread, opens the message.

## 4. Definition of done (`docs/trd.md` §5.6)

- `pnpm lint && pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `supabase test db`, `pnpm db:check-rls`, `pnpm test:e2e --workers=2`, `pnpm trace` pass in CI.
- `pnpm db:types` committed. AC-91 to AC-94 in `done-acs.json`.
- Staging: the `cron.job` check in `infra/README.md` after the first deploy.

## 5. Risks

| Risk | Mitigation |
|---|---|
| A scheduled message posts after its author lost access | The timer calls `post_message` itself, at send time; pgTAP covers removed, left, deactivated and guest-outside cases |
| Two runs (or a run and Send now) post the same message twice | `for update skip locked`; the post's `client_msg_id` is fixed on the row (AC-31); integration test with three concurrent runs |
| pg_cron isn't enabled somewhere | The migration warns instead of failing; pgTAP asserts the job exists in CI; `infra/README.md` has the staging check and the manual fallback |
| One bad row stops the whole run | One subtransaction per row; the error is logged and the row is retried |
| A person schedules more than 10 messages for the same minute | `post_message`'s rate limit leaves the rest pending; they post on the next run (documented in ADR-0025) |
| A reminder leaks a message through the notification or the event | Events carry ids only; the tab reads the message under RLS; a reminder on an unreadable message is dropped |
| The emoji data bloats the first page load | `import("gemoji")` on first use only (its own chunk, about 25 KB gzipped) |
| Merging with Slices 16–18 | No function replaced; Remind me through Slice 16's menu extension point, the Scheduled link one line in `channel-sidebar.tsx`, `parentId` one prop in `thread-panel.tsx`; Activity changes kept in small marked blocks |

## 6. Questions and decisions

All decided by Claude on the owner's behalf, 2026-12-02.

| # | Question | Decision |
|---|---|---|
| Q-S19-1 | How does the timer run? | pg_cron every minute calling `public.run_timers()`, which posts through `post_message` (ADR-0025) |
| Q-S19-2 | How do reminders reach Activity without replacing `activity_feed` (Slice 18 changes it)? | A separate `reminder_feed` (`security invoker`) and `reminder_unread_count`, merged in `readActivity` by the shared `(time, id)` keyset. No existing function is replaced |
| Q-S19-3 | Limits? | At most 100 waiting scheduled messages and 100 waiting reminders per person; times after now and at most 120 days away (AC-93); text 1 to 4,000 characters |
| Q-S19-4 | Can files be scheduled? | No: text only. The schedule menu is disabled while files are attached, with the reason. Attachments are tied to an upload session and swept after 24 hours (Slice 12), which a 120-day schedule can't keep |
| Q-S19-5 | Can a "Not sent" message be retried? | No: it can only be deleted; its text stays visible to copy. Retrying would fail the same way until access returns |
| Q-S19-6 | Two reminders on one message? | One waiting reminder per person and message; setting it again moves it |
| Q-S19-7 | What is "next week"? | Next Monday at 9:00 in the person's zone, as "Next Monday at 9:00" for scheduling; on a Monday, the Monday after |
| Q-S19-8 | Which emoji data? | `gemoji` 8.1.0 (MIT, by wooorm; GitHub's standard Unicode emoji with Slack-style shortcodes such as `:tada:`; about 1,870 emoji, 350 KB unminified, roughly 25 KB gzipped), loaded lazily on first use. Entries without a Unicode pictograph are filtered out. Chosen over `emojibase-data` (MIT but 52 MB unpacked across locales) and a hand-made list (would need maintaining) |
| Q-S19-9 | Does a mute or a notification kind switch stop a reminder's notification? | No: the person asked for it. Only the browser switch and do-not-disturb (manual or scheduled) stop it, and as for other notifications none shows while a teamspace tab is focused (ADR-0019) |
| Q-S19-10 | Can thread replies be scheduled? | Yes: the thread composer's send menu schedules a reply; the parent is checked when scheduling and again when it posts |
| Q-S19-11 | Whose time zone? | The profile's (AC-59), else the browser's; the menu heading shows it |
| Q-S19-12 | Where does "Remind me" live? | In the message's More menu (Slice 16, AC-80), after Follow thread, shown to anyone who can read the message (the Save rule). Menu items run and close, so the item opens a small modal dialog with the presets and a custom time. Until Slice 16 merged it was a hover action; moved at the merge, 2026-12-03 |

## 7. Results

Branch `slice-19/composer-timers`, 2026-12-02, built in a worktree on the owner's Mac where other agents share the local Supabase stack, so it wasn't reset.

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm typecheck` | pass |
| `pnpm test` | 70 files, 610 tests, pass |
| `supabase test db` | run against a scratch copy of the local database (`pg_dump` of the running stack restored as a separate database, re-seeded, this migration applied): 59 files, 1,661 tests; all pass except `ADR-0025 · pg_cron runs …` there, because pg_cron can only be created in the `postgres` database. CI runs it for real |
| `pnpm db:types` | generated from that scratch database with `--db-url`: the diff only adds the new tables and functions |
| `pnpm test:integration`, `pnpm test:e2e`, `pnpm db:check-rls` | not run locally (they need the migration in the shared stack); CI |
