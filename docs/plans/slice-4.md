# Slice 4 · Workspaces, invitations, guests — plan

**Milestone:** towards M6, MVP feature-complete (`docs/roadmap.md`) · **Estimate:** 5–6 working days
**Sources:** `docs/trd.md` §5, §6, §9, `docs/prd.md` §2.2, §4.1, §4.2, §4.7 (AC-02, AC-03, AC-04, AC-09, AC-28, AC-29, AC-30, AC-38, AC-39, AC-40), `docs/api.md` §2, §3.1, §3.2, §3.6, §4, §5, `docs/data-model.md` §4.1–§4.3, §4.10, §5, §6, §8, `docs/screens.md` SCR-01, SCR-02, SCR-03, SCR-12, SCR-14, `docs/appflow.md` J-01, J-02, J-14, J-15, ADR-0004, ADR-0005, ADR-0006, ADR-0009, ADR-0011, ADR-0012

## 1. Goal

> People get in with the right role. Someone with no workspace creates one and becomes its admin. An admin invites people by email as members or as guests (a guest names at least one channel). The invitee accepts with a new account, or by signing in when the email already has one. Invitations last 7 days and can be resent. Sign-in lands on the last workspace used, never says which credential was wrong, and a forgotten password can be reset by email without revealing whether the account exists. A guest sees only the channels they were invited to.

Exit criteria (`docs/trd.md` §6): invitation emails on staging; guest RLS matrix.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-04, AC-39: SCR-03 Create workspace; `create_workspace`; `POST /api/workspaces`; sign-in sends a user with no workspace to SCR-03 | Self-service sign-up page (`POST /api/auth/sign-up` exists in api.md, but no screen does; Q-S4-1) |
| AC-03: `POST /api/workspaces/:wsId/open` sets `last_workspace_id`; sign-in lands there | A workspace switcher (no screen defines one; Q-S4-2) |
| AC-02: re-checked at the UI and API layers for invitees and reset (tests from Slice 0 stay) | |
| AC-40: SCR-01 "Forgot password?" state; `POST /api/auth/reset-password` (200 always); set-new-password step; `POST /api/auth/update-password` | A designed set-new-password screen (Q-S4-3) |
| AC-28, AC-29: migration `invitations` (data-model §8 row 0008): `invitation`, `invitation_channel`, RLS, column grants, `create_invitation`; `POST /api/workspaces/:wsId/invitations`; invitation email; SCR-12 Invite people (admin only) | Promoting a member to admin (no AC) |
| AC-30: 7-day expiry, `resend_invitation`, `POST /api/invitations/:id/resend`, SCR-12 pending list with "Expired" and "Resend" | Revoking an invitation from the UI (no AC) |
| AC-38: `GET /api/invitations/lookup`, `POST /api/invitations/accept`, `accept_invitation`; SCR-14 with new-account and "Sign in to accept" paths; no second account | |
| AC-09: guest RLS matrix (pgTAP) over every table a guest can read; guest sidebar e2e; a guest added back to a channel they were invited to (lifts the Slice 1 refusal, Q-S1-2) | Removing a member (Q-S3-3) |
| Email: one sender module used by route handlers; local and CI deliver to the Supabase mail catcher | The provider account and staging SMTP (needs a human, `docs/trd.md` §9) |

Notes:
- The seed already covers a guest (Meera in `#project-x`). Every pgTAP and e2e test that invites, accepts or creates a workspace uses an email or name with a per-test random suffix, so the seed never changes (Slice 3 risk carried over).
- `status = 'expired'` isn't written by a job. An invitation is expired when `status = 'pending' and expires_at <= now()`. `accept_invitation` and `resend_invitation` use that rule, and SCR-12 reads it the same way.
- Tokens are created in the route handler (256-bit, `crypto.randomBytes(32)`, base64url). Only `sha256(token)` reaches SQL (ADR-0009).

---

## 3. Work plan

Six pull requests. Each keeps CI green; tests go in before the code that makes them pass.

### PR 1 · Plan (docs only)

This file, and the Slice 4 rows in `docs/plans/progress.md`.

**Done when:** merged into `dev` with CI green.

### PR 2 · Database

One new migration (`supabase migration new slice4_invitations`); committed migrations are not edited.

