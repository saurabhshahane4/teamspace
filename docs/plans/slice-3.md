# Slice 3 · Channels — plan

**Milestone:** towards M6, MVP feature-complete (`docs/roadmap.md`) · **Estimate:** 4–5 working days
**Sources:** `docs/trd.md` §5, §6, §9, `docs/prd.md` §2.2 and §4.2 (AC-05, AC-06, AC-08, AC-10, AC-11, AC-35, AC-37), `docs/api.md` §2, §3.3, §4, `docs/data-model.md` §4.4, §4.5, §5, §6, `docs/screens.md` SCR-02, SCR-04, SCR-06, SCR-07, SCR-13, `docs/handoff.md` §2, §4, §5, ADR-0004, ADR-0005, ADR-0011, ADR-0012

## 1. Goal

> Members shape their own channel list: they create public or private channels with a valid, unique name, browse and preview public channels and join them, see each channel's name, privacy, topic and member count, add colleagues to private channels they're in, and leave any channel, including their last one. Guests can do none of the browsing or creating, and every channel someone can't see reads the same "This channel doesn't exist or you can't see it."

Exit criteria (`docs/trd.md` §6): SCR-06, SCR-07 and SCR-13 complete.

## 2. Scope

| In | Out (later slice) |
|---|---|
| AC-05: `create_channel` and `POST /api/workspaces/:wsId/channels`; creator becomes a member; SCR-07 Create channel; "+" in the sidebar | Creating a workspace (AC-04, Slice 4) |
| AC-35: name rule (1–80, `a-z 0-9 _ -`), case-insensitive uniqueness → 409 `channel_name_taken`; invalid → 400 `validation_failed` with `fields.name`; 200-channel cap → 409 `limit_reached` | Renaming a channel (no AC) |
| AC-06: SCR-13 Browse (public channels, alphabetical, filter, "Joined" or "Join"); public preview from Browse (SCR-04 "public preview") and Join; guests can't open Browse | "Request to join" on private channels (AC-32–34, Slice 7) |
| AC-07 (browse half): private channels are never listed in Browse | |
| AC-08: SCR-06 "Add people" (search workspace members; existing members shown "In channel"); remaining API cases (409 `already_member`, non-member 403) | Adding a guest (needs invitations, Slice 4; Q-S1-2) |
| AC-10: SCR-06 "Leave channel" with the confirm dialog (private warns "You'll need to be added again to return"); after leaving the last channel, SCR-02 Empty state | Removing someone else (J-07 X6; no AC, see Q-S3-3) |
| AC-11: channel header shows name, privacy, topic and member count; SCR-06 Members tab lists members; Settings tab edits the topic (`update_channel_topic`, `PATCH /api/channels/:id`) | Presence dots in the member list (AC-24, Slice 6); join requests section (Slice 7) |
| AC-37: one "This channel doesn't exist or you can't see it." for a deleted channel, a wrong link and a guest's uninvited channel, at the UI layer (API and pgTAP cases exist from Slice 1) | Deleting a channel (no endpoint in api.md §3.3; tests set `deleted_at` directly) |

Notes:
- `membership.changed` already fires on every `channel_member` insert and delete (Slice 1), so creating a channel, joining from Browse, being added and leaving all update the sidebar through the existing `user:{id}` subscription. Slice 3 makes the sidebar list react to it.
- Browse and the member list are direct reads under RLS (api.md §4). No new read helper is added: Browse reads `channel` with an embedded `channel_member(count)` and the caller's own memberships.
- The SCR-06 "Member, public channel: no Add people" variant matches the Slice 1 refusal of members adding to public channels (`forbidden_role`), so that refusal stays.

---

## 3. Work plan

Five pull requests. Each keeps CI green; tests go in before the code that makes them pass.

### PR 1 · Plan (docs only)

This file, and the Slice 3 rows in `docs/plans/progress.md`.

**Done when:** merged into `dev` with CI green.

