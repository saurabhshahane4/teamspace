# ADR-0028 · Mobile frame: a drawer below desktop, a `touch` variant, safe areas, a manifest without a service worker

**Status:** Accepted (narrow-phone part superseded by ADR-0029) · **Date:** 2026-12-03 · **Answers:** `docs/decisions.md` §10 (MR-1 to MR-7) · **ACs:** AC-103 to AC-109 · **Amends:** `docs/handoff.md` §5 (tablet row, touch targets) · **Builds on:** ADR-0011 (tokens, components, client components only where needed), ADR-0012 (breakpoints 768 and 1024, accessibility checks); does not supersede ADR-0012

Decided by Claude on the owner's behalf, 2026-12-03 (Slice 21 is built unattended at the owner's request).

## Context
The audit in `docs/plans/slice-21.md` §2 found that the narrow frame is an inline `<details>` disclosure rather than the drawer handoff §5 and SCR-02 ask for; that at tablet width the full sidebar, the app rail and the window margins leave about 400 px for the conversation; that touch targets are 28 to 36 px; that messages show a permanent action bar instead of a long-press menu; and that nothing handles the on-screen keyboard, iOS zoom on focus, the notch or the home screen.

handoff §5 asks for the tablet sidebar to collapse to a rail of icons. Slice 16 (AC-82) has since added the app rail (Home, Unreads, Threads, Activity, Saved), so a second rail of channel icons would sit beside it. Channel names don't have icons.

## Options
1. **Width only.** Use `max-tablet:` and `tablet:` for everything, touch rules included. Simple, but a 1024 px touch tablet would get desktop Enter-to-send, and a narrow desktop window would get touch behaviour.
2. **Width for layout, input type for touch behaviour.** Breakpoints decide the frame; a `touch` variant (`@media (pointer: coarse)`) decides Enter, the composer's font size and long-press.
3. **Icon rail at tablet (handoff §5 as written).** Two icon columns side by side, and channel icons we don't have.
4. **Full PWA** (service worker, offline cache, push). Would cache message content outside RLS (rule 3) and is native-app territory (PRD §3.4).

## Decision
Option 2, with a drawer at tablet and a manifest only.

- **Frame.** Below `tablet` (768 px) a 48 px app bar (`MobileAppBar`) replaces the top bar and rail: menu button, page title, Search, avatar. Below `desktop` (1024 px) the channel sidebar lives in one `SidebarDrawer`: a native modal `<dialog>` that slides in from the left (85 %, at most 320 px) over a scrim, holds the workspace name, the rail entries (from `RAIL_ENTRIES`, the same list the rail renders) and the full channel list, and closes on a destination, the scrim, Esc or a swipe to the left. At tablet the drawer opens from a menu button at the left of the top bar; the rail and top bar stay. From `desktop` the sidebar is fixed as before. The narrow rail row and the "Channels" disclosure are removed.
- **No other gestures.** No edge-swipe to open and no swipe back (MR-3): the browsers own edge swipes.
- **`touch` variant.** `@custom-variant touch (@media (pointer: coarse))` in `src/app/globals.css` next to the generated theme; JavaScript reads the same query through one helper. Breakpoints stay 768 and 1024 (MR-7), so `design/tokens.json` doesn't change.
- **Actions on touch.** Below `tablet` messages lose the permanent action bar and keep one "More actions" button; a 500 ms press (cancelled by 10 px of movement, never started on a link or in a code block) opens the same bottom sheet. The sheet's items come from `MESSAGE_MENU_ITEMS` and the same permission filters as the desktop menu, so there is no second list.
- **Sheets.** Dialogs and pickers below `tablet` share one set of sheet styles (bottom or full screen, on the native `<dialog>` they already use).
- **Safe areas and viewport.** The root layout exports `viewport` with `viewport-fit=cover`, `interactive-widget=resizes-content` and a `theme-color` per colour scheme. The app bar, composer, sheets, drawer and toasts pad by `env(safe-area-inset-*)`. Where the browser ignores `interactive-widget` (iOS Safari), the composer follows `visualViewport`.
- **Home screen.** `src/app/manifest.ts` (name, short name, icons, `display: standalone`, start URL `/`) and an Apple touch icon. No service worker and no offline cache (MR-6).
- **Motion.** Drawer and sheet slides use the motion tokens (at most 200 ms) and are off with reduced motion (AC-101).

## Consequences
- Every signed-in page shares one drawer, so a frame change touches every page. Desktop (≥ 1024 px) e2e tests keep clicking sidebar links directly; tests at tablet or phone width open the drawer through an `openSidebar()` helper.
- Two new Playwright projects, `mobile` (Pixel 7, touch) and `tablet` (iPad Mini portrait), run in full on every pull request (about 20 tests; the desktop `chromium` project stays smoke-only there, through `E2E_SMOKE`), and on `main` and release branches. Running only their smoke subset on pull requests let three non-smoke tests first fail on the release branch (CI run 47077943891).
- Emulation can't show the iOS keyboard; the `visualViewport` fallback and long-press against scrolling need a manual check on a real iPhone and Android phone, logged in the slice plan.
- Adding offline support later is a new ADR that answers how content cached on a device respects RLS and sign-out.
