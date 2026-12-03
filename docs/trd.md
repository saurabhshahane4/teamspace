# teamspace · Technical requirements document

**Version:** 1.0 · **Date:** 22 November 2026 · **Owner:** Engineering
**Sources:** `docs/brd.md` v1.0, `docs/prd.md` v1.2, `docs/decisions.md`, `docs/adr/`, `docs/data-model.md`, `docs/api.md`, `docs/hld.md`

This document turns the PRD into technical requirements: measurable targets, security requirements, how we test, and the order we build in. It links to ADRs rather than repeating them.

---

## 1. Scope

The MVP in PRD §3.2: sign-in and workspaces, invitations, public and private channels, real-time messaging, threads and mentions, presence and typing, read state, audit log. Stretch and out-of-scope items (PRD §3.3, §3.4) are not built.

## 2. Architecture summary

| Area | Decision | ADR |
|---|---|---|
| Stack | Next.js App Router + TypeScript, Supabase (Postgres, Auth, Realtime), one app | 0002 |
| Real-time | Broadcast on private topics, thin events, per-channel sequence catch-up | 0003 |
| Permissions | RLS for reads; writes only via `/api` → `authorize()` → SQL function | 0004 |
| Audit | Append-only `audit_event` | 0005 |
| Auth | Supabase Auth, email and password | 0006 |
| Messages | Tokens for mentions, soft delete, revisions, `client_msg_id` | 0007 |
| Presence and read state | Realtime Presence, client-side away; `last_read_seq` | 0008 |
| Invitations | Own tables, single-use hashed tokens | 0009 |
| Join requests | Any channel member approves; 14-day expiry | 0010 |
| Front end | Tokens pipeline, `next/font`, server and client split | 0011 |
| Responsive and accessibility | 768 / 1024 px; axe in CI | 0012 |
| Hosting | App: Docker image on AWS Lightsail containers. Supabase per environment | 0013, 0016 |

Diagrams and flows: `docs/hld.md`. Tables and policies: `docs/data-model.md`. Endpoints and errors: `docs/api.md`.

---

## 3. Non-functional requirements

| ID | Requirement | Target | How measured | Source |
|---|---|---|---|---|
| NFR-01 | Message delivery | p95 < 1 s from send to render on another client | Synthetic test on staging: 2 clients, 200 messages, timestamps compared; and k6 load run with 500 connected clients before launch | AC-16, BO-3 |
| NFR-02 | Channel open | p95 < 1.5 s to first messages rendered | Playwright trace timing on staging (ADR-0016) | PRD §6 |
| NFR-03 | Availability | 99.5% monthly | Uptime check on `/api/health` every minute | PRD §6 |
| NFR-04 | Reconnect | Banner within 3 s; no gaps or duplicates after reconnect | Playwright: offline → post from another client → online → assert | NFR-Reconnect |
| NFR-05 | Presence | Online/away visible to others within 5 s; dropped connection within 60 s | Playwright with fake timers + two contexts | PRD §6 Presence |
| NFR-06 | Accessibility | WCAG 2.1 AA; zero serious/critical axe violations | axe in Playwright on every state, 360/768/1280 px, both themes; manual keyboard + VoiceOver per slice | BR-10, ADR-0012 |
| NFR-07 | Responsive | Usable 360–1440 px | Playwright screenshots at 360, 768, 1024, 1440 | PRD §6 |
| NFR-08 | Scale | 500 members and 200 channels per workspace | Seeded load workspace on staging | BRD §8 |
| NFR-09 | Auditability | Every permission event in §4.3 has exactly one audit row | Integration tests | BR-09 |
| NFR-10 | Privacy | 0 unauthorised reads or posts in private channels | RLS matrix tests (pgTAP) + API tests on every PR | BO-4 |

---

## 4. Security requirements

### 4.1 Rules that must always hold