### PR 2 · Database

One new migration (`supabase migration new slice3_channels`); committed migrations are not edited.

| Task | Detail |
|---|---|
| 2.1 | `create_channel(actor, ws, name, visibility, topic?, request_id?)`: actor's role is member or admin (guest → `forbidden_role`, outsider → `forbidden_role`); name lowercased then checked against `^[a-z0-9_-]{1,80}$` (`validation_failed`); taken in the workspace among live and deleted channels (the unique constraint covers both) → `channel_name_taken`; 200 live channels → `limit_reached`; topic ≤ 250. Inserts the channel and the creator's `channel_member` row; `channel.created` audit row in the same transaction. Returns `{ ok, channel }` |
| 2.2 | `update_channel_topic(actor, channel, topic)`: channel member (admins too, once joined); topic ≤ 250 (`validation_failed`); empty string clears it; a workspace member who isn't in the channel → `not_a_member`; a guest or outsider who can't see it → `channel_not_found` (same split as `add_channel_member`). Returns `{ ok, channel }`. Guests: see Q-S3-2 |
| 2.3 | Grants: EXECUTE on both for `service_role` only |
| 2.4 | `pnpm db:types` → commit `database.types.ts` |

pgTAP tests (written first):

| File | Tests |
|---|---|
| `create_channel.test.sql` | `AC-05 · Priya creates a public channel and is its only member`; `AC-05 · Priya creates a private channel; Vikram can't read it`; `AC-05 · Meera (guest) gets forbidden_role`; `AC-05 · creating writes one channel.created audit row`; `AC-05 · the creator gets membership.changed added`; `AC-35 · "General" is taken because "general" exists`; `AC-35 · "my channel", an empty name and an 81-character name return validation_failed`; `AC-35 · the 201st live channel returns limit_reached` |
| `update_channel_topic.test.sql` | `AC-11 · Vikram sets the #finance topic`; `AC-11 · Priya (not in #finance) gets not_a_member`; `AC-37 · Meera gets channel_not_found for #general`; `AC-11 · a 251-character topic returns validation_failed` |
| `rls_matrix.test.sql` (extend) | `AC-06 · Priya reads public channel rows she isn't in, with their member rows`; `AC-07 · Priya's browse query returns no private channel she isn't in`; `AC-06 · Meera reads no public channel she isn't in` |
| `grants.test.sql` (extend) | `create_channel`, `update_channel_topic` not executable by `anon` or `authenticated` |

**Done when:** `supabase db reset && pnpm db:check-rls && supabase test db` pass in CI's `database` job.

### PR 3 · API

| Task | Detail |
|---|---|
| 3.1 | Contracts: `CreateChannelBody` (`{ name, visibility, topic? }`, strict; name trimmed and lowercased, then the AC-35 rule; topic ≤ 250) and `UpdateChannelBody` (`{ topic }`, ≤ 250) in `channels.ts`; `Channel` response type |
| 3.2 | `authorize()`: `channel.create` (member or admin of the workspace), `channel.update_topic` (channel member); unit tests on the PRD §2.2 matrix fixture |
| 3.3 | `POST /api/workspaces/[wsId]/channels` → `rpc('create_channel')` → 201 `Channel`; 409 `channel_name_taken` / `limit_reached`; 400 `validation_failed` with `fields.name`. Handler order from `CLAUDE.md` rule 1 |
| 3.4 | `PATCH /api/channels/[id]` → `rpc('update_channel_topic')` → 200 `Channel` |

Integration tests (written first):

