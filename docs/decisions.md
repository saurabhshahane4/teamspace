# teamspace · Decisions log

**Status:** Accepted, 22 November 2026. Spec changes in §5 applied.
**Date:** 22 November 2026
**Answers:** PRD Q1–Q5, appflow F1–F5, handoff §7 gaps, handoff §8 A1–A20
**Detail:** architecture decisions live in [`docs/adr/`](adr/README.md); this file is the index and the product answers.

A row moves from **Proposed** to **Accepted** when the product owner (Q/F rows) or the engineering lead (A rows) agrees. Once a row is accepted, edit the PRD, appflow or screens document it changes. The spec stays the source of truth.

---

## 1. Product questions (PRD Q1–Q5, appflow F1–F5)

| # | Question | Recommended answer | Why | Status |
|---|---|---|---|---|
| Q1 | Can a guest create channels? | **No.** Guests can't create, browse or request to join channels. | RULE-3: a guest sees only what they're invited to. Letting them create channels would let them pull members into spaces admins don't oversee. | Accepted |
| Q2 / F2 | Can admins see private channel content before joining? | **No.** An admin sees only the name, the lock and a "Join channel" button. Joining is logged, and only after joining do messages load. | RULE-4 and RULE-5. Logging the join makes admin access visible and accountable, and this is what the prototype already shows. | Accepted |
| Q3 | How fast does presence update? | Online shows within **5 s** of connecting. Away shows within **60 s** after 10 minutes of inactivity, and offline within **60 s** of disconnecting. | Fast enough to feel live. A 30-second heartbeat keeps the cost low in a 500-person workspace. See [ADR-0008](adr/0008-presence-and-read-state.md). | Accepted |
| Q4 / F4 | Maximum message length? | **4,000 characters** (counted as Unicode code points after trimming). The composer shows a counter from 3,500 and blocks sending above 4,000. | Long enough for a detailed update, short enough to keep the list readable and limit the size of real-time messages. | Accepted |
| Q5 / F1 | Who approves "Request to join"? | **Any current channel member** can approve or decline. Admins can also join directly (logged). | If only the creator could approve, requests would get stuck when the creator leaves or is away. Any member can already add people (AC-08), so approving a request is the same power. See [ADR-0010](adr/0010-join-requests.md). | Accepted |
| F3 | Does a deleted message with replies leave a placeholder? | **Yes.** It shows "This message was deleted." and keeps its reply count and thread. A deleted message with no replies disappears from the list. | Deleting the parent shouldn't orphan other people's replies or remove them from the record. | Accepted |
| F5 | Is the requester told when a request is declined? | **Yes, quietly.** The next time they open the channel link they see "Your request wasn't approved" and can ask again after **7 days**. Nothing is pushed to them. | Being honest beats leaving them on "pending" forever. The cool-down prevents repeated requests. | Accepted |

---

## 2. Design behaviours with no AC yet (handoff §7, appflow §7)

New AC numbers continue from AC-30. "Design detail" means no AC is needed.

