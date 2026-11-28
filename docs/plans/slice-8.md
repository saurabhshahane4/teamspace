# Slice 8 · Polish — plan

**Milestone:** Release 2, first slice (`docs/roadmap.md` row 8) · **Estimate:** 1 week (roadmap)
**Sources:** `docs/trd.md` §5, §6, `docs/prd.md` v1.3 §2.2, §4.9 (AC-46, AC-47), §4.13 (AC-62, AC-63), `docs/decisions.md` §6 (R2-3, R2-7, R2-9), `docs/api.md` §2, §3.5, §4, §6, `docs/data-model.md` §4, §5, §6, §7, `docs/screens.md` SCR-04, SCR-05, `docs/handoff.md` (MessageRow "with reactions", Code, Modal), ADR-0003, ADR-0004, ADR-0005, ADR-0007, ADR-0011

## 1. Goal

> People can react to a message with an emoji and see, live, who reacted. Messages render a small, safe formatting subset (bold, italic, strike, code, code blocks, quotes, lists, links) built from React elements, never HTML. Unsent text survives switching conversations and reloading, and the sidebar marks conversations with a draft. The keyboard gets a shortcut framework: a quick switcher on Ctrl/⌘+K, ↑ to edit your last message, Esc to mark read, Alt+↑/↓ through the sidebar and `?` for the list.

Exit criteria (`docs/trd.md` §6): reactions live across browsers; the formatting renderer is unit-tested against HTML injection; drafts survive a reload.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-46: `reaction` table with RLS, `add_reaction` / `remove_reaction`, `PUT` / `DELETE /api/messages/:id/reactions/:emoji`, `reaction.changed` (ids only) on `channel:{id}`, reaction chips under a message (count, highlighted when yours, who on hover and focus) and an "Add reaction" picker, in the channel list and the thread panel | Reactions on direct messages (Slice 9 adds the conversation type; the table keys on `channel_id` and the rule is "can post there", so DMs inherit it); custom emoji; reaction notifications (Slice 11) |
| AC-47: `src/lib/messages/format.ts` parses the subset into a tree; `MessageBody` renders it as React elements (text nodes, `<strong>`, `<em>`, `<s>`, `<code>`, `<pre>`, `<blockquote>`, `<ul>`, `<ol>`, `<a>`). Unit tests against HTML and script injection, `javascript:` URLs, nested and unterminated markers | A formatting toolbar or live preview in the composer; link previews (R2-8); escape sequences (`\*`) |
| AC-62: drafts of every channel and thread composer in `localStorage`, restored on mount, kept across navigation, reload and other tabs, cleared on send or when emptied; the sidebar marks a channel that has a draft (in the channel or one of its threads) | Drafts on the server (none: message text stays out of anything but `message`); drafts for direct messages (Slice 9 uses the same store with its own conversation key) |
| AC-63: the shortcut framework (`src/lib/shortcuts/`), the `?` list, Alt+↑/↓ through the sidebar, ↑ in an empty composer, Esc marks read, and a minimal quick switcher over the channels in the sidebar (Q-S8-9) | The full quick switcher of AC-50 (direct messages, people, public channels you haven't joined, search: Slice 10 replaces the minimal one); user-configurable shortcuts |

Notes:
- **One pull request**, as the owner asked, instead of the five of Slice 7; the commits follow the same order (plan → tests → database → API → UI), and the tests go in before the code that makes them pass.
- **Tests own their data.** Each e2e test makes its own private channel and, where it needs one, its own user (`e2e/support/users.ts`), because the posting rate limit (10 per 10 s) and `read_state` are shared across parallel workers.
- **Every new e2e `describe` is tagged `@smoke`**, like the existing specs.
- **CI is blocked** by a GitHub billing problem at the time of writing, so the local runs listed in the pull request are the gate: lint, typecheck, unit, `supabase db reset` + pgTAP, integration, `db:check-rls`, `trace` and e2e with `--workers=2`.

---

## 3. Work plan

### 3.1 Database (one migration, `supabase migration new slice8_reactions`)

| Task | Detail |
|---|---|
| 1 | `public.reaction (message_id, user_id, emoji, channel_id, created_at)`, PK `(message_id, user_id, emoji)`; `message_id` cascades with the message, `user_id` references `profile`, `channel_id` references `channel` (denormalised for RLS, as `message_mention` does); index `(message_id)` |
| 2 | RLS in the same migration: SELECT when `private.can_read_channel(channel_id)` (data-model §6). Grants: SELECT only for `authenticated`, nothing for `anon` |
| 3 | `add_reaction(actor, message, emoji, request_id)` and `remove_reaction(actor, message, emoji)`: message exists and isn't deleted (`message_not_found`); actor can read the channel (else `message_not_found`, AC-37) and is a channel member (`not_a_member`); emoji 1–32 characters (`validation_failed`); at most 20 distinct emoji per message (`limit_reached`); idempotent (adding twice, or removing what isn't there, answers `ok` with `changed: false`). `EXECUTE` for `service_role` only |
| 4 | Trigger after insert or delete on `reaction`: `reaction.changed { messageId }` on `channel:{channel_id}`, via `realtime.send` (ids only) |
| 5 | `pnpm db:types`, committed |

