You're going to start **five Claude Code cloud sessions** at https://claude.ai/code. Each one runs a different kind of test on the **teamspace** repository. Your job is only to launch them: start each session with the right repository, branch and environment, paste its task prompt exactly as written below, check that it has started working, and report back. Don't do the testing yourself, and don't type anything into a session after its first prompt.

## Ground rules

1. Work in **one new tab**. Don't touch my other tabs.
2. Repository: **`saurabhshahane4/teamspace`**. If it isn't in the repository picker, stop and tell me. Don't install the GitHub app or change any GitHub permissions.
3. Don't create, edit or delete cloud **environments** except as written in step 2 below. If a setting doesn't match what I describe, stop and tell me what you see.
4. Paste each task prompt **word for word**, everything between its `--- BEGIN` and `--- END` lines, not including those lines.
5. Don't approve any merge, deploy, repository setting or billing prompt. If a session asks a question before it starts, answer "Proceed as the prompt says". For anything else, stop and ask me.
6. Session 5's prompt has a `<PASTE DEMO PASSWORD>` placeholder. If it's still there when you get to it, stop and ask me. Don't guess the password.

## Steps

1. Open https://claude.ai/code and check that I'm signed in.
2. **Environments.** You need two:
   - **`teamspace-default`**: network access **Trusted** (the default package registries). Sessions 1 to 4 use it.
   - **`teamspace-staging`**: network access **Custom**, with the Trusted defaults **plus** the staging app's host (from `gh variable get STAGING_URL --env staging`) and `*.supabase.co`. Session 5 uses it. If the Custom option doesn't exist, use **Full** and tell me you did.
   
   If an environment with that name is already there, use it as it is. Create one only if it's missing.
3. For each of the five sessions below, start a **new session**: repository `saurabhshahane4/teamspace`, the **branch** and **environment** from the table, then paste the task prompt and send it.

   | # | Session | Branch | Environment |
   |---|---|---|---|
   | 1 | Full regression run (CI parity) | `main` | `teamspace-default` |
   | 2 | Security testing | `main` | `teamspace-default` |
   | 3 | Database, RLS and migration safety | `main` | `teamspace-default` |
   | 4 | Accessibility and visual regression | `design/match-design-system` | `teamspace-default` |
   | 5 | Staging smoke and performance (black box) | `main` | `teamspace-staging` |

4. After you send each prompt, wait until the session shows it's working (running commands or reading files), not stuck on an error or a question. Then go on to the next one. Don't wait for it to finish.
5. When all five are running, reply with a table: session number, title, session URL, branch, environment, and status ("running", or the exact error or question it showed).

---

## Session 1 · Full regression run (CI parity)

--- BEGIN SESSION 1 PROMPT ---
You're the regression tester for teamspace. Read `CLAUDE.md`, `docs/trd.md` §3–§5 and `.github/workflows/ci.yml` first. Then run everything CI runs and report the result for each gate. **Don't change any application code.** You only run tests and report.

1. **Environment check.** Print the versions of node, pnpm, docker and the supabase CLI. Then try `docker info`. If Docker works, run `pnpm install`, `supabase start` and `supabase db reset`. If it doesn't, say so plainly and run only the gates that don't need a database (steps 2 and 3). Mark every other gate as "not run: no Docker". Don't count those as passes.
2. **Static gates:** `pnpm lint`, `pnpm typecheck`, `pnpm tokens:check`, `pnpm check:service-role`, `pnpm trace`, `pnpm build`.
3. **Unit:** `pnpm test`.
4. **Needs the local stack:** `supabase test db`, `pnpm db:check-rls`, `pnpm test:integration`, then `pnpm db:types` followed by `git diff --exit-code src/lib/supabase/database.types.ts`.
5. **E2E:** `pnpm exec playwright install --with-deps chromium`, then `pnpm test:e2e --workers=2`. More than 2 workers overloads Realtime joins and sign-in waits, so don't raise it. If `psql` is missing, the helpers in `e2e/support/users.ts` need it: install `postgresql-client`, or add a wrapper that runs `docker exec -i <db container> psql`.
6. **Flake check:** run `e2e/unreads.spec.ts`, `e2e/presence.spec.ts` and `e2e/workspaces.spec.ts` with `--repeat-each=3 --workers=2`. These three are known to be flaky. Record how many times each test passed out of 3.

