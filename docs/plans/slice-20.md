# Slice 20 · Visual polish — plan

**Milestone:** Phase F, after Release 2 (`docs/roadmap.md` row 20) · **Estimate:** 1–1.5 weeks
**Sources:** `docs/prd.md` v1.6 §4.20 (AC-95 to AC-102), §4.16 to §4.19 (the layout, sidebar, Unreads/Threads and composer they build on), `docs/decisions.md` §9 (VP-1 to VP-6), ADR-0027 (new), ADR-0007, ADR-0011, ADR-0012, `docs/screens.md` SCR-02, SCR-04, SCR-05, SCR-06, SCR-09, SCR-17, SCR-19 to SCR-21, `docs/handoff.md`, `design/tokens.json` (motion), `docs/trd.md` §6 row 20, `docs/plans/slice-16.md` (E-1, `layoutMessages`), `docs/plans/slice-8.md` (the formatting renderer and its injection tests)

Built unattended from `dev` after Slices 16 to 19 and fix #87 merged (VP-1). Every question below was **decided by Claude on the owner's behalf, 2026-12-03**.

## 1. Goal

> Conversations look and feel finished: a thread shows who replied and when, emoji-only messages are big, the reader can always get back to the newest message and see what's new since they left, a conversation's start says what it is, a name tells you who someone is on hover, quiet actions confirm themselves, pages show their shape while loading, motion is short (and absent when asked), and code is readable. **Nobody sees anything they couldn't see before; no message body is ever rendered as HTML.**

Exit criteria (`docs/trd.md` §6): every condition below has a passing test at the layer named; the emoji-only rule, relative time, jump state, toast queue and token mapping are unit-tested; the highlighter's injection tests cover every language; one `@smoke` e2e test per AC with axe, keyboard paths, 360 and 1280 px and reduced motion. `pnpm trace` is green with AC-95 to AC-102 in `done-acs.json`.

## 2. Scope