| Item | Recommendation | Proposed AC text |
|---|---|---|
| Send failure and retry | Add an AC to §4.4 | **AC-31** A message that fails to send stays in the channel marked "Not sent" with Retry; retrying never creates a duplicate message. |
| Connection lost / reconnecting | Add an NFR to §6 | **NFR-Reconnect** Within 3 s of losing the connection the app shows "Reconnecting…". After reconnecting, the client shows every message created, edited or deleted while it was away, with no gaps and no duplicates. |
| Request to join + pending state | Add ACs to §4.2 | **AC-32** A workspace member (not a guest) who opens a private channel link can request to join; one pending request per person per channel. **AC-33** Any channel member can approve or decline a request; approval grants membership (and AC-14 (5) applies). **AC-34** A pending request expires after 14 days. |
| Duplicate or badly formatted channel name | Add an AC to §4.2 | **AC-35** Channel names are unique per workspace regardless of case, 1–80 characters, using lowercase letters, numbers, hyphens and underscores; a taken or invalid name is rejected with a reason. |
| Deleted message keeps its replies | Add an AC to §4.5 (F3) | **AC-36** Deleting a message that has replies leaves a "This message was deleted." placeholder that keeps the thread and reply count. |
| Preview a public channel before joining | In scope for AC-06 | Members and admins only. Guests never preview. Clarify AC-06: "…browse, preview and join any public channel." |
| Channel not found | Add an AC to §4.2 | **AC-37** A deleted channel, a wrong link, or a channel a guest isn't invited to all show the same "This channel doesn't exist or you can't see it." |
| Invitee who already has an account | Add an AC to §4.7 | **AC-38** An invitee whose email already has an account accepts by signing in; no second account is created. |
| Workspace creator becomes admin | Add an AC to §4.1 | **AC-39** The person who creates a workspace becomes its first admin. |
| Password rule | Decide policy (A15) | At least 10 characters, no composition rules, plus Supabase leaked-password protection. See [ADR-0006](adr/0006-authentication-and-sessions.md). |
| Maximum message length | Add an AC to §4.4 (Q4) | **AC-41** A message is at most 4,000 characters; the composer shows a counter from 3,500 and blocks sending above the limit. |
| Password reset | Add an AC to §4.1 (comes with Supabase Auth) | **AC-40** A user can reset a forgotten password by email; the request shows the same message whether or not the email has an account. |
| Admin sees "Join channel", not messages | Confirmed by Q2 | — |
| Invite validation, empty states | Design detail | — |

---

## 3. Architecture questions (handoff §8, A1–A20)

Architecture: **Next.js + Supabase** (Postgres with row-level security, Auth, Realtime). See [ADR-0002](adr/0002-stack-and-repo-layout.md).

| # | Short answer | ADR |
|---|---|---|
| A1 | Supabase Realtime Broadcast on private topics. Every change in a channel gets the next number in a per-channel sequence. After reconnecting, the client fetches everything newer than the last number it saw, so "Reconnecting…" can promise nothing is lost. | [0003](adr/0003-realtime-transport-and-catch-up.md) |
| A2 | A database trigger sends `membership.changed` to the user's private `user:{id}` topic. The client joins or leaves the channel topic and refetches, without a reload. Events carry only ids, so a removed member can't read content even if their client stays subscribed. | [0003](adr/0003-realtime-transport-and-catch-up.md) |
| A3 | Supabase Realtime Presence on the workspace topic. Away is computed on the client after 10 minutes without input. | [0008](adr/0008-presence-and-read-state.md) |
| A4 | Typing is a client-sent Broadcast on its own `typing:{channelId}` topic, at most once every 3 s. Receivers expire it after 5 s or when that person's message arrives. Never stored. | [0003](adr/0003-realtime-transport-and-catch-up.md), [0015](adr/0015-typing-on-its-own-topic.md) |
| A5 | `last_read_seq` per user per channel in Postgres. A trigger pushes changes to all of the user's tabs and devices. | [0008](adr/0008-presence-and-read-state.md) |
| A6 | Keyset pagination on `seq`, 50 per page. Opens around `last_read_seq` when there are unreads. | [0007](adr/0007-message-model.md) |
| A7 | Plain text with a small markdown subset. Mentions are stored as `<@user_id>` tokens plus a `message_mention` row. Max 4,000 characters, enforced by a database check. | [0007](adr/0007-message-model.md) |
| A8 | Soft delete. Edits keep the previous text in `message_revision`, which isn't shown in the MVP. | [0007](adr/0007-message-model.md) |
| A9 | The client sends a `client_msg_id`. Uniqueness on (author, client_msg_id) means a retry returns the existing message. | [0007](adr/0007-message-model.md) |
| A10 | Two layers. RLS on every table for reads. All writes go through Next.js `/api` route handlers, which call `authorize()` and then SQL functions that check again. Users have no write grants on the Supabase Data API. Errors use one format; 403 `not_a_member` makes the client switch to the non-member state. | [0004](adr/0004-authorization-enforcement.md) |
| A11 | An `audit_event` table with RLS and no user policies. A trigger blocks update and delete. Denials are written by the route handler before it returns 403. | [0005](adr/0005-audit-log.md) |
| A12 | Workspace members and admins see the name and lock (AC-07). Guests and people outside the workspace get 404 `channel_not_found`. | [0004](adr/0004-authorization-enforcement.md) |
| A13 | RLS policies scope every channel, message, thread and mention query by membership. Guests have no access to public channels they aren't in. | [0004](adr/0004-authorization-enforcement.md) |
| A14 | Any channel member approves. A pending count and a Requests section in SCR-06 update live. Requests expire after 14 days. | [0010](adr/0010-join-requests.md) |
| A15 | Supabase Auth (email and password) with cookie sessions through `@supabase/ssr`. Minimum 10 characters plus leaked-password protection. Supabase's built-in sign-in rate limits. | [0006](adr/0006-authentication-and-sessions.md) |
| A16 | Our own invitation table. Single-use links with only a hash stored, 7-day expiry, and resend revokes the old link. One email provider for invitations and Supabase Auth emails (custom SMTP). | [0009](adr/0009-invitations-and-email.md) |
| A17 | `design/tokens.json` is the source. A script generates `tokens.css` and a Tailwind v4 theme, and CI fails if they're stale. | [0011](adr/0011-frontend-tokens-fonts-components.md) |
| A18 | Self-hosted through `next/font`. | [0011](adr/0011-frontend-tokens-fonts-components.md) |
| A19 | Server components for page shells and first loads. Client components for everything real-time. `index.d.ts` props are the component contract. | [0011](adr/0011-frontend-tokens-fonts-components.md) |
| A20 | 768 px. axe in Playwright in CI, plus `eslint-plugin-jsx-a11y`. | [0012](adr/0012-responsive-and-accessibility-checks.md) |

