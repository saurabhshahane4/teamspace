# Regression testing plan

**Date:** 28 November 2026 · **Status:** proposed · **Sources:** `docs/trd.md` §3–§5, `.github/workflows/ci.yml`, `.github/workflows/deploy-staging.yml`, `docs/plans/progress.md`

## 1. Goal

All 41 ACs now have tests (M6, `pnpm trace` green). From here on, most changes are fixes, restyles and hardening, and each one can break behaviour that already works. This plan sets out what we re-run, when, and on what, so that a regression is caught before `main`, or failing that, before production (M7). It also lists the gaps between what `docs/trd.md` §4–§5 promises and what CI actually runs today.

## 2. What runs today (baseline)

| Layer | Size | Where it runs | Notes |
|---|---|---|---|
| pgTAP | 37 files, ~516 assertions | Every PR and push to `main` | RLS matrix, guest matrix, grants, functions, trigger payloads |
| Unit (Vitest) | 24 files | Every PR | `authorize()`, contracts, catch-up, unreads, presence, limits |
| Integration (Vitest + local Supabase) | 12 files | Every PR | Route handlers, status codes, audit rows |
| E2E + axe (Playwright, Chromium) | 124 tests, 17 files | Every PR | Two-context realtime, a11y at several widths and both themes in places |
| Static gates | — | Every PR | lint, typecheck, `tokens:check`, `check:service-role`, `trace`, gitleaks, `db:check-rls`, types diff, build |
| Staging | `curl /api/health` | After every green `main` | No functional check against staging |

**Spec and code disagree on the PR e2e set.** `docs/trd.md` §5.1 says pull requests run a "smoke set" and `main` runs the full set. Every `describe` block in `e2e/` carries `@smoke`, so `--grep @smoke` selects all 124 tests and PRs already run the full set. This plan resolves the conflict in the spec (see D-1 and PR 1); the code stays as it is.

## 3. Gaps

| # | Gap | Promised by | Risk |
|---|---|---|---|
| G-1 | No visual regression check. Responsive coverage is axe at a few widths, not screenshot comparison | NFR-07 ("Playwright screenshots at 360, 768, 1024, 1440") | The current branch (`design/match-design-system`) rewrote `design/tokens.json` and restyled the frame, sidebar, badges and avatars. Nothing would flag a layout or colour break that axe accepts |
| G-2 | No test that every `/api` route file has an authz test (23 route files) | SEC-03 | A new route that skips `authorize()` passes CI |
| G-3 | No XSS payload tests on message rendering. Only the lint rule bans `dangerouslySetInnerHTML` | SEC-06 | A renderer change (for example `toParts`) could let markup through |
| G-4 | No bundle check. `check:service-role` greps source only, not `.next/static` | SEC-04 | The key could reach the client through a build-time path the grep misses |
| G-5 | Staging gets a health check only. No journey runs against a real hosted Supabase, Realtime or email | trd §5.6 item 5 | Problems specific to hosted Realtime or email go unseen (slice rows 2.6, 4.6, 5.5, 6.5, 7.5 are `needs-human`) |
| G-6 | No nightly run, so flaky tests surface only by chance on someone's PR | — | Known flakes: AC-27 cross-tab sync (`unreads.spec.ts`), `presence.spec.ts`, SCR-03 axe (`workspaces.spec.ts`). Each one has passed on the CI retry |
| G-7 | Chromium only. VoiceOver users are on Safari | NFR-06 (VoiceOver) | WebKit-only breakage in the composer, `routeWebSocket` paths or focus handling |
| G-8 | No check that the previous release still runs on the new schema | CLAUDE.md "expand, then contract" | A migration that breaks the app still being served during a deploy (migrations run before the image swap in `deploy-staging.yml`) |
| G-9 | No performance regression run | NFR-01, NFR-02, NFR-05, NFR-08 | Delivery or channel-open latency drifts unnoticed |
| G-10 | Keyboard and VoiceOver passes still need a person for Slices 4–7 | trd §5.6 item 3 | Manual a11y regressions |

## 4. The regression tiers

| Tier | Trigger | Runs | Time budget | Blocks |
|---|---|---|---|---|
| **T0 · Local** | Before pushing | `pnpm lint && pnpm typecheck && pnpm test`, then the suites mapped to the area changed (§6), then `--grep @smoke` | < 5 min | — |
| **T1 · Pull request** | Every PR | Everything that runs today, plus G-2, G-3, G-4 and visual comparison (G-1). Full e2e at `--workers=2` | ~as today + 3 min | Merge |
| **T2 · Post-deploy** | After every staging deploy | `/api/health`, then the `@smoke` journeys against staging as the demo users (G-5) | < 5 min | Promotion to production; opens an issue on failure |
| **T3 · Nightly** | 02:00 UTC on `main` | Full e2e `--repeat-each=3` on Chromium, full e2e once on WebKit (G-7), flake report (G-6); on staging: NFR-01, NFR-02 and NFR-05 synthetic runs (G-9) | < 60 min | Opens or updates an issue |
| **T4 · Release** | Before each production deploy (M7 onwards) | N-1 schema check (G-8), weekly k6 result checked against NFR-01 and NFR-08, manual checklist (§8), rollback drill | Half a day | The release |

