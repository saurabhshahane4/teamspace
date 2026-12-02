# ADR-0024 · Personal sidebar state lives in owner-only tables

**Status:** Accepted · **Date:** 2026-12-02 · **Answers:** `docs/decisions.md` §8 (FF-2), `docs/plans/slice-17.md` Q-S17-1 · **ACs:** AC-83, AC-84, AC-85 · **Builds on:** ADR-0004 (authorization), ADR-0003 (Realtime carries ids only), ADR-0021 (a preference that follows the person)

Decided by Claude on the owner's behalf, 2026-12-02.

## Context
Slice 17 lets each person star conversations, make up to 20 personal sidebar sections, move conversations into them and collapse any section (AC-83 to AC-85). All of it is private to the person, must follow them to other devices, and a conversation they can no longer read must drop out of every section, enforced where the data is read and not only in the UI.

ADR-0021 stores the theme as columns on `profile`. That works for one small value, but `profile` is readable by teammates (AC-09), the sidebar data is a set of rows that name conversations, and a star or a placement must disappear when its conversation can no longer be read.

## Options
1. **Columns or a JSON document on `profile`.** One read, but `profile` is visible to other people, so the columns would need column grants and still couldn't hide a conversation the owner lost access to; a JSON document can't be checked by foreign keys or RLS per conversation.
2. **`localStorage` only.** No schema, but it doesn't follow the person to another device, which AC-83 requires.
3. **One owner-only table per kind of data, read under RLS.** `sidebar_section`, `sidebar_star`, `sidebar_placement` and `sidebar_collapsed`, each with a SELECT policy for its owner. Rows that name a conversation also require `private.can_read_channel`, as `saved_message` does (AC-61).

## Decision
Option 3.

- **Tables** (`docs/data-model.md` §4.7j to §4.7m): personal sections (name 1 to 40 characters, unique per person and workspace in any case, a `collapsed` flag); stars and placements keyed by `(user_id, channel_id)`; collapsed built-in sections (`starred`, `channels`, `dms`) keyed by `(user_id, workspace_id, section)`. A placement's foreign key is `(section_id, user_id)`, so it can only point at its owner's section, and deleting a section cascades its placements (its conversations go back to Channels or Direct messages).
- **Reads.** RLS: own rows only, no admin override; stars and placements also need `private.can_read_channel(channel_id)`; sections and collapsed rows need the owner to still be in the workspace. A conversation the person lost access to is therefore absent from every read, whatever the client does. The rows are kept, so the arrangement comes back if access does (as for saved messages).
- **Writes** go through `/api` route handlers and six definer functions, service role only (security rule 1). The cap of 20 is checked under a per-person advisory lock.
- **Other tabs and devices.** Every write that changes something sends `sidebar.changed` with the workspace id only on `user:{id}` (security rule 3); listeners re-read the four tables under RLS. A new device reads them on first render, so collapsed sections are collapsed in the first HTML.

## Consequences
- Four reads per sidebar render instead of zero; each is a small indexed read of one person's rows, done once per request for both copies of the sidebar.
- The sidebar can only arrange conversations the person is in (`sidebar_state`, `dm_state`); a star on a public channel they left is kept but not shown until they rejoin.
- Tests: pgTAP for the RLS matrix of every table (owner, other member, guest, admin, anonymous), the lost-access drop-out, the cap and the name rules; integration tests for every route's 401, 400, 403, 404 and 409 with audit rows on denial; an e2e test that a collapse survives a reload and reaches a second tab.