---

## 4. Other decisions (not raised as questions)

| Topic | Decision | ADR |
|---|---|---|
| Recording decisions | ADRs in `docs/adr/` | [0001](adr/0001-record-architecture-decisions.md) |
| Stack and repo layout | Next.js App Router + TypeScript + Supabase (Postgres, Auth, Realtime). No ORM: supabase-js, generated types, SQL migrations. Single app. | [0002](adr/0002-stack-and-repo-layout.md) |
| Hosting | A Supabase project each for staging and production. The app was on Vercel; since 2026-11-28 it runs as a Docker image on AWS Lightsail containers. | [0013](adr/0013-hosting-and-environments.md), [0016](adr/0016-app-on-aws-lightsail.md) |
| Password reset | Comes with Supabase Auth. The PRD needs an AC for it. | [0006](adr/0006-authentication-and-sessions.md) |

---

## 5. Spec changes (applied 22 November 2026)

| File | Change |
|---|---|
| `docs/prd.md` → v1.2 | Close Q1–Q5 with the answers above; add AC-31 to AC-39 and NFR-Reconnect; clarify AC-06 (preview, members only); add a changelog line |
| `docs/appflow.md` | Close F1–F5; replace the NEW tags covered by AC-31 to AC-39 with those ACs; J-07: guests not invited get "not found" (A12) |
| `docs/screens.md` | SCR-04: "Guest (not invited)" moves from the non-member state to the Not found state; add "Request declined" state (F5); SCR-06: add the join-requests section (A14); composer counter (Q4) |
| `docs/handoff.md` | Mark A1–A20 answered with ADR links; fix the prototype breakpoint to 768 px |

---

## 6. Release 2 scope (decided 28 November 2026)

The owner asked for features that make teamspace appealing to use every day, and to keep billing and integrations out because the app is a teaching showcase. The choices below were decided by Claude on the owner's behalf on 28 November 2026 (the owner delegates product calls for this project).

