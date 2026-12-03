# Slice 22 · Phone tabs and sign-in — plan

Status: **built, in review** (2026-12-03). The owner approved the mock-ups and delegated the open questions. Spec: PR #98 (merged); build: PR #99 (CI green, run 47118698957). The manual device check is still to do, on staging. Builds on `dev` at 0cfc3b2, which includes Slice 21.
Spec: PRD v1.8 §3.3e and §4.22, US-40, US-41, AC-110 to AC-116, ADR-0029, decisions.md §11 (TL-1 to TL-15), screens.md SCR-01, SCR-22 to SCR-25.

## 1. Goal

Make teamspace on a phone move like the chat apps people already use, and give it a sign-in screen that introduces the product. People should be able to:
- reach their conversations, direct messages, activity and their own settings with one tap at the bottom of the screen,
- leave any other screen with Back, to where they came from,
- see who said what last in each direct message without opening it,
- sign in on a phone without zooming or hunting for the form.

Tablet and desktop don't change. No change to who can see what: no migration, no new endpoint, no service role. The only new read (the DMs tab's last-message preview) runs as the person under RLS.

## 2. Where the code stands (audit of `dev` 0cfc3b2)

| # | Today | The approved design |
|---|---|---|
| G-1 | Below 768 px a 48 px app bar (menu button, title, Search, avatar) sits on every page; the menu button opens the sidebar drawer with the rail's links and the channel list (Slice 21, AC-103). | A bottom tab bar on four tab screens; every other screen has Back instead of a menu (Main, Channel, DMs, Activity, You mock-ups). |
| G-2 | `/w/:id` only `redirect()`s to a conversation; there is no "home" page to show a list. | A Home tab with a workspace header, catch-up tiles and the sidebar's lists on white. |
| G-3 | Direct messages are listed in the sidebar by name only, with unread and mention counts (`dm_state`). | A DMs tab with avatars, presence, last-message preview and time. |
| G-4 | Activity is a page with a small title. | Activity as a tab with a large title (filter chips and Mark all read in the mock-up have no feature behind them). |
| G-5 | Profile, status, away, do not disturb and notifications live in the profile menu dialog; Saved, Scheduled, Settings and Invite are sidebar links. | A You tab gathering them. |
| G-6 | Sign-in is a single 400 px column with the word "teamspace" as its heading. | A split brand panel and form (desktop), a brand band and form sheet (phone), show password, an invite-only note. |

Every row in the You mock-up maps to a feature that exists (Update your status → AC-58; Set yourself as away → AC-24's online/away; Pause notifications → AC-54's do not disturb). Not built, because nothing exists behind them (TL-5, TL-14): Activity filter chips, "Mark all read", "N members online", counts on Saved and Scheduled, the workspace switch button.

## 3. Proposed behaviour

### AC-110 · Tab bar

- Below 768 px only, on the four tab roots: `/w/:id/home`, `/w/:id/dms`, `/w/:id/activity`, `/w/:id/you`.
- Four links, Home, DMs, Activity, You (lucide `House`, `MessageSquare`, `Bell`, `CircleUser`), icon over label, at least 44 px.
- Current tab: `aria-current="page"`, a `sidebar-active-bg` pill behind the icon, an `accent` label.
- Marks: DMs, the unread direct-message count (TL-10); Activity, the unread Activity count. On `danger`, with hidden text.
- Padded by the bottom safe area. Hidden from 768 px (the tablet drawer and desktop sidebar stay).

### AC-111 · Home tab

- Header on `sidebar`: workspace initial and name (`h1`), the avatar opening the profile menu, a search field linking to search.
- Tiles: Unreads, Threads, Saved with the rail's marks.
- The person's sidebar (`SidebarSections`, `ChannelLink`), on surface colours, plus Browse channels and Invite people by role.
- New message button opening the existing dialog.
- Its own route: no server redirect on the way in.

### AC-112 · Pushed screens and Back

- Any non-tab route below 768 px: no tab bar; the app bar with Back (to the last tab root visited, else Home), title, Search, avatar.
- Tab roots: no app bar.
- The tab bar hides while a text field has focus on a touch screen.

### AC-113 · DMs tab

- `dm_state` (as the sidebar) plus one embedded read for previews (TL-4).
- Rows: avatar with presence (a group: two avatars and its size), names with the Guest label, time, preview ("You: ", @Name, plain text, "Attachment"), unread count, mention badge, bold while unread; live through the same unread providers as the sidebar.
- Find a DM (client-side filter by name), New message, empty states.
- Re-reads on `dm.message.created`, `read_state.updated` and `membership.changed` (ids only).

### AC-114 · Activity tab

- The existing view under a `display`-size title on phones. No new kinds, no filters.