| Task | Detail |
|---|---|
| 2.1 | `invitation` and `invitation_channel` as in data-model §4.10: `email` stored lowercase, `role in ('member','guest')`, `unique (workspace_id, email) where status = 'pending'`; RLS (admins of the workspace only); `revoke select (token_hash) on invitation from authenticated` |
| 2.2 | `create_workspace(actor, name)`: name 1–80 after trim (`validation_failed`); inserts `workspace` (`created_by = actor`) and the actor's `workspace_member` row as `admin`; sets `profile.last_workspace_id`. Returns `{ ok, workspace }` |
| 2.3 | `open_workspace(actor, ws)`: actor is a workspace member (else `workspace_not_found`); sets `profile.last_workspace_id`. Backs `POST /api/workspaces/:wsId/open` (Q-S4-4) |
| 2.4 | `create_invitation(actor, ws, email, role, channel_ids, token_hash, request_id?)`: actor is admin (`forbidden_role`); email lowercased; already a workspace member → `already_member`; guest with no channel → `validation_failed`; every channel id is a live channel in the workspace (`validation_failed`); an existing pending (or expired) invitation for that email is revoked first (Q-S4-7); 100 per workspace per hour → `rate_limited`; `invitation.created` audit row. Returns `{ ok, invitation }` without the hash |
| 2.5 | `resend_invitation(actor, invitation, token_hash, request_id?)`: admin of its workspace; pending or expired (accepted or revoked → `invitation_not_found`); old row `revoked`, new row with the same email, role and channels and a fresh 7 days; `invitation.resent` audit row |
| 2.6 | `accept_invitation(user, token_hash, request_id?)`: unknown, revoked or accepted → `invitation_not_found`; expired → `invitation_expired`; the user's auth email must equal the invitation email (`forbidden_role`); 500 members → `limit_reached`; inserts `workspace_member` (role from the invitation) and, for guests, a `channel_member` row per invited channel; marks it accepted; sets `last_workspace_id`; `invitation.accepted` audit row, in one transaction |
| 2.7 | `lookup_invitation(token_hash)`: `{ workspaceName, role, email, accountExists }` or the two error codes; `service_role` only, used by the signed-out lookup route |
| 2.8 | `add_channel_member`: a guest target is allowed when an accepted invitation of theirs named that channel (data-model §5, J-05 X2); otherwise still `forbidden_role` (closes Q-S1-2) |
| 2.9 | Grants: EXECUTE on all new functions for `service_role` only. `pnpm db:types` → commit `database.types.ts` |

pgTAP tests (written first):

| File | Tests |
|---|---|
| `create_workspace.test.sql` | `AC-39 · the creator is the workspace's only admin`; `AC-04 · an empty or 81-character name returns validation_failed`; `AC-03 · creating sets last_workspace_id` |
| `open_workspace.test.sql` | `AC-03 · opening a workspace sets last_workspace_id`; `AC-03 · a non-member gets workspace_not_found and nothing changes` |
| `invitations.test.sql` | `AC-28 · Arjun invites a member; one pending row and an invitation.created audit row`; `AC-28 · Priya (member) gets forbidden_role`; `AC-28 · inviting priya@acme.test returns already_member`; `AC-29 · a guest invitation with no channel returns validation_failed`; `AC-29 · a guest invitation stores its channels`; `AC-30 · expires_at is 7 days after creation`; `AC-30 · resend revokes the old row and issues a new one with a fresh expiry`; `AC-28 · the 101st invitation in an hour returns rate_limited` |
| `accept_invitation.test.sql` | `AC-28 · accepting adds a member with the invited role`; `AC-09 · an accepted guest is a member of the invited channels only`; `AC-30 · an expired invitation returns invitation_expired`; `AC-30 · a revoked (resent) token returns invitation_not_found`; `AC-38 · a used token returns invitation_not_found`; `AC-38 · a user whose email differs gets forbidden_role` |
| `rls_invitations.test.sql` | `AC-28 · Arjun reads his workspace's invitations but never token_hash`; `AC-28 · Priya and Meera read no invitation rows` |
| `rls_guest.test.sql` | `AC-09 ·` one test per table: Meera reads `#project-x` and its messages and members; no row of `#general` or `#finance`; no profile of someone she shares no channel with; no `workspace_member` rows but her own and her channels' people; no invitation rows |
| `add_channel_member.test.sql` (extend) | `AC-08 · a guest invited to #project-x who left can be added back`; `AC-09 · adding Meera to #general returns forbidden_role` |
| `grants.test.sql` (extend) | the new functions are not executable by `anon` or `authenticated` |

**Done when:** `supabase db reset && pnpm db:check-rls && supabase test db` pass in CI's `database` job.

### PR 3 · API: workspaces and auth

