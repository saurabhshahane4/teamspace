# teamspace · Design handoff

**Prototype:** https://claude.ai/artifact/28Pqckf4TFuKByw6cGHraj
**Design system:** https://claude.ai/artifact/QKeoumFeWGwQBsMEo8ewWT
**Sources:** `docs/brd.md` v1.0, `docs/prd.md` v1.1, `docs/appflow.md` v1.0, `docs/screens.md` v1.0
**Date:** 5 November 2026 · **Owner:** Design (Saurabh Shahane)

Both links are private until they're shared from each page's Share menu.

This document hands the design over to engineering for Session 03 (architecture). It covers what to build from (tokens and components), what each screen must show (ACs and states), how layouts change by width, and the questions engineering has to answer before building.

---

## 1. Design system

### 1.1 Where the tokens live

| Item | Location | Notes |
|---|---|---|
| Source of truth | Design system artifact → `project/tokens.json` | Edit tokens there; everything else is generated from it |
| Compiled CSS | `tokens.css` (one CSS custom property per token) | The prototype carries a copy at `ds/teamspace/tokens.css` |
| Component reference | Design system artifact → `project/components/bundle.js`, `bundle.css` | React 18, no build step. A **design reference**, not production code |
| Component API | `project/components/index.d.ts` | Treat the prop names and values as the contract when rebuilding the components |
| Usage rules | Design system artifact → `project/README.md` and each `components/<Name>/README.md` | |
| Repo location | `design/tokens.json` → generated `src/styles/tokens.css` and `src/styles/theme.css` (Tailwind v4) | Decided in ADR-0011 (A17) |

### 1.2 Token format

`tokens.json` holds one list per family. Every token has a `name`, a `value` and a `usage` note that says where it's used.

```json
{ "name": "accent", "value": { "light": "#0e7468", "dark": "#4fc7b6" },
  "usage": "Primary action fill, selected segment, active tab underline, own reactions." }
```

- **Colours** have a `light` and a `dark` value. In CSS, light is on `:root` and dark is under `[data-theme="dark"]`. Switching theme means setting `data-theme` on the root element.
- **Everything else** (space, radius, size, shadow, motion) is a single value, emitted as `--<name>` on `:root`. Shadows also have light and dark values.
- **Type styles** are emitted as classes (`.body`, `.caption`, and so on) and as `--font-sans` / `--font-mono` stacks.

| Family | Count | Examples |
|---|---|---|
| Colour | 47 | `surface`, `ink`, `ink-muted`, `accent`, `on-accent`, `link`, `focus`, `danger`, `badge-bg`, `mention-me-bg`, `sidebar`, `sidebar-text`, `avatar-1`–`avatar-6` |
| Type styles | 12 | `display` 28/34 · `title-lg` 22/28 · `title` 18/24 · `body` 15/22 · `body-strong` · `small` 13/18 · `caption` 12/16 · `micro` 11/14 · `code` 13/18 |
| Spacing | 11 | `space-050` (2) → `space-1200` (48), on a 4 px grid |
| Radius | 5 | `radius-sm` 4 · `radius-md` 6 · `radius-lg` 8 · `radius-xl` 12 · `radius-pill` |
| Size | 13 | `size-sidebar` 272 · `size-thread` 380 · `size-header` 49 · `size-row` 28 · `size-control` 36 · `size-input` 38 · `size-avatar` 36 |
| Shadow | 3 | `shadow-menu` · `shadow-modal` · `shadow-hover` |
| Motion | 4 | `duration-fast` 120ms · `duration-base` 180ms · `duration-highlight` 1500ms · `ease-standard` |

### 1.3 Rules for engineering

- Components use **semantic** tokens (`--accent`, `--ink-muted`), never raw values (`#0e7468`). No hex codes in component styles.
- Text on a filled colour uses its `on-` token (`on-accent`, `on-danger`), not literal white, because dark mode changes the fill.
- Every text and background pair named in a `usage` note passes WCAG 2.1 AA in both themes; icons, control borders and focus rings pass 3:1. Keep it that way: new pairs need a contrast check.
- Focus ring: 2 px `focus` with a 1 px offset on surfaces, `sidebar-focus` on the sidebar and chrome.
- All animation turns off under `prefers-reduced-motion`.
- Fonts: IBM Plex Sans (400, 600, 700) and IBM Plex Mono (400), currently loaded from Google Fonts (open question A18).
- Icons: Lucide line icons, 24 px grid, 1.75 stroke, drawn in `currentColor`.

