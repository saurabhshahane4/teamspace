# Slice 1 · Private channel integrity — plan

**Milestone:** M2 (`docs/roadmap.md`) · **Course week:** 4 · **Estimate:** 3–4 working days
**Sources:** `docs/trd.md` §5.3, §5.4, §6, `docs/prd.md` §2.2 and §4.3, `docs/api.md` §3.3 and §6, `docs/data-model.md` §5–§7, `docs/hld.md` §4.2–§4.4, `docs/screens.md` SCR-04, ADR-0003, ADR-0004, ADR-0005

## 1. Goal

The running example, built test-first:

> A workspace member who isn't in a private channel can't read it or post to it, by any route. The UI says why, the attempt is audited, an invited guest is unaffected, membership granted while the page is open enables posting without a reload, and an admin may join (logged) and then post.

Exit criteria (`docs/trd.md` §6): every §5.4 test passes, the §5.3 RLS matrix passes, and audit rows are verified.

## 2. Scope

| In | Out (later slice) |
|---|---|
| AC-14 conditions 1–6 at the layers in `docs/trd.md` §5.4 | Join requests: "Request to join", pending, declined (Slice 7, AC-32–34) |
| AC-07: a private channel opened by a non-member shows its name and lock only, never messages; guests and outsiders get `channel_not_found` | Browse (SCR-13) and the "never listed in browse" half of AC-07 (Slice 3) |
| AC-12: a sidebar listing every channel the caller belongs to (`sidebar_state`) | Unread and mention counts in the sidebar (Slices 5, 6) |
| AC-15: leaving keeps prior messages attributed | Leave UI in SCR-06 and the full AC-10 set (Slice 3) |
| `GET /api/channels/:id` (`channel_preview`), `POST /api/channels/:id/join` (`join_channel`), `POST /api/channels/:id/members` (`add_channel_member`), `POST /api/channels/:id/leave` (`leave_channel`) | Channel create, topic edit, remove member (Slice 3); public preview from Browse (Slice 3, AC-06) |
| `membership.changed` on `user:{id}` and the client reaction to it (AC-14 (5)) | Catch-up and gap detection (Slice 2) |
| Full §5.3 RLS matrix in pgTAP for the four seed users and anonymous | Invitations, guest onboarding (Slice 4) |

Notes:
- AC-14 (5) is tested the way `docs/trd.md` §5.4 describes it: Vikram adds Priya. That needs `add_channel_member` and its endpoint now; the "Add people" UI and the remaining AC-08 tests come with Slice 3. `docs/hld.md` §4.3 shows the same event arriving through a join-request approval; that path arrives with Slice 7 and reuses this client behaviour.
- AC-15 needs a way to leave, so `leave_channel` and its endpoint land here; the UI to leave is Slice 3.
- The SCR-04 "Non-member, private" state lists a "Request to join" action. Join requests are Slice 7, so Slice 1 renders the state without that action (see §6, open question Q-S1-1).

---

## 3. Work plan

Four pull requests. Each keeps CI green; tests go in before the code that makes them pass.

### PR 1 · Plan (docs only)

This file, and the Slice 1 rows in `docs/plans/progress.md`.

**Done when:** merged into `dev` with CI green.

### PR 2 · Database

One new migration (`supabase migration new slice1_membership`); committed migrations are not edited.

| Task | Detail |
|---|---|
| 2.1 | `channel_preview(actor, channel)` per ADR-0004 A12 and `ChannelView` in `docs/api.md` §3.3: member → full view; workspace member or admin, not in a private channel → `{ id, name, visibility, membership: "none", canJoin }` (admin `canJoin: true`); guest not invited or outsider or deleted → `channel_not_found`. `joinRequest` is always `null` until Slice 7 |
| 2.2 | `join_channel(actor, channel)`: public → member or admin role; private → admin only, else `forbidden_role`; already in → `already_member`; private join inserts `channel.admin_joined` in the same transaction (AC-14 (6)) |
| 2.3 | `add_channel_member(actor, channel, user)`: actor is a channel member (private) or admin; target is a workspace member; a guest target needs a prior invitation to this channel (no invitations yet, so guests are refused with `forbidden_role` until Slice 4); `channel.member_added` audit row |
| 2.4 | `leave_channel(actor, channel)`: deletes the actor's `channel_member` row; `channel.left` audit row; messages keep `author_id` (AC-15) |
| 2.5 | `sidebar_state(ws)` (`security invoker`): the caller's channels with id, name, visibility; unread and mention counts return 0 until Slices 5 and 6 (AC-12) |
| 2.6 | Realtime: listen policy for `user:{uuid}` when `uuid = auth.uid()`; trigger on `channel_member` insert and delete sending `membership.changed {channelId, change, v: 1}` to `user:{user_id}` |
| 2.7 | Grants: EXECUTE on 2.1–2.4 for `service_role` only; `sidebar_state` for `authenticated` |
| 2.8 | `pnpm db:types` → commit `database.types.ts` |

