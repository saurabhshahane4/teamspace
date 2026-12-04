# Slice 15 · Invite links — plan

**Milestone:** Phase F, after Release 2 (`docs/roadmap.md` row 15) · **Estimate:** 1 week
**Sources:** `docs/prd.md` v1.4 §2.2, §4.15 (AC-73 to AC-77), §5, `docs/decisions.md` §7 (IL-1 to IL-8), ADR-0022, ADR-0009, ADR-0004, `docs/data-model.md` §4.10, §4.10a, §5, §6, §8, `docs/api.md` §2, §3.6, §3.6a, §4, §5, `docs/screens.md` SCR-06, SCR-14, SCR-18, `docs/trd.md` §4.3, §6

## 1. Goal

> An admin creates a link to one channel and shares it. Anyone already in the workspace who opens it joins the channel at once. A newcomer gets an invitation email through it and lands in the workspace and the channel when they accept. **A link never lets anyone in after it's expired, used up or revoked. It never shows a channel's name to someone holding a bad link. A database read can't rebuild one.**

Exit criteria (`docs/trd.md` §6): every AC-73 to AC-77 condition below has a passing test at the layer named. `pnpm db:check-rls` passes with the new table. `pnpm trace` is green with AC-73 to AC-77 added to `done-acs.json`.

## 2. Scope

| In | Out (later, or no AC) |
|---|---|
| AC-73: `channel_invite_link`, `create_invite_link`, `POST /api/channels/:id/invite-links`, SCR-06 form with the link shown once | Showing a link again; QR codes |
| AC-74: admin list (direct read under RLS), `revoke_invite_link`, `POST /api/invite-links/:id/revoke`, audit rows | Editing a link's limits after creating it |
| AC-75: `invite_link_lookup`, `redeem_invite_link`, `GET /api/invite-links/lookup`, `POST /api/invite-links/redeem`, SCR-18 | Joining several channels with one link (IL-8) |
| AC-76: `request_link_invitation`, `POST /api/invite-links/request`, `invitation.invite_link_id`, `accept_invitation` changes, SCR-18 email form | Self-service sign-up (Q-S4-1 stays closed); restricting a link to an email domain (IL-8) |
| AC-77: `invite_link_not_found` and `invite_link_expired` (`docs/api.md` §2 and `errors.ts`, landed with the spec), deactivated and 500-member refusals, SCR-18 states | Links made by non-admins (IL-8) |

Notes:
- **Two pull requests to `dev`:**
  - **PR 1:** spec only. This plan, PRD v1.4, ADR-0022, the data-model, api, screens, trd and roadmap rows, and the two new error codes.
  - **PR 2:** the slice, with commits in the order tests (seen failing) → database → API → UI.
- **Migration:** `supabase migration new slice15_invite_links`. Today's clock time sorts after `20261129150000`, so no rename is needed. Afterwards run `pnpm db:types` and commit the generated file.
- No new Realtime event. Adding a `channel_member` row already sends `membership.changed`, which opens the channel in the joiner's sidebar (AC-14 (5)).

## 3. Work plan

### 3.1 Database (one migration)

| Task | Detail |
|---|---|
| 1 | `channel_invite_link` with checks (`role` member or guest, `max_uses` 1 to 500, `use_count <= max_uses`), unique `token_hash`, partial index on active links. Same migration: RLS on, admins-only SELECT policy, `revoke select (token_hash)` |
| 2 | `invitation.invite_link_id` (nullable, references the link) |
| 3 | `create_invite_link`, `revoke_invite_link` (also revokes pending link invitations), `invite_link_lookup` |
| 4 | `redeem_invite_link`: lock the link `for update`, re-check that it's active, then branch: already in the channel / in the workspace / new to the workspace. Deactivated people are refused (their row is in `workspace_member_deactivated`). The 500-member cap is checked when joining the workspace |
| 5 | `request_link_invitation`: the quiet cases return `send: false` (already a member, deactivated, a pending admin invitation, or sent within 10 minutes). A pending link invitation is replaced. Rate limits are counted from `invitation` rows that have `invite_link_id` |
| 6 | `accept_invitation` replaced: channel rows for any role; for a link invitation, lock the link, refuse if it's revoked or used up (`invite_link_expired`), count a use, write `invite_link.redeemed` |
| 7 | `EXECUTE` on every new function to `service_role` only (`docs/data-model.md` §5) |

### 3.2 API

| Task | Detail |
|---|---|
| 1 | Contracts in `src/lib/contracts/invite-links.ts`: create body, token (43 base64url characters), request body (email), `InviteLink` |
| 2 | `POST /api/channels/:id/invite-links` and `POST /api/invite-links/:id/revoke`. `authorize()` gains an `invite_link.manage` action (admin of the workspace). A denial writes `invite_link.denied` |
| 3 | `GET /api/invite-links/lookup`, `POST /api/invite-links/redeem`, `POST /api/invite-links/request` (service-role client for the signed-out routes, as the invitation routes do). Tokens come from `crypto.randomBytes(32)` and are hashed with SHA-256 in the route, using the same helper as invitations |
| 4 | `request` sends the existing invitation email (with the SCR-14 link) only when `send` is true. An email failure is logged and still answers 202 (as Q-S4-5) |

### 3.3 UI

| Task | Detail |
|---|---|
| 1 | SCR-06 Settings tab: the "Invite link" section for admins. A client component for the form, Copy, the list and the revoke confirm |
| 2 | SCR-18 `/join/[token]`: a server component that looks the link up, plus a small client component for Join and the email form. Signed out, "Sign in to join" goes to `/sign-in?next=/join/<token>` (the existing `safeNextPath` must allow `/join/`) |
| 3 | SCR-14: the "expired" state also covers `invite_link_expired` |