---

## 2. Components

Names match `index.d.ts`. The listed states are the ones the screens rely on, so each needs a test or a story.

| Component | Variants | States | Notes |
|---|---|---|---|
| **Button** | primary · secondary · ghost · destructive; sizes md 36 / sm 30 | default · hover · focus · disabled · loading | One primary per view. Destructive only on the confirming button |
| **Input** | with or without label, icon, hint | default · focus · error · disabled | Error text replaces the hint and sets `aria-invalid` |
| **Composer** | full · compact (thread) | default · typing · sending · **disabled-with-reason** · with mention menu | Disabled-with-reason shows a reason, an optional detail line and one action (AC-14 condition 1). Enter sends; Shift+Enter adds a new line |
| **MentionMenu** | — | highlighted row · no match | Lists only people who can see the channel (AC-21) |
| **ChannelListItem** | public · private | read · unread · count · mentions · active · muted · focus | Lives on the sidebar background. Private channels a person isn't in never appear (AC-07) |
| **MessageRow** | own · other; role tag admin / guest | default · hover (action bar) · mentions you · **editing** · edited · failed (Retry) · deleted placeholder · with reactions · with reply summary | A deleted message with replies keeps its reply count. Authors who left keep their name (AC-15) |
| **EventRow** | — | — | Muted one-line channel event: "Vikram Rao left #general." |
| **Avatar** / **AvatarStack** | md 36 · xs 24 · sm 20 | online · away · none | Colour comes from the name. Away is a hollow ring, so presence doesn't rely on colour |
| **Badge** | count · mention · role · guest · joined | — | Show "99+" above 99 |
| **ChannelHeader** | public · private | member · non-member · admin-not-joined | Non-members see only the name and lock: no topic, members or tabs |
| **ThreadPanel** | docked 380 · overlay · full screen | default · empty · loading · error · parent deleted · can't post | Opens beside the channel and narrows it |
| **Modal** | default · confirm · destructive confirm | — | Esc and the close button both close it. Focus moves into it and returns to the trigger |
| **Segmented** | 2–4 options | selected | Used for visibility, invite role and status |
| **Toast** | with or without action | — | Inverted, bottom centre, about 3.5 s. Never for errors that need action |
| **Banner** | info · warning · danger · offline | with or without action | Offline spans the whole app |
| **EmptyState** | with or without action | — | Title, one line, one action. No illustration |
| **DayDivider**, **NewMessagesDivider**, **TypingIndicator**, **MessageSkeleton** | — | — | The typing line keeps its 20 px height when empty so the composer doesn't move |
| **Icon** | 25 names | — | Add new icons from Lucide; don't draw them |
| **Mention**, **ChannelRef**, **Code** | Mention: you · other | — | Inline parts of a message |

---

## 3. Screen-to-AC map

"Prototype" names the artboard that shows the screen.