| Test | AC |
|---|---|
| `AC-05 · POST /api/workspaces/:wsId/channels as Priya returns 201 and Priya is a member` | AC-05 |
| `AC-05 · as Meera (guest) returns 403 forbidden_role and creates nothing` | AC-05 |
| `AC-35 · "General" returns 409 channel_name_taken` | AC-35 |
| `AC-35 · "my channel" returns 400 validation_failed with fields.name` | AC-35 |
| `AC-11 · PATCH /api/channels/:id as a member sets the topic; GET shows topic and memberCount` | AC-11 |
| `AC-11 · PATCH as Priya on #finance returns 403 not_a_member; as Meera on #general 404 channel_not_found` | AC-11, AC-37 |
| `AC-08 · Priya adds Vikram to #project-x → 201; again → 409 already_member` | AC-08 |
| `AC-08 · Vikram (not in #project-x) adding someone returns 403 not_a_member` | AC-08 |
| `AC-10 · Priya leaves #general → 204; leaving again → 403 not_a_member` | AC-10 |
| `AC-06 · Priya joins a public channel she isn't in → 200 ChannelView with membership member` | AC-06 |

**Done when:** `pnpm test` and `pnpm test:integration` pass in CI.

### PR 4 · Create, browse, preview, header (UI)

| Task | Detail |
|---|---|
| 4.1 | Sidebar (SCR-02): "+" next to Channels (SCR-07) and "Browse channels" (SCR-13), hidden for guests; the list updates live on `membership.changed` |
| 4.2 | SCR-07 Create channel modal: name, optional topic, Public / Private segmented with one-line explanations; Create disabled until named; spinner while submitting; inline "A channel with this name exists" (409) and "Use lowercase letters, numbers, hyphens and underscores (up to 80)" (400); network error keeps values; on success go to the new channel. Narrow → full-screen sheet |
| 4.3 | SCR-13 Browse at `/w/[workspaceId]/browse`: public channels alphabetical with topic, member count and "Joined" badge or "Join"; filter; Loading, Empty ("No public channels yet" + "Create a channel"), No results ("No channels match '[text]'"), Error with Retry. Guests get the AC-37 not-found state |
| 4.4 | Public preview: opening a public channel from Browse as a non-member shows its messages read-only with "Join channel" in the composer slot (SCR-04 "public preview", AC-06); Join enables the composer without a reload |
| 4.5 | Channel header (handoff ChannelHeader): name, lock or hash, topic, member count button (opens SCR-06 in PR 5); non-members of private channels see name and lock only |
| 4.6 | Not found state text "This channel doesn't exist or you can't see it." for all three AC-37 cases |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-05 · Priya creates a private channel from "+"; it opens and appears in her sidebar with a lock` | E2E | AC-05 |
| `AC-35 · creating "general" shows "A channel with this name exists"; "My Channel!" shows the name rule` | E2E | AC-35 |
| `AC-06 · Priya browses, previews a public channel she isn't in, joins it, and posts` | E2E | AC-06 |
| `AC-06 · Meera (guest) has no "+" or "Browse channels", and /browse shows not found` | E2E | AC-06 |
| `AC-07 · Browse never lists #finance for Priya` | E2E | AC-07 |
| `AC-11 · the #general header shows name, public icon, topic and member count` | E2E | AC-11 |
| `AC-37 · a deleted channel, a wrong id, and #general for Meera show the same text` | E2E | AC-37 |
| axe on SCR-07 (default and error), SCR-13 (default and empty) at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green.

### PR 5 · Members and settings (UI)

| Task | Detail |
|---|---|
| 5.1 | SCR-06 modal from the header member count: Members and Settings tabs; member list with avatar, name, "Guest" label; Loading skeleton; Error toast. Narrow → full-screen sheet |
| 5.2 | "Add people" (private channel members; admins on any channel): search workspace members by name, existing members shown "In channel", adding calls `POST /api/channels/:id/members`; guests excluded until Slice 4 |
| 5.3 | Settings: topic editable by channel members (saves through `PATCH`), privacy read-only, "Leave channel" with the confirm dialog; private channels warn "You'll need to be added again to return" |
| 5.4 | Leaving moves to the next sidebar channel or, after the last one, the SCR-02 Empty state ("You're not in any channels yet" with "Browse channels" and "Create a channel") at `/w/[workspaceId]` |
| 5.5 | `docs/plans/done-acs.json` gains AC-05, AC-06, AC-08, AC-10, AC-11, AC-35, AC-37 |

