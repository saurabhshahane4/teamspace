# ADR-0012 · Breakpoints and accessibility checks

**Status:** Accepted · **Date:** 2026-11-22 · **Answers:** A20 · **ACs:** BR-10, PRD §6

## Context
The prototype switches layout at 760 px, `screens.md` at 768 px. The product must be usable from 360 to 1440 px and meet WCAG 2.1 AA.

## Decision
- **Breakpoints:** narrow < 768 px, tablet 768–1023 px, desktop ≥ 1024 px. Defined once as tokens (`bp-tablet`, `bp-desktop`) and used through Tailwind's screens. Design updates the prototype to 768.
- **Automated checks in CI:**
  - `eslint-plugin-jsx-a11y` on every commit.
  - `@axe-core/playwright` on every MVP screen state reachable in end-to-end tests, at 360, 768 and 1280 px, in light and dark themes. Any serious or critical violation fails the build.
  - A token contrast script checks every text and background pair named in `tokens.json` usage notes (4.5:1 text, 3:1 icons, borders, focus rings) in both themes.
- **Manual checks per slice:** keyboard-only walk-through of the slice's journey, and one screen-reader pass (VoiceOver) before merge. Recorded in the PR checklist.
- Touch targets ≥ 44 px in the narrow layout.

## Consequences
- axe catches roughly a third of WCAG issues; the manual checks cover focus order, announcements (new messages, toasts with `aria-live`) and the composer.