pgTAP (written first): `reactions.test.sql` (write functions and the event), `rls_reactions.test.sql` (the matrix below), `grants.test.sql` extended.

| Who | Reads reactions | Adds or removes |
|---|---|---|
| Member of the channel | yes | yes |
| Member or admin reading a public channel they haven't joined | yes | `not_a_member` |
| Non-member of a private channel | no | `message_not_found` |
| Admin not in a private channel | no | `message_not_found` |
| Guest invited to the channel (a member) | yes | yes |
| Guest not in the channel | no | `message_not_found` |
| Outsider | no | `message_not_found` |

### 3.2 API and contracts

| Task | Detail |
|---|---|
| 1 | `PUT /api/messages/:id/reactions/:emoji` → 204 and `DELETE` on the same path → 204. Handler order: `requireUser()` → Zod (`:id` uuid, `:emoji` one emoji) → `authorizeReaction()` (action `reaction.add` / `reaction.remove`) → on deny `writeAudit(reaction.denied)` + `apiError()` → `rpc('add_reaction' / 'remove_reaction')`; refusals from the function are audited the same way |
| 2 | `src/lib/contracts/reactions.ts` (`Emoji`, `ReactionChanged`, `parseReactionChanged`, key-only), error code `limit_reached` reused; audit action `reaction.denied` |
| 3 | `authorize()`: pure `decideReaction()` mirroring the function; matrix unit tests |

### 3.3 UI

| Task | Detail |
|---|---|
| 1 | `src/lib/reactions/` (`ReactionsProvider`, `useReactions`): batches the visible message ids, reads `reaction` under RLS with the reactor's name, refetches a message on `reaction.changed` and all of them on a rejoin, toggles optimistically and reverts on failure |
| 2 | `useChannelTopic` listens for `reaction.changed`; `MessageRow` shows chips and the "Add reaction" button (channel list and thread panel) |
| 3 | `src/lib/messages/format.ts` + `MessageBody` rendering the tree |
| 4 | `src/lib/drafts/` (store, `useDraft`), `Composer` takes the draft; sidebar `ChannelLink` shows the draft mark |
| 5 | `src/lib/shortcuts/` (key matching, list, provider), `ShortcutsDialog`, `QuickSwitcher` |

### 3.4 Tests