| In | Out (VP-6, or no AC) |
|---|---|
| AC-95: `repliers` on top-level messages (read under RLS), the summary row under parents and under the deleted placeholder, relative time | Repliers on search results, Saved or Activity cards |
| AC-96: `isBigEmoji` (RGI emoji, 1 to 3, spaces), `emoji-big` type token | Jumbo custom emoji; emoji shortcodes typed as text (`:tada:` stays text) |
| AC-97: "Jump to recent" / "N new messages", the "N new messages since 10:42" bar with Jump and Mark as read, a polite live region; a reader scrolled up keeps their place | Jump to a date; unread bars in the thread panel |
| AC-98: `ConversationIntro` for channels and direct messages; Add people and Edit topic open SCR-06 (new `initialTab`) | Editing the topic inline in the intro |
| AC-99: the hover card on `ProfileButton` and `ProfileAvatar` (messages, members list, participants, system lines) and a one-to-one's header name | Hover cards in the sidebar, the quick switcher, Activity or search results |
| AC-100: `ToastProvider` in the workspace layout; toasts for Copy link, code Copy, schedule, reminder, Save/Unsave, Pin/Unpin, Star/Unstar (header), Mark unread; Undo where reversible; error toasts | Toasts for settings (they keep inline errors, AC-72); the sidebar row menu's star (its row moving is the visible result) |
| AC-101: skeletons (`NavigationSkeleton` over the window) for the conversation, Activity, Unreads, Threads, Saved, Search and Scheduled; the thread skeleton; motion CSS from tokens inside `prefers-reduced-motion: no-preference` | A Suspense split of the channel page (a bigger change to a page that fix #87 just settled) |
| AC-102: Shiki tokens → React text (ADR-0027), language label and Copy on every block, `code-*` colour tokens with an AA check | Line numbers, wrapping toggles, more languages |

Notes:
- **No migration** (VP-2 preferred none, and none was needed): repliers come from the replies themselves (`message`, `profile`, both readable under RLS by anyone who can read the thread); the creator from `channel.created_by` / `created_at` and the creator's profile, read as the viewer. No endpoint, no error code, no Realtime event. `pnpm db:types` is unchanged.
- **One spec addition:** `Message.repliers?` in `docs/api.md` §3.5 (and `src/lib/contracts/messages.ts`). Optional, so old clients and the POST/PATCH answers (which compute it the same way) are unaffected.
- **New dependency:** `shiki@4.6.0` (pinned; released 2 Nov 2026).
- **New tokens:** colours `code-comment`, `code-keyword`, `code-string`, `code-number`, `code-function`, `code-type`, `code-tag`, `code-attribute`, `code-inserted`, `code-deleted` (light and dark); type `emoji-big` (32/40). `pnpm tokens` regenerated `tokens.css` and `theme.css`.

## 3. Work plan

### 3.1 Pure functions (unit-tested first)

| File | What |
|---|---|
| `src/lib/messages/reply-summary.ts` | `lastReplyText(at, now, zone)`, `recentRepliers(replies)`, `replyCountText(n)` |
| `src/lib/messages/big-emoji.ts` | `isBigEmoji(body)`: `Intl.Segmenter` graphemes, each `\p{RGI_Emoji}` (the `v` flag, built at runtime) or white space, 1 to 3 |
| `src/lib/messages/jump.ts` | `showJump`, `arrivedSince`, `jumpLabel`, `showUnreadBar`, `unreadBarCount`, `unreadBarText` |
| `src/lib/channels/intro.ts` | `introTitle`, `createdLine`, `listNames`, `introActions` (the SCR-06 rules) |
| `src/lib/profile/hover-card.ts` | `canMessage` (AC-44), `cardPosition`, `HOVER_OPEN_MS` (500), `HOVER_CLOSE_MS` (150) |
| `src/lib/toast/queue.ts` | `addToast` (newest 3, replace by id), `dismissToast`, a pausable `Clock` |
| `src/lib/code/languages.ts`, `tokens.ts`, `highlighter.ts` | The 16 grammars and their aliases; `classifyScopes`, `linesFromTokens`; the lazy `tokenize` (ADR-0027) |
| `src/lib/motion.ts` | `parseCssTime`, `exitDuration` (0 with reduced motion) |

### 3.2 Components and wiring

| File | What |
|---|---|
| `src/lib/messages/read.ts` | `repliersOf`: one read of the newest live replies of the loaded parents (20 per parent, at most 1,000), as the caller |
| `src/components/channel/message-list.tsx` | `ReplySummary` (faces, count, time, ticking each minute); the wrapper with the jump button, the unread bar and their `role="status"`; the intro slot; a reader more than 120 px from the end keeps their place when a message arrives; Mark unread's toast |
| `src/components/channel/message-body.tsx`, `code-block.tsx` | Big emoji; `CodeBlock` (label, Copy, lazy highlighting) and `CodeLines` |
| `src/components/channel/conversation-intro.tsx`, `members-dialog.tsx` | The intro; `initialTab` |
| `src/components/channel/channel-screen.tsx` | Intro and jump wiring (`loadToNewest`, `markAllRead`); pin/save toasts with Undo replace the header's inline errors |
| `src/components/profile/profile-card.tsx` | `loadPerson` shared by the card and the hover card; `startDirectMessage`; `useHoverCard`, `HoverCard`; `viewerRole` on the provider |
| `src/components/toast/toast-provider.tsx`, `src/app/w/[workspaceId]/layout.tsx` | `ToastProvider` and `useToast` (a no-op outside the provider) |
| `message-actions.tsx`, `composer.tsx`, `remind-action.tsx`, `star-button.tsx` | Copy link, schedule (Undo deletes it and restores the text), reminder (Undo deletes it), star (Undo) |
| `src/components/skeleton/skeletons.tsx`, `navigation-skeleton.tsx`, `src/lib/navigation/skeleton-kind.ts`, the window in `src/app/w/[workspaceId]/layout.tsx` | Skeletons: a link to a conversation or list view shows the matching placeholder over the window from the click until the path changes |
| `src/app/globals.css`, `thread-panel.tsx` | Motion; the panel waits `duration-base` before it closes |
| `playwright.config.ts` | `contextOptions.reducedMotion: "reduce"` by default (Q-S20-12) |

## 4. Tests (written first; the unit files were run red before their modules existed where noted in §7)

Unit (Vitest):
- `src/lib/messages/reply-summary.test.ts`: `AC-95 c1` just now / minutes / hours, `c2` "yesterday" by the reader's calendar day (UTC vs Kolkata), `c3` dates with and without the year, `c4` clock skew, `c5` up to 3 different repliers newest first, `c6` "1 reply" / "1,200 replies"
- `src/lib/messages/big-emoji.test.ts`: `AC-96 c1` 1 to 3 with spaces, `c2` 0 or 4+, `c3` ZWJ sequences, `c4` skin tones, `c5` flags (tag sequences too), `c6` keycaps vs bare `1` `#` `*` and `©`, `c7` text, markup, shortcodes, mentions, a lone ZWJ
- `src/lib/messages/jump.test.ts`: `AC-97 c1` one screen, `c2` pending pages, `c3` labels, `c4` counting others' settled messages, `c5` when the bar shows, `c6` the count and "+", `c7` the words
- `src/lib/channels/intro.test.ts`: `AC-98 c1` to `c5` (channel and DM titles, names as a sentence, created line in the reader's zone, who gets Add people and Edit topic)
- `src/lib/profile/hover-card.test.ts`: `AC-99 c1` to `c3` (AC-44 with and without guests, never self, deactivated or outside), `c4` and `c5` placement, `c6` the delay
- `src/lib/toast/queue.test.ts`: `AC-100 c1` at most 3 (oldest out), `c2` replace by id, `c3` dismiss, `c4` 5 s, `c5` pause and resume
- `src/lib/motion.test.ts`: `AC-101 c1` CSS times capped at 200 ms, `c2` the transition tokens, `c3` every animation and transition in `globals.css` is inside the no-preference query and uses `--duration-*`
- `src/lib/navigation/skeleton-kind.test.ts`: `AC-101 c5` a conversation or one of the six list views gets its placeholder, `c6` nothing else does
- `src/lib/code/tokens.test.ts`: `AC-102 c2`/`c3` languages and aliases, `c4` scope rules, `c5` lines and merging, `c6` for each of the 16 grammars `<script>`, `<img onerror>`, `<svg onload>`, `<iframe src=javascript:>` and `</code></pre><script>` render as text in spans with at most a `text-code-*` class, losslessly, `c7` a TypeScript block's kinds
- `src/lib/code/contrast.test.ts`: `AC-102 c1` every `code-*` token ≥ 4.5:1 on the block background, light and dark
- `src/components/channel/message-body.test.ts`: `AC-96 c8` the big-emoji markup, `AC-102 c9` label and Copy, `c10` markup in a fence of every label renders as text; `format.test.ts` `AC-102 c8` the label is kept (only `[\w+-]`)

pgTAP and integration: none new (no migration; `repliers` is read with the existing RLS, which `supabase/tests` already covers for `message` and `profile`).

Playwright plus axe (`e2e/visual-polish.spec.ts`, all `@smoke`):
- `AC-95 c7` repliers, count and "Last reply", live; under the deleted placeholder; opens the thread by keyboard (360 px, axe)
- `AC-96 c9` emoji-only at 32 px, mixed text at 15 px
- `AC-97 c8` Jump to recent, "1 new message", the bar's Jump and Mark as read by keyboard, the polite status (axe)
- `AC-98 c6` channel intro with creator and Edit topic opening Settings; DM intro without buttons (360 px, axe)
- `AC-99 c7` mouse hover after the delay, keyboard focus, Tab into the card, Esc back to the name, a tap at 360 px opens SCR-17 (axe)
- `AC-100 c6` "Saved" with Undo by keyboard, "Code copied" (clipboard checked), the polite status, paused while hovered, gone after (axe)
- `AC-101 c4` the Activity skeleton under a slowed server, no pulse with reduced motion, the thread panel's 180 ms animation with `reducedMotion: 'no-preference'` and none with `'reduce'` (axe)
- `AC-102 c11` highlighted TypeScript, HTML with `<script>` and `<img onerror>` as text and no script run, axe in light and dark (360 px)

Existing e2e updated: `familiar-layout.spec.ts` (AC-80 c6: "Link copied" is a toast now), `timers.spec.ts` (AC-93/94: the schedule and reminder toasts; the inline "Scheduled for" status stays).

## 5. Definition of done (`docs/trd.md` §5.6)

- `pnpm lint && pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm trace` pass locally; `pnpm test:e2e` (smoke) and the database jobs pass in CI. This slice was built in a worktree that shares the owner's local Supabase with other sessions, so `supabase start/reset`, `supabase test db`, `pnpm test:integration`, `pnpm db:check-rls` and Playwright ran in CI only.
- AC-95 to AC-102 in `done-acs.json`; `progress.md` has the slice row; screens.md has the states; ADR-0027 is indexed.

## 6. Risks

| Risk | Mitigation |
|---|---|
| Highlighting reintroduces an HTML sink | Tokens only, rendered as text children; the source-wide "no raw HTML" test still runs; per-grammar injection tests check the output's elements and attributes, not just the absence of `<script` |
| The highlighter bloats every page | Core, engine and grammars are `import()`-ed from the code block; measured in ADR-0027 (≈ 6 KB gz eager; 55 KB gz core on first block; Ruby 179 KB gz is the outlier) |
| `repliers` costs a query on every list read | Only when a loaded top-level message has replies; one query for the whole page, capped at 1,000 rows; a failure leaves the faces out |
| A very busy thread hides older repliers | It shows the 3 most recent of its newest 20 replies, which is what "recent" means; the count is exact |
| Auto-scroll changes surprise a reader | Only a reader more than 120 px from the end keeps their place; their own messages still follow; "N new messages" says what arrived |
| Toasts clash with tests that look for `role="status"` text | Toast texts were chosen not to collide ("Message scheduled for", "Reminder set for"); two existing tests were pointed at the toast |
| Fading dialogs break axe or click stability | Playwright runs with reduced motion by default; the motion test turns it on only where it measures motion. Dialogs fade with opacity only (a transform would trap the hover card's fixed position) |
| Route `loading.tsx` boundaries left hidden copies of the previous page in the DOM (the first CI run: duplicate headings, lists and scheduled items broke 16 tests) | Replaced by a client overlay (`NavigationSkeleton`) that adds nothing to the route tree; it draws the sidebar column too and gives up after 20 s. No navigation goes through `/w/:id` (fix #87) |
| Hover cards for people a guest can't message | `canMessage` follows AC-44; the shared-channel read runs only when a guest is involved, under RLS; the server still decides (`POST /dms` 404 shows inline) |
| `\p{RGI_Emoji}` / `Intl.Segmenter` missing in an old browser | The check fails closed: the message shows at normal size |

## 7. Questions and decisions

All decided by Claude on the owner's behalf, 2026-12-03 (the owner asked for this to be built unattended; VP-1 to VP-6 were decided on 2 December).

| # | Question | Decision |
|---|---|---|
| Q-S20-1 | A migration for repliers or the creator? | None (VP-2). Repliers: one read of the parents' newest live replies with the author's profile, under RLS, 20 per parent, capped at 1,000; the 3 most recent different authors per parent. Creator: `channel.created_by` and `created_at`, read in the browser as the viewer; left out if unreadable |
| Q-S20-2 | Where do repliers travel? | An optional `repliers` on `Message` (api.md §3.5), filled by `toMessages` for top-level messages with replies. Live: a reply re-reads its parent (`message.updated`), so the faces and time follow |
| Q-S20-3 | Relative time | "just now" under a minute (and for a time slightly in the future), "n minutes ago", "n hours ago" on the same calendar day, "yesterday" on the previous one, then "1 Dec" ("28 Nov 2025" another year); the reader's zone (AC-59, as the day dividers); re-rendered every minute |
| Q-S20-4 | What counts as "standard emoji"? | Unicode's RGI set (`\p{RGI_Emoji}`), one grapheme each (`Intl.Segmenter`), white space between; so ZWJ sequences, skin tones, flags and keycaps count, bare digits, `#`, `*` and text-style symbols don't. Size: a new type token `emoji-big` (32/40). "(edited)" stays small |
| Q-S20-5 | When does "Jump to recent" show, and what does it count? | More than one screen above the newest message, or while newer pages are still to load (opened at the first unread). It counts settled top-level messages from others that arrived after it appeared. To make that meaningful, a reader more than 120 px from the end now keeps their place when a message arrives; their own message still scrolls into view |
| Q-S20-6 | When does the "N new messages since 10:42" bar show? | While the visit's "New messages" line (AC-27) is above the visible part of the list, until Mark as read succeeds or the reader dismisses it by jumping there. N counts others' messages from the first unread among the loaded ones, with "+" while newer pages are to load. Mark as read is AC-63's mark-to-newest. Mark unread (AC-88) moves the line, which brings the bar back |
| Q-S20-7 | The intro's buttons | The SCR-06 rules (`introActions` mirrors `members-dialog.tsx`): Add people for admins and for members of a private channel; Edit topic for channel members who aren't guests; both only where SCR-06 opens. Edit topic opens SCR-06 on Settings. A DM intro has no buttons; a conversation with yourself says "with yourself" |
| Q-S20-8 | Hover card behaviour | Mouse only, after 500 ms; closes 150 ms after the pointer leaves the name and the card, on any scroll, or with Esc. Keyboard: on `:focus-visible` at once; the card follows the name in the DOM (fixed on screen), so Tab goes into it. Touch: a tap is a click, which opens SCR-17. Data: SCR-17's loader (`loadPerson`), cached for the page; status and presence from the presence provider. Message per AC-44; the shared-channel check (two `channel_member` reads under RLS) only when a guest is involved. Surfaces: every `ProfileButton` / `ProfileAvatar` (messages, members list, participants, system lines) and a one-to-one's header name; group headers and the channel header's faces sit inside other buttons and stay as they are |
| Q-S20-9 | Toast rules | Up to 3, oldest out when a 4th comes; the same id replaces in place; one region in the layout (bottom left from `tablet`, near the top below it); paused while the pointer is over the toasts or focus is in them; Dismiss on each. Undo for Save/Unsave, Pin/Unpin, Star/Unstar, a scheduled message (deletes it and restores the text) and a reminder (deletes it). Mark unread has no Undo (going back would mean a mark read, which is already one keypress, Esc). Errors: error toasts replace the header's inline pin/save/star alerts; the schedule menu and reminder dialog keep their inline reasons (they're open and visible); settings keep theirs (AC-72) |
| Q-S20-10 | The "I'll remind you" status and the "Link copied" bar status | Both replaced by toasts, so a screen reader hears each confirmation once. The composer's visible "Scheduled for … See scheduled messages" line stays (it has a link) |
| Q-S20-11 | Skeletons: `loading.tsx` or Suspense? | Neither, in the end: `loading.tsx` per route was built first and CI showed Next keeping hidden copies of the previous tree, which duplicated content. Instead one client component in the layout (`NavigationSkeleton`) watches link clicks (capture phase) to a conversation or one of the six list views (`skeletonFor`) and covers the window with the matching shape until the path changes (or 20 s). The thread panel keeps its client-side skeleton (now `motion-safe`). No Suspense split of the channel page in this slice |
| Q-S20-12 | Motion | In `globals.css`, inside `@media (prefers-reduced-motion: no-preference)` only: the thread panel slides and fades in and out (`duration-base`; closing waits for it), dialogs and their backdrops fade in and out (`@starting-style`, `allow-discrete`; opacity only), menus and the hover card pop in (`duration-fast`; they close at once), toasts rise in. Playwright runs with reduced motion by default so axe never scans a half-faded element; the AC-101 test switches it off where it measures |
| Q-S20-13 | Which highlighter? | ADR-0027: Shiki 4.6.0's token API with the JavaScript regex engine, scopes mapped to ten `code-*` tokens, rendered as React text, everything loaded on demand |
| Q-S20-14 | A code block's label | The language's name for the 15 (16 grammars: JSX and TSX separately), "Plain text" for none, the label as typed (letters, digits, `_`, `+`, `-`) for any other, which stays plain text |

## 8. Results

See the pull request for the run of the day. Local runs (macOS, git worktree sharing the owner's local Supabase, so no database or browser runs here):

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm tokens:check`, `pnpm check:service-role` | pass |
| `pnpm test` | 89 files, 769 tests, pass (new: `skeleton-kind` 2, `big-emoji` 7, `queue` 5, `reply-summary` 6, `jump` 7, `intro` 5, `hover-card` 6, `motion` 3, `code/tokens` 21, `code/contrast` 2; `message-body` +3; `format` 1 changed) |
| `pnpm build` | pass (the highlighter lands in its own lazy chunks) |
| `pnpm trace` | pass; AC-95 to AC-102 done with 9, 11, 10, 7, 9, 8, 8 and 16 tests |
| `supabase test db`, `pnpm test:integration`, `pnpm db:check-rls`, `pnpm test:e2e` | CI on the pull request (below) |

CI on PR #89:

| Run | Commit | Result |
|---|---|---|
| 46963532374 | a18eb51 | Lint/unit and database jobs pass; e2e 253 passed, 16 failed, 3 flaky. Causes: `loading.tsx` left hidden copies of pages (duplicate matches), the intro title was an `h2` with "#name" in it, the toast region shared the name "Notifications", Esc reopened the hover card, scrollable code blocks weren't focusable. All fixed in 692c9f6 (see Q-S20-11) |
| 46969087277 | 692c9f6 | Cancelled by the next push |
| 46976506727 | 9030857 (docs only) | e2e: `profiles-pins-saved.spec.ts:457` (axe at 360 px) failed twice: `color-contrast` on the narrow rail's "Saved" label. With unread marks the five rail entries are wider than 360 px; the row didn't wrap, so "Saved" overflowed past the nav's `sidebar` background onto `surface` (light `sidebar-text` on white). The same violation hit AC-102 c11 in the first run. Fixed in the app: the narrow rail's list wraps (`app-rail.tsx`). The thread-panel axe flakes (`threads.spec.ts:166`) in 46969153400 were test timeouts while posting to the shared #general (rate limit), not axe violations |
| 46969153400 | 8fa6210 | **Pass.** Lint, types, tokens, unit (89 files); database: pgTAP 63 files, 1,892 tests, integration 27 files, `db:check-rls`; e2e smoke 268 passed, 4 flaky (passed on retry: AC-14 c5, AC-63 thread ↑-edit, NFR-06 SCR-05 axe at 360 and 1280 px) |