| Task | Detail |
|---|---|
| 3.1 | Contracts: `CreateWorkspaceBody` (`{ name }`, trimmed, 1–80), `Workspace`, `ResetPasswordBody` (`{ email }`), `UpdatePasswordBody` (`{ password }`, same rule as sign-in) |
| 3.2 | `POST /api/workspaces` → `rpc('create_workspace')` → 201 `Workspace`. Any signed-in user |
| 3.3 | `POST /api/workspaces/[wsId]/open` → `rpc('open_workspace')` → 204; 404 `workspace_not_found` |
| 3.4 | `POST /api/auth/sign-in` `redirectTo`: last workspace (AC-03), else the create-workspace page (AC-04). `landingPath` updated to match |
| 3.5 | `POST /api/auth/reset-password`: always 200 with the same body, whether or not the email exists, and on Supabase's own rate limit (api.md §5) (AC-40). Redirect URL is `${NEXT_PUBLIC_APP_URL}/auth/callback?next=/reset-password` |
| 3.6 | `POST /api/auth/update-password`: requires the recovery session from the link (`getUser()`); 204; 400 `validation_failed` |
| 3.7 | `authorize()`: `workspace.create` (any signed-in user), `workspace.open` (workspace member); unit tests on the PRD §2.2 fixture |

Integration tests (written first):

| Test | AC |
|---|---|
| `AC-39 · POST /api/workspaces returns 201 and the caller is its admin` | AC-39 |
| `AC-04 · sign-in for a user with no workspace returns redirectTo /workspaces/new` | AC-04 |
| `AC-03 · after opening a second workspace, sign-in returns redirectTo for that workspace` | AC-03 |
| `AC-03 · POST /api/workspaces/:wsId/open for a workspace the caller isn't in returns 404` | AC-03 |
| `AC-40 · reset-password returns the same 200 body for a known and an unknown email` | AC-40 |
| `AC-40 · a reset email reaches the mail catcher for a known email only` | AC-40 |
| `AC-02 · sign-in error body is identical for an unknown email and a wrong password` (exists; re-run) | AC-02 |

**Done when:** all CI jobs green.

### PR 4 · API: invitations and email

| Task | Detail |
|---|---|
| 4.1 | `src/lib/email/`: `sendInvitationEmail({ to, workspaceName, role, link })`, server-only. Local and CI: SMTP to the Supabase mail catcher (enable `local_smtp.smtp_port` in `supabase/config.jsonc`). Staging and production: the provider from `EMAIL_PROVIDER` / `EMAIL_API_KEY` / `EMAIL_FROM` (already in `.env.example`; listed in `infra/README.md`). Plain-text and escaped HTML bodies; the workspace name is never interpolated unescaped |
| 4.2 | Contracts: `CreateInvitationBody` (`{ email, role: "member" \| "guest", channelIds? }`, strict; email lowercased), `Invitation` (no token, no hash), `AcceptInvitationBody` (`{ token, displayName?, password? }`). Error codes `invitation_not_found` (404) and `invitation_expired` (410) are already in api.md §2; add them to `errors.ts` if missing |
| 4.3 | `POST /api/workspaces/[wsId]/invitations` (admin): token → hash → `rpc('create_invitation')` → send email → 201 `Invitation`. A failed send leaves the invitation pending and returns 201 with `emailSent: false` (Q-S4-5) |
| 4.4 | `POST /api/invitations/[id]/resend` (admin) → new token → `rpc('resend_invitation')` → email → 200 `Invitation` |
| 4.5 | `GET /api/invitations/lookup?token=` (signed out allowed) → `rpc('lookup_invitation')` with the service client in a route handler |
| 4.6 | `POST /api/invitations/accept`: existing account → must be signed in as that email (401 otherwise, no account created; AC-38); new account → `displayName` and `password` required (400), the user is created with the Auth admin API with `email_confirm: true`, the `profile` row is created in the same request, then `accept_invitation`, then the user is signed in; 200 `{ redirectTo }` |
| 4.7 | `authorize()`: `invitation.create`, `invitation.resend` (admin only); denials audited (`writeAudit`) per `CLAUDE.md` rule 1 |

Integration tests (written first):

