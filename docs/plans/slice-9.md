# Slice 9 · Direct messages — plan

**Milestone:** Release 2, second slice (`docs/roadmap.md` row 9) · **Estimate:** 1.5 weeks (roadmap)
**Sources:** `docs/trd.md` §5.3, §6, `docs/prd.md` v1.3 §2.2, §4.8 (AC-42 to AC-45), `docs/decisions.md` §6 (R2-4, R2-5, R2-6), `docs/api.md` §2, §3.3, §6, `docs/data-model.md` §4, §5, §6, §7, `docs/screens.md` SCR-02, SCR-04, SCR-06, SCR-09, `docs/handoff.md`, ADR-0003, ADR-0004, ADR-0010, ADR-0017 (new)

## 1. Goal

> A person starts a conversation with one colleague, or with up to seven, from a "New message" dialog or from the members list; opening the same one-to-one again returns the existing conversation. Only the participants can read or post: an admin who isn't in it gets the same "not found" as anyone else, and there is no "Join". Conversations sit in a "Direct messages" section of the sidebar with the same unread and mention counts as channels, and have threads, mentions, reactions and drafts like a channel.

Exit criteria (`docs/trd.md` §6): the RLS matrix covers DM participants, non-participants, admins and guests; pgTAP shows there is no admin override.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-42: `start_dm`, `POST /api/workspaces/:wsId/dms`, the "New message" dialog, a "Message" button on the members list (SCR-06), one-to-one uniqueness under concurrency | A profile card with "Message" (Slice 13 adds profiles; until then the members list is where a person is picked); message requests or blocking |
| AC-43: group DMs of 3 to 8, `add_dm_participants`, `POST /api/channels/:id/participants`, leaving through the existing `POST /api/channels/:id/leave`, the participants dialog | Naming a group; converting a one-to-one into a group (Q-S9-7); removing someone else |
| AC-44: `private.may_message`, `dm_candidates`, "not found" (`channel_not_found`) for anyone the caller may not message | — |
| AC-45: participants-only reads and posts (RLS unchanged: DMs are private), no admin override, no join, no preview, not in Browse; the sidebar section and counts through `dm_state`; threads, mentions, reactions and drafts through the channel code they share | Files in DMs (Slice 12); search over DMs (Slice 10: `can_read_channel` already keeps non-participants out); notifications (Slice 11) |
| Audit of "generic channel code": `join_channel`, `add_channel_member`, `request_join`, `channel_view`, `update_channel_topic`, `create_invitation`, `leave_channel`, `create_channel`'s cap, the landing page, Browse, the invite dialog, the quick switcher, the unread and mention providers | — |