pgTAP tests (written first):

| File | Tests |
|---|---|
| `rls_matrix.test.sql` | The §5.3 matrix: Priya, Arjun, Meera, Vikram and anonymous × `channel`, `channel_member`, `message` on `#finance`, `#project-x`, `#general` (`AC-07`, `AC-09`, `AC-14 c2` names) |
| `channel_preview.test.sql` | `AC-07 · Priya sees #finance name and lock only`; `AC-14 c6 · Arjun's preview of #finance has canJoin and no content`; `AC-07 · Meera gets channel_not_found for #finance`; outsider and deleted → `channel_not_found` |
| `join_channel.test.sql` | `AC-14 c6 · Arjun joins #finance and one channel.admin_joined row is written`; `AC-14 c6 · a member can't join a private channel (forbidden_role, no row)`; after joining, Arjun reads `#finance` messages |
| `add_channel_member.test.sql` | `AC-14 c5 · Vikram adds Priya to #finance; Priya then reads its messages`; non-member actor refused; `channel.member_added` row |
| `leave_channel.test.sql` | `AC-15 · after Priya leaves, her messages keep author_id and her profile stays readable to members`; `channel.left` row |
| `sidebar_state.test.sql` | `AC-12 · Priya's sidebar lists #general and #project-x, not #finance`; `AC-12 · Meera's sidebar lists #project-x only` |
| `realtime.test.sql` (extend) | `AC-14 c5 · adding a member sends one membership.changed to user:{id}`; Priya may listen on `user:{priya}` only |
| `grants.test.sql` (extend) | New functions not executable by `anon` or `authenticated` (except `sidebar_state`) |

**Done when:** `supabase db reset && pnpm db:check-rls && supabase test db` pass in CI's `database` job.

### PR 3 · API

| Task | Detail |
|---|---|
| 3.1 | `src/lib/contracts/channels.ts`: `ChannelView`, `AddMemberBody` (`{ userId }`, strict); `MembershipChanged` in `realtime.ts`; audit actions `channel.admin_joined`, `channel.member_added`, `channel.left` |
| 3.2 | `authorize()`: actions `channel.read`, `channel.join`, `channel.add_member`, `channel.leave` per PRD §2.2; unit-tested against one matrix fixture shared with the pgTAP role cases (`docs/trd.md` §8, two layers drifting) |
| 3.3 | `GET /api/channels/[id]` → `rpc('channel_preview')` → 200 `ChannelView` or 404 |
| 3.4 | `POST /api/channels/[id]/join`, `POST /api/channels/[id]/members`, `POST /api/channels/[id]/leave`: handler order from `CLAUDE.md` rule 1; denials audited with `writeAudit()` |

Integration tests (written first), named per `docs/trd.md` §5.4:

| Test | AC |
|---|---|
| `AC-14 c2 · POST /api/channels/finance/messages as Priya returns 403 not_a_member and inserts nothing` | AC-14 (2) |
| `AC-14 c2 · a direct Supabase insert as Priya is rejected` | AC-14 (2) |
| `AC-14 c2 · Meera posting to #general gets channel_not_found` | AC-14 (2), AC-37 |
| `AC-14 c3 · a blocked post writes exactly one channel.post_denied row (actor Priya, outcome denied)` | AC-14 (3) |
| `AC-14 c4 · Meera posts in #project-x → 201 and Priya can read it` | AC-14 (4) |
| `AC-14 c5 · Vikram adds Priya → 201; Priya's post then returns 201` | AC-14 (5) |
| `AC-14 c6 · Arjun's post before joining returns 403 not_a_member` | AC-14 (6) |
| `AC-14 c6 · Arjun joins #finance → 200 ChannelView and one channel.admin_joined row; post → 201` | AC-14 (6) |
| `AC-07 · GET /api/channels/finance as Priya returns name and lock, no topic or counts` | AC-07 |
| `AC-07 · GET /api/channels/finance as Meera returns 404 channel_not_found` | AC-07, AC-37 |
| `AC-15 · after leaving, Priya's earlier message still shows her as author` | AC-15 |

