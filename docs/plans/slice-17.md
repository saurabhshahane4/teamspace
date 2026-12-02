# Slice 17 · Sidebar sections — plan

**Milestone:** Phase F, after Release 2 (`docs/roadmap.md` row 17) · **Estimate:** 1 week
**Sources:** `docs/prd.md` v1.5 §2.2, §4.8, §4.17 (AC-83 to AC-85), `docs/decisions.md` §8 (FF-1 to FF-7), ADR-0024 (new), ADR-0021, ADR-0017, ADR-0004, ADR-0003, `docs/data-model.md` §4.7j to §4.7m, §5, §6, §7.2, §8, `docs/api.md` §2, §3.5c, §4, §6, `docs/screens.md` SCR-02, `docs/trd.md` §5, §6 row 17

## 1. Goal

> A person arranges their own sidebar: they star the conversations they care about, which move to a Starred section at the top; they make up to 20 sections of their own and move channels and direct messages into them with "Move to…"; and they collapse any section, which stays collapsed on every device. **Nobody else sees any of it, an admin included. A conversation the person can no longer read drops out of every section, by RLS, not by the UI.**

Exit criteria (`docs/trd.md` §6): the new personal tables ship with RLS and pgTAP (a person sees only their own rows; a conversation they lost access to drops out); writes go through `/api`; e2e across two tabs. `pnpm db:check-rls` passes with the four new tables. `pnpm trace` is green with AC-83 to AC-85 in `done-acs.json`.

## 2. Scope

| In | Out (later, or no AC) |
|---|---|
| AC-83: `sidebar_collapsed`, `sidebar_section.collapsed`, `set_sidebar_collapsed`, `PUT /api/workspaces/:wsId/sidebar-collapsed`; collapsible headings for Starred, personal sections, Channels and Direct messages; a collapsed section keeps the open conversation and those with unread mentions; `sidebar.changed` keeps other tabs and devices in step | Collapsing the Activity, Saved and Search links (they are views, not sections); keyboard shortcuts to collapse |
| AC-84: `sidebar_star`, `set_sidebar_star`, `PUT`/`DELETE /api/channels/:id/star`; Starred section on top; the header star (`StarButton`) and the row menu's Star / Unstar | Ordering stars by hand |
| AC-85: `sidebar_section`, `sidebar_placement`, `create_sidebar_section`, `rename_sidebar_section`, `delete_sidebar_section`, `move_to_sidebar_section`; `POST /api/workspaces/:wsId/sidebar-sections`, `PATCH`/`DELETE /api/sidebar-sections/:id`, `PUT /api/channels/:id/section`; "New section", "Move to…", rename and delete; two new error codes | Sorting options for sections (FF-7); reordering sections or rows by drag; sharing sections with others; sections that span workspaces |

