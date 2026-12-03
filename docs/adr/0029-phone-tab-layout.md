# ADR-0029 · Phone tab layout: four tab routes, a tab bar, Back on pushed screens, previews under RLS

**Status:** Accepted · **Date:** 2026-12-03 · **Answers:** `docs/decisions.md` §11 (TL-1 to TL-4, TL-8 to TL-10, TL-15) · **ACs:** AC-110 to AC-115 · **Supersedes:** the narrow-phone part of ADR-0028 (below 768 px: the app bar's menu button and the sidebar drawer). ADR-0028 stays in force for the tablet drawer, the `touch` variant, touch targets, sheets, safe areas and the manifest. · **Builds on:** ADR-0011, ADR-0012, ADR-0017 (direct messages as channels)

Decided by Claude on the owner's behalf, 2026-12-03 (Slice 22 is built unattended at the owner's request, from approved mock-ups).

## Context
Slice 21 gave phones an app bar whose menu button opens the sidebar drawer (ADR-0028). The owner approved a different phone design: a bottom tab bar (Home, DMs, Activity, You), each tab a full screen with its own header, and every other screen pushed on top with a Back button (`docs/plans/slice-22.md` §2).

Three constraints shape how:
- `/w/:id` only `redirect()`s to a conversation. A server redirect during a client navigation renders nothing until the target arrives (the blank screens `src/lib/navigation/return-to.ts` exists to avoid), so Home can't live there.
- The DMs tab shows each conversation's last message. Message content must be read as the person under RLS (security rules 2 and 3), never through the service role or a Realtime payload.
- Tablet (768–1023 px) keeps its drawer (AC-104) and desktop its fixed sidebar; nothing above 767 px changes.

## Options
1. **Keep the drawer and add a tab bar beside it.** Two ways to reach the same places; the menu button would duplicate Home.
2. **Tabs as client state on one route.** Back, links and refresh wouldn't work; a shared link couldn't open a tab.
3. **Tabs as routes (`/home`, `/dms`, `/activity`, `/you`), a tab bar in the frame, Back in the app bar on every other route.** Each tab is linkable and server-rendered under RLS; the frame decides from the path whether it shows the tab bar or the app bar.
4. **Previews from a new `security invoker` SQL function** (`dm_previews`). Correct, but new database surface (a migration, grants, pgTAP) for a read PostgREST can already do.
5. **Previews from an embedded read:** `channel` with its newest `message` embedded (`order created_at desc, limit 1` per conversation), as the person. RLS on both tables applies; no migration.

## Decision
Option 3 for the frame and option 5 for previews.

- **Routes.** `/w/:id/home` (new), `/w/:id/dms` (new), `/w/:id/activity` (existing) and `/w/:id/you` (new) are the tab roots, listed once in `src/lib/navigation/tabs.ts` (`TABS`, `tabOf(pathname)`), which every part of the frame reads. None of them redirects. `/w/:id` keeps its redirect for desktop and old links; a phone still lands on the conversation after sign-in (TL-8).
- **Frame below `tablet`.** On a tab root: the page's own header, the content and a `TabBar` (`nav` "Tabs", four links with `aria-current="page"`, at least 44 px, padded by the bottom safe area). On any other route: the app bar (ADR-0028) with a Back button in place of the menu button, then the page. The tab bar hides while a text field has focus on a touch screen (the on-screen keyboard is open). From `tablet` up the tab bar and the tab pages' phone headers are `hidden`, and the frame is ADR-0028's.
- **Back.** The frame records the last tab root visited in this browser tab (module state beside the visits store, like `useReturnTo`). Back goes there (Home when none), with `router.back()` when that tab is the previous page and `router.push()` otherwise, so history doesn't grow on round trips.
- **Drawer.** The menu button leaves the app bar; the drawer and its mark are reached only from the tablet top bar. The drawer no longer carries the rail's links (the rail is beside it at tablet width).
- **Marks.** The tab bar's DMs count and Activity count come from the same providers as the rail: Activity from `ActivityCountProvider`; DMs from `RailMarksProvider`, seeded by the layout's `dm_state` read and kept live by `HomeUnreadReporter` on pages with live sidebar counts (TL-10).
- **Home reuses the sidebar.** `SidebarSections` and `ChannelLink` render the person's stars, sections, channels and direct messages. The sidebar colours are remapped to surface colours for that one container in CSS (`[data-surface-list]` sets `--sidebar-text` and friends to `ink` tokens), so there is no second list and no hex.
- **Previews.** `readDmPreviews(supabase, ids)` asks PostgREST for `channel(id, message(author_id, body, created_at))` with the embedded rows filtered to top-level, not deleted, `kind = 'user'`, ordered newest first and limited to one per conversation. It runs as the person, on the server for the first render. `dm.message.created`, `read_state.updated` and `membership.changed` (ids only) make the tab re-read (`router.refresh()`, debounced). Bodies become plain text with `plainText()` (AC-51's helper) and render as React text (rule 7).

## Consequences
- Phone tests can no longer open "the sidebar" with a menu button: `openSidebar()` in `e2e/support/mobile.ts` goes to the Home tab below `tablet` and keeps opening the drawer at tablet width.
- Four tab pages render the frame's providers for live counts (the same `UnreadCountsProvider` and `MentionCountsProvider` as Unreads and Threads), so a tab shows live marks without a conversation open.
- No migration and no new endpoint. If previews ever need more than one message per conversation, or the embedded read proves slow for hundreds of conversations, a `security invoker` function with pgTAP tests replaces it (a new ADR).
- WebKit and real keyboards still need the manual device check (ADR-0028); the keyboard rule (focus on a touch screen) is unit-tested and emulated in Playwright.