| ID | Rule | Enforced by | Verified by |
|---|---|---|---|
| SEC-01 | RLS enabled on every `public` table | Migrations | `pnpm db:check-rls` in CI |
| SEC-02 | `authenticated` has no INSERT/UPDATE/DELETE on app tables; `anon` has nothing | Grants in migration 0001 | pgTAP grant tests |
| SEC-03 | Every `/api` mutation calls `authorize()` before writing | Code review + test | Route test that lists all route files and checks each is covered by an authz test |
| SEC-04 | Service-role key never reaches the browser | Only `src/lib/supabase/service.ts` reads it; `server-only` import | Claude Code hook + CI grep; bundle check in CI |
| SEC-05 | Realtime events carry no message content | Trigger code | pgTAP on trigger payloads |
| SEC-06 | No raw HTML is rendered from message bodies | Renderer escapes; no `dangerouslySetInnerHTML` | Lint rule + unit tests with XSS payloads |
| SEC-07 | Invitation and session secrets stored only as hashes | `token_hash` | Unit test |
| SEC-08 | Mutating requests check `Origin` | Middleware | API test |
| SEC-09 | Secrets never committed | `.gitignore`, `.env.example` only | gitleaks in CI |

### 4.2 Threat notes (to expand before Week 6)

Abuse of the service-role key; RLS policy gaps when a table is added; IDOR on ids in `/api` paths; invitation token leakage via logs or referrers (link page sets `Referrer-Policy: no-referrer`); audit log flooding (shares message rate limit); stale Realtime topic authorization (mitigated by thin events).

### 4.3 Audit events

As listed in ADR-0005. The AC-14 set: `channel.post_denied` (c3) and `channel.admin_joined` (c6).

**Slice 14 (settings).** One row per event, written in the SQL function for a success and by the route handler for a denial. No passwords, tokens or message text in any row.

| Action | Outcome | Target | When |
|---|---|---|---|
| `member.role_changed` | allowed | member | An admin changed someone between member and admin (`metadata.from`, `metadata.to`) |
| `member.deactivated`, `member.reactivated` | allowed | member | An admin deactivated or reactivated someone |
| `member.denied` | denied | member | A non-admin called a member route, or a change was refused (`reason`: `forbidden_role`, `last_admin`, `validation_failed`) |
| `workspace.renamed` | allowed | workspace | An admin renamed it (`metadata.from`, `metadata.to` are names) |
| `workspace.denied` | denied | workspace | A non-admin tried to rename it |
| `account.password_changed` | allowed | account | The person changed their password (one row per workspace they belong to) |
| `account.password_failed` | denied | account | The current password was wrong or the rate limit answered (`reason`: `invalid_credentials`, `rate_limited`) |
| `account.sessions_revoked` | allowed | account | The person signed out their other sessions |

**Slice 15 (invite links, ADR-0022).** Same rules: the function writes a success, the route writes a denial, and no row holds a token or its hash.

| Action | Outcome | Target | When |
|---|---|---|---|
| `invite_link.created` | allowed | channel | An admin created a link (`metadata`: `linkId`, `role`, `expiresAt`, `maxUses`) |
| `invite_link.revoked` | allowed | channel | An admin revoked a link (`metadata`: `linkId`, `invitationsRevoked`) |
| `invite_link.redeemed` | allowed | channel | Someone joined through a link (`metadata`: `linkId`, `via`: `direct` or `invitation`, `joinedWorkspace`) |
| `invite_link.denied` | denied | channel | A non-admin tried to create or revoke a link (`reason`: `forbidden_role`) |
| `invitation.created` | allowed | workspace | Also written for an invitation requested through a link, with `metadata.inviteLinkId`; the email is never written |