Notes:
- **One pull request**, stacked on Slice 8 (#58), with the commits in the order plan → tests (seen failing) → database → API → UI.
- **Tests own their data.** Each e2e test makes its own users (`e2e/support/users.ts`); the seed's four users share the posting rate limit and read state across workers.
- **Every new e2e `describe` is tagged `@smoke`**.
- **CI is blocked** by a GitHub billing problem at the time of writing, so local runs are the gate (lint, typecheck, unit, `supabase db reset` + pgTAP, integration, `db:check-rls`, `trace`, e2e with `--workers=2` against a production build).

---

## 3. Work plan

### 3.1 Database (one migration, `supabase migration new slice9_direct_messages`)

| Task | Detail |
|---|---|
| 1 | `channel_kind` enum (`channel`, `dm`, `group_dm`); `channel.kind` (default `channel`) and `channel.dm_key`; checks: non-`channel` ⇒ `private`; `dm_key` set ⇔ `kind = 'dm'`; unique index `(workspace_id, dm_key) where dm_key is not null`; `channel_workspace_name_key` replaced by a unique index on `(workspace_id, name) where kind = 'channel'` |
| 2 | `can_read_channel` and `actor_can_read_channel` re-created: the "public" branch also requires `kind = 'channel'` (belt and braces next to the check constraint). `private.may_message(a, b, ws)`; `private.share_live_channel(a, b, ws)` (live `kind = 'channel'` channels only) |
| 3 | `start_dm(actor, workspace, users[], request_id)`: 1 other person ⇒ `dm` (existing one returned, `created: false`); 2 to 7 ⇒ `group_dm`; validation (`validation_failed`: none, self, duplicates, more than 7); outsiders `workspace_not_found`; any person the actor may not message ⇒ `channel_not_found`; every guest pair in a group ⇒ `channel_not_found`; audit `dm.created` |
| 4 | `add_dm_participants(actor, channel, users[], request_id)`: a participant of a `group_dm` only (`channel_not_found` otherwise, `forbidden_role` for a one-to-one); pair rule against everyone present; ≤ 8 in all (`limit_reached`); already in (`already_member`); audit `dm.participant_added` per person |
| 5 | `leave_channel` extended: a `group_dm` participant leaves (`dm.left`), the last one out soft-deletes the conversation; a one-to-one refuses (`forbidden_role`) |
| 6 | Generic functions made "channels only": `join_channel`, `add_channel_member`, `request_join`, `decide_join_request` (through `add_channel_member`), `update_channel_topic`, `create_invitation`, `create_channel` (cap counts channels), `channel_view` (DMs: participants only, with `kind`, `participants`, the others' names as `name`) |
| 7 | `sidebar_state` lists `kind = 'channel'` only (signature unchanged). New `dm_state(ws)` (invoker): id, kind, unread_count, mention_count, participants (id, display name, avatar colour, role), last activity; new `dm_candidates(ws, prefix)` (invoker): who the caller may message, max 20 |
| 8 | Trigger on `channel_member` insert/delete of a DM: `participants.changed { channelId }` on `channel:{id}` (ids only; the added person and the leaver also get `membership.changed` on their `user:{id}` topic from the existing trigger) |
| 9 | `pnpm db:types`, committed |
| 10 | A second migration, `slice9_dm_activity` (added when the e2e runs showed Realtime's topic cap, Q-S9-20): trigger on `message` insert in a DM sends `dm.message.created` (ids only) to each other participant's `user:{id}` topic; pgTAP `dm_activity.test.sql`. The sidebar's providers don't subscribe to conversations one by one |

pgTAP (written first): `direct_messages.test.sql` (functions, uniqueness, caps, leave), `rls_direct_messages.test.sql` (the matrix below), `dm_generic_functions.test.sql` (every generic function refuses what it should), `grants.test.sql` and `realtime` payload tests extended.

RLS matrix (`docs/trd.md` §5.3 gains these rows):

| Caller | A one-to-one or group DM they're in | Another DM (they aren't in it) | Joins / adds themselves / is invited |
|---|---|---|---|
| Participant (member, admin or guest) | read, post, react, thread | — | `already_member` / `forbidden_role` |
| Member who isn't a participant | — | 0 rows; `channel_not_found` | `channel_not_found` |
| **Admin who isn't a participant** | — | **0 rows; `channel_not_found`** (no override) | **`channel_not_found`; no join, no add, no invite** |
| Guest who isn't a participant | — | 0 rows; `channel_not_found` | `channel_not_found` |
| Anonymous | nothing | nothing | nothing |
| Starting one | member/admin → member/admin or a guest they share a channel with; guest → people they share a channel with; anyone else `channel_not_found` | | |

### 3.2 API and contracts

| Task | Detail |
|---|---|
| 1 | `POST /api/workspaces/:wsId/dms` `{ userIds }` (1 to 7) → 201 `ChannelView` (new), 200 (the existing one-to-one). Order: `requireUser()` → Zod → `authorizeStartDm()` → on deny `writeAudit(dm.denied)` + `apiError()` → `rpc('start_dm')`; refusals from the function are audited the same way |
| 2 | `POST /api/channels/:id/participants` `{ userIds }` (1 to 7) → 201 `ChannelView`: `authorizeAddParticipants()` → rpc `add_dm_participants` |
| 3 | `POST /api/channels/:id/leave` (existing) works for group DMs: `decide('channel.leave')` learns DMs |
| 4 | `authorize()`: `ChannelFacts` gains `kind`; a DM is invisible to anyone who isn't a participant (`channel_not_found`, whatever their role, admin included); for participants `join` → `already_member`, `add_member` / `update_topic` / `request_join` → `forbidden_role`, `leave` of a one-to-one → `forbidden_role`; `canReadChannel` is members only for DMs. Pure `decideStartDm` / `decideAddParticipants` mirror the functions |
| 5 | Contracts: `ChannelKind`, `ChannelView.kind` and `participants`, `StartDmBody`, `AddParticipantsBody`, `ParticipantsChanged` (key-only parser), audit actions `dm.created`, `dm.participant_added`, `dm.left`, `dm.denied`. No new error codes (Q-S9-8) |

### 3.3 UI

| Task | Detail |
|---|---|
| 1 | `src/lib/sidebar/read.ts`: one read of `sidebar_state` + `dm_state` for every page that shows the sidebar (channel, home, Browse, Invite). `ChannelSidebar` gets a "Direct messages" section (SCR-02) with the "New message" button; `ChannelLink` learns DM rows (person or people icon, names, no "(private)") |
| 2 | `NewMessageDialog` (SCR-09): search `dm_candidates`, up to 7 chips, "Message" / "Start group"; opens the conversation. SCR-06 member rows get "Message" |
| 3 | `ChannelScreen` for `kind != 'channel'`: header with the people's names and a participants button; no topic; `DmParticipantsDialog` (list with "Guest" label; "Add people" and "Leave conversation" for groups only); the composer, message list and thread panel say "Message Priya" / "Thread · Priya" instead of `#name`; `participants.changed` re-reads the view |
| 4 | Unread and mention providers read `dm_state` as well; the quick switcher lists conversations; Alt+↑/↓ and drafts work through the shared `data-sidebar-item` and `draftKey(channelId)` |
| 5 | Defence in the client code that lists channels: Browse, the invite dialog's channel picker and the sign-in landing filter `kind = 'channel'` |

### 3.4 Tests

| Test | Layer | AC |
|---|---|---|
| pgTAP: `start_dm` (one-to-one, group, existing returned, concurrency via the unique index, caps, self, duplicates), `add_dm_participants` (cap 8, pair rule, already in, one-to-one refused), leave (group; one-to-one refused; last out deletes), `participants.changed` payload is ids only | pgTAP | AC-42, AC-43 |
| pgTAP: the guest rule (guest with and without a shared channel, member to guest, guest group pairs) | pgTAP | AC-44 |
| pgTAP RLS matrix above: participant, non-participant member, **admin non-participant cannot read, post, join, add themselves, be invited, or request**; guest; anonymous; `sidebar_state` and Browse never list a DM; `channel_preview` is `channel_not_found` | pgTAP | AC-45 |
| Integration: `POST /dms` 201, 200 on repeat, 400 shapes, 404 `channel_not_found` for a disallowed target with an audit row, group 3 to 8, `POST /participants` (cap 409, 404 for outsiders, audit), leave, `GET /api/channels/:id` and `POST …/messages` for a non-participant (member, admin, guest) → 404 with audit rows; `join`, `members`, `join-requests` on a DM → 404 for non-participants | Integration | AC-42 to AC-45 |
| Unit: `decide` for DMs, `decideStartDm`, `decideAddParticipants`, the contracts, `participants.changed` parsing, DM labels, sidebar read mapping | Unit | AC-43 to AC-45 |
| E2E (`@smoke`): start a DM from "New message", message arrives live in a second browser, starting again opens the same one; group DM add and leave; unread and mention counts in the Direct messages section; an admin opening someone else's DM by URL gets "not found"; a guest sees only people they share a channel with in the dialog | E2E | AC-42 to AC-45 |
| axe on the New message dialog, a DM, the participants dialog at 360 and 1280 px | E2E | NFR-06 |

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-42 to AC-45 have passing tests at the layers above
- [ ] `start_dm`, `add_dm_participants` and the changed `leave_channel` are `service_role`-only (pgTAP grants) and mirrored by `authorize()` (unit)
- [ ] pgTAP shows no admin override and no path that adds a non-participant to a DM
- [ ] The new event stays ids only; no `dangerouslySetInnerHTML`
- [ ] axe clean on the new states; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists AC-42 to AC-45; `pnpm trace` green
- [ ] Deployed to staging and smoke-tested there (needs a human)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| A generic channel path treats a DM like a channel | An admin joins, adds themselves, gets invited or sees a DM name | `dm_generic_functions.test.sql` calls every channel write function against a DM as an outsider, an admin and a participant; the check constraint keeps DMs private so `can_read_channel` has no public branch for them |
| Two people start the same one-to-one at once | Two conversations | A unique index on `dm_key`; `start_dm` uses `on conflict do nothing` and reads the winner; the pgTAP test inserts the duplicate through the constraint and the integration test races two requests |
| The old release meets DMs during a deploy | DMs listed as channels named `dm-…` | `sidebar_state` filters to channels; `dm_state` is new |
| A guest meets someone through a group | AC-09 broken | The pair rule covers every pair that includes a guest |
| People added to a group read old messages | Surprise | Said in the dialog ("They'll see earlier messages"); decided as Q-S9-7 |
| Unread counts miss DMs | Badge never moves | The providers read `dm_state` too, and listen to each DM's `channel:{id}` topic like a channel's |
| Shared seed users' rate limit and read state | Flaky e2e | Tests make their own users |

## 6. Questions and decisions

The owner delegated these: **decided by Claude on the owner's behalf, 2026-11-28.** Where the answer sharpened the spec, the spec changed in this pull request; the "Spec" column says where.

| # | Question | Decision | Spec |
|---|---|---|---|
| Q-S9-1 | Where do DMs live | In `channel` with a `kind` (`dm`, `group_dm`), not a second set of tables. Everything keyed on `channel_id` is reused; every generic channel path is audited and made "channels only" | ADR-0017, `data-model.md` §4.4 |
| Q-S9-2 | What a DM is called | Stored name `dm-` + the id without hyphens (passes the existing name check, never shown). Participants see the others' display names (`ChannelView.name`, `dm_state.participants`); the stored name never leaves the database. Channel-name uniqueness becomes a partial unique index on `kind = 'channel'` so a DM can't take or block a channel name | ADR-0017, `data-model.md` §4.4 |
| Q-S9-3 | One-to-one uniqueness | `dm_key = least(a, b) || ':' || greatest(a, b)` under `unique (workspace_id, dm_key) where dm_key is not null`. `start_dm` inserts with `on conflict do nothing`, then reads the row, so concurrent starts agree. One-to-one DMs are never deleted, so a key is never reused | `data-model.md` §4.4, §5 |
| Q-S9-4 | Are group DMs de-duplicated | No. Two groups with the same people are two conversations (membership can change, and a name-less group can't be told apart). Starting a group always creates one (201) | `api.md` §3.3a |
| Q-S9-5 | Who may message whom, in groups too | `private.may_message(a, b)`: both in the workspace; a member or admin may message any member or admin; if either is a guest, they must share a live channel (`kind = 'channel'`, not a DM, so a DM can't be used to bridge people). In a group the rule holds for every pair that includes a guest, on creation and on adding. A person the caller may not message answers `channel_not_found`, the same as an unknown id (AC-44, AC-37). Messaging yourself, nobody, duplicates or more than 7 others is `validation_failed` | `data-model.md` §5, `api.md` §3.3a |
| Q-S9-6 | Leaving | A group participant may leave (`dm.left`); the conversation stays for the others, and the last one out soft-deletes it (`deleted_at`). A one-to-one can't be left (`forbidden_role`): it is the pair's, and there's no "close" in the AC; hiding is a Slice 13/14 concern. Leaving a group down to two people doesn't turn it into a one-to-one | `data-model.md` §5, `api.md` §3.3a |
| Q-S9-7 | Adding people | Any participant of a group may add up to the cap of 8 in all (`limit_reached` over it). New people see the earlier messages, as in a channel (there's no per-member history cutoff in the data model); the dialog says so. A one-to-one can't be extended in place (`forbidden_role`): that would show its history to a third person; start a group instead. Adding someone already in is `already_member`, and the whole call is atomic | `data-model.md` §5, `screens.md` SCR-09 |
| Q-S9-8 | Error codes | None new. A conversation or person the caller may not know is `channel_not_found` (AC-44, AC-45, AC-37); the 8 cap is `limit_reached`; shapes are `validation_failed`; extending or leaving a one-to-one is `forbidden_role`. A non-participant gets 404, never 403, so a DM's existence can't be probed (admins included) | `api.md` §2, §3.3a |
| Q-S9-9 | Audit | Functions audit what they change in their own transaction: `dm.created`, `dm.participant_added`, `dm.left` (metadata: kind and counts, never text). Handler denials are `dm.denied` (start and add) and the existing `channel.post_denied` / `channel.read_denied` / `channel.left` for the shared endpoints, with the DM id as the channel and the error code as the reason. Outsiders of the workspace aren't audited against it | ADR-0005 unchanged (as Q-S8-6); `src/lib/contracts/audit.ts`, `data-model.md` §5 |
| Q-S9-10 | Entry points ("from their profile or the New message button") | A "New message" icon button beside the sidebar's "Direct messages" heading opens SCR-09's dialog. There is no profile screen until Slice 13, so a "Message" button on each row of the members list (SCR-06) stands in; everyone listed there shares that channel with the viewer, so it is always allowed. Slice 13 adds the same action to the profile card | `screens.md` SCR-06, SCR-09 |
| Q-S9-11 | URL | `/w/:ws/c/:id`, the channel page, for DMs too: it reads the kind from `ChannelView`. A non-participant gets the same "Not found" page as for a channel (AC-37). One page means drafts, shortcuts, threads (`?thread=`), reactions and read state work unchanged | `screens.md` SCR-09 |
| Q-S9-12 | Sidebar section | "Direct messages" under "Channels": heading with a "New message" button; rows are the others' names (people icon for a group), bold with an unread count and a mention badge exactly as channel rows, newest activity first. Guests see the section too (they may have DMs). It's shown even when empty ("No direct messages yet") so the button is findable | `screens.md` SCR-02 |
| Q-S9-13 | Counts | `dm_state` repeats the unread and mention rules of `sidebar_state` (AC-26, AC-23); the unread and mention providers read both functions and listen to every DM's `channel:{id}` topic, like a channel's. `sidebar_state` keeps its signature and lists channels only | `data-model.md` §5, `api.md` §4 |
| Q-S9-14 | Event for membership of a DM | `participants.changed { channelId }` on `channel:{id}`, ids only, on every add or leave, so the others' header and list re-read. The person added or leaving also gets the existing `membership.changed` on `user:{id}` (sidebar refresh, open page switches state) | `data-model.md` §7.2, `api.md` §6 |
| Q-S9-15 | What doesn't apply to DMs | Topic (hidden; `update_channel_topic` refuses), visibility and privacy settings, join requests, "Join channel", Browse, invitations, SCR-06 (replaced by the participants dialog), the 200-channel cap. The sign-in landing never picks a DM | `screens.md` SCR-09 |
| Q-S9-16 | Quick switcher (Ctrl/⌘+K) | Lists conversations as well as channels (from `sidebar_state` and `dm_state`, so only the caller's own). AC-50 stays Slice 10 | `screens.md` SCR-04 |
| Q-S9-17 | Mentions, reactions, drafts, threads | No DM-specific code: `mention_candidates` is "members of this channel", so only participants are mentionable (AC-45); reactions, drafts (`draftKey` by channel id) and threads follow the channel id | — |
| Q-S9-18 | Rate limits | None beyond the 8-person cap and the existing message limit (no AC names one; as Q-S8-8). Revisit with Slice 11 | `api.md` §5 |
| Q-S9-20 | How the sidebar hears about new messages in conversations | Not one Realtime topic per conversation. Channels are listened to one by one (at most 200, usually a few dozen), but a person can have far more conversations, and Realtime caps the topics one connection may join: the Slice 9 e2e runs hit `ChannelRateLimitReached: Too many channels` once the seed users had dozens of DMs, and the whole page stopped joining topics. So a trigger sends `dm.message.created` (ids only) to each other participant's own `user:{id}` topic, which the page joins anyway; the open conversation still counts through its own topic. A second migration (`slice9_dm_activity`) adds it | `data-model.md` §7.2, `api.md` §6 |
| Q-S9-19 | Whose names does a guest see in a DM | The participants' own, under the same `profile` RLS as everywhere (AC-09): `shares_channel` counts the DM itself, so a participant can read the others; the pair rule already guarantees a guest was allowed to meet them | `data-model.md` §6 |

## 7. After this slice

Slice 10 replaces the minimal switcher's source and searches messages restricted by `can_read_channel`, which excludes DMs the searcher isn't in. Slice 11 adds notifications for DMs. Slice 12 keys file access on the same helper. Slice 13's profile card adds "Message".