| Screen | Scope | Prototype | ACs |
|---|---|---|---|
| SCR-01 Sign-in | MVP | Sign-in | AC-01, AC-02, AC-03 |
| SCR-02 Workspace home + sidebar | MVP | Channel (sidebar), Create workspace (empty) | AC-03, AC-09, AC-10, AC-12, AC-23, AC-26, AC-27 |
| SCR-03 Create workspace | MVP | Create workspace | AC-04 |
| SCR-04 Channel view | MVP | Channel, Private channel, New channel | AC-06, AC-07, AC-11, AC-12, AC-13, AC-14 (1, 4, 5, 6), AC-15, AC-16, AC-17, AC-18, AC-19, AC-22, AC-24, AC-25, AC-27, AC-32, AC-33 |
| SCR-05 Thread panel | MVP | Channel (thread) | AC-14 (1), AC-20, AC-21, AC-22, AC-23 |
| SCR-06 Channel members + settings | MVP | Channel (members); Requests specified in `screens.md` (Slice 7) | AC-08, AC-10, AC-11, AC-24, AC-33, AC-34 |
| SCR-07 Create channel | MVP | Create channel | AC-05, AC-11 |
| SCR-08 Search | Stretch | not designed | (must respect AC-07, AC-21) |
| SCR-09 Direct messages | Release 2 (Slice 9) | specified from existing components in `screens.md` (decided on the owner's behalf, `docs/plans/slice-9.md`); no new component or token | — |
| SCR-10 Profile + presence | MVP | Channel (profile popover) | AC-24 |
| SCR-11 Notifications | Stretch | not designed | — |
| SCR-12 Invite people | MVP | Invite people | AC-28, AC-29, AC-30 |
| SCR-13 Browse channels | MVP | Browse channels | AC-06, AC-07, AC-11 |
| SCR-14 Accept invitation | MVP | Accept invitation | AC-09, AC-28, AC-30 |

### ACs with no screen, or not fully visible

| AC | Why there's no screen | Verified how |
|---|---|---|
| AC-13 | Author id, channel and timestamp are stored; the screen only shows author and time | API test |
| AC-14 condition 2 | A direct API call returns 403 | API test (Session 05) |
| AC-14 condition 3 | The blocked attempt is written to the audit log | Server test (Session 05) |
| AC-14 condition 6 (logging part) | The admin's join is logged; the UI only says so | Server test |
| AC-16 | Delivery within 1 s p95 is a timing target | Performance test |
| AC-21 | Thread visibility is enforced on the server; the UI only filters the mention menu | API test |
| AC-24 | "Away after 10 minutes" is a timer | Unit or integration test |
| AC-30 | The 7-day expiry is a server rule; the UI shows the result | Server test |

---

## 4. States per screen

✓ = designed and clickable in the prototype · **S** = specified in `screens.md` but not in the prototype · — = not applicable

| Screen | Default | Loading | Empty | Error | Permission | Other |
|---|---|---|---|---|---|---|
| SCR-01 Sign-in | ✓ | S (submitting) | — | ✓ wrong credentials · S network | — | — |
| SCR-02 Sidebar + frame | ✓ | S (skeleton list) | ✓ no channels | — | ✓ guest variant | ✓ unread · ✓ offline banner |
| SCR-03 Create workspace | ✓ | ✓ creating | — | ✓ network | — | ✓ success → empty workspace |
| SCR-04 Channel view | ✓ | ✓ · S loading older | ✓ new channel | ✓ load failed · ✓ not found | ✓ non-member · ✓ request pending · S request declined (Slice 7) · ✓ admin not joined · ✓ membership granted | ✓ unread divider · ✓ mention of you · ✓ editing · ✓ delete confirm · ✓ send failed · ✓ typing · ✓ public preview (from Browse) |
| SCR-05 Thread panel | ✓ | ✓ | ✓ no replies | ✓ | S can't post | ✓ parent deleted |
| SCR-06 Members + settings | ✓ | S | — | S | ✓ admin can add people · S guest read-only | ✓ leave confirm · S join requests: specified in `screens.md` SCR-06 "Requests section in detail" from existing components (Slice 7, decided on the owner's behalf on 2026-11-28) |
| SCR-07 Create channel | ✓ | S submitting | — | ✓ name taken · ✓ invalid name · S network | — | ✓ public / private |
| SCR-10 Profile + presence | ✓ status | S saving | — | S | — | **not designed:** name and avatar editing |
| SCR-12 Invite people | ✓ | ✓ sending | — | ✓ invalid email · ✓ already a member · ✓ guest without channel | (admin only) | ✓ sent list · ✓ expired + resend |
| SCR-13 Browse channels | ✓ | ✓ | ✓ no channels · ✓ no results | ✓ | (guests can't open it) | ✓ preview before joining |
| SCR-14 Accept invitation | ✓ | S submitting | — | ✓ expired · ✓ invalid link | — | ✓ existing account |

Each prototype screen's Tweaks panel switches role, state and theme, so reviewers can reach every ✓ state.

---

## 5. Responsive rules

| Width | Layout |
|---|---|
| **Desktop ≥ 1024 px** | Top bar 44 · sidebar 272 (fixed) · channel (flexible) · thread 380 docked beside it. The window sits inside the chrome with 16 px side margins and 12 px corners. Workspace rail (64 px) is specified but not yet prototyped |
| **Tablet 768–1023 px** | Top bar and app rail stay. The channel sidebar becomes the same drawer as narrow, opened from a menu button at the left of the top bar (it no longer collapses to a rail of icons: two icon rails side by side confuse, and channel names don't work as icons; ADR-0028, `docs/decisions.md` MR-2). The window keeps its margins and corners; the thread panel is an overlay (`shadow-modal`) |
| **Phone < 768 px** (Slice 22, ADR-0029) | A bottom **tab bar** (Home, DMs, Activity, You; icon over label, the current tab a `sidebar-active-bg` pill with an `accent` label, counts on `danger`, padded by the bottom safe area) replaces the drawer and its menu button (AC-110). The four tabs are full screens with their own headers and no app bar (SCR-23 Home, SCR-24 DMs, SCR-11 Activity, SCR-25 You). Every other screen hides the tab bar and shows the 48 px app bar with **Back** (to the tab it came from), the page title, Search and the avatar (AC-112); the tab bar also hides while the keyboard is open. Before Slice 22: a 48 px app bar (menu button, page title, Search, avatar) replaced the top bar and rail, and the sidebar was a drawer behind the menu button (AC-103). Thread opens full screen with a back button. Channel header shows the name only, ellipsised. Message and composer side insets drop from 20 to 12 px. The keyboard hint is hidden. Modal footer buttons share the width. The window loses its margins and corners |
| **Minimum** | 360 px (PRD NFR) |

**Breakpoint mismatch to resolve:** the prototype switches at **760 px**, while `screens.md` says **768 px**. Build at 768 px and I'll update the prototype. **Decided:** 768 px (ADR-0012).

Other rules:
- Sidebar rows stay at 28 px and body text at 15/22 at every width; don't make them less dense on desktop.
- Touch targets in the narrow layout are at least 44 px (menu button, drawer rows). This covers every control tapped below 768 px: buttons, links, drawer rows, menu and sheet items and the composer's buttons. It can be the visible size or the hit area (a padded or `::after`-extended box), so dense rows can keep their look while the tap area grows (AC-108). From 768 px the desktop density stays.
- Touch-only rules (Enter makes a new line, 16 px composer text, long-press) key on the `touch` variant, `@media (pointer: coarse)`, not on width (ADR-0028, MR-7).
- With `viewport-fit=cover`, the app bar, composer, sheets, drawer and toasts pad by `env(safe-area-inset-*)` (AC-109).

---

## 6. Interaction notes

These are behaviours a static screen can't show.

- **Membership granted (AC-14 condition 5):** when someone is added to a channel that's open, messages load and the composer enables **without a reload**. In the prototype, approval arrives after a few seconds.
- **Removed while viewing (J-07 X6):** the composer disables with the reason and the messages hide immediately.
- **Opening a channel** marks it read, clears its sidebar count, and scrolls to the "New messages" line. The line shows only for the visit in which the channel was unread (AC-27).
- **Sending is optimistic:** the message appears at once. On failure it shows "Not sent. Retry" and isn't lost.
- **Edit** saves on Enter and cancels on Esc; the message gets "(edited)". **Delete** always confirms. A message with replies becomes a placeholder and keeps its thread.
- **Mentions:** typing @ lists channel members only; a picked person is stored as a mention, not plain text. Messages that mention you get the yellow row treatment until viewed (AC-22, AC-23).
- **Typing indicator** shows others typing in the same channel and clears a few seconds after they stop.
- **Offline:** an inverted banner reads "Reconnecting…", presence greys out, and messages queue until reconnect.
- **Reactions (AC-46):** a chip toggles on click or Enter/Space; the optimistic count changes at once and reverts if the request fails. The who-list shows on hover and on keyboard focus. Others see the change within 1 second; no sound or animation.
- **Formatting (AC-47):** the subset is `*bold*`, `_italic_`, `~strike~`, `` `code` ``, fenced blocks, `>` quotes, `-` and `1.` lists and http(s) links (new tab). It is built from elements, never HTML; unmatched markers stay as typed.
- **Drafts (AC-62):** the composer keeps unsent text per channel and per thread in the browser, through navigation and reload; the sidebar shows a pencil for a channel with a draft.
- **Shortcuts (AC-63):** Ctrl/⌘+K quick switcher, ↑ in an empty composer edits your last message, Esc marks the channel read ("Marked as read" is announced), Alt+↑/↓ moves through sidebar items, `?` lists them. Single-key shortcuts never fire while typing in a field.
- **Toasts** confirm completed actions in the past tense and disappear after about 3.5 seconds.

---

## 7. Changes and gaps against the PRD

Design added these behaviours, and none of them had an acceptance criterion. **Resolved in PRD v1.2 on 22 November 2026** (AC-31 to AC-41, NFR-Reconnect); see `docs/decisions.md` §2 for each one.

| Item | Proposal |
|---|---|
| Send failure with Retry | Add an AC to PRD §4.4 |
| Connection lost / reconnecting | Add an NFR to PRD §6 |
| "Request to join" and pending state | Answer PRD Q5, then add ACs to §4.2 |
| Duplicate or badly formatted channel name | Add an AC to §4.2 |
| Deleted message keeps its replies (placeholder) | Answer appflow F3, then add an AC to §4.5 |
| Preview a public channel before joining | Confirm it's in scope for AC-06 |
| Channel not found (deleted or wrong link) | Add an AC to §4.2 |
| Invitee who already has an account | Add an AC to §4.7 |
| Workspace creator becomes its admin | Add an AC to §4.1 |
| Password rule (prototype uses at least 10 characters) | Confirm the policy (A15) |
| Maximum message length | Answer PRD Q4 |
| Admin opening a private channel sees "Join channel", not its messages | The prototype assumes Q2's answer is "no content before joining"; confirm with Security |

---

## 8. Open questions for architecture

Engineering decides these in Session 03. Each one changes what the screens can promise.

> **Answered 22 November 2026.** Architecture: Next.js + Supabase. One-line answers in `docs/decisions.md` §3; detail in `docs/adr/`.

### Real-time

| # | Question | Why it matters for design |
|---|---|---|
| A1 | What carries real-time events (WebSockets per ADR-0003?), and how does a client catch up on messages it missed while disconnected? | Decides whether "Reconnecting…" can promise nothing is lost, and how the "New messages" line is placed after a reconnect |
| A2 | How does a membership change reach a client that has the channel open? | AC-14 condition 5 (enable without reload) and the removed-while-viewing state depend on it |
| A3 | How often does presence update, and is "away after 10 minutes" computed on the client or the server? (PRD Q3) | How quickly online and away dots change, and the cost of presence in 500-person workspaces |
| A4 | How are typing events throttled and expired? | How long "is typing…" lingers |

### Data and state

| # | Question | Why it matters for design |
|---|---|---|
| A5 | Where is read state kept (per user, per channel, last-read message id), and does it sync across tabs and devices? | Unread counts, mention badges and the "New messages" line (AC-23, AC-26, AC-27) |
| A6 | How does message pagination work: a cursor for the latest 50, then older ones, and jumping to the first unread when there are more than 50? | The "loading older" state and where a channel opens (AC-19) |
| A7 | What's the stored message format, how are mentions stored (user ids?), and what's the length limit? (PRD Q4) | Mention chips, the composer's length counter, and how edits keep mentions intact |
| A8 | Are edits and deletes soft (kept for audit), and does editing keep a history? | The deleted placeholder that keeps its thread, and what "(edited)" can link to |
| A9 | How does a retried send avoid creating a duplicate (idempotency key)? | The "Not sent. Retry" state |

### Permissions and security

| # | Question | Why it matters for design |
|---|---|---|
| A10 | Where are permission checks enforced (middleware, service layer, database), what does a 403 return, and what does the client show if permissions change mid-action? | AC-14 condition 2, and what the composer shows when a send is refused |
| A11 | What's the audit log's schema and storage, and is it append-only? | AC-14 conditions 3 and 6. The admin "Join channel" note promises logging |
| A12 | What does a private channel's link return to a non-member? Is showing its name acceptable, or should it be "not found"? | AC-07 currently shows the name. Security should confirm this doesn't leak too much |
| A13 | How is guest access enforced at query level (channels, threads, mentions, later search)? | AC-09, AC-21; the mention menu must never offer someone outside the channel |
| A14 | How does the join-request model work: who approves, how are approvers notified, and can a request expire? (PRD Q5) | The undesigned join-requests section of SCR-06 |
| A15 | Sessions or tokens, the password policy, and rate limiting of failed sign-ins? | Sign-in errors (AC-02) and the password hint on Accept invitation |
| A16 | Do invitation links work once only, and does resending invalidate the old link? Which provider sends the email? | The "expired" and "invalid link" states (AC-30) |

### Front-end build

| # | Question | Why it matters for design |
|---|---|---|
| A17 | How do tokens get from the design system into the repo (generated `tokens.css`, Tailwind theme, or both), and who keeps them in sync? | One source of truth for colour and spacing. A token changed in design must reach the code |
| A18 | Should IBM Plex load from Google Fonts or be self-hosted? | Enterprise customers may block third-party font hosts |
| A19 | Which components are server components and which are client components in Next.js App Router? Should the `index.d.ts` props be kept as the component contract? | Real-time parts (composer, message list, presence) must be client-side; keeping the contract keeps design and code aligned |
| A20 | Is the narrow breakpoint 768 px? How are accessibility checks run (for example, axe in CI)? | §5 breakpoint mismatch; keeping the WCAG AA commitments as the build grows |