| Test | AC |
|---|---|
| `AC-28 · Arjun invites a member; 201, the email reaches the mail catcher with a /invite/ link` | AC-28 |
| `AC-28 · Priya gets 403 forbidden_role and an audit row` | AC-28 |
| `AC-28 · inviting an existing member returns 409 already_member` | AC-28 |
| `AC-29 · a guest invitation without channelIds returns 400 validation_failed with fields.channelIds` | AC-29 |
| `AC-30 · resend returns 200 and the old link's lookup returns 404 invitation_not_found` | AC-30 |
| `AC-30 · lookup and accept of an expired invitation return 410 invitation_expired` | AC-30 |
| `AC-28 · accept with a new account creates one user, signs them in and redirects to the workspace` | AC-28 |
| `AC-38 · accept for an existing account while signed out returns 401 and creates no user` | AC-38 |
| `AC-38 · accept while signed in as that email adds the membership and no second auth user exists` | AC-38 |
| `AC-09 · an accepted guest's channel list is exactly the invited channels` | AC-09 |

**Done when:** all CI jobs green.

### PR 5 · UI: sign-in, reset and create workspace

| Task | Detail |
|---|---|
| 5.1 | SCR-01 "Forgot password?" link and Reset state: email field; after sending, "If that email has an account, we've sent a reset link." whatever the response |
| 5.2 | `/auth/callback` exchange and `/reset-password`: new password form in the SCR-01 layout (Q-S4-3); on success, sign-in landing |
| 5.3 | SCR-03 at `/workspaces/new`: "You're not in a workspace yet", name field, "Create" disabled until a name, spinner, inline error with "Try again" keeping the name. Success opens the new workspace's SCR-02 Empty state |
| 5.4 | SCR-02 Empty state for an admin gains "Invite people" (J-02 step 4); `/` sends a signed-in user with no workspace to `/workspaces/new` |
| 5.5 | Opening a workspace page calls `open` when it differs from `last_workspace_id` (AC-03) |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-04 · a user with no workspace signs in and sees "You're not in a workspace yet"` | E2E | AC-04 |
| `AC-39 · creating "Northwind" lands in its empty state as admin, with "Invite people"` | E2E | AC-39 |
| `AC-03 · after using a second workspace, signing in again lands there` | E2E | AC-03 |
| `AC-40 · the reset request shows the same message for a known and an unknown email` | E2E | AC-40 |
| `AC-40 · following the emailed link sets a new password that signs in` | E2E (mail catcher) | AC-40 |
| `AC-02 · wrong password shows one message that doesn't say which field` (exists; re-run) | E2E | AC-02 |
| axe on SCR-01 reset, `/reset-password`, SCR-03 (default and error) at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green.

### PR 6 · UI: invite, accept and guests

| Task | Detail |
|---|---|
| 6.1 | Sidebar "Invite people" (admin only) opens SCR-12: multiple emails as chips, Member / Guest segmented control, channel picker for guests ("Send invites" disabled until a channel is picked, with a hint), inline "Already a member" and invalid-email messages per email, spinner, confirmation toast. Narrow → full-screen sheet |
| 6.2 | SCR-12 pending list: email, role, channels, expiry date; "Expired" label and "Resend" (AC-30). A direct read of `invitation` under RLS |
| 6.3 | SCR-14 at `/invite/[token]`: workspace name and role ("You've been invited as a guest"), name and password, "Join workspace" with spinner; Existing account → "Sign in to accept" → SCR-01 and back to accept after sign-in; Expired → "This invitation has expired. Ask an admin to resend it."; Invalid → error with a link to sign in |
| 6.4 | `docs/plans/done-acs.json` gains AC-02, AC-03, AC-04, AC-09, AC-28, AC-29, AC-30, AC-38, AC-39, AC-40 |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-28 · Arjun invites a new member; the invitee opens the emailed link, sets name and password and lands in Acme` | E2E (mail catcher) | AC-28 |
| `AC-29 · choosing Guest disables "Send invites" until a channel is picked` | E2E | AC-29 |
| `AC-09 · an invited guest lands with only #project-x in the sidebar, no Browse and no "+"` | E2E | AC-09 |
| `AC-30 · an expired invitation shows the expired text; Arjun resends it and the new link works` | E2E | AC-30 |
| `AC-38 · Vikram, invited to a second workspace, signs in to accept and still has one account` | E2E | AC-38 |
| `AC-28 · Priya (member) and Meera (guest) see no "Invite people"` | E2E | AC-28 |
| axe on SCR-12 (default, guest, error, sent) and SCR-14 (default, existing account, expired, invalid) at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green; `pnpm trace` passes with the new `done-acs.json`.

### Staging part (needs a human)