### 3.4 Tests (written first, seen failing)

pgTAP (`supabase/tests/invite_links.test.sql`):
- `AC-73 c1 · an admin creates a link; a member or guest gets forbidden_role`
- `AC-73 c2 · a direct message or deleted channel gives channel_not_found`
- `AC-73 c3 · role, expiry and max uses outside their sets give validation_failed`
- `AC-74 c1 · only admins can select channel_invite_link, and nobody can select token_hash`
- `AC-74 c2 · revoking stops the link and revokes its pending invitations`
- `AC-74 c3 · create, revoke and redeem each write one audit row with no token`
- `AC-75 c1 · a member joins a private channel by link without a join request; role unchanged`
- `AC-75 c2 · someone already in the channel uses nothing`
- `AC-75 c3 · a guest who joins by link reads that channel and nothing else (RLS matrix row)`
- `AC-76 c1 · a signed-in outsider joins the workspace with the link's role and the channel`
- `AC-76 c2 · request_link_invitation is quiet for members, deactivated people and repeats`
- `AC-76 c3 · accepting a link invitation adds the channel for a member role too, and counts one use`
- `AC-77 c1 · expired and used-up links give invite_link_expired; revoked and unknown give invite_link_not_found`
- `AC-77 c2 · with one use left, two concurrent redeems let exactly one in`
- `AC-77 c3 · a deactivated person is refused; the 500-member cap holds`

Integration (`tests/integration/invite-links.test.ts`): each endpoint's success and every error in `docs/api.md` §3.6a. The signed-out lookup returns no names for a bad link. `request` answers the same 202 body for a member's email and a fresh one.

Unit: contract schemas (token shape, email, limits); `safeNextPath` accepts `/join/<token>`.

Playwright plus axe (`e2e/invite-links.spec.ts`, smoke-tagged where marked):
- `AC-73 c4 · Arjun creates a link and copies it` (@smoke)
- `AC-75 c4 · Vikram opens the link and lands in the private channel` (@smoke)
- `AC-76 c4 · a newcomer requests an invitation, accepts it from the mail catcher, and sees only that channel as a guest`
- `AC-77 c4 · a revoked link shows "This invite link isn't valid."`

## 4. Definition of done (`docs/trd.md` §5.6)

- `pnpm lint && pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `supabase test db`, `pnpm db:check-rls`, `pnpm test:e2e --workers=2`, `pnpm trace` all pass locally and in CI.
- `pnpm db:types` is committed. AC-73 to AC-77 are added to `done-acs.json`.
- `docs/plans/progress.md` gets the slice row. The staging smoke plan gets a step for an invite link.

## 5. Risks

| Risk | Mitigation |
|---|---|
| A forwarded link reaches the wrong person | Guest is the default role; there's an expiry and an optional use limit; revoke takes effect at once and kills pending emails; every use is audited |
| The email form is used to probe who has an account | Same 202 body and timing path for every address; an email goes out only to addresses that can join |
| The email form is used to spam an address | 20 per link per hour (100 since ADR-0030), one per address per link per 10 minutes, plus the workspace invitation limit |
| Two people race for the last use | The link row is locked `for update` in both redeem and accept; pgTAP tests it with two sessions |
| A private channel's name leaks | Lookup returns names only for an active link; tests cover revoked, expired and unknown tokens |

## 6. Questions and decisions

All decided by Claude on the owner's behalf on 2026-12-02 (`docs/decisions.md` §7); the owner saw the plan first.

| # | Question | Decision |
|---|---|---|
| Q-S15-1 | Where do admins manage links? | SCR-06 Settings tab, per channel. A workspace-wide list can come with the audit history screen |
| Q-S15-2 | What if the email already has a pending invitation from an admin? | Leave it as it is and send nothing. Their own invitation already gets them in, and replacing it could change the role an admin chose |
| Q-S15-3 | Does an expired link cancel invitations already emailed through it? | No: those emails keep their own 7-day expiry. Revoking does cancel them, and so does reaching `max_uses` when they're accepted |
| Q-S15-4 | Does an admin who opens a link count a use? | Only if they weren't in the channel; admins could join anyway, so it's recorded like anyone else |
| Q-S15-5 | Should the link list update live for other admins? | No. It re-reads when SCR-06 opens, as the join-request list does |

## 7. Results

Build PR on `feat/invite-links`, 2026-12-02. Local runs (macOS, local Supabase):

| Check | Result |
|---|---|
| `supabase test db` | 58 files, 1,568 tests, pass (new `invite_links.test.sql`: 75; `grants.test.sql` extended for the new table) |
| `pnpm test` | 65 files, 570 tests, pass (new: contracts, `decideInviteLink`) |
| `pnpm test:integration` | 24 files, 297 tests, pass (new `invite-links.test.ts`: 19, including the last-use race) |
| `pnpm test:e2e e2e/invite-links.spec.ts --workers=2` | 4 passed (2 tagged @smoke) |
| `pnpm lint`, `pnpm typecheck`, `pnpm db:check-rls`, `pnpm trace` | pass; AC-73 to AC-77 in `done-acs.json` |

Notes:
- **Test-first:** `invite_links.test.sql` was run against the database before the migration and failed (6 of 75 ran, all failed), then passed after it. The API, unit and e2e tests were written alongside their code rather than run red first.
- **The race (AC-77 c2)** is tested in integration with two real connections, because one pgTAP transaction can't run two sessions at once.
- **Accepting a link invitation** now lands in the link's channel rather than the usual landing page (`POST /api/invitations/accept` returns that channel); SCR-14's form also maps `invite_link_expired` to its expired state.
