# Slice 0 · Walking skeleton — plan

**Milestone:** M1 (`docs/roadmap.md`) · **Course week:** 3 · **Estimate:** 3–4 working days
**Sources:** `docs/trd.md` §6, `docs/data-model.md`, `docs/api.md`, `docs/hld.md` §4.1, ADR-0002, ADR-0003, ADR-0013, `CLAUDE.md`

## 1. Goal

Prove the architecture end to end with the thinnest possible product:

> A seed user signs in, opens `#general`, posts a message, and a second signed-in browser sees it appear live, **on staging**, with **CI green**.

Every layer gets exercised once: Next.js page → `/api` route → `authorize()` → SQL write function → RLS → database trigger → Realtime private topic → client refetch under RLS. Later slices add features. They shouldn't need to change this path.

## 2. Scope

| In | Out (later slice) |
|---|---|
| Sign in and sign out with seed users (AC-01) | Sign-up, password reset, the AC-02 wording polish (Slice 4) |
| One seeded workspace with `#general`, `#finance`, `#project-x` | Creating workspaces or channels (Slices 3, 4) |
| Channel page: latest 50 messages, oldest to newest, author and time (basic AC-17) | Older-page loading, unread line (Slices 2, 6) |
| Post a message with optimistic display and `clientMsgId` (AC-13) | Edit, delete, "Not sent · Retry" UI (Slice 2) |
| Live delivery to other members via Realtime (basic AC-16) | Catch-up after reconnect, gap detection (Slice 2) |
| `authorize()` with the `channel.post` action only; deny → 403 + audit row | Full role matrix, AC-14 tests (Slice 1) |
| Tables needed for the above, with RLS and grants | Mentions, threads, join requests, invitations |
| Tokens pipeline + IBM Plex via `next/font`; plain layout | Design-system components, responsive layouts |
| CI (all jobs), staging deploy, `/api/health` | Production (Week 6) |

## 3. Prerequisites (you)

| # | Item | Notes |
|---|---|---|
| P1 | Git repo on GitHub, `main` protected (PR + CI required) | Commands in `README.md` |
| P2 | Docker Desktop, Node 22, pnpm, Supabase CLI, GitHub CLI, AWS CLI (ADR-0016) installed | `supabase start` needs Docker |
| P3 | Supabase project `teamspace-staging` created; region chosen | Record region in `infra/README.md` |
| P4 | Supabase staging settings per `infra/README.md`: min password 10, Realtime "allow public access" off | |
| P5 | ~~Vercel project `teamspace-staging`~~ AWS Lightsail container service `teamspace-staging`, same region (ADR-0016) | `infra/README.md` → First-time setup |
| P6 | GitHub environment `staging` with the secrets and `STAGING_URL` variable from `infra/README.md` | |
| P7 | Note the plan's Realtime quotas (connections, messages/s, channels per client) | Confirms or changes the 80-topic cap (ADR-0003) |

P3–P7 only block step 6. Steps 1–5 run locally.

---

## 4. Work plan

Five pull requests, each small enough to review in one sitting. Each one keeps CI green.

### PR 1 · Scaffold and tooling (≈ 0.5 day)

| Task | Detail |
|---|---|
| 1.1 | Create Next.js app (App Router, TypeScript strict, `src/`, Tailwind v4, ESLint), pnpm |
| 1.2 | Prettier; `eslint-plugin-jsx-a11y`; rule banning `dangerouslySetInnerHTML` |
| 1.3 | Vitest (unit config + integration config), Playwright with `@axe-core/playwright` |
| 1.4 | Copy `design/tokens.json` from the design system artifact (`project/tokens.json`); write `scripts/tokens.ts` generating `src/styles/tokens.css` + `theme.css`; `tokens:check` regenerates and diffs |
| 1.5 | IBM Plex Sans and Mono via `next/font`; `data-theme` set before paint |
| 1.6 | `scripts/check-service-role.sh`: fails if `SUPABASE_SERVICE_ROLE_KEY` appears outside `src/lib/supabase/service.ts` |
| 1.7 | `scripts/trace.ts`: reads AC ids from `docs/prd.md`, finds them in test names, fails for any AC listed in `docs/plans/done-acs.json` without a test (Slice 0 lists AC-01, AC-13, AC-16) |
| 1.8 | `package.json` scripts used by CI and `CLAUDE.md`: `dev`, `build`, `lint`, `typecheck`, `test`, `test:integration`, `test:e2e`, `tokens`, `tokens:check`, `check:service-role`, `trace`, `db:types`, `db:check-rls` |

**Done when:** `pnpm lint typecheck test tokens:check check:service-role trace build` all pass locally and in CI's `checks` job.

### PR 2 · Database (≈ 1 day)