**Slice 18 (Unreads and Threads, ADR-0026).** Denials only, written by the route; following, reading and marking unread succeed without a row (they change only the person's own state).

| Action | Outcome | Target | When |
|---|---|---|---|
| `thread.follow_denied` | denied | message | A follow or unfollow was refused (`reason`: `message_not_found`, `validation_failed`; `metadata.operation`) |
| `message.unread_denied` | denied | message | "Mark unread" was refused (`reason`: `message_not_found`, `validation_failed`, `not_a_member`) |

---

## 5. Test strategy

### 5.1 Layers

| Layer | Tool | Owns | Runs |
|---|---|---|---|
| Database | pgTAP via `supabase test db` | RLS for every table × role (§5.3), grants, write functions, triggers and payloads, constraints | Every PR |
| Unit | Vitest | `authorize()` matrix, Zod contracts, mention parsing and rendering, catch-up/gap logic, presence timer, unread maths | Every PR |
| Integration | Vitest against local Supabase | `/api` route handlers end to end (HTTP status, error codes, audit rows), idempotency, rate limits | Every PR |
| End to end | Playwright + `@axe-core/playwright` | Journeys J-01–J-15 per role, realtime with two browser contexts, accessibility, responsive | Every PR (desktop smoke set; the `mobile` and `tablet` projects in full); full set on `main` and `release/**` |
| Performance | k6 + synthetic Playwright on staging | NFR-01, NFR-02, NFR-08 | Nightly on staging; before launch |

### 5.2 Naming and traceability

- Test names start with the AC id and condition: `AC-14 c2 · returns 403 not_a_member for a direct API call`.
- pgTAP files are named by area: `supabase/tests/rls_messages.test.sql`; each assertion's description carries the AC.
- A script (`pnpm trace`) lists every AC in PRD v1.2 and the tests that mention it; CI fails if an MVP AC whose slice is done has no test.

### 5.3 The RLS matrix

Seed users (data-model §9) × tables × operations. For each cell the test asserts rows visible or zero rows / permission denied. Minimum cells for the private-channel model:

| Caller | `#finance` (private, not member) | `#project-x` (private, member/invited) | `#general` (public) |
|---|---|---|---|
| Priya (member) | 0 messages, 0 channel rows | read | read |
| Arjun (admin, not joined) | 0 messages until joined | — | read |
| Meera (guest) | 0 rows; preview → `channel_not_found` | read | **0 rows** |
| Anonymous | nothing | nothing | nothing |

**Direct messages (Slice 9, ADR-0017, AC-44, AC-45).** A DM is a private `channel` of kind `dm` or `group_dm`; the matrix per caller × a DM (`rls_direct_messages.test.sql`, `dm_generic_functions.test.sql`):

| Caller | A DM they're in | A DM they're not in | Start a DM with … |
|---|---|---|---|
| Priya (member, participant) | read, post, react, reply | — | Arjun, Vikram, Meera (shares `#project-x`) |
| Vikram (member, not a participant) | — | 0 rows; `channel_not_found` on read, post, join, add, request, preview | Meera: `channel_not_found` (shares no channel) |
| **Arjun (admin, not a participant)** | — | **0 rows; `channel_not_found` on read, post, join, add himself, be invited, request; no override** | Meera: `channel_not_found` |
| Meera (guest) | read, post (a participant) | 0 rows; `channel_not_found` | Priya only (shares `#project-x`) |
| Anonymous | nothing | nothing | nothing |

**Search (Slice 10, ADR-0018, AC-48).** `search_messages` is a definer function, so its matrix is tested apart: for each caller, with the same word in every message below, the ids it returns equal the ids a plain `select` on `message` returns as that caller (`search.test.sql`):

| Caller | Public channel | Private channel they're in | Private channel they're not in | A DM they're in | A DM they're not in | Deleted, or the old text of an edited message |
|---|---|---|---|---|---|---|
| Member | found | found | **not found** | found | **not found** | never |
| **Admin, not a member** | found | found if a member | **not found** (no override) | found if a participant | **not found** | never |
| Invited guest | **not found** | found (invited) | not found | found if a participant | not found | never |
| Uninvited guest | not found | not found | not found | found if a participant | not found | never |
| A member who left the private channel | found | **not found** from the moment they leave | not found | — | — | never |
| Anonymous | cannot execute the function | | | | | |

**Deactivated members (Slice 14, AC-71).** Tested in `deactivation.test.sql` against the paths of `docs/plans/slice-14.md` §5.1; the control is the same call by an active member.

| Caller | Channels and DMs they were in | A public channel | Search, activity, sidebar, mention and DM candidates | Write functions | Realtime topics | Profiles of others |
|---|---|---|---|---|---|---|
| Active member | read | read | results | allowed | listen | by AC-09 |
| **Deactivated member** | **0 rows** (the other participant of a DM still reads the history) | **0 rows** | **nothing** | **`not_a_member`, `channel_not_found` or `workspace_not_found`** | **cannot listen** | **only their own** |
| Everyone else, about the deactivated member | their messages stay readable and attributed (the name through `profile_select_deactivated`, the label through `workspace_member_deactivated`); they drop out of `mention_candidates`, `find_people`, `dm_candidates`, `may_message` and `start_dm` | | | | | |

**Activity and notifications (Slice 11, AC-51 to AC-54).** `activity_feed` is `security invoker`, so its matrix is the `message` policy's, tested in `activity.test.sql`; the three new tables are `rls_notifications.test.sql`:

| Caller | Mentions, replies and conversation messages they are part of | Items of a private channel they were removed from, or never joined | A conversation they're not in | Another person's mutes and read marks | Another person's do-not-disturb |
|---|---|---|---|---|---|
| Member | listed | **not listed**, count included | not listed | none | seen (teammates) |
| **Admin, not a member** | listed if part of them | **not listed** (no override) | **not listed** | none | seen |
| Invited guest | only in their invited channels and conversations | not listed | not listed | none | only for people they share a channel with |
| Outsider to the workspace | nothing | nothing | nothing | none | none |

**Unreads and Threads (Slice 18, AC-86 to AC-90, ADR-0026).** `unread_conversations`, `followed_threads` and `thread_unread_count` are `security invoker`, so their matrix is the policies' on `channel_member`, `message`, `channel` and `thread_follow`; `unreads_threads.test.sql` asserts each role's rows, and that `followed_threads` returns exactly the caller's own selects. `thread_follows.test.sql` covers the follow rules and the table; `activity_follows.test.sql` covers AC-51 items and `activity.created` following follows:

| Caller | Conversations and threads they are in | A private channel they were removed from, or never joined | A DM they're not in | Another person's follows | Muted conversation |
|---|---|---|---|---|---|
| Member | listed | **not listed** (the follow row stays, hidden by RLS, and returns with access) | not listed | none | Unreads: only with an unseen mention; Threads: listed, not unread |
| **Admin, not a member** | listed if in them | **not listed** (no override) | **not listed** | none | as member |
| Invited guest | only their channels and conversations | not listed | not listed | none | as member |
| Anonymous | cannot execute the functions; no rows of `thread_follow` | | | | |

### 5.4 AC-14 test map

| Condition | Layer | Test |
|---|---|---|
| c1 Composer disabled with reason | E2E | Priya opens `#finance` link → composer disabled, reason text, no messages in DOM |
| c2 Direct API call returns 403 | Integration | `POST /api/channels/finance/messages` as Priya → 403 `not_a_member`, no row inserted; direct Supabase insert → rejected |
| c3 Blocked attempt audited | Integration + pgTAP | Exactly one `audit_event` with `channel.post_denied`, actor Priya, outcome `denied` |
| c4 Invited guest unaffected | Integration + E2E | Meera posts in `#project-x` → 201 and visible to Priya |
| c5 Posting enables on membership | E2E (two contexts) | Priya on the `#finance` page; Vikram (channel member) adds Priya → messages load and composer enables without reload |
| c6 Admin may join and post, logged | Integration + E2E | Arjun joins `#finance` → `channel.admin_joined` row in same transaction; post → 201 |

### 5.5 CI gates (`.github/workflows/ci.yml`)

A pull request merges only when all pass: lint, typecheck, `tokens:check`, `db:check-rls`, gitleaks, pgTAP, unit, integration, Playwright smoke + axe, build. Coverage is reported, not gated; AC traceability is gated (§5.2).

### 5.6 Definition of done (per slice)

1. Every AC in the slice has passing tests at the layer in §5.4 style, named by AC.
2. RLS and grants tests updated for any new table.
3. axe clean; keyboard walk-through and VoiceOver pass recorded in the PR.
4. `docs/` updated if behaviour or contracts changed (spec first).
5. Deployed to staging and smoke-tested there.

---

## 6. Development plan

Slices are vertical: database → API → UI → tests, each deployable. Course weeks are shown where they apply; later slices follow in order. Milestones, sizes and the phases after the MVP are in `docs/roadmap.md`.

| Slice | Goal | ACs | Exit criteria |
|---|---|---|---|
| **0 · Walking skeleton** (Week 3) | Prove the architecture end to end | AC-01 (seed users), AC-13, AC-16 (basic) | Next.js app + Supabase local and staging; migrations 0001–0006 (minimal); sign in as seed user; open `#general`; post; second browser receives it via Realtime; CI green; deployed to staging |
| **1 · Private channel integrity** (Week 4) | The running example, test-first | **AC-14 (1–6)**, AC-07, AC-12, AC-15 | §5.4 tests all pass; RLS matrix §5.3 passes; audit rows verified |
| **2 · Messaging core** | Reliable messaging | AC-16, AC-17, AC-18, AC-19, AC-31, AC-41, NFR-Reconnect | Pagination, edit/delete, idempotent retry, catch-up E2E |
| **3 · Channels** | Create, browse, join, leave, members | AC-05, AC-06, AC-08, AC-10, AC-11, AC-35, AC-37 | SCR-06, SCR-07, SCR-13 complete |
| **4 · Workspaces, invitations, guests** | Bring people in with the right role | AC-02, AC-03, AC-04, AC-09, AC-28, AC-29, AC-30, AC-38, AC-39, AC-40 | Invitation emails on staging; guest RLS matrix |
| **5 · Threads and mentions** | Side discussions and attention | AC-20, AC-21, AC-22, AC-23, AC-36 | Thread panel; mention menu scoped |
| **6 · Presence, typing, unreads** | Know what you've missed | AC-24, AC-25, AC-26, AC-27 | Cross-tab read sync E2E |
| **7 · Join requests** | Request and approve access | AC-32, AC-33, AC-34 | SCR-06 Requests designed and built |
| **8 · Polish** (R2) | Feels good to use | AC-46, AC-47, AC-62, AC-63 | Reactions live across browsers; formatting renderer unit-tested against HTML injection; drafts survive reload |
| **9 · Direct messages** (R2) | Private conversations | AC-42, AC-43, AC-44, AC-45 | RLS matrix extended for DM participants, non-participants, admins and guests; pgTAP shows no admin override |
| **10 · Search** (R2) | Find anything you can read | AC-48, AC-49, AC-50, NFR-Search | ADR for search; RLS-scoped search tests for every role; p95 measured on a seeded 1M-message set |
| **11 · Activity and notifications** (R2) | Never miss what matters | AC-51, AC-52, AC-53, AC-54 | Activity view; notifications E2E with permissions granted; muted and DND states |
| **12 · Files** (R2) | Share screenshots and documents | AC-55, AC-56, AC-57 | ADR for Storage; storage policies tested for non-members; files removed with their message |
| **13 · Profiles, pins, saved** (R2) | Personal and team organisation | AC-58, AC-59, AC-60, AC-61, AC-64 | Status expiry; Saved list drops messages after losing access |
| **14 · Settings** (R2) | One place for preferences; admins manage people | AC-65, AC-66, AC-67, AC-68, AC-69, AC-70, AC-71, AC-72 | ADR for stored theme; role-change and deactivation go through `/api` + `authorize()` with audit rows; last-admin rule tested in pgTAP; deactivated user loses access E2E |
| **15 · Invite links** (after R2) | Bring people into a channel with one link | AC-73, AC-74, AC-75, AC-76, AC-77 | ADR-0022; RLS matrix row for `channel_invite_link` (admins only, hash never selectable); pgTAP for every refusal and for two people racing for the last use; a guest who joined by link sees only that channel; e2e for member, newcomer (email) and revoked-link journeys |
| **16 · Familiar feel: layout** (after R2) | Look like the tools people know | AC-78, AC-79, AC-80, AC-81, AC-82 | No migration; grouping and date-divider rules unit-tested (time zones, day boundaries, spacing modes); action bar keyboard and axe checks; visual e2e at desktop and narrow widths |
| **17 · Sidebar sections** (after R2) | Arrange the sidebar | AC-83, AC-84, AC-85 | New personal tables ship with RLS and pgTAP (a person sees only their own rows; a conversation they lost access to drops out); writes through `/api`; e2e across two tabs |
| **18 · Unreads and Threads** (after R2) | Catch up in one place | AC-86, AC-87, AC-88, AC-89, AC-90 | Views return only what the reader can read now (RLS matrix rows per role); follow rules tested in pgTAP; mark unread syncs across tabs e2e |
| **19 · Composer and timers** (after R2) | Write faster, send later | AC-91, AC-92, AC-93, AC-94 | ADR-0025; the timer posts through the same checks as a normal post (pgTAP: a removed or deactivated author's message isn't posted); reminders dropped after access is lost; composer toolbar and emoji list keyboard and axe checks |
| **20 · Visual polish** (after R2) | Look finished | AC-95, AC-96, AC-97, AC-98, AC-99, AC-100, AC-101, AC-102 | ADR-0027; highlighter unit-tested against HTML injection (as Slice 8's renderer); emoji-only and relative-time rules unit-tested; hover card, toasts and jump bars keyboard and axe checks; reduced-motion e2e; no new readable data (hover card matches SCR-17) |
| **21 · Mobile and responsive** (after R2) | Works on phones and tablets | AC-103, AC-104, AC-105, AC-106, AC-107, AC-108, AC-109 | ADR-0028; long-press, menu-button mark, Enter rule and action-sheet items unit-tested (the sheet reuses the AC-80 menu and its permission filters); Playwright `mobile` (Pixel 7) and `tablet` (iPad Mini) projects, run in full on PRs; no sideways scroll at 360 px for every role; 44 px target check below 768 px; axe at 360, 768 and 1280 px in both themes; manual check on a real iPhone and Android phone; no new readable data |
| **22 · Phone tabs and sign-in** (after R2) | Moves like a phone app; a sign-in that introduces the product | AC-110, AC-111, AC-112, AC-113, AC-114, AC-115, AC-116 | ADR-0029; tab-of-path, Back target, keyboard rule, DM tab count, preview text and time label unit-tested; DM previews read under RLS through the existing embedded read (no migration, no service role; e2e checks a person never sees another conversation's preview); `mobile` project journeys for each tab, Back and the keyboard rule; `openSidebar()` goes to Home below 768 px; sign-in visuals and axe at 360, 768 and 1280 px in both themes (chromium and mobile); manual check on a real iPhone and Android phone |
| **Hardening** (Week 5–6) | Ready for production | NFR-01–NFR-10 | Load test, security review, threat model, runbook, production deploy with rollback drill |

Slice 1 comes before the general messaging work on purpose: it is the course's running example and exercises every layer of the permission model.

---

## 7. Environments and configuration

As in ADR-0013 and `infra/README.md`. Variable names only are listed there; values live in Supabase, AWS Lightsail and GitHub settings.

## 8. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| RLS policy mistake leaks private content | BO-4 | Writes impossible from client; RLS matrix tests on every PR; thin events; review checklist |
| Supabase Realtime quotas lower than needed | AC-16, AC-26 | Check plan limits in Slice 0; 80-topic cap with polling fallback; load test |
| Two permission layers drift apart (`authorize()` vs RLS) | Inconsistent behaviour | Both tested against the same PRD §2.2 matrix fixture |
| Service-role key misuse | Full data access | One module, `server-only`, hook + CI checks |
| Vendor lock-in | Migration cost later | Plain Postgres + SQL migrations; Supabase-specific code isolated in `src/lib/supabase` and `src/lib/realtime` |
| Scope creep from stretch items | Timeline | PRD §3.3 stays out; new behaviour needs an AC first |

## 9. Open items

| Item | Owner | Needed by |
|---|---|---|
| Who may remove someone from a channel (assumed admins only) | Product | Slice 3 |
| Retention of deleted message text in `message_revision` | Security | Before production |
| SCR-06 Requests section and SCR-04 "Request declined" visual design | Design | Slice 7 · specified from existing components in `screens.md` (decided on the owner's behalf, `docs/plans/slice-7.md` D-1); a designer's review is still welcome |
| Prototype breakpoint updated to 768 px | Design | Slice 3 |
| Supabase plan and region; AWS Lightsail region (same) | Engineering | Slice 0 |
| Email provider account (Resend or Postmark) | Engineering | Slice 4 |