| # | Question | Decision | Why |
|---|---|---|---|
| R2-1 | Billing and plans? | Out of scope. Every workspace is free. | Teaching showcase; payments add compliance work with no lesson about the access model |
| R2-2 | Integrations, bots, webhooks? | Out of scope. | Needs an app/token model of its own; too big for the course |
| R2-3 | Which features, in what order? | Slices 8–13: polish (reactions, formatting, drafts, shortcuts) → DMs → search → activity and notifications → files → profiles, pins, saved items | Cheap, visible wins first; then the features people miss most; files last among the large ones because Storage RLS is new ground |
| R2-4 | Can admins read DMs they aren't in? | No, and there's no "Join" for DMs. | A DM is a conversation between people, not a team space; an admin override would undermine trust (BO-4) |
| R2-5 | Who can a guest DM? | Only people they share a channel with; members can DM a guest only on the same condition. | Keeps AC-09: a guest can't discover the rest of the workspace |
| R2-6 | Group DM size? | 3 to 8 participants. | Larger groups should be a private channel |
| R2-7 | Formatting? | A small markdown-like subset rendered as React elements; no HTML. | Security rule 7; teaches safe rendering |
| R2-8 | Link previews? | Not built. | Server-side URL fetching is an SSRF risk; low value |
| R2-9 | Notification content? | Realtime still carries ids only; the client fetches the text under RLS before showing a browser notification. | Security rule 3 |
| R2-10 | File limits? | 25 MB per file, 10 per message, signed links that expire in minutes. | Fits the Supabase free tier; a copied link can't outlive access |
| R2-11 | Add a settings area? (owner request, 28 Nov 2026) | Yes: §4.14, AC-65 to AC-72, Slice 14. Personal sections for everyone; Workspace and Members for admins. | Gathers controls that would otherwise be scattered across menus; member management closes a real gap for admins |
| R2-12 | Deactivate or delete people? | Deactivate and reactivate only; no hard delete. Messages stay attributed. | Keeps the record intact (AC-15, BR-09); deleting data is a retention question still open in `docs/trd.md` §9 |
| R2-13 | Where is the theme choice stored? | On the person's profile, mirrored in a cookie so the server can set `data-theme` before first paint. | Follows them across devices with no flash; changes ADR-0011's "system only" theme, so it needs a new ADR in Slice 14 |
| R2-14 | Settings: a modal or a page? | Pages under `/w/[workspaceId]/settings/<section>`. | Each section can be linked and tested; works at 360 px; server components by default (ADR-0011) |

**Spec changes applied:** `docs/prd.md` → v1.3 (§2.2 roles, §3.3, §3.4, §4.8–§4.14 with AC-42 to AC-72, §5, NFR-Search); `docs/roadmap.md` (Phase E, M9); `docs/trd.md` §6 (Slices 8–14); `docs/screens.md` inventory.

**Still to do per slice, when it starts:** screens and states in `screens.md`, tables and RLS in `data-model.md`, endpoints and events in `api.md`, and an ADR where the architecture changes (search: Postgres full-text vs. alternatives; files: Supabase Storage policies; browser notifications: Notification API vs. Web Push; theme preference: supersedes part of ADR-0011).

---

## 7. Invite links (decided 2 December 2026)

The owner asked for invite links: "admin can create a link and invite people into the channel." The choices below were decided by Claude on the owner's behalf on 2 December 2026 (the owner delegates product calls for this project) and shown to the owner as a plan before the spec was written. The architecture is in ADR-0022.