`supabase init`, then migrations created with `supabase migration new` (file names are timestamps; the numbers below are the logical groups from `docs/data-model.md` §8, delivered partly now and extended by later migrations).

| Migration | Contents in Slice 0 |
|---|---|
| `base` | Enums `workspace_role`, `channel_visibility`, `audit_outcome`; schema `private`; default grants (§6 of data model): revoke all from `anon`, SELECT-only for `authenticated`; `audit_event` + append-only trigger |
| `identity` | `profile`, `workspace`, `workspace_member`; RLS per data model §6 |
| `channels` | `channel` (with `last_seq`), `channel_member` (with `last_read_seq`); helpers `private.ws_role`, `private.is_channel_member`, `private.can_read_channel`, `private.shares_channel`; RLS |
| `messages` | `message` with all columns, constraints and indexes from §4.6; RLS. (`message_mention` and `message_revision` arrive with Slices 2 and 5) |
| `post_message` | `post_message(actor, channel, parent, body, client_msg_id)`: membership check, ≤ 4,000 chars, idempotency on `(author_id, client_msg_id)`, `last_seq + 1`, sets `seq` and `change_seq`; returns `jsonb`; EXECUTE for `service_role` only. No mentions or rate limit yet |
| `realtime` | Policy on `realtime.messages`: SELECT on `channel:{uuid}` when `private.can_read_channel(uuid)`; `after insert on message` trigger calling `realtime.send({type, messageId, parentId, authorId, seq, changeSeq, v: 1}, 'message.created', 'channel:' || channel_id, true)` |

| Task | Detail |
|---|---|
| 2.1 | Migrations above |
| 2.2 | `supabase/seed.sql`: Arjun (admin), Priya, Vikram (members), Meera (guest) in `auth.users` + `profile`; workspace Acme; `#general` (public: Arjun, Priya, Vikram), `#finance` (private: Vikram only), `#project-x` (private: Priya, Meera); 5 messages in `#general`. Local-only passwords |
| 2.3 | `scripts/check-rls.sql` + `db:check-rls`: fails if any `public` table has `relrowsecurity = false`, or if `authenticated`/`anon` hold INSERT/UPDATE/DELETE on any `public` table |
| 2.4 | pgTAP `supabase/tests/`: `rls_enabled.test.sql`; `grants.test.sql`; `rls_messages.test.sql` (Priya reads `#general`, reads 0 rows of `#finance`; Meera reads 0 rows of `#general`); `post_message.test.sql` (member → ok and seq increments; non-member → `not_a_member`; repeat `client_msg_id` → same id); `audit_append_only.test.sql` |
| 2.5 | `pnpm db:types` → commit `src/lib/supabase/database.types.ts` |

**Done when:** `supabase db reset && pnpm db:check-rls && supabase test db` pass locally and in CI's `database` job.

### PR 3 · Auth (≈ 0.5 day)

| Task | Detail |
|---|---|
| 3.1 | `src/lib/supabase/server.ts` (`@supabase/ssr` server client), `browser.ts`, `service.ts` (imports `server-only`; the only reader of the service-role key) |
| 3.2 | `middleware.ts`: refresh session on every request; redirect signed-out users to `/sign-in` (except `/sign-in`, `/api/health`) |
| 3.3 | `src/lib/api/`: `requireUser()` (uses `getUser()`/`getClaims()`), `apiError(code)` using the envelope and codes from `src/lib/contracts/errors.ts`, `Origin` check for mutations, `x-request-id` |
| 3.4 | `POST /api/auth/sign-in` (→ `{ redirectTo }`, `invalid_credentials` on failure) and `POST /api/auth/sign-out` |
| 3.5 | `/sign-in` page (SCR-01 default, submitting, credentials error); after sign-in redirect to `/w/<workspace>/c/<#general>` |
| 3.6 | Tests: unit for `apiError` and contracts; integration `AC-01 · signs in a seed user and sets a session cookie`, `AC-02 · same error for unknown email and wrong password`, `401 unauthenticated without a session` |

**Done when:** a seed user can sign in and out locally; tests pass.

### PR 4 · Messaging vertical (≈ 1 day)

