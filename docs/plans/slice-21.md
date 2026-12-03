# Slice 21 · Mobile and responsive — plan

Status: **built, in review** (2026-12-03). The owner approved the plan and delegated the open questions. Spec: PR #93; build: PR #94 (CI green). The manual device check is still to do, on staging. Builds on `dev` at 535ceff, which includes Slice 20.
Spec: PRD v1.7 §3.3d and §4.21, US-39, AC-103 to AC-109, ADR-0028, decisions.md §10 (MR-1 to MR-8).

## 1. Goal

Make teamspace feel like a proper phone and tablet app, not a desktop page squeezed into a small window. People should be able to:
- move between conversations with one thumb,
- read without clutter,
- type without the page zooming or the composer hiding behind the keyboard,
- add teamspace to the home screen.

No change to who can see what: there is no schema change and no new endpoint.

## 2. Where the code stands today (audit of `dev` 535ceff)

The spec already sets responsive rules (handoff §5, ADR-0012, screens.md "Responsive" lines). The code meets only some of them.

**Code and spec disagree (CLAUDE.md asks for this to be flagged):**

| # | Spec says | Code does |
|---|---|---|
| G-1 | Narrow screens: the sidebar is a **drawer** behind a menu button, with a scrim (handoff §5, SCR-02). | `NarrowChannelMenu` is an inline `<details>` disclosure. Opening "Channels" pushes the conversation down the page, and the narrow rail row sits permanently above it. |
| G-2 | Tablet (768–1023 px): the sidebar collapses to a rail of icons (handoff §5). | The full 272 px sidebar, the 64 px app rail and the window margins all show at tablet width. At 768 px that leaves about 400 px for the conversation. |
| G-3 | Narrow screens: touch targets are at least 44 px (handoff §5). | Controls are 36 px (`size-control`) or 30 px (`control-sm`), and sidebar rows are 28 px. |
| G-4 | Narrow screens: hover actions move to a long-press menu (SCR-04). | Every message shows its own React and More bar under its text (`max-tablet:col-start-2`). There is no long-press. |

**Gaps the spec doesn't cover:**

| # | Gap |
|---|---|
| G-5 | The top bar (search, profile avatar) is hidden below 768 px. Search and the profile menu are reached only through the sidebar. |
| G-6 | The composer text is 15 px. iOS Safari zooms the page whenever a field with text under 16 px gets focus. |
| G-7 | There is no `viewport-fit=cover` and no safe-area insets, so the composer and toasts sit under the home indicator or notch. There is no `theme-color`, web app manifest or home-screen icon. |
| G-8 | On a touch screen, Enter sends the message, so a person can't add a new line from the on-screen keyboard. |
| G-9 | Four dialogs have no narrow sheet layout: section, attachments, shortcuts and remind. Pickers such as emoji and mentions are sized for desktop. |
| G-10 | End-to-end coverage at phone width is thin. All 15 explicit viewport checks are at 1280 px; only `visual-polish.spec.ts` checks 360 px. There is no touch-emulating Playwright project. |

**Reading of "responsiveness":** I've taken this to mean the layout responding to the screen at every width, plus touch responsiveness: instant tap feedback and no double-tap delay. A broader speed and performance pass is not in this slice (MR-8).

## 3. Proposed behaviour

### AC-103 · Narrow app bar and drawer (below 768 px)

- **App bar:** a 48 px bar at the top. It has:
  - a menu button (44 px),
  - the current page's title (conversation name, ellipsised; or Activity, Saved and so on),
  - a Search button,
  - the person's avatar with presence, which opens the profile menu.
- **Menu button mark:** a dot when there are unread messages in conversations other than the open one, and a count when any of those are mentions.
- **Drawer:**
  - Slides in from the left, 85% of the width and at most 320 px, over a scrim.
  - Holds the workspace name, the rail entries (Home, Unreads, Threads, Activity, Saved, with their marks) and the full channel list (sections, starred, direct messages).
- **Closing:** the drawer closes when the person picks a destination, taps the scrim, presses Escape or swipes it to the left.
- **Accessibility:**
  - The drawer is a modal `<dialog>` that traps focus and returns focus to the menu button.
  - With reduced motion, it appears without sliding.