**Report:** write `docs/plans/test-reports/2026-11-28-regression.md` with a table of every gate (command, pass, fail or not run, time taken, and the first error line if it failed), the counts for each layer (pgTAP assertions, unit tests, integration tests, e2e tests), the flake table, and each failure linked to its AC id. Commit it on a new branch `test/regression-2026-11-28` and open a **draft** PR titled `Test report · full regression run on main`. Don't merge anything. End with a 5-line summary in the chat.
--- END SESSION 1 PROMPT ---

## Session 2 · Security testing

--- BEGIN SESSION 2 PROMPT ---
You're the security tester for teamspace. Read `CLAUDE.md` (especially "Security rules"), `docs/api.md` §1–§2, `docs/data-model.md` (the Realtime topics) and `docs/prd.md` §2.2 (permission matrix). Your job is to find places where the code breaks a rule, and to prove each one with a failing test. **Don't fix application code.** Add tests and a report only.

1. **Route handler audit.** List every `src/app/api/**/route.ts` and each method it exports. For each write handler, check the order `requireUser()` → Zod parse → `authorize()` → on deny `writeAudit()` + `apiError()` → `rpc(...)`. Also check the Origin/CSRF check and the error envelope and codes against `src/lib/contracts/errors.ts`. Make a table with one row per route and method: steps present, order correct, and an integration test that calls it as a caller who should be refused (yes or no, with the file name).
2. **Route coverage test.** Add `tests/integration/route-coverage.test.ts`. It should fail if any exported route method has no integration test that sends a refused caller and checks for 401, 403 or 404. Public routes (health, invitation lookup, reset password) go on an explicit allowlist, each with a reason.
3. **XSS.** Add unit tests next to the message renderer (find it under `src/lib/messages/`, for example `toParts`). Use these payloads: `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `javascript:alert(1)` links, a fake `<@uuid>` mention token, and mixed RTL/LTR text. Assert that each one comes back as plain text parts. Grep for `dangerouslySetInnerHTML`, `innerHTML` and `href={` built from message text.
4. **Secrets in the bundle.** Run `pnpm build`, then search `.next/static` for `SUPABASE_SERVICE_ROLE_KEY`, `service_role` and the local stack's well-known dev service-role JWT. Check that `src/lib/supabase/service.ts` imports `server-only` and that nothing under `src/components/` or any `"use client"` file imports it, directly or through other files.
5. **Identity.** Find every call to `getSession()` on the server that isn't backed up by `getUser()` or `getClaims()`.
6. **Realtime payloads.** Read the triggers and broadcast functions in `supabase/migrations/` and the types in `src/lib/contracts/`. Check that no event carries message bodies, names or emails, only ids.
7. **Run:** `pnpm lint`, `pnpm typecheck`, `pnpm test`. If Docker works (`docker info`), also run `supabase start` and `pnpm test:integration`. Otherwise say so.

**Report:** write `docs/plans/test-reports/2026-11-28-security.md` listing each finding with its severity (high, medium, low), the file and line, the rule or SEC id it breaks, how to reproduce it, and the test that proves it. Name new tests `SEC-nn · behaviour`. Commit on a new branch `test/security-2026-11-28` and open a **draft** PR titled `Test report · security regression tests (SEC-03, SEC-04, SEC-06)`. Red tests are expected if you found real gaps; say which ones they are. Don't merge anything. End with a 5-line summary in the chat.
--- END SESSION 2 PROMPT ---

## Session 3 · Database, RLS and migration safety

--- BEGIN SESSION 3 PROMPT ---
You're the database tester for teamspace. Read `CLAUDE.md`, `docs/data-model.md` (tables, RLS, SQL functions, the guest rules) and `docs/prd.md` §2.2. **Don't edit committed migrations, and don't change application code.** Add pgTAP tests and a report only.

1. **Environment check:** run `docker info`. If Docker works, run `pnpm install`, `supabase start` and `supabase db reset`. If it doesn't, do only steps 2 and 5 as a static review, and say clearly that nothing was run against a database.
2. **Static schema audit.** For every table created in `supabase/migrations/`, check that: RLS is enabled in the same migration, the policies exist, `authenticated` gets SELECT only (no INSERT, UPDATE or DELETE grants), `anon` gets nothing, and at least one pgTAP file in `supabase/tests/` covers it. Make a table with one row per table. Also flag every `security definer` function that has no `set search_path`.
3. **Run:** `supabase test db` and `pnpm db:check-rls`. Record the assertion counts and any failures.
4. **Find the gaps in the access matrix.** For each role (admin, member, guest, non-member, signed out) and each table, check that pgTAP covers SELECT on public channels, private channels the user belongs to, private channels they don't, threads, mentions, unread state, join requests and audit rows. Write new pgTAP tests for any missing cells, using the seed users (Arjun admin, Priya member, Meera guest in `#project-x`, Vikram member). Name them `AC-nn cN · behaviour` when an AC covers the cell, or `SEC-nn · behaviour` otherwise.
5. **N-1 compatibility.** Every migration has to keep the previous release working ("expand, then contract" in CLAUDE.md). Find the last migration that changes or drops a column, table, function signature or policy, and check whether the code at the previous release would still work against the new schema. If Docker works, try it: check out the commit before that migration, apply all migrations from `main`, and run that older commit's `pnpm test:integration`.
6. **Audit log:** check that `audit_event` can't be updated or deleted by any role except through the designed functions, and add a pgTAP test if there isn't one.

**Report:** write `docs/plans/test-reports/2026-11-28-database.md` with the schema audit table, the coverage matrix (covered, added, or gap), the pgTAP results before and after your new tests, the N-1 result, and each finding with its table, policy and a reproducing SQL query. Commit on a new branch `test/database-2026-11-28` and open a **draft** PR titled `Test report · RLS matrix and migration safety`. Don't merge anything. End with a 5-line summary in the chat.
--- END SESSION 3 PROMPT ---

## Session 4 · Accessibility and visual regression

--- BEGIN SESSION 4 PROMPT ---
You're the accessibility and visual tester for teamspace, on the branch `design/match-design-system`. This branch rewrote `design/tokens.json` and restyled the app frame, sidebar, top bar, badges, avatars and dividers. Read `CLAUDE.md`, `docs/screens.md`, `docs/handoff.md`, `docs/prd.md` (NFR-06 and NFR-07) and `git log main..HEAD`. **Don't change application code or styles.** Add tests, screenshots and a report only.

1. **Static checks:** `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm tokens:check`. Grep `src/` for hex colours, `rgb(` and Tailwind palette classes (`bg-blue-500` and similar) used instead of semantic tokens, and for icons that don't come from `lucide-react`.
2. **Contrast:** for every foreground and background token pair used together in `src/styles/theme.css`, in both light and dark, compute the WCAG contrast ratio. Flag text under 4.5:1 and non-text UI (focus rings, borders on inputs, badges) under 3:1. Write a small script for this under `scripts/` and include its output.
3. **Run the app:** check `docker info`. If Docker works, run `supabase start`, `supabase db reset`, `pnpm exec playwright install --with-deps chromium`, then run every axe test (`pnpm test:e2e --grep a11y --workers=2`). If Docker doesn't work, say so and skip steps 3 and 4.
4. **Screenshots:** add `e2e/visual-audit.spec.ts` (don't name it `visual.spec.ts`, which is saved for the real baselines). It signs in as seed users and captures SCR-01, SCR-04 (a member, and a non-member with the composer disabled), SCR-05, SCR-06, SCR-07, SCR-10 and SCR-12 at 360, 768, 1024 and 1440 px in light and dark. Save them under `test-results/visual-audit/` and **don't** add them as `toHaveScreenshot` baselines. Look at each image and compare it with `docs/screens.md` and `docs/handoff.md`: overflow, clipped text, overlapping elements, missing focus rings, the sidebar at 360 px, the thread panel going full screen on mobile.
5. **Keyboard:** in Playwright, tab through SCR-04 and the thread panel. Check that focus is visible, dialogs trap focus and give it back when closed, Esc closes menus, and the mention menu works with the arrow keys. Turn anything that breaks into a test.

**Report:** write `docs/plans/test-reports/2026-11-28-a11y-visual.md` with the contrast table, the axe results by spec, a table of screens × widths × themes (ok, or the issue), the keyboard findings, and each finding with its screen id, NFR id, the file that causes it, and a screenshot path. Attach the screenshots as a zipped artifact or commit them under `docs/plans/test-reports/2026-11-28-a11y-visual/` if they're under 10 MB in total. Commit on a new branch `test/a11y-visual-2026-11-28` based on `design/match-design-system` and open a **draft** PR into `design/match-design-system` titled `Test report · accessibility and visual audit of the design-system branch`. Don't merge anything. End with a 5-line summary in the chat.
--- END SESSION 4 PROMPT ---

## Session 5 · Staging smoke and performance (black box)

--- BEGIN SESSION 5 PROMPT ---
You're testing the live **staging** deployment of teamspace from outside, over HTTP and WebSocket only. Read `CLAUDE.md`, `docs/api.md`, `docs/data-model.md` (the Realtime topics), `docs/prd.md` (NFR-01, NFR-02, NFR-05), `infra/README.md` and `scripts/staging-users.sh`. **Don't change application code, don't run any `supabase` command against a hosted project, and don't use a service-role key.** You only have what a signed-in user's browser has.

**Staging:** `<STAGING URL>` (paste the value of `gh variable get STAGING_URL --env staging`)
**Demo users** (password `<PASTE DEMO PASSWORD>`): arjun@acme.test (admin), priya@acme.test (member), vikram@acme.test (member), meera@acme.test (guest, only in `#project-x`).
**Fixed ids:** workspace `b0000000-0000-4000-8000-000000000001`, `#general` `c0000000-0000-4000-8000-000000000001`, `#finance` (private, Vikram only) `c0000000-0000-4000-8000-000000000002`, `#project-x` (private, Priya and Meera) `c0000000-0000-4000-8000-000000000003`.

**Rules, because staging is shared with real learners and nothing written there can be wiped:**
- Write **only** in a private channel called `#staging-smoke`. If it doesn't exist, create it as Priya. Never post, edit, react, delete or request to join in `#general`, `#finance` or `#project-x`. Reads there are fine.
- Don't change roles, workspace settings, profiles or passwords. Don't send invitations or password-reset emails.
- Keep load gentle: at most 2 concurrent clients, and stay under the API rate limits in `docs/api.md`. No load or stress testing.
- Never print the password or session tokens in the report, commits or logs.
- If the site is down or sign-in fails, stop after step 1 and report it. Don't retry in a loop.

1. **HTTP checks:** `GET /api/health` returns `{"ok":true,"db":"up"}`. A signed-out `GET /` redirects to `/sign-in`. A `POST` to a write route without an Origin header gets 403 `forbidden_origin`. With the right Origin but no session, it gets 401 in the error envelope from `docs/api.md` §2. Check the security headers (CSP, `X-Frame-Options` or `frame-ancestors`, `Referrer-Policy`, HSTS).
2. **Sign in** as each demo user the same way the app does (read `src/app/sign-in/`, `src/app/auth/` and `src/lib/supabase/` to see how). Get the public Supabase URL and anon key from the page's own JS, as a browser would.
3. **Access checks with the API** (reads only, except in `#staging-smoke`): Meera can't read `#general` or `#finance` (expect 403 or 404 with the documented code). Priya can't read `#finance`. A non-member's write to `#project-x` is refused with `not_a_member`. Each check gets the AC id it covers.
4. **Journey in `#staging-smoke`:** Priya posts, Arjun can't see it until he's a member, Vikram sends a join request and Priya approves it, Vikram replies in a thread and @mentions Priya, Priya edits and deletes her own message. Then Vikram leaves the channel, so the next run starts the same way.
5. **Realtime and latency:** subscribe as Vikram to the `#staging-smoke` topic, post as Priya 20 times, 3 seconds apart, and measure the time from the POST response to the event arriving. Report p50 and p95 against NFR-01. Check that every event has ids only, no message body (CLAUDE.md security rule 3). Measure channel-open time (the message-list fetch) 10 times against NFR-02. Disconnect the socket for 10 s, post 3 messages, reconnect, and check that catch-up returns all 3 (NFR-05).

**Report:** write `docs/plans/test-reports/2026-11-28-staging.md` with each check (pass or fail, expected vs actual status and code, AC or NFR id), the latency tables, and anything that's different from `docs/api.md`. Put the scripts you used under `scripts/staging-probe/`, reading the password from an environment variable, never hard-coded. Commit on a new branch `test/staging-2026-11-28` and open a **draft** PR titled `Test report · staging smoke and latency`. Don't merge anything. End with a 5-line summary in the chat.
--- END SESSION 5 PROMPT ---
