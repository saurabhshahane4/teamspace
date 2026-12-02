# Slice 16 · Familiar feel: message layout and app frame — plan

**Milestone:** Phase F, after Release 2 (`docs/roadmap.md` row 16) · **Estimate:** 1 week
**Sources:** `docs/prd.md` v1.5 §4.16 (AC-78 to AC-82), §4.13 (AC-49, AC-59, AC-60, AC-61, AC-63, AC-64), §4.14 (AC-68), `docs/decisions.md` §8 (FF-1 to FF-7), `docs/screens.md` SCR-02, SCR-04, SCR-05, SCR-09, `docs/handoff.md`, `docs/trd.md` §6 row 16, ADR-0011, ADR-0012, ADR-0021

## 1. Goal

> Conversations look compact and familiar: messages from one person in a burst read as one group, each day starts with a divider in the reader's own time zone, every action on a message is one hover (or one Tab) away, the header says what the conversation is in one row, and an app rail and top bar frame the workspace. **Nobody sees anything they couldn't see before: no new data, no new endpoint, no schema change.**

Exit criteria (`docs/trd.md` §6): every AC-78 to AC-82 condition below has a passing test at the layer named; grouping and date-divider rules are unit-tested (time zones, day boundaries, DST, spacing modes); the action bar passes keyboard and axe checks; the frame is checked at desktop and narrow widths. `pnpm trace` is green with AC-78 to AC-82 in `done-acs.json`.

## 2. Scope

