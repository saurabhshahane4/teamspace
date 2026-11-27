# Slice 7 · Join requests — plan

**Milestone:** M6, MVP feature-complete (`docs/roadmap.md`) · **Estimate:** 0.5–1 week (roadmap)
**Sources:** `docs/trd.md` §5, §6, `docs/prd.md` §2.2, §4.2 (AC-32, AC-33, AC-34), §5 (Join request), Q5, `docs/api.md` §2, §3.3, §3.4, §4, §5, §6, `docs/data-model.md` §4.9, §5, §6, §7, `docs/hld.md` §4.3, `docs/screens.md` SCR-04, SCR-06, `docs/handoff.md` (Button, Badge, Composer, §4 SCR-06 row), `docs/appflow.md` J-05 X3, J-07, ADR-0003, ADR-0004, ADR-0005, ADR-0010, ADR-0011, ADR-0012

## 1. Goal

> A workspace member who opens a private channel's link can ask to join it. Any member of the channel sees the request (a count on the header's member button and a "Requests" section at the top of SCR-06, both live) and approves or declines it. Approval adds the requester, whose open channel enables without a reload. A declined requester sees "Your request wasn't approved" and can ask again after 7 days. A request nobody answers expires after 14 days.

Exit criteria (`docs/trd.md` §6): SCR-06 Requests designed and built.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-32: `request_join`; `POST /api/channels/:id/join-requests`; one pending request per person and channel (`unique … where status = 'pending'`); SCR-04 "Request to join" and "Request pending" for workspace members (not guests, who keep the 404 of AC-37; admins keep "Join channel", ADR-0010) | Cancelling your own request from the UI (`cancelled` is used only when the requester joins by another path, Q-S7-5) |
| AC-33: `decide_join_request`; `POST /api/join-requests/:id/approve` and `/decline`; any channel member who isn't a guest decides (PRD §2.2); approval goes through `add_channel_member`, so `channel.member_added` is written and `membership.changed` fires (AC-14 (5)); SCR-06 "Requests (n)" with Approve / Decline; the pending count on the header's member button; both live from `join_request.created`; the requester's page follows `join_request.decided`; SCR-04 "Your request wasn't approved" with the date they can ask again; `request_cooldown` for 7 days after a decline | Notifications outside the UI (email, a notification centre: ADR-0010 says UI only) |
| AC-34: a pending request past `expires_at` (14 days) counts as expired everywhere: left out of lists and counts, `decide_join_request` answers 410 `join_request_expired`, a new request is allowed. Stored status flips to `expired` lazily in the write functions | A `pg_cron` sweep (pg_cron isn't enabled in `supabase/config.jsonc` or any migration, so no new infrastructure: Q-S7-9) |
| Audit: every create, approve and decline, allowed or denied (ADR-0005, ADR-0010) | Remove member (no AC, Q-S3-3) |

Notes:
- **Tests own their data.** Each e2e and integration test makes its own private channel, and the requester is a user made for that test (`e2e/support/users.ts` `createUser`, `tests/integration/support/users.ts`), because requests are rate limited to 10 per user per hour (api.md §5) and a decline blocks the requester for 7 days. Seed users stay as they are; no test requests to join `#finance` (AC-07's exact `ChannelView` test expects `joinRequest: null` there).
- **Time travel goes through SQL.** Expiry (14 days) and cooldown (7 days) are tested by moving `expires_at` / `decided_at` into the past with the service role (integration), `psql` (e2e) or plain SQL (pgTAP), never by waiting.
- **Every new e2e test is tagged `@smoke`.** CI runs `--grep @smoke` on pull requests; like every existing spec, the new `describe` blocks carry the tag, so the whole suite runs on every PR.

---

## 3. Work plan

Five pull requests. Each keeps CI green; tests go in before the code that makes them pass, and each PR's failing tests are pushed first and seen red on CI (the "red check").

### PR 1 · Plan (docs only)

This file; the Slice 7 rows in `docs/plans/progress.md`; the design and contract gaps filled in the spec (§6): `docs/screens.md` SCR-04 and SCR-06, `docs/handoff.md` §3 and §4, `docs/api.md` §3.3–§3.4, `docs/data-model.md` §4.9, §5, §6.

**Done when:** merged into `dev` with CI green.

### PR 2 · Database

One new migration (`supabase migration new slice7_join_requests`, sorting after every Slice 6 migration); committed migrations are not edited.

| Task | Detail |
|---|---|
| 2.1 | `join_request_status` enum and the `join_request` table (data-model §4.9): `channel_id` and `workspace_id` cascade with their parents, `requester_id` / `decided_by` reference `profile`, `expires_at` default `now() + 14 days`. `unique (channel_id, requester_id) where status = 'pending'` (AC-32); indexes `(channel_id) where status = 'pending'` (lists, counts) and `(requester_id, created_at desc)` (rate limit, cooldown) |
| 2.2 | RLS in the same migration: SELECT for `requester_id = auth.uid()`, or a channel member whose workspace role isn't `guest` (Q-S7-1). Grants: SELECT only for `authenticated`, nothing for `anon` |
| 2.3 | `request_join(actor, channel, request_id)`: channel exists and isn't deleted; actor's role member or admin (guest or outsider → `channel_not_found`); private (public → `forbidden_role`, Q-S7-12); not a member (`already_member`); flips the actor's own pending-but-past-`expires_at` row to `expired`; no pending row (`request_pending`); last decline at least 7 days ago (`request_cooldown` with `retryAfter` seconds); at most 10 requests in the last hour (`rate_limited` with `retryAfter`, Q-S7-10). Inserts and audits `join_request.created` (target the channel). Returns `{ ok: true, joinRequest }` |
| 2.4 | `decide_join_request(actor, request, approve, request_id)`: request exists (`join_request_not_found`); actor in the workspace and, for a guest, in the channel (else `join_request_not_found`); actor a channel member (`not_a_member`) and not a guest (`forbidden_role`); status `pending` (else `join_request_not_found`, "already decided"); not past `expires_at` (else flips it to `expired` and returns `join_request_expired`). Approve: status `approved`, then `add_channel_member(actor, channel, requester)` (writes `channel.member_added`, the trigger sends `membership.changed`); audits `join_request.approved`. Decline: status `declined`; audits `join_request.declined`. Both set `decided_by`, `decided_at`. A requester who has left the workspace makes the request `cancelled` and `join_request_not_found` |
| 2.5 | Triggers (data-model §7.2, ids only): insert → `join_request.created { requestId }` on `channel:{channel_id}`; update of `status` → `join_request.decided { requestId, channelId, status }` on `user:{requester_id}` |
| 2.6 | Trigger on `channel_member` insert: a pending request of the new member for that channel becomes `cancelled` (Q-S7-5: added through "Add people" or an admin's join) |
| 2.7 | `private.channel_view`: a non-guest member of a private channel gets `pendingRequests` (pending, not past `expires_at`, Q-S7-4); a non-member member or admin of a private channel gets `joinRequest`: `{ status: "pending" }`, `{ status: "declined", retryAfter }` within 7 days of a decline, else `null` |
| 2.8 | `private.join_request_json(id)`: the `JoinRequest` of api.md §3.4 (Q-S7-3), status `expired` when pending past `expires_at`. Write functions EXECUTE for `service_role` only. `pnpm db:types` → commit `database.types.ts` |

pgTAP tests (written first):

| File | Tests |
|---|---|
| `join_requests.test.sql` | `AC-32 · request_join creates one pending request and audits join_request.created`; `AC-32 · a second request while one is pending gets request_pending`; `AC-32 · a guest gets channel_not_found and an outsider too`; `AC-32 · a channel member gets already_member`; `AC-32 · a public channel gets forbidden_role`; `AC-32 · the 11th request in an hour gets rate_limited`; `AC-33 · approve adds the requester through add_channel_member and audits join_request.approved and channel.member_added`; `AC-33 · decline sets declined, decided_by and decided_at and audits join_request.declined`; `AC-33 · a request within 7 days of a decline gets request_cooldown with retryAfter`; `AC-33 · 7 days after a decline the requester may ask again`; `AC-33 · a non-member gets not_a_member, a guest member forbidden_role, a decided request join_request_not_found`; `AC-34 · deciding a request past expires_at gets join_request_expired and flips it to expired`; `AC-34 · a request past expires_at doesn't block a new one`; `AC-33 · joining by another path cancels the pending request` |
| `join_request_events.test.sql` | `AC-33 · a new request sends join_request.created to channel:{id} with requestId only`; `AC-33 · a decision sends join_request.decided to user:{requester} with requestId, channelId and status only`; `AC-14 c5 · approval sends membership.changed added to the requester` |
| `rls_join_requests.test.sql` | `AC-33 · a channel member reads the channel's requests`; `AC-32 · the requester reads their own request`; `AC-33 · a workspace member who isn't in the channel reads none`; `AC-33 · a guest in the channel reads none (Q-S7-1)`; `AC-33 · an outsider reads none` |
| `channel_preview.test.sql` (extend) | `AC-32 · a pending request shows as joinRequest pending`; `AC-33 · a decline shows as joinRequest declined with retryAfter`; `AC-33 · the channel's members see pendingRequests`; `AC-34 · an expired request counts in neither` |
| `grants.test.sql` (extend) | `join_request` in `tables_are`; SELECT only for `authenticated`, nothing for `anon`; `request_join` and `decide_join_request` not executable by `anon` or `authenticated` |

**Done when:** `supabase db reset && pnpm db:check-rls && supabase test db` pass in CI's `database` job.

### PR 3 · API and contracts

| Task | Detail |
|---|---|
| 3.1 | `POST /api/channels/:id/join-requests` → 201 `JoinRequest`: `requireUser()` → (no body) → `authorize()` action `channel.request_join` (ADR-0004's name) → on deny `writeAudit(join_request.created, denied)` + `apiError()` → `rpc('request_join')`. Refusals from the function (`request_pending`, `request_cooldown`, `rate_limited`) are audited the same way (Q-S7-8); `retryAfter` passes through |
| 3.2 | `POST /api/join-requests/:id/approve` and `/decline` → 200 `JoinRequest`: `requireUser()` → id (not a uuid → 404 `join_request_not_found`) → `authorizeJoinRequest()` → on deny `writeAudit(join_request.approved|declined, denied)` → `rpc('decide_join_request')`; refusals from the function audited too. Outsiders aren't audited (no workspace) |
| 3.3 | `authorize()`: `channel.request_join` (member or admin, private, not a member) and a pure `decideJoinRequest()` mirroring 2.4; matrix unit tests |
| 3.4 | Contracts: `JoinRequest`, `ChannelView.pendingRequests`; Realtime `JoinRequestCreated`, `JoinRequestDecided` with key-only parsers (the Slice 5 `parseMentionCreated` lesson) |
| 3.5 | `accessOf()` gains the SCR-04 states `can-request`, `request-pending`, `request-declined` (with the date they can ask again from `retryAfter`) |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-32 · a member's POST /join-requests returns 201 JoinRequest pending and writes one join_request.created row` | Integration | AC-32 |
| `AC-32 · a second POST returns 409 request_pending, audited as denied` | Integration | AC-32 |
| `AC-32 · Meera (guest) gets 404 channel_not_found; a channel member 409 already_member; a public channel 403 forbidden_role` | Integration | AC-32, AC-37 |
| `AC-32 · the 11th request in an hour returns 429 rate_limited with retryAfter` | Integration | AC-32 |
| `AC-33 · a channel member approves → 200 approved; the requester is a member and reads messages; join_request.approved and channel.member_added rows` | Integration | AC-33, AC-14 (5) |
| `AC-33 · decline → 200 declined; GET /channels/:id shows joinRequest declined; asking again returns 409 request_cooldown with retryAfter about 7 days` | Integration | AC-33 |
| `AC-33 · after 7 days (decided_at moved back) the requester may ask again` | Integration | AC-33 |
| `AC-33 · a workspace member outside the channel gets 403 not_a_member, audited; an already decided request 404 join_request_not_found` | Integration | AC-33 |
| `AC-34 · approving a request past expires_at returns 410 join_request_expired; the requester may ask again; pendingRequests leaves it out` | Integration | AC-34 |
| `AC-33 · authorize() channel.request_join and decideJoinRequest follow PRD §2.2` | Unit | AC-32, AC-33 |
| `AC-33 · join_request.created and join_request.decided parse with Realtime's id and reject message content` | Unit | AC-33 |
| `AC-32 · accessOf gives Request to join, Request pending and declined-with-date states` | Unit | AC-32, AC-33 |

**Done when:** all CI jobs green.

### PR 4 · UI: requester side (SCR-04)

| Task | Detail |
|---|---|
| 4.1 | DisabledComposer (handoff "disabled-with-reason": reason, detail line, one action): "Request to join" (primary); "Request pending" (disabled, with "A channel member needs to approve it."); declined: "Your request wasn't approved" with "You can ask again on {date}." and no action. Admins keep "Join channel"; guests keep "not found" |
| 4.2 | Clicking posts the request; 201 or 409 re-reads `ChannelView`; 429 shows "Too many requests. Try again shortly." under the reason; network failure "Couldn't send your request. Try again." |
| 4.3 | `join_request.decided` on `user:{id}` for this channel re-reads `ChannelView` (declined shows at once; approved also arrives as `membership.changed`, which loads messages and enables the composer: AC-14 (5)) |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-32 · a member opens a private channel's link, clicks Request to join and sees Request pending, also after a reload` | E2E | AC-32 |
| `AC-33 · a declined requester sees "Your request wasn't approved" with the date they can ask again` (declined through the API) | E2E | AC-33 |
| `AC-33 · 7 days after the decline "Request to join" is back` (`decided_at` moved back with SQL) | E2E | AC-33 |
| `AC-34 · after 14 days without a decision "Request to join" is back` (`expires_at` moved back) | E2E | AC-34 |
| `AC-32 · an admin sees Join channel and a guest the not-found state, never Request to join` | E2E | AC-32, AC-14 (6), AC-37 |
| axe on SCR-04 request, pending and declined states at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green.

### PR 5 · UI: approver side (SCR-06) and the live approval

| Task | Detail |
|---|---|
| 5.1 | Header member button: "n members" plus a count badge (the sidebar's unread Badge: `badge-bg` fill, `on-accent` text) when `pendingRequests > 0`; accessible name "n members, m join requests" |
| 5.2 | SCR-06 "Requests (n)" at the top of the Members tab for non-guest members of private channels: rows like the member list (avatar, name, request date), Approve (primary, small) and Decline (secondary, small); toast "Approved Priya" / "Declined Priya"; 410 → "This request has expired." and 404 → "This request was already handled.", then the list re-reads; loading and error states as the member list |
| 5.3 | Live: `join_request.created` on the open channel's topic re-reads `ChannelView` (count) and, with SCR-06 open, the list. Opening SCR-06 re-reads both (Q-S7-17) |
| 5.4 | Design token `size-control-sm` (30 px, handoff Button sm) in `design/tokens.json`, `pnpm tokens` (Q-S7-15) |
| 5.5 | `docs/plans/done-acs.json` gains AC-32, AC-33, AC-34 |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-33 · a member with the channel open sees the header count and Requests (1) appear live when someone asks` | E2E (two contexts) | AC-33 |
| `AC-33 · approval: the requester's open channel loads messages and enables the composer without a reload` (exit criterion with AC-14 (5)) | E2E (two contexts) | AC-33, AC-14 (5) |
| `AC-33 · decline removes the request from the list, and the requester's open page shows "Your request wasn't approved"` | E2E (two contexts) | AC-33 |
| `AC-34 · an expired request isn't listed and isn't counted` | E2E | AC-34 |
| `AC-33 · a guest member sees no Requests section` | E2E | AC-33 |
| axe on SCR-06 with the Requests section and the header count at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green; `pnpm trace` passes with the new `done-acs.json`.

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-32, AC-33, AC-34 have passing tests at the layers above
- [ ] `join_request` ships with RLS, SELECT-only grants and pgTAP in one migration; `db:check-rls` passes
- [ ] `request_join` and `decide_join_request` are `service_role`-only (pgTAP grants) and mirrored by `authorize()` (unit)
- [ ] Events stay ids only (`join_request.created`, `join_request.decided`)
- [ ] Every create, approve and decline is audited, allowed and denied
- [ ] axe clean on SCR-04's request states and SCR-06 with Requests; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists the Slice 7 ACs
- [ ] Deployed to staging and smoke-tested there (needs a human; Slice 0 staging work)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| Rate limit (10 an hour) or the 7-day cooldown hits seed users across test runs | 429 or 409 `request_cooldown` in unrelated tests | Requesters are users made per test; pgTAP runs in a rolled-back transaction |
| A request stays pending in the unique index after it expired | 409 `request_pending` for a request nobody can see | `request_join` flips the actor's own expired row before checking (AC-34); pgTAP covers it |
| Another worker's page or test decides a shared channel's request | Flaky counts | Every test makes its own channel |
| The approver's header count goes stale when another member decides (no event reaches the other members: `join_request.decided` goes to the requester only) | Count too high until SCR-06 opens | Opening SCR-06 re-reads the list and the count; deciding a request someone already decided gives 404 and a re-read (Q-S7-17) |
| `useChannelTopic` gains an event, and the topic is shared with the sidebar's unread listener (Slice 6) | Duplicate or missed events | The channel screen's listener handles `join_request.created`; the sidebar keeps `message.created` only |
| Conflicts with Slice 6 PR 5, which also edits `channel-screen.tsx` and `members-dialog.tsx` | Rebase conflicts | Rebase on `dev` before each PR; keep Slice 7's changes in their own components (`join-requests.tsx`) where possible |

## 6. Questions and decisions

The owner delegated these on 2026-11-28: **decided by Claude on the owner's behalf, 2026-11-28.** Where the answer sharpened the spec, the spec changed in this pull request; the "Spec" column says where.

| # | Question | Decision | Spec |
|---|---|---|---|
| D-1 | The SCR-06 Requests section and SCR-04's request states had no visual design (trd §9, handoff §4). Block on design? | Not a blocker. Specified in `screens.md` with existing components and tokens: request rows match the member list rows; Approve is a small primary button, Decline a small secondary one; SCR-04's states are the Composer's "disabled-with-reason" | `screens.md` SCR-04, SCR-06; `handoff.md` §3, §4 |
| D-2 | SCR-04 for a workspace member opening a private channel they aren't in | "Request to join" → "Request pending" (disabled) → "Your request wasn't approved" with the date they can ask again (decline + 7 days). Admins see "Join channel" (ADR-0010). Guests still get 404 | `screens.md` SCR-04 |
| D-3 | Expiry without a background job (AC-34) | A pending request past `expires_at` is expired everywhere: lists and counts leave it out, deciding it is 410, a new request is allowed. `request_join` and `decide_join_request` flip the stored status lazily | `data-model.md` §4.9 |
| D-4 | Approval path | Through `add_channel_member`, so `membership.changed` fires and the requester's open channel enables without reload (AC-14 (5)) | — (data-model §5 as written) |
| D-5 | Live updates | Header count and Requests section follow `join_request.created` (refetch under RLS, ids only); the requester follows `join_request.decided` on `user:{id}` | — (api.md §6 as written) |
| D-6 | Audit | Every create, approve and decline, including denials (ADR-0005) | Q-S7-8 |
| Q-S7-1 | data-model §6 lets every channel member read `join_request`, guests included; but guests can't approve (PRD §2.2) and only see people they share a channel with (AC-09), and a requester isn't in the channel | RLS: the requester, or a channel member whose workspace role isn't `guest`. Guests see no Requests section and no count | `data-model.md` §6 |
| Q-S7-2 | api.md §3.4 lists 403 `forbidden_role` for a guest's request, while ADR-0010 and ADR-0004 A12 give guests 404 | Guests and outsiders get 404 `channel_not_found` (as for every other channel action they can't see) | `api.md` §3.4 |
| Q-S7-3 | `JoinRequest` (the response of §3.4) has no defined shape | `{ id, channelId, requesterId, status, createdAt, expiresAt, decidedAt, decidedBy }`; `status` reads `expired` for a pending request past `expires_at` | `api.md` §3.4 |
| Q-S7-4 | Where does the header's pending count come from? | `ChannelView.pendingRequests` for non-guest members of private channels, counted in SQL with the database clock, so expiry is exact | `api.md` §3.3 |
| Q-S7-5 | A requester added through "Add people" (J-07 step 5 allows it) or by an admin's join still has a pending request | A trigger on `channel_member` insert marks it `cancelled`, so it leaves the list and can't be approved twice | `data-model.md` §4.9 |
| Q-S7-6 | `request_join` / `decide_join_request` have no request id for audit rows | Both take `p_request_id text default null`, as the Slice 1 functions do | `data-model.md` §5 |
| Q-S7-7 | api.md lets admins call `POST /join-requests`; the UI offers them "Join channel" | The API allows members and admins (data-model §5); the UI shows admins "Join channel" only | — |
| Q-S7-8 | Which refusals are audited, and with which target? ADR-0005's `target_type` list has no join request | `authorize()` denials and the write functions' refusals (`request_pending`, `request_cooldown`, `rate_limited`, `join_request_not_found`, `join_request_expired`) are written with outcome `denied` and the code as reason; outsiders aren't (no workspace). Create targets the channel; approve and decline target the requester (`member`), with `metadata.joinRequestId` | — |
| Q-S7-9 | data-model §4.9 mentions a daily `pg_cron` job | pg_cron isn't enabled (`supabase/config.jsonc`, migrations), so no job: expiry is lazy only (D-3) | `data-model.md` §4.9, §8 |
| Q-S7-10 | What does the rate limit count? | Every request the user created in the last hour, whatever its status; the 11th is 429 `rate_limited` with `retryAfter` | `api.md` §5 |
| Q-S7-11 | When does the 7-day cooldown start, and what does `retryAfter` mean for it? | From the latest decline's `decided_at`; `retryAfter` is the seconds until then + 7 days; the UI shows that date | `api.md` §3.3 |
| Q-S7-12 | A request on a public channel | 403 `forbidden_role`: anyone who may request may simply join | `api.md` §3.4 |
| Q-S7-13 | `join_request.decided` fires on every status change, so also for `expired` and `cancelled` | Kept (data-model §7.2 as written); the client re-reads `ChannelView` for any of them | — |
| Q-S7-14 | Can a guest who is a channel member decide? | No (PRD §2.2 "Approve or decline a join request: Guest — No"): 403 `forbidden_role` | — |
| Q-S7-15 | handoff names a 30 px small button, but `design/tokens.json` has no such size | New token `size-control-sm` (30, "Button height (sm)") | `design/tokens.json` (PR 5) |
| Q-S7-16 | Order and time on request rows | Oldest first; the request's date and time in the viewer's locale ("28 Nov, 14:05") | `screens.md` SCR-06 |
| Q-S7-17 | Other members' counts when someone decides (no event reaches them) | Not live (ADR-0010 makes only `join_request.created` live for approvers); opening SCR-06 re-reads the list and the count, and deciding an already decided request answers 404 and re-reads | `screens.md` SCR-06 |

## 7. After this slice

Every MVP AC has a slice. M6 is met when AC-01–AC-41 all have passing tests and `pnpm trace` is green, which also needs Slice 6's AC-24 and AC-25 (blocked on Q-S6-9).