### AC-115 · You tab

- Profile header, then the profile menu's controls (shared component), then rows for Saved, Scheduled, Preferences, Invite people (admins), and Sign out.

### AC-116 · Sign-in

- `AuthFrame` for `/sign-in` (both states) and `/reset-password`.
- From 768 px: two columns, brand panel on `chrome` with logo, wordmark, a decorative `aria-hidden` app picture, the line and a subline; the form on the right.
- Below 768 px: brand band on top; form in a `surface` sheet with rounded top corners.
- Show or hide password (TL-13); Forgot password? below Sign in (TL-12); invite-only note; one `h1` per state.

## 4. Decisions (made on the owner's behalf; they are in decisions.md §11)

| # | Question | Decision |
|---|---|---|
| TL-1 | Phone navigation | Bottom tab bar below 768 px replaces the menu button and drawer; ADR-0029 |
| TL-2 | Home's address | `/w/:id/home`, a page of its own; `/w/:id` keeps its redirect |
| TL-3 | Non-tab screens | Tab bar hidden; app bar with Back to the last tab |
| TL-4 | DM previews | The existing embedded read under RLS; no migration |
| TL-5 | Activity tab | Frame only; no chips, no Mark all read |
| TL-6 | You tab rows | Only existing features; shared profile controls |
| TL-7 | Sign-in | Split frame / brand band; same behaviour plus show password |
| TL-8 | Landing on a phone | Unchanged (a conversation); Back goes Home |
| TL-9 | App bar vs conversation header | One app bar on every pushed screen, above the page's own header |
| TL-10 | DMs count | Unread in unmuted DMs plus mentions in muted ones; live where counts are live |
| TL-11 | Colours | Existing tokens; one new `surface-subtle` |
| TL-12 | Forgot password? | Below Sign in at every width |
| TL-13 | Show password's name | Hidden text with `aria-pressed`; the field's label stays unique |
| TL-14 | Mock-up items with no feature | Not built |
| TL-15 | Tab pages from 768 px | Normal frame, never redirected |

## 5. Work plan

### 5.1 Spec pull request (first)

PRD v1.8, screens.md (SCR-01, SCR-11, SCR-22, SCR-23 to SCR-25, AC coverage), handoff §5, ADR-0029 and the index (ADR-0028 marked partly superseded), decisions.md §11, trd.md §6, roadmap Phase F row 22, this plan.

### 5.2 Pure functions (unit-tested first)

- `src/lib/navigation/tabs.ts`: `TABS`, `tabHref`, `tabOf(pathname, ws)`, `recordTab` and `backTarget(visits, ws)`; the store and `useBackToTab` live in `provider.tsx`.
- `matchesFilter(title, query)`: "Find a DM".
- `dmTabCount(unread, mentions, muted, dmIds)` for the DMs mark.
- `previewLine(...)`: the preview line ("You: ", @Name, "Attachment") from `plainText`.
- `shortWhen(date, now)`: the DMs tab's time label.
- `keyboardOpen(...)`: a focused text field on a coarse pointer.

### 5.3 Components

| Change | Files |
|---|---|
| `TabBar`; the app bar's Back; the frame hides the app bar on tab roots | `src/components/workspace/tab-bar.tsx`, `mobile-app-bar.tsx`, `src/app/w/[workspaceId]/layout.tsx` |
| Drawer at tablet only (no rail links inside) | `sidebar-drawer.tsx`, `app-rail.tsx` |
| Live counts for the tab pages | `src/components/unreads/live-counts.tsx` (`LiveCounts`, `readSidebarFrame`, shared with `catch-up-frame.tsx`), `src/components/home/tab-frame.tsx` |
| Home tab | `src/app/w/[workspaceId]/home/page.tsx`, `src/components/home/home-screen.tsx`, `channel-sidebar.tsx` (`entries` prop), `globals.css` (`[data-surface-list]`) |
| DMs tab | `src/app/w/[workspaceId]/dms/page.tsx`, `src/components/dm/dms-screen.tsx`, `src/lib/sidebar/previews.ts` |
| Activity tab | `activity-screen.tsx` (phone title) |
| You tab | `src/app/w/[workspaceId]/you/page.tsx`, `src/components/profile/you-screen.tsx`, `profile-menu.tsx` (shared `ProfileControls`) |
| Sign-in | `src/components/auth/auth-frame.tsx`, `sign-in-form.tsx`, `reset-request-form.tsx`, `sign-in-panel.tsx`, `src/app/sign-in/page.tsx`, `src/app/reset-password/page.tsx` |
| Token | `design/tokens.json` (`surface-subtle`) then `pnpm tokens` |