| # | Question | Decision | Why |
|---|---|---|---|
| IL-1 | Who can create a link? | Workspace admins only. | Only admins bring people into the workspace (RULE-2), and a link can |
| IL-2 | Links to what? | One channel, public or private; never a direct message. | Same rule as guest invitations (ADR-0017) |
| IL-3 | Who can use one? | Anyone already in the workspace, and newcomers. | A link only for existing members would duplicate "Add people" and join requests |
| IL-4 | What role do newcomers get? | Chosen per link: guest (the default) or member. People already in the workspace keep their role. | With the default, a leaked link exposes one channel, not the whole workspace |
| IL-5 | How does a newcomer get an account? | They enter their email and receive a normal invitation (ADR-0009) for the link's role and channel. | There is no self-service sign-up (Q-S4-1); the email proves the address, and the account path already exists and is tested |
| IL-6 | Limits? | Expiry of 1, 7 (default) or 30 days; optional maximum of 1 to 500 uses; revocable at any time, which also revokes its pending invitation emails. | A shared link must be easy to switch off |
| IL-7 | Can the link be shown again? | No. Only its hash is stored; the full link is shown once, when created. | Same as invitation tokens: a database read can't rebuild working links |
| IL-8 | Out of scope for now | Restricting a link to an email domain; links made by non-admins; links to several channels. | Each needs its own AC; none is needed to make the feature useful |

**Spec changes applied:** `docs/prd.md` → v1.4 (§2.2 rows, §3.3a, §4.15 with AC-73 to AC-77, §5 row); ADR-0022; `docs/data-model.md` §4.10a, §5, §6, §8; `docs/api.md` §2, §3.6a, §4, §5; `docs/screens.md` SCR-06 and SCR-18; `docs/trd.md` §4.3, §6; `docs/roadmap.md` Phase F; `docs/plans/slice-15.md`.

## 8. Familiar feel (decided 2 December 2026)

The owner asked what to build next "which will give Slack like feel visually first and then functionally", and to build it all in parallel. The choices below were decided by Claude on the owner's behalf on 2 December 2026 (the owner delegates product calls for this project).

