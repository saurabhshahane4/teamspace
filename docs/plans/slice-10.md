# Slice 10 · Search and quick switcher — plan

**Milestone:** Release 2, third slice (`docs/roadmap.md` row 10) · **Estimate:** 1.5 weeks (roadmap)
**Sources:** `docs/trd.md` §5.3, §6, `docs/prd.md` v1.3 §2.2, §4.10 (AC-48 to AC-50), §6 (NFR-Search), §7, `docs/decisions.md` §6, `docs/api.md` §4, `docs/data-model.md` §4.6, §5, §6, `docs/screens.md` SCR-04, SCR-08, SCR-09, `docs/handoff.md`, ADR-0004, ADR-0017, ADR-0018 (new), `docs/plans/slice-8.md` (Q-S8-9, the minimal switcher), `docs/plans/slice-9.md`

## 1. Goal

> A person types a few words, optionally with `in:#channel` and `from:@person`, and gets the messages and thread replies that match, newest first, from only the places they can read right now. Selecting one opens that channel, conversation or thread with the message in view and highlighted. Ctrl/⌘+K opens a switcher over channels they can see, their conversations and the people they may message; Enter opens the choice; it works by keyboard and screen reader alone.

Exit criteria (`docs/trd.md` §6): RLS-scoped search tests for every role; p95 measured on a seeded 1-million-message set (NFR-Search).

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-48: `message_search_idx` (GIN, `simple`), `search_messages`, the query parser, SCR-08 at `/w/:ws/search?q=`, a "Search" entry in the sidebar | Ranking by relevance, stemming, typo tolerance, searching files, people or channels from SCR-08 (the switcher does people and channels); saved searches |
| AC-49: the channel page opens at a message (`?at=`), loading the window around it; replies open their thread with the reply highlighted | A permalink "copy link to message" button (the URL works, there's no AC for the button) |
| AC-50: the switcher replaces Slice 8's minimal one: channels the caller can see (their own, and public ones they could join), their conversations, people they may message (`find_people`); selecting a person opens or starts the DM; a last option searches messages for the typed text | Notification settings, recent items, a "starred" section |
| NFR-Search: `pnpm search:load` (seed 500 people, 200 channels, 1M messages; measure p95 as signed-in users over HTTP) | Running it on staging (needs the owner and the Slice 0 staging work) |

Notes:
- **One pull request**, stacked on Slice 9 (#59), commits in the order plan → tests (seen failing) → database → app logic → UI → load script and numbers.
- **No write endpoint, no new error code.** Search is a read under the caller's session like the other reads in `docs/api.md` §4. The only write the switcher can cause is "start a DM", which is Slice 9's existing `POST /api/workspaces/:wsId/dms`.
- **Tests own their data** (as Slice 8 and 9). Every new e2e `describe` is tagged `@smoke`.
- **CI is blocked** by a GitHub billing problem at the time of writing, so local runs are the gate.
- NFR ids aren't ACs: `scripts/trace.ts` only lists `AC-nn` rows from the PRD, so NFR-Search isn't added to `done-acs.json`; the measurement is recorded here and in the pull request.

---

## 3. Work plan

### 3.1 Database (one migration, `supabase migration new slice10_search`)

| Task | Detail |
|---|---|
| 1 | `message_search_idx`: `gin (to_tsvector('simple', body)) where deleted_at is null`, and `message_created_idx`: `(created_at desc, id desc) where deleted_at is null` (the newest-first scan for common words), both `if not exists`; expression and partial indexes, no table rewrite (expand only) |
| 2 | `private.search_tsquery(words, phrases, prefix)`: a `tsquery` that can't be malformed; punctuation never reaches `to_tsquery`; null when nothing is searchable |
| 3 | `search_messages(ws, words, phrases, prefix, in, authors, before_at, before_id, limit)`: `security definer`, granted to `authenticated` only; channels = `private.can_read_channel(id)` for `auth.uid()` in the workspace; messages and replies not deleted, matching, newest first, keyset; finds the matches by walking the newest 5,000 messages when that fills the page, else through the text index (ADR-0018); returns ids, body, channel name, kind and visibility (no author names) |
| 4 | `find_people(ws, q)`: `security invoker`, people the caller may message (`private.can_message`) whose name or any word of it starts with `q`; max 8, never the caller |
| 5 | `pnpm db:types`, committed |

pgTAP (written first): `supabase/tests/search.test.sql`

| Case | Test |
|---|---|
| Member | finds words in a public channel and a private channel they're in, newest first; finds thread replies; word AND word; phrase; prefix of the word being typed |
| Non-member of a private channel | AC-07: finds nothing of it, and `in:` its name finds nothing (no existence leak) |
| **Admin who isn't a member** | AC-07, AC-45: nothing from the private channel and nothing from a DM they're not in (no override) |
| Invited guest | only their invited channel and their own DMs (AC-09); uninvited guest nothing |
| DM participant / non-participant | participant finds it; member, admin and guest outside it find nothing (AC-45) |
| Left | a person who left a private channel stops finding its messages at once (AC-15) |
| Deleted and edited | a deleted message never matches, even by its old words; an edited one matches its new text only (AC-18) |
| Filters | `in:` narrows to one channel; `from:` (`p_authors`) narrows to those authors |
| Equivalence | for each role above, `search_messages` for a word every message has returns exactly the ids a plain `select … from message` returns as that role (visible, not deleted) |
| Hostile input | `'`, `&`, `\|`, `!`, `:*`, `(`, `)`, `<->`, `\`, `%`, an empty array and null never raise and never widen the result |
| Grants | `anon` and `service_role` can't execute `search_messages`; `authenticated` can; `grants.test.sql` updated; `find_people` as `authenticated` only |
| `find_people` | a guest finds only people they share a channel with (AC-44); a member finds a guest only through a shared channel; never themselves; a word in the middle of a name matches; `%` and `_` are literal |

### 3.2 Application logic (`src/lib/search/`)

| Task | Detail |
|---|---|
| 1 | `query.ts`: `parseQuery` (words, phrases, prefix, `in:`, `from:`), `isEmptyQuery`, `highlightTerms`; limits (300 characters, 10 words, 5 phrases). Unit tests incl. quotes, unclosed quotes, `in:`/`from:` in any order and case, empty and whitespace, `'` `&` `\|` `!` `:*` `(` `)` `\\` `%`, very long input |
| 2 | `read.ts`: `searchMessages(db, ws, parsed, cursor)` → resolves `from:` through `profile` + `workspace_member` as the caller, calls the function, reads author names as the caller, returns `SearchPage { results, next }` (20 per page). A name that resolves to no one returns no results without calling the function |
| 3 | `snippet.ts`: a window of ~160 characters around the first match, marked parts as plain data (`{ text, match }[]`); rendered by React elements (security rule 7) |
| 4 | `src/lib/messages/read.ts`: `messagesAround(db, ws, channel, viewer, seq)`: up to 25 at or before `seq` and 25 after, top level, under RLS (the same as `messagesAroundUnread`, which it reuses) |
| 5 | `src/lib/switcher/` (`items.ts`): builds and ranks the switcher's entries from channels, conversations and people; pure, unit-tested |

### 3.3 UI

| Task | Detail |
|---|---|
| 1 | SCR-08 `/w/:workspaceId/search` (server component for the first page, client component for "Show more"): search field in a `role="search"` form, results, states in `screens.md`. Sidebar gets a "Search" link above "Channels" (SCR-02) |
| 2 | The channel page accepts `?at=<messageId>` (and `&thread=<parentId>&reply=<id>` for a reply): reads the window around the message under RLS, scrolls it into view and marks it (`data-search-target`, the `mention-me-bg` token with an outline); `hasOlder` and `hasNewer` come from the window so scrolling up and down load more pages (AC-19, AC-27). The thread panel loads replies until the highlighted one is in |
| 3 | The quick switcher (SCR-04 Quick switcher state): combobox + listbox with groups "Channels", "Direct messages", "People", "Search"; ↑/↓, Home/End, Enter, Esc; `aria-activedescendant`, `aria-selected`, a live region for the count; a person opens the existing one-to-one or starts it |
| 4 | Narrow layouts: SCR-08 is one column at 360 px; the switcher is a full-width sheet below `tablet` |

### 3.4 Tests

| Test | Layer | AC |
|---|---|---|
| pgTAP `search.test.sql`, `grants.test.sql` extended (table above) | pgTAP | AC-48, AC-07, AC-21, AC-45, AC-09 |
| Unit: `parseQuery` and friends, `snippet`, the switcher's ranking, `messagesAround` windowing helpers | Unit | AC-48, AC-49, AC-50 |
| Integration (`tests/integration/search.test.ts`), real sign-ins through PostgREST: `searchMessages` as member, as the admin who isn't in a private channel, as a guest; `anon` is refused; names of authors a guest can't see stay empty; `find_people` | Integration | AC-48, AC-07, AC-09, AC-44, AC-45 |
| E2E (`@smoke`): type words, see results newest first, filters; open an old message beyond the first 50 (highlighted, in view, scrolling up and down still pages); open a thread reply (panel open, reply highlighted); someone else's private-channel word finds nothing; the switcher by keyboard (channel, DM, person starts a DM, "Search messages for"); both ARIA patterns | E2E | AC-48, AC-49, AC-50 |
| axe on SCR-08 (results, empty, no results) and the open switcher at 360 and 1280 px | E2E | NFR-06 |

### 3.5 NFR-Search (`pnpm search:load`)

`scripts/search-load.ts` + `scripts/search-load.sql` seed, in the local database only: 500 people (1 admin, 459 members, 40 guests), 200 channels (140 public, 60 private; each member in 15 public and 5 private, each guest in 3), 1,000,000 messages (a skewed word distribution: a few words in a third of the messages, most rare; 8% get a reply; 1% deleted) and build the index. `measure` signs in as a member, the admin and a guest and times, over HTTP through PostgREST (so row-level security, the function and the network hop are in the number), each of: a rare word, a medium word, a common word, two words, a phrase, a 3-letter and a 2-letter prefix, a word with `in:`, a word with `from:`, page 2 of a search, and a word that matches nothing; each 40 times after 3 warm-up calls; p50, p95 and max per query. `clean` removes only the load rows; `supabase db reset` restores the seed for the other suites. Results are in §5 and the pull request.

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-48 to AC-50 have passing tests at the layers above
- [ ] `search_messages` is `authenticated`-only and pgTAP proves it returns exactly what the caller's own `select` on `message` would, for every role; no admin override; no DM leak
- [ ] No `dangerouslySetInnerHTML`; matches marked with React elements; no message text in any Realtime event (none are added)
- [ ] NFR-Search measured at the PRD §7 limits and the numbers recorded (< 1 s p95)
- [ ] axe clean on the new states at 360 and 1280 px; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists AC-48 to AC-50; `pnpm trace` green
- [ ] Deployed to staging and smoke-tested there; the load script run on staging (needs a human)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| Search leaks what RLS hides | A private or DM message, a deleted or old-edit text turns up | The function asks the `message` policy's own helper; the equivalence test compares with a plain `select` as each role; every case in §3.1 is a test |
| Slow on common words | p95 near 1 s | Custom plans per call, the GIN index restricted to the readable channels; measured at 1M (§7); fall back to a `(created_at)` index if a plan regresses |
| The index build locks writes on a big table | Posting stalls during deploy | `if not exists` and a note to build `concurrently` by hand first on production; at launch the table is small |
| A definer function drifts from the policy | A later change to `can_read_channel` | Search calls the helper, so it follows; the equivalence test is in the suite |
| The window around a message breaks paging | AC-19 or AC-27 regress | The channel page keeps one loaded list with `hasOlder` / `hasNewer`; existing e2e (AC-19, AC-27) re-run; new e2e scrolls both ways from a result |
| Local Auth throttling and load | e2e sign-in timeouts | Tests make few users; run spec files singly; report what still fails |

## 6. Questions and decisions

The owner delegated these: **decided by Claude on the owner's behalf, 2026-11-29.** The "Spec" column says where the spec changed in this pull request.

| # | Question | Decision | Spec |
|---|---|---|---|
| Q-S10-1 | Which search engine | Postgres full-text in the same database (ADR-0018). No external service: one copy of the data, so a leave, delete or edit takes effect at once and there is no second place to enforce access | ADR-0018 |
| Q-S10-2 | Text configuration | `simple`: no stemming, no stop words, any language, names and ids match as typed. The word being typed matches by prefix. A stemmed index can be added later | ADR-0018, `data-model.md` §4.6 |
| Q-S10-3 | How to index | An expression GIN index, partial on `deleted_at is null`, not a generated column: no table rewrite, expand-only, backward compatible (CLAUDE.md). The migration says to build it `concurrently` by hand on a big production table | `data-model.md` §4.6, §8 |
| Q-S10-4 | How visibility is enforced | A `security definer` function that asks `private.can_read_channel` once per channel for `auth.uid()` (no actor argument), because under RLS the planner can't use the text index (measured 2.5 s at 100,000 messages as `security invoker`). Proven equal to the caller's own `select on message` for every role in pgTAP. Author names, `from:` resolution, people and channel names stay under the caller's own RLS. **Security-relevant** | ADR-0018, `data-model.md` §5, §6 |
| Q-S10-5 | Query syntax | Words are ANDed; `"quoted text"` is a phrase; `in:#name` (or `in:name`); `from:@name` (or `from:@"first last"`), the start of a display name or of any word in it, any person matching; keys in any case and position; the last word, unless the text ends in a space or a quote, matches by prefix; at most 300 characters, 10 words, 5 phrases; a repeated filter: the last one wins | `screens.md` SCR-08, `api.md` §4 |
| Q-S10-6 | Filters alone | `in:#x` or `from:@y` without a word shows "Add a word to search for" instead of listing a channel's messages: search is by words (AC-48), and browsing a channel has its own screen | `screens.md` SCR-08 |
| Q-S10-7 | What "can read now" includes | Messages in channels the person is in, in **public channels they haven't joined** (they can preview those, AC-06; the result is marked "Not joined"), in their own DMs, and their thread replies. Never: private channels they aren't in, DMs they aren't part of (admins included), deleted messages, earlier text of an edited message, a channel they left | `screens.md` SCR-08 |
| Q-S10-8 | Which workspace | The one in the URL (`/w/:ws/search`); a person in several workspaces searches one at a time | `screens.md` SCR-08 |
| Q-S10-9 | Order and paging | Newest first by `(created_at, id)`, 20 per page, keyset cursor, "Show more" (no infinite scroll: the footer and keyboard users keep control). Results are a snapshot of the moment they were read; a new message doesn't appear until the next search | `screens.md` SCR-08, `api.md` §4 |
| Q-S10-10 | Marking matches | In the front end, as React text and `<mark>` elements, on a snippet of about 160 characters around the first match. `ts_headline` is not used: it returns HTML (security rule 7) | `screens.md` SCR-08 |
| Q-S10-11 | Opening a result (AC-49) | The channel or DM page with `?at=<messageId>`: the server reads the top-level messages around it under RLS (25 at or before, 25 after) and the client scrolls to it and marks it with the `mention-me-bg` token plus a focus-coloured outline, `data-search-target`. A reply opens `?at=<parentId>&thread=<parentId>&reply=<replyId>`: the list is around the parent, the thread panel opens, loads pages until the reply is there and marks it. Paging up and down continues from the window (AC-19, AC-27 unchanged). If the message was deleted since, the page opens normally at the latest (nothing breaks; the link just doesn't highlight) | `screens.md` SCR-04, SCR-08, `api.md` §4 |
| Q-S10-12 | Endpoints, audit and errors | None. Search and the switcher read under RLS; a search the caller can't see anything for is simply empty, not an error. No audit rows (reads aren't audited; nothing is denied). No new error code | `api.md` §4 |
| Q-S10-13 | Rate limit and cost | No limit and no `statement_timeout` for now: no AC names one, queries are bounded (20 rows, 300 characters, 10 words) and p95 is measured. Revisit with Slice 11 and the staging measurement | `api.md` §5 |
| Q-S10-14 | Where search starts | A "Search" link above "Channels" in the sidebar, the switcher's last option ("Search messages for …") and the URL. No global `/` shortcut: single keys are already used (Q-S8-10) and AC-63 lists the shortcuts | `screens.md` SCR-02, SCR-08 |
| Q-S10-15 | Switcher entries and order | Channels the caller can see (their own, and public ones they haven't joined, marked "Not joined"), their conversations (by the others' names), people they may message (`find_people`, max 8, only when something is typed), then "Search messages for …". With nothing typed: the caller's channels and conversations. Ranking: name starts with the text, then a word starts with it, then contains it; ties by the sidebar's order; at most 6 channels, 3 conversations and 3 people (8 and 4 with nothing typed), so no group crowds out another. A person with an existing one-to-one is listed as that conversation, not twice | `screens.md` SCR-04 Quick switcher |
| Q-S10-16 | Selecting a person | Opens the one-to-one if it exists, else calls `POST /api/workspaces/:wsId/dms` (AC-42), the same as "Message" in SCR-06. A refusal shows "You can't message that person." in the switcher and stays open | `screens.md` SCR-04, SCR-09 |
| Q-S10-17 | Switcher keyboard and screen reader | The WAI-ARIA combobox with a listbox: the field has `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-autocomplete="list"`, `aria-activedescendant`; options `role="option"` with `aria-selected`, in groups with `role="group"` and `aria-labelledby`; a polite live region says "n results" or "No matches"; ↑/↓ wrap (Home and End keep editing the text, as in the WAI-ARIA combobox pattern), Enter opens, Esc closes and returns focus. Mouse: click opens | `screens.md` SCR-04 |
| Q-S10-18 | Guests | The same functions with the same helper: a guest's search finds only their invited channels and their own DMs (AC-09); the switcher shows only those channels and people they share a channel with; public channels are never offered to them (they can't read them) | `screens.md` SCR-08 |
| Q-S10-19 | NFR-Search | Measured with `pnpm search:load` over HTTP as signed-in users (member, admin, guest); NFR ids aren't in `done-acs.json` because `trace.ts` only knows ACs. The 1M dataset is local only and removed with `clean` or `supabase db reset` | ADR-0018, this plan §3.5 |

## 7. Results

Measured 2026-11-29 on the owner's Mac (Docker, local stack), `pnpm search:load seed` then `measure`: 1,080,975 messages (500 people, 200 channels; 724 to 745 MB with indexes, GIN index 49 MB; seed 114 to 142 s including the index build). Each query is timed over HTTP through PostgREST as the signed-in person, including `from:` resolution and the author-name read, 40 runs after 3 warm-ups.

| Person | Slowest query (p95) | Typical p95 | Worst max |
|---|---|---|---|
| Member (20 channels) | `from:@person` + common word, 115 ms | 35 to 111 ms | 292 ms |
| Admin, not a member of the private channels | `from:@person` + common word, 168 ms | 29 to 86 ms | 325 ms |
| Guest (3 channels) | phrase of two words, 58 ms | 9 to 95 ms | 141 ms |

**Worst p95 of any query: 168 ms against the 1,000 ms target (PASS).** The first design (text index alone, then sort) took 0.3 to 1.3 s p95 for common words and prefixes; a plain `security invoker` search took 2.5 s at 100,000 messages (ADR-0018). Re-run on staging by a person.

## 8. After this slice

Slice 11 (activity and notifications) can link its items with the same `?at=` jump. Slice 12 (files) keys Storage access on `private.can_read_channel`, as search does. If people ask for stemming or ranking, add a second index and a new ADR; this one stays valid for the "newest first" contract.