Notes:
- **One pull request to `dev`**, stacked on the spec (#80). Commits: tests → database → API → UI → docs.
- **Migration:** `supabase/migrations/20261203100000_slice17_sidebar_sections.sql`, inside this slice's range (`docs/roadmap.md` Phase F). Afterwards `pnpm db:types`.
- **Parallel slices.** Slice 16 rewrites the conversation header and frame, Slice 18 adds Unreads and Threads next to Activity, Slice 19 owns the composer. This slice keeps the sidebar's top "views" block (Activity, Saved, Search) where it is, adds the header star as one line beside Mute (`StarButton` is standalone), and loads its data inside the sidebar so no page or layout changes.

## 3. Work plan

### 3.1 Database (one migration)

| Task | Detail |
|---|---|
| 1 | `sidebar_section` (name check 1 to 40, trimmed, no control characters; unique `(user_id, workspace_id, lower(name))`; unique `(id, user_id)`), `sidebar_star`, `sidebar_placement` (foreign key `(section_id, user_id)` to its owner's section, `on delete cascade`), `sidebar_collapsed` (`starred`, `channels`, `dms`). Same migration: RLS on, SELECT policy for the owner only, SELECT-only grant to `authenticated` |
| 2 | Stars and placements also need `private.can_read_channel(channel_id)`; sections and collapsed rows need `private.ws_role(workspace_id) is not null` (a deactivated person reads nothing) |
| 3 | `set_sidebar_star`, `create_sidebar_section` (advisory lock per person and workspace for the cap), `rename_sidebar_section`, `delete_sidebar_section`, `move_to_sidebar_section`, `set_sidebar_collapsed`; `EXECUTE` to `service_role` only |
| 4 | `private.sidebar_changed(user, workspace)` sends `sidebar.changed` with the workspace id on `user:{id}`, called by each function when something changed |

### 3.2 API

| Task | Detail |
|---|---|
| 1 | Contracts in `src/lib/contracts/sidebar.ts`: `SectionName`, `CreateSectionBody`, `RenameSectionBody`, `MoveBody`, `CollapseBody`, `SidebarChanged`; error codes `section_not_found` (404) and `section_name_taken` (409) in `errors.ts` and `docs/api.md` §2 |
| 2 | `authorize()` for the sidebar in `src/lib/authz/sidebar.ts`: `decideSidebarConversation` (as mute: anyone in the conversation; `channel_not_found` / `not_a_member`), `decideSection` (owner only, `section_not_found`), and `authorizeWorkspaceMember` for create and collapse. Audit action `sidebar.denied` with `metadata.operation` |
| 3 | Routes: `PUT`/`DELETE /api/channels/:id/star`, `PUT /api/channels/:id/section`, `POST /api/workspaces/:wsId/sidebar-sections`, `PATCH`/`DELETE /api/sidebar-sections/:id`, `PUT /api/workspaces/:wsId/sidebar-collapsed`, each requireUser → Zod → authorize → on deny writeAudit + apiError → rpc |

### 3.3 UI

| Task | Detail |
|---|---|
| 1 | `src/lib/sidebar/arrange.ts`: pure arrangement (which section each conversation is in, what a collapsed section still shows) |
| 2 | `src/lib/sidebar/personal.ts` (the four reads under RLS) and `src/lib/sidebar/store.ts` (one store per person and workspace shared by both copies of the sidebar and the header star; re-reads on `sidebar.changed`, `membership.changed` and a rejoin; optimistic writes, re-read on failure) |
| 3 | `channel-sidebar.tsx` reads the arrangement once per request (`react` `cache`) and renders `SidebarSections` for the Channels and Direct messages navigation; the views block stays first |
| 4 | `sidebar-sections.tsx` (headings with `aria-expanded`, row menus, "New section"), `conversation-menu.tsx` (menu button), `section-dialog.tsx` (new, rename, delete), `star-button.tsx` (header toggle, one line in `channel-screen.tsx`) |

### 3.4 Tests (written first)

pgTAP (`supabase/tests/sidebar_sections.test.sql`; `grants.test.sql` lists the new tables):
- `AC-83 c1 · <table> has row level security on`, SELECT only for `authenticated`, nothing for `anon`, write functions for `service_role` only
- `AC-84 c1 · Priya stars #general` … `a guest stars a channel she was invited to`; `AC-37 c1` / `AC-45 c1` refusals (private channel, admin outside a DM); `AC-84 c2 · not_a_member` for a public channel she isn't in
- `AC-85 c1` to `c3` · trimmed names, case-insensitive uniqueness, 40/41 characters, control characters, per-person and per-workspace scope, the 20 cap
- `AC-85 c4` rename, `c5` Move to… (own section, not someone else's, not another workspace's; the table's foreign key), `c7` delete (placements go)
- `AC-83 c2` collapse (built-in names and own sections; unknown name, someone else's section, another workspace)
- RLS matrix: `AC-84 c3`, `AC-85 c6`, `AC-83 c3` for owner (Priya), another member (Vikram), a guest (Meera), an admin (Arjun, no override) and anonymous; no direct writes
- `AC-84 c4 · removed from #project-x, Priya no longer reads its star` / placement; it shows again when she is added back
- `AC-71 c1 · a deactivated guest reads none of her sidebar rows` and can't write any
- `AC-83 c4 · one sidebar.changed on Priya's own topic, with the workspace id only; none for a no-op`

Integration (`tests/integration/sidebar-sections.test.ts`, its own workspace): `AC-83 c6` 401 on every route and collapse paths, `AC-85 c10` 400 bodies, `AC-84 c7` star idempotency, `AC-84 c8` 403 `not_a_member` with its audit row, `AC-37 c3` 404 `channel_not_found` audited, `AC-85 c11` to `c15` create, 409 `section_name_taken`, 409 `limit_reached`, 404 `workspace_not_found`, rename, Move to…, delete, with `sidebar.denied` rows.

Unit: `arrange.test.ts` (`AC-83 c5`, `AC-84 c5`, `AC-85 c8`), `contracts/sidebar.test.ts`, `authz/sidebar.test.ts` (`AC-84 c6`, `AC-37 c2`, `AC-85 c9`, `AC-71 c2`).

Playwright plus axe (`e2e/sidebar-sections.spec.ts`):
- `AC-83 c7 · collapsing Channels keeps the open channel, persists across a reload and reaches a second tab` (@smoke)
- `AC-84 c9 · the header star moves a channel to Starred; Unstar from its sidebar menu moves it back` (@smoke)
- `AC-85 c16 · a personal section: create, Move to…, rename, delete` (@smoke since the fix for main run 46963691909)

## 4. Definition of done (`docs/trd.md` §5.6)

- `pnpm lint && pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `supabase test db`, `pnpm db:check-rls`, `pnpm test:e2e --workers=2`, `pnpm trace` pass locally or in CI.
- `database.types.ts` updated. AC-83 to AC-85 are in `done-acs.json`.
- `docs/plans/progress.md` gets the slice rows.

## 5. Risks

| Risk | Mitigation |
|---|---|
| A star or a section leaks which private conversations someone is in | Every table is owner-only under RLS with no admin override; the write functions answer `channel_not_found` for a conversation the caller can't read, as mute does; events carry the workspace id only |
| A conversation someone lost access to stays in their sidebar | Stars and placements need `can_read_channel` in RLS; the sidebar only arranges conversations from `sidebar_state` and `dm_state`; pgTAP removes a member and checks |
| Two quick creates pass the cap of 20 | An advisory lock per person and workspace around the count and insert |
| Parallel slices edit the same files | The views block, the header and the layout are untouched apart from one line for the star; shared lists (`errors.ts`, `api.md` §2, `database.types.ts`, `done-acs.json`, `grants.test.sql`, the user-topic event list) get their own lines |
| The arrangement flickers in on load | The server reads it for the first paint; the browser store takes over after |

## 6. Questions and decisions

All decided by Claude on the owner's behalf, 2026-12-02.

| # | Question | Decision |
|---|---|---|
| Q-S17-1 | Where does per-person sidebar state live? | Four owner-only tables read under RLS (ADR-0024), not columns on `profile` (readable by teammates) and not `localStorage` (doesn't follow the person) |
| Q-S17-2 | Are sections per workspace or per person across workspaces? | Per workspace: the sidebar is per workspace. The cap of 20 and name uniqueness are per person and workspace |
| Q-S17-3 | Where do sections go? | Starred (only while something is starred), then personal sections oldest first, then Channels, then Direct messages. The Activity, Saved and Search links stay above them |
| Q-S17-4 | A starred conversation that was also moved to a section? | It shows in Starred only; its placement is kept, so unstarring puts it back in that section. A conversation is always in exactly one section |
| Q-S17-5 | What happens to stars and placements when access is lost? | Rows are kept and hidden by RLS (as saved messages); they show again if access returns. No cleanup trigger, so a deactivation and reactivation keep the arrangement |
| Q-S17-6 | How are channels and conversations ordered in a mixed section? | Channels first by name, then conversations by newest activity, the orders the sidebar already uses |
| Q-S17-7 | How do other tabs and devices learn of a change? | `sidebar.changed` on `user:{id}` with the workspace id only, sent by each write function when something changed; a new device reads the tables on first render |
| Q-S17-8 | May guests star and make sections? | Yes, for conversations they are in (PRD §2.2 row "Star conversations, arrange personal sidebar sections") |
| Q-S17-9 | Which error codes? | `section_not_found` (404) for a section that isn't the caller's (anyone else's looks unknown) and for an unknown collapse key; `section_name_taken` (409); the cap reuses `limit_reached` |
| Q-S17-10 | Do denials get audit rows? | Yes, `sidebar.denied` with `metadata.operation`, when the caller is in the workspace (as `channel.mute_denied`); successful changes are personal preferences and aren't audited |

## 7. Results

Build PR on `slice-17/sidebar-sections`, 2026-12-02. This build ran in a git worktree on the owner's Mac next to other agents sharing one local Supabase stack, so the database was not started, reset or written to; the pgTAP, integration and e2e suites run in CI.

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm typecheck` | pass |
| `pnpm test` | 68 files, 593 tests, pass (new: `arrange.test.ts`, `contracts/sidebar.test.ts`, `authz/sidebar.test.ts`) |
| `pnpm trace` | pass; AC-83 to AC-85 in `done-acs.json` |
| `pnpm check:service-role` | pass |
| `supabase test db`, `pnpm test:integration`, `pnpm db:check-rls`, `pnpm test:e2e` | in CI (see the pull request) |

Notes:
- **Types:** `database.types.ts` was edited by hand for the four tables and six functions, in the generator's format, because `pnpm db:types` needs the migration applied to the shared local stack. Regenerate after merge.
- **Test-first:** the pgTAP file and the unit tests were written before the migration and the code; the pgTAP run is CI's.