**Done when:** `pnpm test` and `pnpm test:integration` pass locally or in CI.

### PR 4 · UI and end-to-end

| Task | Detail |
|---|---|
| 4.1 | Channel page reads `ChannelView` first. Member → current view. Non-member, private → header with name and lock, no message list, composer disabled with "You're not a member of #[channel]" (handoff Composer disabled-with-reason). Admin, not joined → same with a "Join channel" button. Guest or unknown → SCR-04 "Not found" state |
| 4.2 | `RealtimeProvider` subscribes to `user:{id}`; on `membership.changed {added}` for the open channel: join `channel:{id}`, load the latest 50 under RLS and enable the composer, with no reload. On `removed`: leave the topic, hide messages, disable the composer |
| 4.3 | Composer: on 403 `not_a_member`, keep the unsent text, refetch `ChannelView` and switch to the non-member state (ADR-0004) |
| 4.4 | Sidebar (SCR-02, minimal): `sidebar_state` list with lock icons (`lucide-react`), active channel marked; tokens only |
| 4.5 | `docs/plans/done-acs.json` gains AC-07, AC-12, AC-14, AC-15 |

End-to-end tests (Playwright, `@smoke`, written first):

| Test | AC |
|---|---|
| `AC-14 c1 · Priya opens the #finance link: composer disabled with the reason, no messages in the DOM` | AC-14 (1), AC-07 |
| `AC-14 c4 · Meera posts in #project-x and Priya sees it` | AC-14 (4) |
| `AC-14 c5 · Priya on #finance; Vikram adds her → messages load and the composer enables without reload` (two contexts; Vikram adds her through `POST /api/channels/:id/members` from his signed-in context, since "Add people" is Slice 3) | AC-14 (5) |
| `AC-14 c6 · Arjun opens #finance, sees "Join channel" and no messages; joins and posts` | AC-14 (6) |
| `AC-12 · Priya's sidebar lists #general and #project-x and not #finance` | AC-12 |
| axe scan of the non-member, admin-not-joined and not-found states at 360 and 1280 px | NFR accessibility |

**Done when:** all CI jobs green; `pnpm trace` passes with the new `done-acs.json`.

---

## 4. Definition of done (M2)

- [ ] All six AC-14 conditions pass at the layers in `docs/trd.md` §5.4
- [ ] §5.3 RLS matrix passes in pgTAP for every seed user and anonymous
- [ ] Exactly one audit row asserted for AC-14 (3) and (6), plus `member_added` and `left`
- [ ] AC-07 (preview part), AC-12 and AC-15 have passing tests
- [ ] New functions EXECUTE-granted to `service_role` only (except `sidebar_state`); `db:check-rls` green
- [ ] axe clean on the new states; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists AC-01, AC-07, AC-12, AC-13, AC-14, AC-15, AC-16
- [ ] Staging deploy and smoke test (needs the Slice 0 staging work, still `needs-human`)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| `membership.changed` arrives before the new membership is visible to RLS | Client refetch returns 0 rows | The trigger fires after insert in the same transaction, so the send is committed with the row; the client still retries the fetch once on an empty result |
| Re-subscribing to `channel:{id}` after being added fails because the socket token is stale | `CHANNEL_ERROR` | Call `realtime.setAuth()` before re-joining, as in Slice 0 |
| `authorize()` and SQL checks drift | A test passes at one layer only | One matrix fixture drives the unit cases; pgTAP covers the same cells |
| Admin join audit written outside the transaction | Audit row without membership or the reverse | Written inside `join_channel`, asserted in pgTAP |

## 6. Open questions for the owner

| # | Question | Effect on this slice |
|---|---|---|
| Q-S1-1 | AC-07 and SCR-04 "Non-member, private" include a "Request to join" action, but join requests are Slice 7 (AC-32). Should Slice 1 show the action at all (hidden, or disabled), or is AC-07 only complete after Slice 7? | Slice 1 renders the state without the action and tests only the name-and-lock part of AC-07. Nothing else depends on the answer |
| Q-S1-2 | `add_channel_member` with a guest target needs "already invited to this channel" (data model §5), but invitations are Slice 4. | Guests are refused as targets until Slice 4. No AC-14 test adds a guest |

## 7. What Slice 2 inherits

`channel_preview` and `ChannelView` for every channel page, the `user:{id}` topic and its subscription, `authorize()` with the channel actions, the full RLS matrix harness, and the two-context Playwright pattern for live membership changes.