T1 stays the main defence. It already runs all 124 e2e tests on every PR, and that has paid off: Slice 6's unread work broke AC-14 c4, a test in another file, and the PR run caught it.

## 5. Work plan

Each step is its own PR, in this order. Steps 1–4 and 7 need nothing from outside the repo. Steps 5–6 need staging to be live (Slice 0 staging work, `needs-human`).

### PR 1 · Spec (docs only)
- This plan.
- `docs/trd.md` §5.1 E2E row: "Every PR (full set); `@smoke` subset after each staging deploy". Add the Visual, Nightly and N-1 rows to §5.1 and the new gates to §5.5.
- `docs/trd.md` §4.1: point SEC-03, SEC-04 and SEC-06 at the tests from PR 2.

### PR 2 · Security regression tests (G-2, G-3, G-4)
- `tests/integration/route-coverage.test.ts`: list every `src/app/api/**/route.ts` and each exported method, and fail if no integration test calls it with a caller who should be refused and checks for 401, 403 or 404. Public routes (`health`, invitation lookup, reset-password) go on an explicit allowlist with a reason.
- `src/lib/messages/parts.test.ts`: payloads `<script>`, `<img src=x onerror=…>`, `javascript:` links, `<@` token injection and mixed RTL text. Assert they come back as text parts. Add one e2e assertion that a posted payload renders as literal text and that no element is created.
- `scripts/check-bundle.sh` after `pnpm build`: fail if the service-role key name, or the value of the local stack's well-known dev service key, appears under `.next/static`. Run it in the `e2e` job after the build.

### PR 3 · A real `@smoke` subset (D-1)
Remove `@smoke` from the `describe` blocks and tag about 15 tests, one for each critical journey: sign in, post and receive live (J-01/AC-16); AC-14 c1 and c2; invite and accept; reply in a thread; mention badge; unread badge and divider; reconnect catch-up; edit and delete; request and approve a join; presence dot. PR CI keeps running the full set, so the job drops its `--grep`. The subset serves T0 and T2.

### PR 4 · Visual regression (G-1)
Wait for the design-system branch to merge first, because baselines taken now would lock in a half-finished design (its commit lists the sidebar header, top-bar search and line tokens as "Not yet").
- `e2e/visual.spec.ts`: SCR-01, SCR-04 (member, and non-member with the disabled composer), SCR-05, SCR-06, SCR-07, SCR-10, SCR-12, each at 360, 768, 1024 and 1440 px in light and dark, giving 64 images.
- Make the screens deterministic: a `#visual` channel seeded with fixed messages, `page.clock` frozen, presence dots and per-test user names masked, animations disabled.
- Generate baselines only inside the pinned `mcr.microsoft.com/playwright:v1.65.1-jammy` image, through a manual `update-snapshots` workflow that opens a PR. Fonts on macOS render differently, so baselines from a Mac would always fail on CI.
- A baseline change counts as a design change: the PR shows the diff images and needs a reviewer to approve them.

### PR 5 · Nightly workflow (G-6, G-7)
- `.github/workflows/nightly.yml`: full e2e with `--repeat-each=3 --workers=2`, and a `webkit` Playwright project used only here at first.
- Use the JSON reporter to list tests with `flaky` or `failed` status, and keep one open issue ("Flake register") updated with each test, its count and the last run link.
- Move WebKit into T1 once it has had two clean weeks.

### PR 6 · Staging smoke (G-5) · needs staging
- `e2e/staging/*.spec.ts`, run with `BASE_URL=$STAGING_URL`, as the demo users from `scripts/staging-users.sh`. These tests can't use the `psql` helpers in `e2e/support/users.ts`.
- Writes only go into a private channel `#staging-smoke`, which the run creates if it's missing, with Arjun and Priya as members. Seeded channels are left alone.
- Add the run to `deploy-staging.yml` after the health check. On failure, open an issue that names the image tag. Deployment `N-1` stays available for a manual rollback.

### PR 7 · N-1 schema check (G-8)
On PRs that change `supabase/migrations/`, a job checks out the merge-base with `main`, which is the version running on staging. It then applies the PR's migrations on top and runs that older version's integration suite. A failure means the migration isn't backward compatible: split it into an expand step and a contract step.