- **Removed:** the narrow rail row and the "Channels" disclosure.

### AC-104 · Tablet frame (768–1023 px)

- The app rail and top bar stay.
- The channel sidebar becomes the same drawer as AC-103, opened from a menu button at the left of the top bar. On wider screens the sidebar is fixed in place.
- The window keeps its margins and corners.
- The thread panel stays an overlay, as built.

### AC-105 · Message actions on touch

- **What's removed:** messages don't show a permanent action bar at narrow widths.
- **More actions button:** each message has one small "More actions" button (an icon, `ink-muted`, 44 px hit area). This keeps AC-80's requirement for a button you can see and reach by keyboard.
- **Long-press:** pressing a message for 500 ms opens the same thing as the More actions button. It gives haptic feedback where the browser supports `navigator.vibrate`.
- **Action sheet:** both open a bottom sheet. It has:
  - a row of 6 quick reactions, then the emoji picker,
  - every item from `MESSAGE_MENU_ITEMS` the person may use: Reply in thread, Save, Copy link, Pin, Mark unread, Remind me, Follow thread, Edit, Delete.
- **Same rules as AC-80:** only allowed actions show, and the sheet is a modal dialog that works with a screen reader.
- **Long-press doesn't steal text selection:** a long-press on a link or inside a code block still lets the browser select text.

### AC-106 · Composer on phones

- On touch screens, the composer's text is 16 px, so iOS doesn't zoom. Message text stays at 15/22.
- The composer stays just above the on-screen keyboard. This uses `interactive-widget=resizes-content`, with a `visualViewport` fallback for iOS Safari.
- On a touch screen, Enter adds a new line and the Send button sends. With a physical keyboard, Enter sends as it does today. The app tells these apart with the `pointer: coarse` media query.
- At narrow widths, the formatting toolbar is folded behind an "Aa" button. The attach, emoji and send buttons stay visible, each 44 px.

### AC-107 · Sheets, pickers and no sideways scrolling

- **Dialogs:** below 768 px, every dialog is a full-screen sheet or a bottom sheet. That includes the four in G-9.
- **Pickers:** the emoji, reaction, mention and channel pickers open as bottom sheets.
- **No sideways scrolling:** at 360 px, no screen scrolls sideways (`scrollWidth ≤ clientWidth`). An end-to-end sweep checks every route in every role.

### AC-108 · Touch targets and feedback

- **Size:** below 768 px, every control you tap is at least 44 × 44 px. That covers buttons, drawer rows, menu items, sheet items and the composer's buttons. It can be the visible size or the hit area. Desktop keeps its density, as handoff §5 requires.
- **Feedback:** tapping gives immediate feedback (an `active:` state). `touch-action: manipulation` removes the double-tap zoom delay.
- **Hover-only features:** anything that appears on hover also has a tap equivalent. The profile card opens on tap.

### AC-109 · Fits the device and installs to the home screen

- **Safe areas:** with `viewport-fit=cover`, the app bar, composer, sheets, drawer and toasts keep clear of the notch and the home indicator (`env(safe-area-inset-*)`).
- **Browser colour:** `theme-color` follows the light and dark theme.
- **Home screen:** a web app manifest (name, icons, `display: standalone`, start URL `/`) and an Apple touch icon. Added to a home screen, teamspace opens without browser chrome.
- **Not included:** no offline support and no service worker (MR-6).

## 4. Decisions (made on the owner's behalf; they go to decisions.md §10)