### 5.4 Tests (written first, named `AC-nn cN · …`)

- **Unit:** the functions in §5.2.
- **`mobile` project** (Pixel 7, touch): the tab bar and its marks; Home's tiles, lists and New message; Back to the tab it came from; the keyboard rule; DMs rows with preview, time and live update, filter and empty state, and that a preview never leaks another conversation; Activity as a tab; You rows by role and Sign out; the existing Slice 21 tests rewritten for tabs (`openSidebar()` goes Home); 44 px targets on each tab; no sideways scroll at 360 px on the tab routes; axe on each tab in both themes.
- **Sign-in** (chromium and mobile): split frame at 1280 and 768, band and sheet at 360, show password, Forgot → Reset in the frame, `?next=` kept, axe at 360, 768 and 1280 in both themes.
- **Desktop and tablet unchanged:** the existing chromium and tablet tests keep passing; non-smoke chromium tests at 360 px that used the drawer (`familiar-layout`, `unreads`, `channels`) move to Home.
- **Manual:** iPhone Safari and Android Chrome on staging (§8).

## 6. Risks

- **Every phone page changes frame.** Chromium tests that run at 360 px (axe sweeps, `openCreate`, the unread sidebar) reached the sidebar through the drawer. `openSidebar()` now goes to Home below 768 px; each such test is checked.
- **The embedded preview read** (`channel` with `message` limited per conversation) relies on PostgREST's per-parent limit. Covered by e2e on CI's real stack; if it proves slow for hundreds of conversations, a function replaces it (ADR-0029).
- **The keyboard rule** is emulated (focus on a touch screen); the real keyboard needs the device check.
- **Live DMs count off the tab pages** keeps its last value on pages without live counts (Search, Saved, Settings), as the rail's Home mark does.
- **Full end-to-end before release** (the Slice 21 lesson): PRs run `mobile` and `tablet` in full; non-smoke chromium tests touched here are run before pushing where possible.

## 7. Order of work

1. Spec PR (§5.1) to `dev`.
2. Build on `slice-22/phone-tabs-sign-in` from the spec branch: tokens → pure functions → frame (tab bar, Back) → Home → DMs → You → Activity → sign-in → tests.
3. PR to `dev`; CI green; then a release branch with the full suite, staging and the manual device check.

## 8. Results

Built unattended on `slice-22/phone-tabs-sign-in` (PR #99), on top of the spec PR (#98, merged to `dev`). Local runs (macOS, git worktree, no database or browser here):

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm tokens:check` | pass |
| `pnpm test` | 94 files, 807 tests, pass (new: `tabs` 4, `dms-tab` 7, `keyboard-open` 2; `rail-entries` +1) |
| `pnpm build` | pass; `/w/[workspaceId]/home`, `/dms` and `/you` are dynamic routes |
| `pnpm trace` | pass; AC-110 to AC-116 done |
| `supabase test db`, `pnpm test:integration`, `pnpm test:e2e` | CI on the pull request (below) |

CI on PR #99:

| Run | Commit | Result |
|---|---|---|
| 47106144824 | 35996fe | Lint/unit and database pass; e2e 304 passed, 2 failed, 3 flaky. Real, both test bugs: the DMs test's "No direct messages yet" also matched the hidden sidebar copies; `direct-messages` NFR-06 at 360 px found two "New message" buttons (Home's floating one). Fixed in 709a270 |
| 47111924131 | 709a270 | Lint/unit and database pass; e2e failed only `mobile` AC-110 c6 AC-113 c6: after replying in the DM and pressing Back, the DMs row still showed the old preview. **An app bug:** Back restores `/dms` from the router cache with the props it had, and the person's own message sends them no `dm.message.created`, so the list was never re-read. Fixed in e9291f2: the DMs tab re-reads `dm_state` and the previews under RLS whenever it is shown (mount, `pageshow`, visibility, new props). Home was checked for the same staleness: its counts come from `UnreadCountsProvider`, which already re-reads on mount; AC-111 c2 now asserts the row and the Unreads tile clear after reading and going Back |
| 47118698957 | e9291f2 | **Pass.** Lint, types, tokens, unit; database and integration; e2e 306 passed, 10 skipped (phone and tablet tests in the `chromium` project), 3 flaky on retry and unrelated (AC-55 files, AC-46 reactions, AC-27 unreads) |

**Manual device check (to do on staging):** iPhone Safari and Android Chrome: the tab bar hiding with the keyboard (emulated here as "a text field has focus on a touch screen"), the tab bar's and Home header's safe areas in portrait and landscape, the sign-in band and form sheet on short phones, Back to DMs and Home after reading (the cached-page re-read), and the DMs list's speed for someone with many conversations (the embedded preview read).