| Task | Detail |
|---|---|
| 4.1 | `src/lib/contracts/`: `PostMessageBody` (Zod: `body` 1–4,000 trimmed, `clientMsgId` uuid, `parentId` null), `Message`, realtime `MessageCreated` event |
| 4.2 | `src/lib/authz/authorize.ts`: `channel.post` → allowed if channel member; `deny('not_a_member')` or `deny('channel_not_found')` |
| 4.3 | `src/lib/audit/writeAudit.ts` (service client insert) |
| 4.4 | `POST /api/channels/[id]/messages`: `requireUser` → Zod → `authorize` → deny: `writeAudit(channel.post_denied)` + 403 → `rpc('post_message')` → 201, or 200 for a repeated `clientMsgId` |
| 4.5 | Page `src/app/w/[workspaceId]/c/[channelId]/page.tsx` (server component): latest 50 top-level messages joined to `profile`, under RLS; passes to client `MessageList` |
| 4.6 | Client: `RealtimeProvider` (calls `supabase.realtime.setAuth()` before joining, `config: { private: true }`); subscribe to `channel:{id}`; on `message.created` fetch by id under RLS and append (dedupe by id) |
| 4.7 | Client `Composer`: Enter sends, Shift+Enter newline; optimistic row keyed by `clientMsgId`, replaced by the 201 response. Failure shows plain "Not sent" (full Retry UI is Slice 2) |
| 4.8 | Minimal styling with tokens only (`bg-surface`, `text-ink`, …); semantic HTML and labels so axe passes |
| 4.9 | Tests: unit `authorize` cases; integration `AC-13 · stores author, channel and timestamp`, `AC-31 · repeated clientMsgId returns the same message` (early guard), `returns 403 not_a_member and writes one audit row` (full AC-14 set in Slice 1) |

**Done when:** two local browsers (Priya, Vikram) see each other's messages in `#general` within a second.

### PR 5 · End-to-end, health and staging (≈ 0.5–1 day)

| Task | Detail |
|---|---|
| 5.1 | `GET /api/health`: `{ ok, db }`, 503 if a trivial query fails |
| 5.2 | Playwright `e2e/skeleton.spec.ts` tagged `@smoke`: `AC-16 · a message posted by Priya appears for Vikram without reload` (two browser contexts); axe scan of `/sign-in` and the channel page at 360 and 1280 px |
| 5.3 | Staging users: `scripts/staging-users.sh` creates or restores Arjun/Priya/Vikram/Meera on staging with a password from your password manager (never from the repo), plus the same workspace, channels and welcome messages. `seed.sql` never runs on staging. *Changed 2026-11-28 by Claude on the owner's behalf (ADR-0016): a shell script over `supabase db query --remote` instead of a TypeScript script on the Auth admin API, so it needs only `supabase link` and no service-role key, and `check:service-role` stays strict for every `.ts` file* |
| 5.4 | First staging deploy via `.github/workflows/deploy-staging.yml` (migrations → image → Lightsail, ADR-0016); fix any secret or region issues |
| 5.5 | Manual check on staging: two browsers, sign in, post, receive; record the delivery time seen |
| 5.6 | Update `infra/README.md` with region and Realtime quotas; update `docs/roadmap.md` M1 with the date |

**Done when:** all three CI jobs are green on `main`, the staging deploy succeeds, and the manual check passes.

---

## 5. Definition of done (M1)

- [ ] Sign in as a seed user on staging (AC-01)
- [ ] Post in `#general`; message stored with author, channel and time (AC-13)
- [ ] A second browser sees it live without reload (AC-16, basic)
- [ ] A direct `POST` as a non-member returns 403 `not_a_member` and writes one audit row
- [ ] RLS on every table; no write grants for `authenticated`; pgTAP green
- [ ] CI jobs `checks`, `database`, `e2e` green on `main`; staging deploy green
- [ ] `/api/health` returns 200 on staging
- [ ] No secrets in the repo; service-role key used only in `src/lib/supabase/service.ts`
- [ ] `infra/README.md` and `docs/roadmap.md` updated

## 6. Risks and how we'll handle them

| Risk | Sign | Response |
|---|---|---|
| Realtime private topics reject the client | Subscribe status `CHANNEL_ERROR` | Check `setAuth()` is called before subscribing, the `realtime.messages` policy, and that the topic string matches `channel:<uuid>` exactly |
| Trigger broadcasts don't arrive | Insert succeeds, no event | Test `realtime.send` from SQL in the local Studio; check the private flag and topic name |
| `supabase start` slow or flaky in CI | Job > 10 min or fails | Cache Docker images; start only needed services (`-x` to exclude e.g. storage, edge runtime) |
| Seeding `auth.users` directly breaks with a CLI upgrade | Seed fails after update | Pin the Supabase CLI version in CI once Slice 0 works |
| Lightsail and Supabase in different regions | Delivery > 1 s on staging | Move one before data matters; record in `infra/README.md` |
| Design tokens not exportable from the artifact | 1.4 blocked | Start with a placeholder `tokens.json` that has the token names from `handoff.md` §1.2; replace when available |

## 7. What Slice 1 inherits

The `/api` handler pattern, `authorize()` with one action, `writeAudit()`, the seed users covering every AC-14 condition, the RLS and pgTAP harness, the two-browser Playwright setup and CI. Slice 1 adds the full role matrix, the AC-14 tests (`docs/trd.md` §5.4), channel preview (`GET /api/channels/:id`), admin join, and live membership changes.