### PR 8 · Performance (G-9) · needs staging
The synthetic two-client runs from NFR-01, NFR-02 and NFR-05 go into the nightly workflow against staging. Each run's p95 is stored as a workflow artifact, and the run fails when a target is missed or p95 is 20% worse than the 7-day median. The k6 500-client run is weekly and before each release.

## 6. Which suites to run locally for which change (T0)

| Changed | Run |
|---|---|
| `supabase/migrations/**` | `supabase db reset && supabase test db && pnpm db:check-rls && pnpm db:types` (types diff), then `pnpm test:integration` |
| `src/lib/authz/**`, any `route.ts` | `pnpm test` (authorize matrix) + `pnpm test:integration` + `e2e/private-channel.spec.ts` |
| `src/lib/realtime/**`, providers, `use*Topic` | `reconnect`, `send-reliability`, `unreads`, `presence`, `mentions` specs |
| `src/lib/messages/**`, composer, message list | `messages`, `send-reliability`, `threads`, `mentions` specs |
| `design/tokens.json`, `src/styles/**`, `src/components/**` | `pnpm tokens:check`, every spec's axe tests (`--grep a11y`), `e2e/visual.spec.ts` |
| Invitations, auth, email | `invitations`, `workspaces`, `password-reset` specs. The local Auth server allows 2 emails an hour, so run `password-reset` once |

Locally, use `--workers=2` (more workers overload Realtime joins and sign-in waits), and run the `psql` wrapper from the local-setup notes.

## 7. Rules

1. **Every defect gets a failing test before the fix.** Name it after the AC it breaks, and add the issue number: `AC-23 · regression #57 · badge accepts the realtime id field`. A defect with no AC needs an AC first (CLAUDE.md), or a SEC/NFR id when it falls under one. Commit the red run first, as the slices did.
2. **The test goes at the lowest layer that can catch the bug** (pgTAP < unit < integration < e2e). Add an e2e test only when the bug can't be seen below the browser.
3. **No skipping to get green.** `test.fixme` is allowed only with a linked issue and an owner, and the flake register lists it. A test that is flaky twice in 7 days gets fixed within a week. The CI retry (1) stays, but every retry is reported.
4. **Changing a baseline is a reviewed change.** That covers visual snapshots, the RLS matrix and the `realtime.test.ts` payload pins. Each change comes with a reason in the PR.
5. **A spec change and its test change ship in the same PR**, so `pnpm trace` stays green.

## 8. Manual release checklist (T4)

Record the results in the release PR.

- [ ] Keyboard only: J-01 to J-15. Focus stays visible, the thread panel and dialogs trap and return focus, Esc closes menus.
- [ ] VoiceOver on Safari: sign in, post, open a thread, the mention menu, typing announced, join request and approval.
- [ ] Spot check on Firefox and Safari at 1280 px. iOS Safari at 360 px: composer, thread panel full screen.
- [ ] Both themes on SCR-04, SCR-05, SCR-06.
- [ ] Two real people on staging in different networks: messages live, presence within 5 s, reconnect after airplane mode.
- [ ] Invitation email from the real provider: arrives, the link works, `no-referrer` set.
- [ ] Rollback drill: redeploy the previous Lightsail deployment and check `/api/health` and one smoke journey.

## 9. Decisions

Decided by Claude on the owner's behalf, 2026-11-28:

| ID | Question | Decision | Why |
|---|---|---|---|
| D-1 | PR e2e set: real smoke subset or full set? | Full set on every PR. `@smoke` becomes a ~15-test subset for staging and local runs. Update trd §5.1 to match | The full run catches cross-file regressions (AC-14 c4 in Slice 6). 124 tests is still affordable on every PR |
| D-2 | Visual testing: Playwright snapshots or a hosted service? | Playwright `toHaveScreenshot`, baselines made in the pinned Linux image | No new vendor or secret; it's already in the stack |
| D-3 | When to take visual baselines | After `design/match-design-system` and its follow-ups merge | Avoid locking in an unfinished design |
| D-4 | Second browser | WebKit, nightly first, then in PR CI after two clean weeks | VoiceOver is checked on Safari; adding it to PRs at once could make PR runs flaky |
| D-5 | Staging smoke data | A dedicated private `#staging-smoke` channel. Seeded channels are never written to | Keeps the demo workspace clean for learners |

## 10. Risks

| Risk | Mitigation |
|---|---|
| Visual tests turn noisy and people approve diffs without looking | Deterministic fixtures, masks, one pinned image. Each diff image shown in the PR |
| Nightly runs on a free CI tier add up in minutes | Two workers, Chromium plus WebKit only. Cut `--repeat-each` to 2 if it gets expensive |
| Staging smoke uses real email and Realtime quotas | Smoke doesn't send email. One run per deploy |
| N-1 check slows migration PRs | Runs only when `supabase/migrations/**` changes |