| Test | Layer | AC |
|---|---|---|
| pgTAP: `add_reaction` / `remove_reaction` idempotent; `reaction.changed` carries `messageId` only; RLS matrix of §3.1; grants | pgTAP | AC-46 |
| `AC-46 · PUT adds a reaction, a second PUT is idempotent, DELETE removes it`; `a non-member gets 403 not_a_member, audited`; `a public-channel reader who hasn't joined gets 403`; `a guest outside the channel gets 404 message_not_found`; `the 21st distinct emoji gets 409 limit_reached`; `text that isn't an emoji gets 400` | Integration | AC-46 |
| `AC-46 · authorize() reaction matrix` | Unit | AC-46 |
| `AC-46 · reaction.changed parses with Realtime's id and rejects message content` | Unit | AC-46 |
| `AC-47 · …` formatter: each marker, nesting, unterminated markers, markers inside code, lists, quotes, fences, `<script>` and `<img onerror>` stay text, `javascript:` and `data:` URLs aren't linked, link trimming, mentions inside formatting | Unit | AC-47 |
| `AC-47 · rendering never produces HTML elements outside the subset` (renders with `react-dom/server`, no `dangerouslySetInnerHTML` in `src/`) | Unit | AC-47 |
| `AC-62 · the draft store round-trips, ignores corrupt values and clears on empty` | Unit | AC-62 |
| `AC-63 · key matching: ?, Ctrl/⌘+K, Alt+↑/↓, Esc; typing in a field isn't a shortcut` | Unit | AC-63 |
| `AC-46 · a reaction shows for a second browser within 1 s, with count, highlight and who on hover and focus` (two contexts) | E2E | AC-46 |
| `AC-47 · a message renders bold, italic, code and a link that opens in a new tab; typed HTML stays text` | E2E | AC-47 |
| `AC-62 · unsent text survives switching channels and a reload, the sidebar marks the channel, sending clears both` (channel and thread) | E2E | AC-62 |
| `AC-63 · ? lists the shortcuts, Ctrl+K switches channel, ↑ edits the last message, Esc marks read, Alt+↑/↓ moves through the sidebar` | E2E | AC-63 |
| axe on a message with reactions, the picker, the shortcuts list and the switcher at 360 and 1280 px | E2E | NFR-06 |

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-46, AC-47, AC-62, AC-63 have passing tests at the layers above
- [ ] `reaction` ships with RLS, SELECT-only grants and pgTAP in one migration; `db:check-rls` passes
- [ ] `add_reaction` and `remove_reaction` are `service_role`-only (pgTAP grants) and mirrored by `authorize()` (unit)
- [ ] The event stays ids only (`reaction.changed`); no `dangerouslySetInnerHTML` anywhere
- [ ] axe clean on the new states; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists the Slice 8 ACs; `pnpm trace` green
- [ ] Deployed to staging and smoke-tested there (needs a human)

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| Reactions read one query per message | Slow lists | The provider batches the visible ids into one `in (...)` read, and only refetches the message an event names |
| A reaction event is missed while offline | Stale chips after a reconnect | The provider rereads every watched message on each rejoin of `channel:{id}` (the same hook as catch-up) |
| `localStorage` unavailable (private window, blocked) | Throws | Every access is in try/catch; without storage the draft lives in memory for the page |
| Esc closes dialogs and the mention menu already | Esc marks read while a dialog closes | The handler ignores events whose default was prevented and any event while a `dialog[open]` exists |
| Alt+↑/↓ types special characters on macOS | A stray character in the composer | The handler calls `preventDefault()` |
| Shortcuts fire while typing | `?` typed into the composer opens the list | Single-key shortcuts (`?`) ignore events from inputs, textareas and editable elements; modified ones (Ctrl/⌘+K, Alt+arrows, Esc) work anywhere |
| Formatting regex backtracking on a 4,000-character body | Slow render | A single left-to-right scanner with bounded look-ahead and a nesting limit; a unit test renders a pathological body inside a time budget |
| Another worker's page reads or posts in a shared channel | Flaky counts | Each test makes its own channel and users |

## 6. Questions and decisions

The owner delegated these: **decided by Claude on the owner's behalf, 2026-11-28.** Where the answer sharpened the spec, the spec changed in this pull request; the "Spec" column says where.