Tests (written first):

| Test | Layer | AC |
|---|---|---|
| `AC-08 · Priya adds Vikram to #project-x from "Add people"; Vikram's sidebar shows it without reload` | E2E (two contexts) | AC-08, AC-14 (5) |
| `AC-08 · existing members show "In channel" in the Add people search` | E2E | AC-08 |
| `AC-11 · the Members tab lists every member with the Guest label on Meera` | E2E | AC-11 |
| `AC-11 · Vikram changes the #finance topic in Settings; the header shows it` | E2E | AC-11 |
| `AC-10 · Priya leaves #project-x after the private warning; it leaves her sidebar` | E2E | AC-10 |
| `AC-10 · leaving the last channel shows the empty state with Browse and Create` | E2E | AC-10 |
| axe on SCR-06 (members, add people, settings, leave confirm) at 360 and 1280 px | E2E | NFR-06 |

**Done when:** all CI jobs green; `pnpm trace` passes with the new `done-acs.json`.

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-05, AC-06, AC-08, AC-10, AC-11, AC-35, AC-37 have passing tests at the layers above
- [ ] `create_channel` and `update_channel_topic` are `service_role`-only (pgTAP grants) and mirrored by `authorize()` (unit)
- [ ] Browse lists no private channel the caller isn't in (pgTAP + e2e)
- [ ] axe clean on SCR-06, SCR-07, SCR-13; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists AC-01, AC-05–AC-08, AC-10–AC-19, AC-31, AC-35, AC-37, AC-41
- [ ] Staging deploy and smoke test (needs the Slice 0 staging work, still `needs-human`)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| e2e tests that create channels collide on names across parallel workers and reruns | `channel_name_taken` in unrelated tests | Every created name carries a per-test random suffix; no test depends on the channel count |
| The 200-channel cap test is slow or leaves rows | pgTAP job time | Insert 199 channels in one statement inside the test transaction (rolled back) |
| Leaving the last channel in e2e changes seed state for later tests | Flaky AC-10 | Run it as a user created for the test, or rejoin in teardown through the API |
| PostgREST embedded `count` under RLS counts only visible member rows | Wrong member count for a guest | Guests never see Browse; for members of a channel every member row is visible (`can_read_channel`) |

## 6. Open questions for the owner

| # | Question | Effect on this slice |
|---|---|---|
| Q-S3-1 | AC-35 says names are unique "regardless of case" and use lowercase letters; data-model §4.4 stores them lowercase. Is "General" typed by a user lowered to "general" (then taken), or rejected as invalid? | Slice 3 lowers the input before checking, so "General" → `channel_name_taken`; the Create form shows the stored name |
| Q-S3-2 | data-model §5 lets any channel member set the topic (`update_channel_topic`), but SCR-06's guest variant is "read-only member list and Leave channel only". May an invited guest change the topic? | Slice 3 refuses guests (`forbidden_role`) and hides the field for them, the stricter reading, until answered. One-line change |
| Q-S3-3 | `DELETE /api/channels/:id/members/:userId` (admin, J-07 X6) and `remove_channel_member` are specified but no AC covers them, and `docs/trd.md` §9 still lists "who may remove someone" as open for Slice 3. Build it in Slice 3? | Not built. Needs an AC in the PRD first (working rules) |
| Q-S3-4 | Can a name freed by a deleted channel be reused? The unique constraint covers deleted rows too. | Slice 3 treats it as taken (`channel_name_taken`) |

## 7. What Slice 4 inherits

`create_channel` and the sidebar's live list, Browse and the guest variants of the frame, the SCR-06 modal with Add people (guest targets arrive with invitations), and the AC-37 not-found state shared by every route.