Email provider account and domain, staging SMTP for Supabase Auth, `EMAIL_*` secrets, and an invitation sent and accepted on staging (exit criterion). Depends on the Slice 0 staging work.

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-02, AC-03, AC-04, AC-09, AC-28, AC-29, AC-30, AC-38, AC-39, AC-40 have passing tests at the layers above
- [ ] New write functions are `service_role`-only (pgTAP grants) and mirrored by `authorize()` (unit)
- [ ] `token_hash` is never selectable by `authenticated`; tokens never logged or stored in clear
- [ ] Guest RLS matrix passes (pgTAP), and no `anon` access to any table
- [ ] axe clean on SCR-01 reset, SCR-03, SCR-12, SCR-14; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists the Slice 4 ACs
- [ ] Invitation email sent and accepted on staging (needs a human)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| e2e invitations collide on emails or the pending-unique index across workers and reruns | `already_member` or unique violations in unrelated tests | Every invited email carries a random suffix; tests read their own email from the mail catcher by recipient |
| Mail catcher API differs between Supabase CLI versions (Inbucket vs Mailpit) | Email tests can't find the message | One helper in `e2e/support/mail.ts` and `tests/integration/support/`; pin the CLI version in CI |
| Expiry tests need time travel | Slow or flaky AC-30 | Set `expires_at` in the past through `psql` (e2e, as Slice 3 did for `deleted_at`) or the service client (integration) |
| Creating auth users in accept races with the profile insert | Orphan auth user | Create the profile in the same request and delete the auth user if `accept_invitation` fails |
| Reset flow leaks account existence through timing or rate-limit errors | AC-40 fails review | Same body and status for every outcome, including Supabase 429 |
| Guest seed changes break Slice 1–3 specs | Flaky AC-14 / AC-37 | Seed users are never invited or modified; tests create their own invitees |

## 6. Open questions for the owner

| # | Question | Effect on this slice |
|---|---|---|
| Q-S4-1 | api.md §3.1 lists `POST /api/auth/sign-up` for AC-04, but no screen (SCR-01 has no "Create account") and no AC asks for open sign-up. Is self-service sign-up in the MVP? | Not built. Users come from invitations; AC-04 is tested with a user who has no workspace |
| Q-S4-2 | PRD §5 says a user may belong to several workspaces, but no screen switches between them. | No switcher. AC-03 is tested by opening the second workspace by URL; a switcher needs a design and an AC |
| Q-S4-3 | AC-40 needs a "set a new password" step after the emailed link; SCR-01 only defines the request state. | Built in the SCR-01 layout with its components and states (default, submitting, error); design to confirm |
| Q-S4-4 | `POST /api/workspaces/:wsId/open` writes `last_workspace_id`, but data-model §5 lists no write function for it (writes go through `rpc()` only). Its 404 also has no code: api.md §2 defines none for workspaces. | Adds `open_workspace(actor, ws)` with the §5 conventions, and a `workspace_not_found` (404) code added to api.md §2 and `errors.ts` together (`CLAUDE.md` rule 6) in PR 3. data-model §5 to gain the row if accepted |
| Q-S4-5 | If the email provider fails after the invitation row is created, should the API return an error (and roll back) or 201 with the invitation pending so "Resend" can retry? | 201 with `emailSent: false` and a toast "Invitation saved but the email didn't send. Use Resend." until answered |
| Q-S4-6 | SCR-12 takes several emails at once, but `POST /api/workspaces/:wsId/invitations` takes one. | The modal sends one request per email and shows per-email results; no batch endpoint |
| Q-S4-7 | ADR-0009 allows one pending invitation per workspace and email, but nothing says what inviting an email that already has a pending invitation does. api.md §3.6 has no error for it, and an expired invitation still reads `pending` (no job sets `expired`). | `create_invitation` revokes the earlier pending row and issues a new one, as Resend does. The alternative is a 409 `already_invited` code (api.md §2 change) |
| Q-S4-8 | api.md §3.1 gives `POST /api/auth/reset-password` "200 always" but also lists 429 under Errors, and §5 says "429 (UI still shows the same message)". Supabase's reset limit is per email, so a 429 would only ever come back for emails that have an account. | The route answers the same 200 `{ ok: true }` on Supabase's 429 too (PR 3, task 3.5). If 429 should pass through, api.md and the route change together |

## 7. What Slice 5 inherits

Multiple workspaces and `last_workspace_id`, the guest RLS matrix (thread replies and mention candidates must keep passing it), the email module, and the invite and accept flows that bring new users into channels where mentions will reach them.
