# ADR-0011 · Front end: tokens, fonts, server and client components

**Status:** Accepted; the theme part is superseded by [ADR-0021](0021-theme-on-the-profile-and-in-a-cookie.md) · **Date:** 2026-11-22 · **Answers:** A17, A18, A19

## Context
The design system's `tokens.json` is the source of truth for 47 colours (light and dark), type, spacing, radius, size, shadow and motion (handoff §1). Components use semantic tokens, never raw values. Enterprise customers may block third-party font hosts. Real-time UI must run in the browser.

## Decision

**Tokens (A17).**
- `design/tokens.json` is the only place token values are edited. Design changes arrive as a pull request that edits it.
- `pnpm tokens` generates `src/styles/tokens.css` (custom properties, with dark values under `[data-theme="dark"]`) and `src/styles/theme.css` (a Tailwind v4 `@theme` mapping utilities to those variables, e.g. `bg-accent` → `var(--accent)`). Generated files are committed.
- CI regenerates them and fails on any difference. A lint rule rejects hex colours in component styles.
- Theme: `data-theme` on `<html>`, defaulting to the system setting, chosen before first paint so there's no flash. *Superseded by ADR-0021 (2026-11-29): the person can choose Light, Dark or Match system, stored on the profile and mirrored in a cookie so the server sets the attribute before paint; "Match system" still uses the inline script described here.*

**Fonts (A18).** IBM Plex Sans (400, 600, 700) and IBM Plex Mono (400) through `next/font`, which downloads them at build time and serves them from our own domain. The browser makes no request to Google.

**Server and client components (A19).**
| Server components | Client components |
|---|---|
| Root layout, workspace shell, sign-in, accept invitation, create workspace, and each channel's first load (metadata and the latest 50 messages, read under RLS with the user's session and passed as props) | Sidebar (live counts, presence), message list, composer, thread panel, typing indicator, presence avatars, mention menu, modals, toasts, and the Realtime provider |

- The prop names and values in the design system's `index.d.ts` are the contract for `src/components`. Changing a prop is a design and engineering change, noted in the pull request.
- Client data: TanStack Query for fetching, caching and retries. Realtime events update its cache.

## Consequences
- Each component in handoff §2 gets a test or story for every listed state.
- Icons come from `lucide-react` only.
- All animation respects `prefers-reduced-motion`.
