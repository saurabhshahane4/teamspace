# Architecture decision records

One file per decision, numbered in order and never renumbered. To change a decision, write a new ADR that supersedes the old one and update the old one's status line.

**Statuses:** Proposed → Accepted → (Superseded by ADR-nnnn | Deprecated)

| ADR | Title | Answers | Status |
|---|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | — | Accepted |
| [0002](0002-stack-and-repo-layout.md) | Stack and repository layout: Next.js + Supabase | A19 (part) | Accepted |
| [0003](0003-realtime-transport-and-catch-up.md) | Real-time transport and catch-up (Supabase Realtime) | A1, A2, A4 | Accepted (typing on `channel:{id}` superseded by 0015) |
| [0004](0004-authorization-enforcement.md) | Authorization enforcement and error contract | A10, A12, A13 | Accepted |
| [0005](0005-audit-log.md) | Append-only audit log | A11 | Accepted |
| [0006](0006-authentication-and-sessions.md) | Authentication and sessions (Supabase Auth) | A15 | Accepted |
| [0007](0007-message-model.md) | Message model, pagination, edits and idempotency | A6, A7, A8, A9 | Accepted |
| [0008](0008-presence-and-read-state.md) | Presence and read state | A3, A5 | Accepted (the "none" rule superseded by 0014; the forward-only rule, for "Mark unread", by 0026) |
| [0009](0009-invitations-and-email.md) | Invitations and email | A16 | Accepted |
| [0010](0010-join-requests.md) | Join requests for private channels | A14 | Accepted |
| [0011](0011-frontend-tokens-fonts-components.md) | Front end: tokens, fonts, server and client components | A17, A18, A19 | Accepted (theme part superseded by 0021) |
| [0012](0012-responsive-and-accessibility-checks.md) | Breakpoints and accessibility checks | A20 | Accepted |
| [0013](0013-hosting-and-environments.md) | Hosting and environments | — | Accepted (app host superseded by 0016) |
| [0014](0014-presence-status-details.md) | Presence status details | A3 (part) | Accepted |
| [0015](0015-typing-on-its-own-topic.md) | Typing on its own Realtime topic | A4 (part) | Accepted |
| [0016](0016-app-on-aws-lightsail.md) | Host the app on AWS Lightsail containers | — | Accepted |
| [0017](0017-direct-messages-as-channels.md) | Direct messages are channels with a kind | — | Accepted |
| [0018](0018-search-with-postgres-full-text.md) | Search is Postgres full-text, scoped by the readable-channel helper | — | Accepted |
| [0019](0019-browser-notifications-from-open-tabs.md) | Browser notifications come from open tabs, not from a push service | — | Accepted (extends 0010) |
| [0020](0020-files-in-a-private-storage-bucket.md) | Files live in a private Storage bucket, reached only through `/api` | — | Accepted (builds on 0004, 0017) |
| [0021](0021-theme-on-the-profile-and-in-a-cookie.md) | The theme is chosen on the profile and mirrored in a cookie | R2-13 | Accepted (supersedes the theme part of 0011) |
| [0022](0022-channel-invite-links.md) | Channel invite links: hashed, admin-made, and newcomers prove their email through an invitation | IL-1 to IL-8 | Accepted (builds on 0004, 0009, 0010); per-link rate limit superseded by 0030; newcomer email proof superseded by 0031 |
| [0024](0024-personal-sidebar-state-in-owner-only-tables.md) | Personal sidebar state lives in owner-only tables | FF-2, Q-S17-1 | Accepted (builds on 0003, 0004, 0021) |
| [0025](0025-timers-with-pg-cron.md) | Scheduled messages and reminders run on a database timer (pg_cron) and post through `post_message` | FF-6 | Accepted (builds on 0004, 0007, 0019) |
| [0026](0026-thread-follows-and-mark-unread.md) | Thread follows in one table; "Mark unread" moves the read position back and says so | FF-5 | Accepted (supersedes the forward-only rule of 0008 for "Mark unread") |
| [0027](0027-code-highlighting-from-tokens.md) | Code highlighting from Shiki's tokens rendered as React text, loaded on demand | VP-3 | Accepted (builds on 0007, 0011) |
| [0028](0028-mobile-frame.md) | Mobile frame: a drawer below desktop, a `touch` variant, safe areas, a manifest without a service worker | MR-1 to MR-7 | Accepted (amends handoff §5; builds on 0011, 0012); its narrow-phone part (menu button and drawer below 768 px) superseded by 0029 |
| [0029](0029-phone-tab-layout.md) | Phone tab layout: four tab routes, a tab bar, Back on pushed screens, DM previews read under RLS | TL-1 to TL-4, TL-8 to TL-10, TL-15 | Accepted (supersedes the narrow-phone part of 0028; builds on 0011, 0012, 0017) |
| [0030](0030-link-invitations-100-per-hour.md) | Invite links may send 100 invitation emails an hour, not 20 | — | Accepted (supersedes the per-link rate limit in 0022) |
| [0031](0031-sign-up-on-invite-link.md) | Newcomers sign up on the invite link page, with no invitation email | — | Accepted (supersedes 0022's email proof for link newcomers) |

## Template

```markdown
# ADR-nnnn · Title

**Status:** Proposed · **Date:** YYYY-MM-DD · **Answers:** A-nn · **ACs:** AC-nn

## Context
What forces the decision: requirements, constraints, IDs.

## Options
1. Option — pros / cons

## Decision
What we will do, stated so it can be checked.

## Consequences
What gets easier, what gets harder, what we must now build or test.
```