| In | Out (later, or no AC) |
|---|---|
| AC-78: `layoutMessages` groups rows; grouped rows hide avatar and name and show the time in the gutter on hover or focus; spacing by group in CSS for Comfortable and Compact | Grouping across a thread's parent and its replies (the parent stands alone in SCR-05) |
| AC-79: day dividers in the reader's zone (`dayKey`, `dayLabel`), sticky at the top of the list; "Today" rolls over at midnight without a reload | A date picker ("Jump to date") |
| AC-80: `MessageActionBar` (React, Reply in thread, Save, More) and a "More actions" menu built from `MESSAGE_MENU_ITEMS` (Pin/Unpin, Copy link, Edit, Delete); narrow widths put Reply and Save in the menu | Mark unread, Follow thread (Slice 18), Remind me (Slice 19): they plug into the descriptor list |
| AC-81: `ConversationIdentity` for channels and direct messages, in the existing one-row header | Star button (Slice 17 adds it to the header's right side) |
| AC-82: `AppRail` and `NarrowRail` from `RAIL_ENTRIES`, `TopBar` with search link, Ctrl/⌘+K hint and the avatar menu; `RailMarksProvider` for the unread marks | Unreads and Threads entries (Slice 18, AC-89); a workspace switcher on the initial |

Notes:
- **No migration, no endpoint, no error code, no new Realtime event.** Every mark the rail shows comes from data the sidebar already reads under RLS (`sidebar_state`, `dm_state`, `activity_unread_count`, `channel_mute`). The header's member avatars read `channel_member` under RLS, as the members dialog does.
- **One pull request to `dev`**, stacked on #80 (the familiar-feel spec). Commits in the order tests → pure functions → components → e2e → docs.
- The unmerged `design/match-design-system` branch (28 Nov) was reviewed: its top-bar avatar (`ProfileMenu` on the chrome with a `sidebar-focus` ring, the header copy only below `tablet`) is reused here. Its `line` token and sidebar restyle are not taken: the sidebar belongs to Slice 17, and a new token is a design-system change outside this slice.

## 3. Work plan

### 3.1 Pure functions (unit-tested first)

| File | What |
|---|---|
| `src/lib/messages/layout.ts` | `GROUP_WINDOW_MS` (5 min), `readerZone`, `dayKey(at, zone)`, `dayLabel(key, now, zone)`, `layoutMessages(rows, { zone, now, firstUnreadId })` → day dividers, the "New messages" line and messages marked `grouped` / `groupStart` |
| `src/components/channel/message-menu-items.ts` | `MessageActionContext`, `MessageMenuItem`, `MESSAGE_MENU_ITEMS`, `menuItemsFor` |
| `src/components/workspace/rail-entries.ts` | `RailMarks`, `RailEntry`, `RAIL_ENTRIES`, `workspaceInitial` |
| `src/components/workspace/home-unread.ts` | `homeUnread(unread, mentions, muted)` for the Home mark |

### 3.2 Components

| File | What |
|---|---|
| `src/lib/profile/reader-zone.tsx` | `ReaderZoneProvider` (the profile's zone, from the layout), `useReaderZone` (profile zone, else the browser's after hydration), `useToday`, `useTimeFormat` |
| `src/components/channel/message-list.tsx` | Renders `layoutMessages` items; `DateDivider`; grouped `LiveRow`; `useMessageLayout` shared with the thread panel; times in the reader's zone |
| `src/components/channel/thread-panel.tsx` | Replies laid out with `useMessageLayout` (groups and day dividers) |
| `src/components/channel/message-actions.tsx` | `MessageActionBar` and the `MoreMenu` (WAI-ARIA menu button) |
| `src/components/channel/conversation-header.tsx` | `ConversationIdentity`: name button, topic, member faces and count; DM faces and names |
| `src/components/workspace/app-rail.tsx`, `top-bar.tsx`, `rail-marks.tsx` | Rail, narrow rail, top bar, marks provider and `HomeUnreadReporter` |
| `src/app/w/[workspaceId]/layout.tsx` | Frame: top bar, rail, window; reads the first Home mark; `ReaderZoneProvider` |
| `src/app/globals.css` | Group spacing for Comfortable and Compact (AC-68) |

### 3.3 Extension points for Slices 18 and 19

| Id | Where | How to extend |
|---|---|---|
| E-1 | `MESSAGE_MENU_ITEMS` in `src/components/channel/message-menu-items.ts` | Add one `MessageMenuItem` (id, label, lucide icon, `show`, `run`) at the marked place: Slice 18 "Mark unread" and "Follow thread" / "Unfollow thread", Slice 19 "Remind me about this". When an item needs state the menu doesn't have (whether the viewer follows the thread, say), add one field to `MessageActionContext` and fill it where `LiveRow` builds the context in `message-list.tsx`. The component never changes. |
| E-2 | `RAIL_ENTRIES` in `src/components/workspace/rail-entries.ts` | Add one `RailEntry` (Slice 18 "Unreads" and "Threads", AC-89) at the marked place; add its count to `RailMarks` and fill it in `useRailMarks` (`rail-marks.tsx`). The rail and the narrow rail draw entries in array order. |
| E-3 | Header right side in `channel-screen.tsx` | Slice 17's star button goes before the Pins button; the left side (`ConversationIdentity`) needs no change. |

### 3.4 Tests

Unit (Vitest), written first and seen failing (module missing) before `layout.ts` existed:
- `src/lib/messages/layout.test.ts` (25): `AC-78 c1` to `c4` (5-minute window, edges, another author, system line, failed, sending, deleted placeholder, "New messages" and date dividers break a group, clock skew, grouping identical in both densities); `AC-79 c1` to `c5` (one divider per day, reader's zone, Today/Yesterday by the reader's midnight, weekday for 2 to 6 days ago, full date and year, future day, DST autumn in London and spring in New York, unknown zone falls back to UTC, the "New messages" line after the divider)
- `src/components/channel/message-menu-items.test.ts` (7): `AC-80 c1` only allowed items, `c2` narrow moves Reply and Save in, `c3` each item runs its action, `c4` adding an item with one entry, `c5` Copy link uses the AC-49 route
- `src/components/workspace/rail-entries.test.ts` (6): `AC-82 c1` order, hrefs and current page, `c2` marks and the Home rule (muted, mentions), `c3` unique ids, workspace initial

The repo has no component-test setup (Vitest runs in `node`), so components are covered by Playwright.

Playwright plus axe (`e2e/familiar-layout.spec.ts`, all @smoke):
- `AC-78 c5 AC-79 c6 · a day divider per day, and a quick second message from the same author is grouped under the first`
- `AC-80 c6 · the action bar works by keyboard; Copy link opens the message highlighted`
- `AC-80 c7 · the author's menu has Edit and Delete`
- `AC-81 c1 · one row: the name opens the details, the topic shows in full on hover, member avatars and count, the pins`
- `AC-82 c4 · the rail has the workspace initial, Home, Activity and Saved; the top bar searches and holds the avatar`
- `AC-82 c5 AC-81 c2 · frame, header and action bar pass axe at 360 / 1280 px; narrow moves the rail's links above the sidebar`

Existing e2e updated for the menu (Edit, Delete and Pin are now menu items): `messages.spec.ts`, `threads.spec.ts`, `files.spec.ts`, `profiles-pins-saved.spec.ts` (also the "Saved" link is scoped to the sidebar, since the rail has one too), through `e2e/support/message-actions.ts`.

## 4. Definition of done (`docs/trd.md` §5.6)

- `pnpm lint && pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm trace` pass locally; `pnpm test:e2e` (smoke on the pull request) passes in CI.
- No migration, so `supabase test db`, `pnpm test:integration` and `pnpm db:check-rls` are unaffected; they run in CI.
- AC-78 to AC-82 are added to `done-acs.json`; `docs/plans/progress.md` gets the slice row.

## 5. Risks

| Risk | Mitigation |
|---|---|
| A grouped message loses its author for screen readers | Each grouped row starts with hidden "Name, " text; the time is in a `<time>` in the gutter |
| Hydration mismatch from time zones | The server renders in the profile's zone (or UTC); the browser's zone only takes over after hydration (`useSyncExternalStore`); times keep `suppressHydrationWarning` |
| Sticky dividers overlap | They are siblings with an opaque background, so the later day's divider covers the earlier one as it reaches the top |
| Moving Edit, Delete and Pin into a menu breaks existing tests | All callers updated through one helper; the system-line test also checks there's no "More actions" |
| Two "Saved"/"Activity" links (rail and sidebar) confuse tests or people | The rail is a separate `navigation` landmark named "Workspace"; tests scope to the sidebar's "Channels" landmark |
| The Home mark goes stale on pages without live counts (Search, Saved, Settings) | It's live on every conversation page and starts right on every full load; the other pages keep the last value (Q-S16-5) |
| Parallel slices edit the same files | Only one-hunk edits in shared files (`channel-screen.tsx` header, the channel page, `profile-menu.tsx`); the sidebar files are untouched |

## 6. Questions and decisions

All decided by Claude on the owner's behalf, 2026-12-02. No ADR was needed (0023 stays free): these are UI choices inside existing technical decisions.

| # | Question | Decision |
|---|---|---|
| Q-S16-1 | Does Compact spacing change grouping? | No. Grouping is the same in both; Compact only tightens the gaps (group start `space-100`, grouped `0`; Comfortable `space-300` and `space-050`). The gaps are CSS on `data-group-start` / `data-grouped`, so the first paint is right (AC-68 "no flash") |
| Q-S16-2 | What breaks a group besides AC-78's list? | A deleted placeholder (AC-36) and a message older than the one before it (clock skew). A message after a failed one starts a new group too; a message still sending groups normally |
| Q-S16-3 | How does the bar work at narrow widths? | Always visible, with React and "More actions"; Reply in thread and Save move into the menu. One menu for every width |
| Q-S16-4 | What does the top bar's search field do, and what does Ctrl/⌘+K mean there? | It's a link styled as a field that opens SCR-08 (search with its filters). Ctrl/⌘+K stays the quick switcher (AC-63), whose last option searches messages; the hint shows "⌘K" on Apple devices and "Ctrl K" elsewhere |
| Q-S16-5 | Where do the rail's unread marks come from? | Activity: the layout's live Activity count. Home: unread, unmuted conversations or unseen mentions, first from `sidebar_state` and `dm_state` in the layout, then live from the conversation page's counts; other pages keep the last value |
| Q-S16-6 | Does Saved have an unread mark? | No: saved items are never unread. The entry supports one if a later AC adds it |
| Q-S16-7 | Which three member avatars? | The first three to join (`channel_member.joined_at`), read under RLS; for a DM, the other participants first |
| Q-S16-8 | What does the channel name button open, and the topic? | Both open SCR-06 (members and settings), where the topic is edited; the topic is shown in full on hover or focus in place, so its text is on the page once |
| Q-S16-9 | Where do the rail's buttons go at narrow widths? | A row of links at the top of the window, above the "Channels" menu, from `NarrowRail` (Slice 17 owns the sidebar files) |
| Q-S16-10 | What's the 7th day back called? | Its full date: a weekday name only for 2 to 6 days ago, so it never repeats today's weekday |
| Q-S16-11 | Times on messages | In the reader's zone too (as the dividers), so a time and its day always agree |

## 7. Results

Build PR on `slice-16/familiar-layout`, 2026-12-02, in a git worktree that shares the owner's local Supabase with other agents, so only checks that don't touch the database ran locally:

| Check | Result |
|---|---|
| `pnpm test` | 68 files, 608 tests, pass (new: `layout.test.ts` 25, `message-menu-items.test.ts` 7, `rail-entries.test.ts` 6) |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm trace` | pass; AC-78 to AC-82 in `done-acs.json` |
| `pnpm test:e2e` (smoke) | CI on the pull request |