| # | Question | Decision | Why |
|---|---|---|---|
| MR-1 | Spec or code for the narrow sidebar (G-1)? | **Spec.** Build the drawer. | It's what handoff §5 and SCR-02 say, and what people expect from chat apps. The disclosure pushes the conversation off the screen. |
| MR-2 | Tablet: a rail of sidebar icons (handoff §5) or a drawer? | **Drawer.** handoff §5 changes, with ADR-0028 as the reason. | Slice 16 added the app rail. Two icon rails next to each other would be confusing, and channel names don't work as icons. |
| MR-3 | Custom swipe gestures? | **Only swiping the drawer closed.** No edge-swipe to open it, and no swipe back from a thread. | iOS Safari and Android already use edge swipes for back and forward, so ours would conflict. The menu and Back buttons cover these actions. |
| MR-4 | Enter on touch screens? | **New line, and the Send button sends.** | This is the usual phone pattern. Physical keyboards (`pointer: fine`) keep Enter to send. |
| MR-5 | How long is a long-press? | **500 ms. A move of more than 10 px cancels it.** | This matches the platforms' defaults, and scrolling won't open the sheet. |
| MR-6 | Make it a full PWA (offline, push)? | **Manifest and icons only.** | Offline would need cached message content and a service worker. That's a security question (rule 3: content is fetched under RLS) for its own ADR, and native-app-like features are out of scope (PRD §3.4). |
| MR-7 | Breakpoints | **Keep 768 and 1024 (ADR-0012).** Add a `touch` variant (`@media (pointer: coarse)`) for touch-only rules. | No token changes are needed. Size depends on width; touch behaviour depends on the input device. |
| MR-8 | Does "responsiveness" mean speed? | **Not in this slice.** | Tap feedback and the delay fix are in AC-108. A performance pass (bundle size, INP, list virtualisation) would be measured first and get its own plan. |

### Decided while building (3 December 2026)