| # | Question | Decision | Spec |
|---|---|---|---|
| Q-S8-1 | Shape of the reactions table | One row per `(message, user, emoji)`, with `channel_id` copied from the message so RLS is a single helper call, as `message_mention` does. Counts are computed on read | `data-model.md` §4.7a, §6 |
| Q-S8-2 | "Anyone who can post where a message is" | Channel members, whatever their workspace role (an invited guest is a member and can post, AC-14 (4)). A member or admin previewing a public channel they haven't joined can read reactions but not add them: 403 `not_a_member`. A caller who can't read the channel gets 404 `message_not_found` (AC-37) | `api.md` §3.5, `data-model.md` §5 |
| Q-S8-3 | Which emoji | The picker offers 12 (👍 ❤️ 😂 🎉 😮 😢 🙏 👀 ✅ 🔥 🚀 💯). The server accepts any single emoji (Zod: one grapheme of emoji code points, at most 32 UTF-16 units, so skin tones and flags work) and refuses anything else with 400; no free text. At most 20 distinct emoji per message: 409 `limit_reached`. The database checks only length (1–32) | `api.md` §3.5, `data-model.md` §4.7a |
| Q-S8-4 | HTTP shape | `PUT` and `DELETE /api/messages/:id/reactions/:emoji`, both idempotent, 204. The emoji is in the path (URL-encoded), so there's no body to parse and a retry is safe | `api.md` §3.5 |
| Q-S8-5 | Event | `reaction.changed { messageId }` on `channel:{id}` for adds and removes, ids only. The client rereads that message's reactions under RLS. It doesn't bump `message.change_seq`, so catch-up isn't involved: the provider rereads on rejoin instead | `api.md` §6, `data-model.md` §7.2 |
| Q-S8-6 | Audit | Denials (`authorize()` and the function's refusals) are audited as `reaction.denied`, outcome `denied`, target the message's channel, the code as reason. Successful adds and removes aren't audited, like edits and deletes (ADR-0005 lists no event) | `ADR-0005` unchanged; `src/lib/contracts/audit.ts` |
| Q-S8-7 | Reactions on a deleted message, or one with replies only as a placeholder | Not allowed (404 `message_not_found`); existing rows stay but nothing shows them. Reactions on a reply work as on any message | `api.md` §3.5 |
| Q-S8-8 | Rate limit | None beyond the 20-emoji cap: each write is one small row and no AC names a limit (api.md §5 gets a note). Revisit with Slice 11's notifications | `api.md` §5 |
| Q-S8-9 | Ctrl/⌘+K belongs to AC-50 (Slice 10) | A minimal switcher is built now so AC-63 is true as written: a dialog (combobox, listbox, Enter opens) over the channels in the caller's sidebar (`sidebar_state`, so private channels they aren't in never appear, AC-07). Slice 10 replaces its source with the full search (direct messages, people, public channels); AC-50 stays not done | `screens.md` §3 SCR-02, SCR-04 |
| Q-S8-10 | What "moves between sidebar items" means | Alt+↓ / Alt+↑ move keyboard focus to the next or previous sidebar item (channels, Browse, Invite), wrapping at the ends; Enter opens it. Focus, not navigation, so a stray press never changes the page | `screens.md` SCR-04 |
| Q-S8-11 | What "Esc marks the current conversation read" means | On a channel the viewer is a member of, Esc posts `POST /read` with the channel's newest message (loading to the newest first when pages are pending), clearing its sidebar count in every tab. It does nothing while a dialog is open or when another control already used the key (mention menu, inline editor), and the "New messages" line stays for the visit. A polite status line says "Marked as read" | `screens.md` SCR-04 |
| Q-S8-12 | Where drafts live | `localStorage`, key `teamspace:draft:v1:{userId}:{workspaceId}:{conversation}` where `conversation` is `{channelId}` or `{channelId}:{parentMessageId}` for a thread; value `{ text, picks }` (picks are the mentions chosen from the menu, so a restored draft still sends real mentions). Nothing is sent to the server (no message text outside `message`; the owner's Release 2 rule). Keying by user means a shared computer doesn't show one person's draft to the next. Cross-tab: the `storage` event keeps tabs in step | `screens.md` SCR-04, `handoff.md` §6 |
| Q-S8-13 | When is a draft cleared | When it is sent (cleared at once; a send that comes back refused puts the text back, as today), when the text becomes empty or whitespace, never on a timer. Failed sends that stay as "Not sent" are messages, not drafts | `screens.md` SCR-04 |
| Q-S8-14 | Sidebar mark | A small pencil icon with the hidden text "(draft)" after the channel name, for a channel that has a draft in its composer or in one of its threads; the channel being typed in shows it live | `screens.md` SCR-02 |
| Q-S8-15 | Formatting grammar | Inline: `*bold*`, `_italic_`, `~strike~`, `` `code` ``. A marker opens only after the start of the text or a non-alphanumeric character and before a non-space, and closes at the next same marker preceded by a non-space and followed by the end or a non-alphanumeric character, so `snake_case_name` and `2*3*4` stay as typed; the first closer wins; an unterminated marker stays as typed. Bold, italic and strike nest (to depth 4); code takes its content literally. Block: a fenced block (```` ``` ```` alone on its line, closed by another; an unclosed fence stays as typed), `> ` quotes, `- ` bullet lists and `1. ` numbered lists (consecutive lines). `http://` and `https://` addresses become links (`target="_blank"`, `rel="noopener noreferrer nofollow"`), trailing punctuation left out, nothing else linked. Mention tokens (`<@id>`) stay chips, also inside bold, quotes and lists. Everything else, including `<b>` and `<script>`, is a text node | `prd.md` AC-47 unchanged; `screens.md` SCR-04; `handoff.md` §6 |
| Q-S8-16 | Who sees the reaction names | Anyone who can read the channel, which is who can read the message. A guest's names come under the same `profile` RLS (AC-09): someone they can't read shows as "Someone" | `data-model.md` §6 |
| Q-S8-17 | ↑ in an empty composer | Opens the inline editor of the viewer's newest own message in the list (the thread's newest own reply, in the thread composer); nothing happens when there is none. A mention menu that is open keeps its own arrow keys | `screens.md` SCR-04 |

## 7. After this slice

Slice 9 (direct messages) adds a conversation type; reactions, drafts and the shortcut list carry over by keying on the conversation. Slice 10 replaces the minimal switcher's source (Q-S8-9).