| # | Question | Decision | Why |
|---|---|---|---|
| FF-1 | What makes it feel familiar first? | Layout patterns, not colour: grouped messages, date dividers, a hover action bar, a one-row conversation header, an app rail and top bar (§4.16). The design tokens already come from the design system (#56). | These are what people notice in the first minute; none needs a schema change |
| FF-2 | Which behaviour next? | Sidebar sections (§4.17), Unreads and Threads views with thread following and "Mark unread" (§4.18), and a composer toolbar, emoji picker, scheduled messages and reminders (§4.19). | Daily habits from the tools people already use; each stays inside the existing access rules |
| FF-3 | One pull request or several? | Four slices (16 to 19), one pull request each, built in parallel on branches stacked on this spec, merged in order 16 → 19. | Slice scope rules (`docs/trd.md` §6); migrations stay reviewable and reversible one feature at a time |
| FF-4 | How do parallel slices avoid colliding? | This spec fixes the AC numbers, screen ids, ADR numbers and migration timestamp ranges per slice up front (`docs/roadmap.md` Phase F). Generated files (`database.types.ts`) and shared lists (error codes, `done-acs.json`) are reconciled when each slice merges. | Numbering collisions are the main cost of parallel spec work |
| FF-5 | Who follows a thread? | Starter, repliers and people mentioned in it, automatically; anyone who can read it can follow or unfollow. AC-51's thread-reply items now follow this. | Matches what people expect, and gives a way to quiet a busy thread |
| FF-6 | How do scheduled messages and reminders run? | A database timer runs every minute and posts through the same checks as a normal post (ADR-0025). A scheduled message whose author can no longer post isn't sent. | Access is checked when the message posts, not only when it was scheduled |
| FF-7 | Out of scope for now | Link previews, custom emoji and message forwarding (still §3.4); huddles and calls; a "Later" list separate from Saved; sorting options for sidebar sections; recurring reminders. | Each needs its own AC; none is needed for the familiar feel |

**Spec changes applied:** `docs/prd.md` → v1.5 (§2.2 rows, §3.3b, §4.16 to §4.19 with AC-78 to AC-94, AC-51 wording, §5 rows); `docs/screens.md` SCR-19 to SCR-21 (outline; each slice's plan pull request completes its screens); `docs/trd.md` §6; `docs/roadmap.md` Phase F.

## 9. Visual polish (decided 2 December 2026)

The owner picked eight items from a list of visual improvements (thread reply summary, big emoji, jump-to-recent, channel intro, hover cards, toasts, skeleton loaders and transitions, syntax-highlighted code) and asked to "plan first and then automatically start building unattended". The choices below were decided by Claude on the owner's behalf on 2 December 2026.

| # | Question | Decision | Why |
|---|---|---|---|
| VP-1 | One slice or several? | One slice (20), one pull request, built by one agent from `dev` after Slices 16 to 19 merge. | Every item touches the message list, thread panel or shared UI that Slices 16 to 19 change; building after them avoids a second round of conflicts |
| VP-2 | Schema changes? | None expected. The reply summary's repliers and last-reply time, and a channel's creator and creation time, come from data that's already readable under RLS; if a column or view is missing, add it in migration range `20261204100000`–`20261204199999`. | Keeps the slice UI-only and low risk |
| VP-3 | How is code highlighted safely? | A tokenizer that returns tokens (for example Shiki's token API), rendered as React text elements with token colours mapped to semantic tokens; loaded lazily. Recorded in ADR-0027. | Security rule 7 forbids HTML rendering of message bodies |
| VP-4 | Which actions get toasts? | Only actions with no visible result of their own (AC-100). Settings keep inline errors (AC-72). | Toasts for everything become noise |
| VP-5 | Motion | At most 200 ms, from the motion tokens; none with reduced motion. | Accessibility (NFR-06) |
| VP-6 | Out of scope for now | Sidebar theme presets, image gallery and lightbox, rich file cards, workspace icon, a mobile tab bar, a welcome tour, status presets. | Each needs its own AC; they were offered and not picked |

**Spec changes applied:** `docs/prd.md` → v1.6 (§3.3c, §4.20 with AC-95 to AC-102, §5 row); `docs/trd.md` §6; `docs/roadmap.md` Phase F. Screens are updated in the Slice 20 plan pull request.

## 10. Mobile and responsive (decided 3 December 2026)

The owner asked for teamspace to work properly on phones and tablets ("mobile and responsive") and delegated the open questions. An audit of `dev` at 535ceff found the code short of the existing responsive rules (handoff §5: the narrow drawer, the tablet frame, 44 px targets, long-press actions) and gaps the spec didn't cover (no search or profile in the narrow frame, iOS zoom on focus, safe areas, Enter on touch keyboards, dialogs without a narrow layout); see `docs/plans/slice-21.md` §2. The choices below were decided by Claude on the owner's behalf on 3 December 2026.

| # | Question | Decision | Why |
|---|---|---|---|
| MR-1 | Spec or code for the narrow sidebar? | The spec: build the drawer (AC-103). | It's what handoff §5 and SCR-02 say and what people expect from chat apps; the inline disclosure pushes the conversation off the screen |
| MR-2 | Tablet: a rail of sidebar icons (handoff §5) or a drawer? | A drawer (AC-104); handoff §5 changes, with ADR-0028 as the reason. | Slice 16 added the app rail; two icon rails side by side would confuse, and channel names don't work as icons |
| MR-3 | Custom swipe gestures? | Only swiping the drawer closed. No edge-swipe to open it, no swipe back from a thread. | iOS Safari and Android use edge swipes for back and forward; the menu and Back buttons cover these actions |
| MR-4 | Enter on touch screens? | New line; the Send button sends. Physical keyboards (`pointer: fine`) keep Enter to send (AC-106). | The usual phone pattern |
| MR-5 | How long is a long-press? | 500 ms; a move of more than 10 px cancels it (AC-105). | Platform defaults; scrolling won't open the sheet |
| MR-6 | A full PWA (offline, push)? | Manifest and icons only; no service worker (AC-109). | Offline needs cached message content, a security question (rule 3: content is fetched under RLS) for its own ADR; native-app features are out of scope (§3.4) |
| MR-7 | Breakpoints | Keep 768 and 1024 (ADR-0012). Add a `touch` variant (`@media (pointer: coarse)`) for touch-only rules. | No token change; size depends on width, touch behaviour on the input device |
| MR-8 | Does "responsiveness" mean speed? | Not in this slice. Tap feedback and the double-tap delay are in AC-108. | A performance pass (bundle size, INP, list virtualisation) is measured first and gets its own plan |

Decided while building Slice 21 (3 December 2026), on the owner's behalf:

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

**Spec changes applied:** `docs/prd.md` → v1.7 (§3.3d, §4.21 with US-39 and AC-103 to AC-109); `docs/handoff.md` §5 (tablet row, touch targets); `docs/screens.md` SCR-02, SCR-04, SCR-05 responsive lines, SCR-22, AC coverage; ADR-0028; `docs/trd.md` §6; `docs/roadmap.md` Phase F. Plan: `docs/plans/slice-21.md`.

## 11. Phone tabs and sign-in (decided 3 December 2026)

The owner approved static mock-ups for a tab-based phone layout (Home, Channel, Sheet, DMs, Activity, You) and a redesigned sign-in screen (desktop and phone), and delegated every open question. Slice 21's narrow frame (an app bar with a menu button opening the sidebar drawer, ADR-0028) is replaced below 768 px; tablet and desktop stay as built. The choices below were decided by Claude on the owner's behalf on 3 December 2026. Plan: `docs/plans/slice-22.md`.

| # | Question | Decision | Why |
|---|---|---|---|
| TL-1 | How does a phone move between places? | **A bottom tab bar below 768 px: Home · DMs · Activity · You**, replacing the app bar's menu button and the drawer. DMs carries the unread direct-message count, Activity the unread Activity count (the rail's count). Tablet keeps the drawer and desktop the fixed sidebar (AC-110). ADR-0029 supersedes the narrow-phone part of ADR-0028; ADR-0028 stays for tablet, touch and safe areas. | The approved design; one thumb reaches every main place without opening anything first |
| TL-2 | What is Home, and at which address? | **A page of its own, `/w/:id/home`**: the workspace header (initial, name, avatar opening the profile menu, a search field opening search), the Unreads, Threads and Saved tiles with the rail's marks, then the sidebar's own sections and rows (`SidebarSections`, `ChannelLink`), and a New message button (AC-111). `/w/:id` keeps its redirect to a conversation. | A new route never redirects, so client navigation can't blank the screen (`src/lib/navigation/return-to.ts`); `/w/:id` still serves desktop and old links |
| TL-3 | What do screens that aren't tabs look like? | **The tab bar hides; the app bar shows with Back** (to the tab the person came from, else Home) instead of the menu button. The tab roots show the tab bar and no app bar. The tab bar also hides while the on-screen keyboard is open (AC-112). | The approved Channel design; Back is how phones leave a pushed screen, and the bar would sit on top of the keyboard |
| TL-4 | Where does the DMs tab's last-message preview come from? | **The existing read path:** one PostgREST read of the person's conversations with their newest top-level, not-deleted user message embedded (`limit 1` per conversation), as the person under RLS. No new SQL function, no migration, no service role. Live updates re-read it (events stay ids-only) (AC-113). | Security rules 2 and 3 hold without new database surface; RLS on `channel` and `message` already limits it to the person's conversations |
| TL-5 | How far does the Activity tab change? | **Only its frame:** the existing SCR-11 view under a large page title. The mock-up's filter chips (All, Mentions, Threads, Reactions) and "Mark all read" aren't built: there are no reaction activities, no filters and no bulk read today (AC-114). | No behaviour without an AC; a filter would also need server paging to be correct |
| TL-6 | Which rows does the You tab have? | **Only features that exist:** profile header (avatar, name, presence, custom status), Update your status (AC-58), online or away (AC-24: the mock-up's "Set yourself as away"), do not disturb (AC-54: "Pause notifications"), browser notifications (AC-52), Saved, Scheduled, Preferences (Settings), Invite people (admins), Sign out (AC-115). The profile menu's controls are shared, not copied. | Every row in the mock-up maps to an existing feature, so none is omitted; sharing keeps one implementation |
| TL-7 | The sign-in screen | **Split frame from 768 px** (brand panel on `chrome` with the logo mark, wordmark, a decorative `aria-hidden` app picture from markup and tokens, "Where your team talks it through." and a subline; the form on the right), **a brand band and a rounded form sheet below 768 px.** Same fields and behaviour, plus show or hide password and the invite-only note. The Reset password state and the set-new-password page use the same frame (AC-116). | The approved design; one frame for every signed-out password screen |

Decided while specifying and building Slice 22 (3 December 2026), on the owner's behalf:

| # | Question | Decision | Why |
|---|---|---|---|
| TL-8 | Where does a phone land after sign-in? | **Where it lands today** (the last workspace's conversation, AC-03); Back from there goes to Home. | The server can't know the screen width before rendering, and a client redirect after sign-in is the blank-screen pattern `src/lib/navigation/return-to.ts` warns about |
| TL-9 | Merge the app bar into each page's own header, as the mock-up's Channel screen does? | **No: one app bar for every pushed screen** (Back, title, Search, avatar), above the page's own header (the conversation header keeps its name, members and actions). | One frame for every pushed screen; the profile menu stays one tap away; the conversation header already holds the channel details |
| TL-10 | What does the DMs tab count, and when is it live? | **Unread messages in direct messages that aren't muted, plus unseen mentions in muted ones.** Live on the pages that keep live sidebar counts (the four tabs, conversations, Unreads, Threads); elsewhere it keeps its last value, as the rail's Home mark does (Q-S16-5). | The same muting rule as everywhere else (AC-53); a count that matches the DMs tab's own badges |
| TL-11 | Colours from the mock-ups | **Mapped to existing tokens** (`sidebar` header, `sidebar-hover` search field, `sidebar-active-bg` active tab and workspace tile, `badge-bg` and `danger` marks, `accent` for presence online as today, `chrome` brand panel, `sidebar-focus` logo mark and dot pattern). **One new semantic colour, `surface-subtle`** (light and dark), for tiles, fields and the You background, where no token fits. | Semantic tokens only; the mock-up's green presence dot and teal logo tint aren't in the system, and the existing presence look is `accent` |
| TL-12 | Where does "Forgot password?" sit? | **Below the Sign in button at every width** (the phone mock-up's place), not beside the Password label. | Focus order stays email → password → show → Sign in → Forgot |
| TL-13 | The show-password button's name | **"Show password", from hidden text, with `aria-pressed` for its state** (the name stays the same; the eye icon changes); the Password field keeps a unique label. | A toggle button keeps one name and announces pressed or not; the field is found by its label alone |
| TL-14 | The mock-up's "N members online" under the workspace name, the counts on Saved and Scheduled in You, and the workspace switch button | **Not built:** presence has no workspace-wide count today, the lists have no count reads, and there is no workspace switcher on phones. The workspace initial is a picture, as on the rail. | No behaviour without an AC |
| TL-15 | The four tab pages at tablet and desktop width | **Rendered in the normal frame** (sidebar plus the page), never redirected. The tab bar and the tab pages' phone headers are hidden from 768 px. | A link shared from a phone still opens; no redirect |

**Spec changes applied:** `docs/prd.md` → v1.8 (§3.3e, §4.22 with US-40, US-41 and AC-110 to AC-116; AC-103 narrowed; §5 Direct message row); `docs/screens.md` SCR-01 revised, SCR-22 updated, SCR-23 Home tab, SCR-24 DMs tab, SCR-25 You tab, AC coverage; `docs/handoff.md` §5 narrow row; ADR-0029; `docs/trd.md` §6; `docs/roadmap.md` Phase F. Plan: `docs/plans/slice-22.md`.