| # | Question | Decision | Why |
|---|---|---|---|
| MR-9 | New tokens? | **Two size tokens:** `size-touch` (44) and `size-appbar` (48). Breakpoints don't change (MR-7). | Targets and the app bar need one source of truth; no hand-written sizes |
| MR-10 | A touch tablet (768–1023 px) has no hover. How does it reach a message's actions? | **On any touch screen, as on a phone:** the More actions button, the action sheet and long-press (AC-105). Desktop density otherwise stays. | The hover bar can't be reached by touch; AC-108 asks for a tap equivalent of anything on hover |
| MR-11 | How are 44 px targets enforced? | **One zero-specificity rule below `tablet`** in globals.css (buttons, links that aren't inline, menu items, options, tabs, switches), not class by class. A name inside a line of text keeps its height and gets a 44 px `hit-area`. | Every control is covered, including future ones; inline links keep WCAG 2.5.8's exception |
| MR-12 | 16 px only in the composer? | **Every text field on a touch screen** (search, dialogs, settings) is 16 px. | iOS zooms on any field under 16 px, not only the composer |
| MR-13 | A tablet with a keyboard reports a coarse pointer, so Enter makes a new line. | **Ctrl/⌘+Enter sends on every device.** | Keeps a one-key send for keyboard users on touch devices |
| MR-14 | Mention and emoji suggestions as bottom sheets? | **No: they stay above the composer, full width,** scrolling within 40 % of the height. The emoji picker (a button) is a bottom sheet. | While typing, the keyboard is open; a bottom sheet would sit under it |
| MR-15 | The tablet project's browser | **Chromium with the iPad Mini's size and touch.** WebKit is covered by the manual device check. | CI installs only Chromium; the frame rules are the same in both |
| MR-16 | Which colour is `theme-color`? | **The `chrome` token,** following a chosen Light or Dark (ADR-0021), per colour scheme for Match system. | It is the colour of the bar the browser's UI sits next to |
| MR-17 | Where does focus go after picking a destination in the drawer? | **The new page's heading** (`h1`, focusable with `tabindex=-1`). Esc, the scrim and Close return it to the menu button. | A screen reader starts at the conversation that was picked |
| MR-18 | The page-header bars that only held the narrow avatar | **Hidden below `tablet`;** unchanged from `tablet` up. The settings header's avatar goes (the app bar or the top bar has it). | One avatar on screen at a time; no empty 49 px bar on a phone |

## 5. Work plan

### 5.1 Spec pull request (first)

- **PRD v1.7:** §3.3d, §4.21, US-39, AC-103 to AC-109.
- **handoff §5:** the tablet row (MR-2) and a touch-target note.
- **screens.md:** SCR-02 and SCR-04 "Responsive" lines, plus SCR-22 for the narrow app bar and drawer.
- **New ADR-0028:** "Mobile frame: drawer, touch variant, safe areas". It amends handoff §5 and doesn't supersede ADR-0012.
- **decisions.md §10:** MR-1 to MR-8.
- **Other docs:** the trd.md §6 row and the roadmap Phase F row 21.

### 5.2 Pure functions (unit-tested first)

- `useLongPress(ms, slop)`: covers press timing, cancelling on move, and ignoring presses that start on links or in code blocks.
- `menuButtonMark(state, openConversationId)`: dot, count or nothing.
- `enterSends(pointer)`: decides whether Enter sends the message, from the pointer type.
- `sheetItems(context)`: the action sheet reuses `MESSAGE_MENU_ITEMS` and its permission filters, with no second list.

### 5.3 Components

| Change | Files |
|---|---|
| `MobileAppBar` and `SidebarDrawer` (a `<dialog>` holding `ChannelList` and `RAIL_ENTRIES`). Removes `NarrowRail` and `NarrowChannelMenu`. | `src/components/workspace/`, `src/components/sidebar/channel-sidebar.tsx`, `src/app/w/[workspaceId]/layout.tsx` |
| Tablet menu button in `TopBar`; `ChannelSidebar` becomes a drawer below `desktop`. | `top-bar.tsx`, `channel-sidebar.tsx` |
| `MessageActionSheet`, a More actions button at narrow widths, and long-press on message rows. | `src/components/channel/message-actions.tsx`, `message-list.tsx` |
| Composer: touch font size, keyboard inset, Enter behaviour, and the "Aa" toolbar fold. | `composer.tsx` |
| A shared `Sheet` primitive (bottom or full screen), applied to the 4 dialogs and the pickers. | `src/components/ui/sheet.tsx`, and the files in G-9 |
| Viewport and theme colour exports, `manifest.ts` and icons, and a `touch` custom variant. | `src/app/layout.tsx`, `src/app/manifest.ts`, `public/`, `design/tokens.json` then `pnpm tokens` |

### 5.4 Tests (written first, named `AC-nn cN · …`)

- **New Playwright projects:**
  - `mobile` (Pixel 7, touch) and `tablet` (iPad Mini portrait).
  - They run in full on PRs (about 20 tests), and on `main` and release branches. (At first only their `@smoke` subset ran on PRs; see §8.)
- **Journeys at 390 px with touch:**
  - Open the drawer, pick a channel, and check the drawer closes and focus goes to the conversation.
  - Long-press a message, then react, reply and copy a link.
  - Type multi-line text and send it.
  - Open a thread full screen and go back.
  - Search; open the profile menu.
- **Sweep at 360 px:** no sideways scroll on every route, for each role (admin, member, guest).
- **axe:** at 360, 768 and 1280 px, in both themes, on the frame, drawer open, action sheet, composer and a thread.
- **Touch-target check:** every visible `button` and `a` below 768 px is at least 44 px or has a hit area that large.
- **Visual screenshots:** at 360, 768, 1024 and 1440 px, as NFR-07 already requires.
- **Manual:** a real iPhone (Safari) and Android phone (Chrome) on staging, with the results logged in §8.

## 6. Risks

- **The keyboard on iOS Safari.** It doesn't always resize the layout. The `visualViewport` fallback has to be tested on a real device, because emulation doesn't show it.
- **Long-press vs scrolling and text selection.** The slop and cancel rules are unit-tested, but they need a manual check on a device.
- **Making the frame a drawer touches every page.** Many existing e2e tests click sidebar links at 1280 px. These keep working because the drawer is used only below 1024 px. Tests at tablet width need an `openSidebar()` helper.
- **CI time.** Two more Playwright projects on PRs slow CI down. They are small (about 20 tests), so they run in full; only the desktop project is limited to `@smoke`.
- **Full end-to-end run before release.** Follow the lesson from release #88: run the full suite on the release branch before merging to `main`.

## 7. Order of work

1. Release Slice 20 first, through a `release/` branch after a full end-to-end run. Slice 20 also fixes the narrow rail overflow that's on staging now.
2. Merge the spec PR (§5.1).
3. Build Slice 21 in one branch, `slice-21/mobile` from `dev`, in the order AC-109 → AC-108 → AC-103 → AC-104 → AC-107 → AC-105 → AC-106. The frame and primitives come first, then the screens that use them.
4. PR to `dev`, then a release branch, a full e2e run and staging. Then the manual device check.

## 8. Results

Built unattended on `slice-21/mobile` (PR #94), on top of the spec PR (#93). Local runs (macOS, git worktree sharing the owner's local Supabase, so no database or browser runs here):

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm tokens:check`, `pnpm check:service-role` | pass |
| `pnpm test` | 91 files, 793 tests, pass (new: `device` 8, `touch` 16; `message-menu-items` +3) |
| `pnpm build` | pass; `/manifest.webmanifest`, `/icon/192`, `/icon/512` and `/apple-icon` are static |
| `pnpm trace` | pass; AC-103 to AC-109 done |
| `supabase test db`, `pnpm test:integration`, `pnpm db:check-rls`, `pnpm test:e2e` | CI on the pull request (below) |

CI on PR #94:

| Run | Commit | Result |
|---|---|---|
| 47061778184 | d044ed6 | Cancelled by the next pushes (74f2fd0, 5fccbb9) |
| 47062004787 | 5fccbb9 | Lint/unit and database pass; e2e 271 passed, 5 failed, 4 flaky. Real: `header [data-dnd]`.first() found the hidden app bar (it came before the top bar in the page; AC-54, AC-67 tests); at 360 px choosing Edit from the action sheet unmounted the bar before the dialog's close event, so the sheet came back over the next click (messages a11y at 360); the phone test counted "More reactions" among the six quick reactions. Flaky (known): AC-11 member count, SCR-05 axe at 360 and two AC-27 tests timing out on rate-limited posts to #general. Fixed in 079b02b |
| 47067183349 | 079b02b | **Pass.** Lint, types, tokens, unit; database; e2e smoke 277 passed (incl. the 7 `mobile` and `tablet` smoke tests), 7 skipped (those tests in the `chromium` project), 3 flaky on retry and unrelated (AC-14 c4, AC-58 status expiry, AC-94 reminder timer) |

After #93 and #94 merged to `dev` (185e851), the full suite on `release/2026-12-03-slice-21` (CI run 47077943891, production build) failed 3 `mobile.spec.ts` tests that the PR's smoke run never ran. Fixed on `fix/slice-21-full-e2e` (PR below); all three were test bugs, none in the app:

| Test | Cause | Fix |
|---|---|---|
| AC-103 c7 | `[data-menu-mark="dot"]` matched two marks: the app bar's menu button and the top bar's, which is in the page but hidden below `tablet`. Two menu buttons are by design (one per bar, ADR-0028) | Scoped to the visible menu button |
| AC-105 c10 | The press "on a link" landed beside it: the long link wraps, and `longPress` pressed inside the link's bounding box, which covers text on the next line that isn't the link, so the sheet rightly opened. The app leaves links alone (`startsLongPress`, unit test AC-105 c4) | `longPress` presses the middle of the link's first line box, and fails if the point isn't on the target |
| AC-109 c10 | Counted CSS rules mentioning `safe-area-inset`; the production build merges rules (3, not more than 3) | For the app bar, composer, open drawer and toasts, checks that a rule that applies to the element (its media queries matching, nested ones included) pads it by `env(safe-area-inset-*)` |

So that this can't recur, PRs now run the `mobile` and `tablet` projects in full: CI sets `E2E_SMOKE=1` on pull requests, which limits only the `chromium` project to `@smoke` (`playwright.config.ts`). PR #96, CI run 47084290826 on c6b3486: **pass**; 301 tests ran (280 desktop smoke and all 21 `mobile` and `tablet` tests), 291 passed, 7 skipped (the phone and tablet tests in the `chromium` project), 3 flaky on retry and unrelated (AC-14 c5, AC-59, AC-94).

**Manual device check (to do on staging):** a real iPhone (Safari) and an Android phone (Chrome): the composer above the keyboard (the `visualViewport` fallback on iOS), long-press against scrolling and text selection, swipe to close the drawer, safe areas in portrait and landscape, add to home screen (icon, standalone, theme colour), and an iPad (WebKit; the `tablet` project runs Chromium, MR-15).
