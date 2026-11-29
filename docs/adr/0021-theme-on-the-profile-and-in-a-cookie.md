# ADR-0021 · The theme is chosen on the profile and mirrored in a cookie

**Status:** Accepted · **Date:** 2026-11-29 · **Answers:** `docs/decisions.md` §6 (R2-13) · **ACs:** AC-68 · **Supersedes:** the theme part of ADR-0011 ("Theme: `data-theme` on `<html>`, defaulting to the system setting, chosen before first paint") · **Builds on:** ADR-0011 (tokens, no raw HTML), ADR-0006 (sessions)

## Context
ADR-0011 sets `data-theme` from the system setting with an inline script that runs before first paint, so there is no flash. AC-68 adds a choice (Light, Dark or Match system, the default) and a spacing choice (Comfortable or Compact), that applies at once, follows the person to other devices and still shows on first paint with no flash of the wrong theme.

The inline script can't know a choice stored on a server, and a choice kept only in `localStorage` is per browser. Server components render before the browser runs any script, so if the server knows the choice it can write `data-theme` into the HTML itself.

## Options
1. **System only (ADR-0011 as it stands).** No stored choice, which AC-68 forbids.
2. **`localStorage` read by the inline script.** No flash and no server work, but it doesn't follow the person to another device, and the server render can't match it.
3. **Profile only, read on each request.** Follows the person, but every page needs the profile before it can render `<html>`, and signed-out pages (sign-in, reset) have no profile.
4. **Profile as the source of truth, mirrored in a cookie.** The cookie is read by the root layout for every page, signed in or not; the profile makes it follow the person.

## Decision
Option 4.

- **Storage.** `profile.theme` (`system`, `light`, `dark`; default `system`) and `profile.density` (`comfortable`, `compact`; default `comfortable`), written by `PATCH /api/me/preferences` (security rule 1). The same response sets the cookies `ts-theme` and `ts-density` (path `/`, one year, `SameSite=Lax`, not `HttpOnly`, so the browser can also write them at once; they hold no secret). Sign-in writes them from the profile, so a new device starts right.
- **First paint.** The root layout reads the cookies. `light` and `dark` are rendered as `data-theme` on `<html>`, and `data-density` likewise. For `system` (also the value when there's no cookie) nothing is rendered and the existing inline script sets `data-theme` from `prefers-color-scheme` before paint and follows the setting, as before. The script stays plain script text in `<head>` (security rule 7); the choice is never put into it by string building, it reads `document.documentElement.dataset.theme` the server rendered and only acts when the value is absent.
- **Applying at once.** `ThemeSync` (a small client component) applies a choice by setting the attributes and the cookie in the same click, then saves; on failure it puts the previous value back (AC-72). In the workspace layout it also compares the profile with the cookie on load and on window focus, so a change made on another device is picked up without a full reload.
- **Signed-out pages** use the cookie alone.
- **What the theme part of ADR-0011 now says:** "`data-theme` on `<html>` is set by the server from the person's choice (cookie), or by the inline script from the system setting when the choice is Match system, before first paint."

## Consequences
- The root layout reads cookies, so it renders per request. Every page is already dynamic (auth), so nothing static is lost.
- A cookie can be edited by the person; the worst case is a theme they chose themselves. Nothing depends on it for security.
- A person on a new browser who didn't sign in through the form (for example, a link that signs them in) gets one correction on load, from `ThemeSync`.
- Tests: unit tests for the cookie logic and the script, an e2e test that a reload has no wrong-theme frame (`data-theme` is right in the first HTML response) and that a second browser context picks the change up.
