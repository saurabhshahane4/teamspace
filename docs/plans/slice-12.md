# Slice 12 · Files and images — plan

**Milestone:** Release 2, fifth slice (`docs/roadmap.md` row 12) · **Estimate:** 1.5 weeks (roadmap)
**Sources:** `docs/trd.md` §5.3, §6, `docs/prd.md` v1.3 §2.2, §4.4, §4.12 (AC-55 to AC-57), `docs/decisions.md` §6 (R2-10), `docs/api.md` §2, §3.5, §5, `docs/data-model.md` §4, §5, §6, §7, `docs/screens.md` SCR-04, SCR-05, SCR-09, `docs/handoff.md`, ADR-0003, ADR-0004, ADR-0005, ADR-0007, ADR-0017, ADR-0020 (new), `docs/plans/slice-9.md` (a DM is a channel), `docs/plans/slice-11.md` (stack base)

## 1. Goal

> Anyone who can post can attach up to ten files, each up to 25 MB, to a message by picker, drag and drop or paste, sees progress while they upload, and gets a clear error for a file that is too big or too many. Images show as inline previews that open full size in an accessible dialog; other files show as a card with name, size and a download action. A file opens only for people who can read its message, its link expires after five minutes and is renewed on demand, and deleting the message deletes its files.

Exit criteria (`docs/trd.md` §6): ADR for Storage; storage policies tested for non-members; files removed with their message.

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-55: composer picker, drop and paste; progress; limits (10 files, 25 MB) with clear errors; channels, DMs and thread replies; a message with files and no text | Resumable or chunked uploads, folders, upload from a URL, a file library or "all files" view, renaming a file, adding or removing a file on a sent message |
| AC-56: inline previews for PNG, JPEG, GIF, WebP and an image dialog; a card (name, size, download) for everything else | Thumbnails or resizing, EXIF stripping, video or audio players, PDF previews, SVG as an image |
| AC-57: private bucket, `attachment` table with RLS, signed links of five minutes renewed on demand, delete with the message, sweep of abandoned uploads | Virus scanning (a known limitation, ADR-0020), a scheduler for the sweep, per-workspace quotas, search over file names |
| Out of scope: avatars (Slice 14), file names in search (Slice 10 is done; AC-48 covers message text only), file text in notifications | |

Notes:
- **One pull request**, stacked on Slice 11 (#61, on #60, on #59), commits in the order plan → tests (seen failing) → database → API → app logic → UI.
- **CI is blocked** by a GitHub billing problem at the time of writing, so local runs are the gate.
- **Tests own their data** and every new e2e `describe` is tagged `@smoke`.
- **New error codes** (api.md §2 and `errors.ts` together): `attachment_not_found` 404, `attachment_not_ready` 409, `file_too_large` 413, `too_many_files` 422, `file_type_mismatch` 422. New audit action `attachment.denied`.

---

## 3. Work plan

### 3.1 Database (one migration, `supabase migration new slice12_files`)

| Task | Detail |
|---|---|
| 1 | The private bucket `attachments` (`insert into storage.buckets`, 26214400 bytes); `storage.objects` keeps RLS on with no `anon` or `authenticated` policy |
| 2 | `attachment` (`data-model.md` §4.7e), indexes, RLS `select` for `authenticated` only (status `attached` and `private.can_read_channel(channel_id)`) |
| 3 | `attachment_cleanup (storage_path)`: RLS on, no policy, no grant for `authenticated` |
| 4 | `message_body_length` relaxed to 0..4000 (Q-S12-5); `post_message(..., p_attachments uuid[] default '{}')` claims attachments, rejects an empty message without files; `edit_message` keeps an empty body only when the message has files; `delete_message` removes the rows and queues the objects |
| 5 | `create_attachment`, `complete_attachment`, `discard_attachment`, `sweep_attachments`, `finish_attachment_cleanup` (service role only) |
| 6 | pgTAP: row visibility per role, `storage.objects` closed to `authenticated`, no direct writes to `attachment`, post claims and refusals, delete queues, sweep |

### 3.2 API (`src/app/api/**`, helpers in `src/lib/files/`)

| Task | Detail |
|---|---|
| 1 | `POST /api/channels/:id/attachments` (create + signed upload URL; opportunistic sweep) |
| 2 | `POST /api/attachments/:id/complete` (sniff, verify, mark ready), `DELETE /api/attachments/:id` (discard own unattached file) |
| 3 | `GET /api/attachments/:id/content` (RLS check as the caller, `302` to a 300 s signed URL, `attachment.denied` audit) |
| 4 | `POST /api/channels/:id/messages` takes `attachmentIds`; `PATCH`/`DELETE /api/messages/:id` as before, the delete drains the cleanup queue |
| 5 | `Message.attachments` read under RLS in `src/lib/messages/read.ts` |

### 3.3 App logic and UI

| Task | Detail |
|---|---|
| 1 | `src/lib/files/limits.ts` (constants, `checkSelection`, `formatSize`), `upload.ts` (XHR with progress), `sniff.ts` (server) |
| 2 | Composer: attach button, hidden file input, drop and paste, a list of files with progress, remove and retry, Send enabled by text or by files; used by the channel, DM and thread composers |
| 3 | Message row: `AttachmentList` (image previews, file cards), `ImageViewer` (native `dialog`) |

### 3.4 Tests (first, seen failing)

pgTAP (`attachment_rls`, `attachment_functions`), integration (`attachments.test.ts`), unit (`files/limits`, `files/sniff`, `messages` contract), e2e (`files.spec.ts`, `@smoke`, axe at 360 and 1280 px).

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-55 to AC-57 have passing tests at the layers above
- [ ] The new tables ship with RLS, `SELECT`-only grants and pgTAP in the same migration; `pnpm db:check-rls` green
- [ ] `authenticated` can't upload, update, delete or list in the bucket (pgTAP)
- [ ] No file name, size or URL in any Realtime event; the browser never gets a long-lived link
- [ ] No `dangerouslySetInnerHTML`; file names render as text
- [ ] The service-role key still appears only in `src/lib/supabase/service.ts`
- [ ] axe clean on the new states at 360 and 1280 px; keyboard walk-through and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists AC-55 to AC-57 only when each is fully tested; `pnpm trace` green

## 5. Risks

| Risk | Sign | Response |
|---|---|---|
| A file type that renders in a page (SVG, HTML) | Script runs on open | Only four sniffed image types are previews; every download carries `Content-Disposition: attachment`; a file declared as an image but not one is refused; tested with an SVG named `.png` |
| A link outlives access | A removed member still opens a file | The link is minted per request after an RLS read; it lives 300 s; the client links to the route, not to the URL; tested |
| Bytes and rows drift | Orphaned objects | Attach-time size check, 24 h sweep, a cleanup queue for deletes; tested |
| A retry attaches twice or fails | Duplicate or "not pending" on a resend | `post_message` returns the existing message before looking at files (AC-31); tested |
| Large uploads and test time | Slow e2e | Test files are small except one 26 MB size-limit check that is refused before upload |

## 6. Questions and decisions

The owner delegated these: **decided by Claude on the owner's behalf, 2026-11-29.** The "Spec" column says where the spec changed in this pull request.

| # | Question | Decision | Spec |
|---|---|---|---|
| Q-S12-1 | Where do files live and who can reach them | A private Supabase Storage bucket `attachments`, created in the migration. `storage.objects` has no policy for `anon` or `authenticated`: nobody uploads, lists, updates, deletes or reads except through the service role in `/api` (security rule 1). ADR-0020 | ADR-0020, `data-model.md` §4.7e, §6 |
| Q-S12-2 | Object path | `{workspace_id}/{channel_id}/{attachment_id}`; no user-supplied text in the path. The display name is kept in the row, cleaned of path separators and control characters, at most 255 characters | `data-model.md` §4.7e |
| Q-S12-3 | Upload flow | create row and signed upload URL → browser PUTs (XHR, for progress) → `complete` sniffs and verifies → the message post claims the file. Three row states: `pending`, `ready`, `attached` | `api.md` §3.5b |
| Q-S12-4 | How is the file type decided | From the first bytes on the server, never from the client. PNG, JPEG, GIF and WebP are images; everything else is a file. A file declared as one of those four (by MIME type or extension) whose bytes are not one is refused with `file_type_mismatch` and removed; so an SVG or HTML named `.png` can't get in. A genuine `.svg` or `.html` is a plain file | ADR-0020, `api.md` §3.5b |
| Q-S12-5 | A message with files and no text | Allowed. The post body may be empty when at least one file is attached; the database check on `message.body` becomes 0 to 4,000 characters, and `post_message` returns `validation_failed` for an empty body with no files, so a message is never empty. The 4,000 limit (AC-41) still applies to text. Editing: the text may be cleared only on a message that has files. A files-only message has no text to search, mention or preview; the activity list shows "Sent an attachment" for it | `data-model.md` §4.6, §5, `api.md` §3.5, `screens.md` SCR-04 |
| Q-S12-6 | Limits and their errors | 25 MiB per file (the bucket enforces it too), 1 byte minimum, 10 per message, 30 unattached uploads per person (409 `limit_reached`); at the cap, that person's own unattached uploads older than an hour are reclaimed first, so walking away from a composer never locks anyone out (second migration `slice12_upload_cap`). Too big: 413 `file_too_large`; more than 10: 422 `too_many_files`. The composer checks first and shows the same wording ("report.pdf is larger than 25 MB.", "You can attach up to 10 files."): a too-large file is refused, never uploaded; with too many, the first files that fit are kept | `api.md` §2, `screens.md` SCR-04 |
| Q-S12-7 | Who may attach | Whoever `authorize("channel.post")` allows: channel members of any role (guests in their channels), and DM participants. A non-member gets the same 403 `not_a_member` (audited as `attachment.denied`) or 404 `channel_not_found` as posting | `api.md` §3.5b |
| Q-S12-8 | Retry and idempotency | `post_message` looks up `client_msg_id` first and returns the existing message untouched, so a resend after a lost response never fails on "already attached" and never attaches twice. A failed send keeps its file ids for Retry (same `clientMsgId`, same ids) | `api.md` §3.5 |
| Q-S12-9 | Who reads the file | Whoever can read the message (`private.can_read_channel`): the `attachment` row is readable only when `attached` and in a channel the caller can read. The download route reads that row as the caller; no row, no link. A person who leaves or is removed loses access at once | `data-model.md` §6, ADR-0020 |
| Q-S12-10 | Link lifetime | 300 seconds (five minutes). The client always links to `/api/attachments/:id/content`, which re-checks access and redirects to a fresh signed URL, so "refresh on demand" is just following the link again. Redirect responses are `Cache-Control: private, max-age=60` | `api.md` §3.5b |
| Q-S12-11 | Inline or download | Every signed URL asks Storage for `Content-Disposition: attachment`, images included (an `<img>` still renders it). Nothing can run as a page. The card's download action is a link to the content route with the `download` attribute | ADR-0020 |
| Q-S12-12 | What happens to an abandoned upload (uploaded, never posted) | It is discarded at once if the person removes it in the composer (`DELETE /api/attachments/:id`). Otherwise a `pending` or `ready` row older than 24 hours is deleted by `sweep_attachments` and its object removed. The sweep runs, bounded to 50, on every upload request and message delete: there is no scheduler. Files left in a composer when the person switches conversations or reloads stay as abandoned uploads and are swept (the composer doesn't restore files, unlike text drafts) | ADR-0020, `data-model.md` §5 |
| Q-S12-13 | Delete with the message | `delete_message` deletes the rows and queues the object paths in the same transaction; the route removes the objects and clears the queue. If removal fails the queue keeps the paths and the next sweep retries. Deleting a message with replies deletes its files too (the message becomes the placeholder) | `data-model.md` §5 |
| Q-S12-14 | Realtime | No new event. Attaching is in the transaction that inserts the message, and the existing `message.created` (ids only) makes other clients refetch the message with its attachments under RLS. Deleting emits the existing `message.deleted` | `data-model.md` §7.2 |
| Q-S12-15 | What a client gets for a file | `{ id, name, size, kind: "image" \| "file", contentType }` in `Message.attachments`, in upload order. No URL. Dimensions aren't stored: a preview is drawn in a box of at most 320 by 240 px with the image fitted inside | `api.md` §3.5 |
| Q-S12-16 | Drop and paste | Drop on the composer (it shows a dashed "Drop files to attach" outline while dragging); paste into the text area takes `clipboardData.files` and ignores text-only pastes. A pasted screenshot is named `image.png` with the time (`Pasted image 14-32-05.png`) if the browser gives it no name | `screens.md` SCR-04 |
| Q-S12-17 | Upload mechanics | Up to three uploads run at once, each with its own progress bar (`role="progressbar"`). A failed upload shows "Couldn't upload" with Retry and Remove; Send waits for uploads in flight and ignores failed files (disabled with a reason while any is uploading) | `screens.md` SCR-04 |
| Q-S12-18 | The image dialog | A native `<dialog>` opened with `showModal()`: title is the file name, the image fitted to the window, a close button and a download link; Esc closes (native) and focus returns to the preview. The dialog is not built until opened | `screens.md` SCR-04 |
| Q-S12-19 | Audit | A refused create, complete, discard or download writes `attachment.denied` with the reason code, the channel and the attachment id (never the file name or contents). Refusals for a missing id (nothing to scope) are not audited, as for messages | ADR-0005, `contracts/audit.ts` |
| Q-S12-20 | Local Storage and environment | No config change: `supabase/config.jsonc` allows 50 MiB, above the bucket's 25 MiB. No new variable. The browser reaches Storage at the signed URL's own origin (the same Supabase URL the browser client uses) | `infra/README.md` |
| Q-S12-21 | Not in this slice | Restoring unsent files after a refused send (text is restored, files stay as uploads to be swept); removing a file from a sent message; per-file scan | — |

## 7. Results (local, 2026-11-29, owner's Mac; CI is blocked by GitHub billing)

| Command | Result |
|---|---|
| `pnpm lint && pnpm typecheck` | green |
| `pnpm test` | 50 files, 482 tests passed |
| `supabase db reset` then `supabase test db` | 49 files, 1056 tests passed (`attachments.test.sql` 73) |
| `pnpm test:integration` (fresh seed) | 17 files, 212 tests passed (`attachments.test.ts` 31). Re-running the suite on a database that already holds earlier runs failed one older test, `direct-messages.test.ts` AC-45 c4, which reads the newest audit row without an `ORDER BY`; it passes on a fresh seed and alone |
| `pnpm db:check-rls` | passed |
| `pnpm trace` | green; AC-55 50 tests, AC-56 14, AC-57 15 |
| `pnpm exec playwright test e2e/files.spec.ts --workers=1` on a production build | 8 of 8 passed (axe at 360 and 1280 px included) |
| the whole e2e suite, 201 tests, `--workers=2`, production build | 186 passed, 9 failed (activity-notifications 2, direct-messages 1, join-requests 2, private-channel 1, send-reliability 1, threads 1, unreads 1), none in `files.spec.ts`; every failing file passed when re-run alone with `--workers=1` (send-reliability and private-channel 13 tests, threads, unreads and direct-messages 22, activity-notifications and join-requests 25), the same load-dependent pattern as Slice 11 |

Found while testing and fixed: reading the first bytes of an object with `reader.cancel()` hung inside Next's patched `fetch` for any file over 32 bytes, so `complete` never answered (aborting the request instead fixed it); and the 30-upload cap locked a person out for a day after abandoned composers (Q-S12-6 now reclaims their own stale uploads at the cap, second migration).

Not done here: the keyboard and VoiceOver pass, a real-browser check of drag and drop and paste from the OS (the tests dispatch the events), a staging smoke test, and a timer for the sweep.

## 8. After this slice

Slice 14 (settings, avatars) can reuse the bucket pattern with its own bucket and table. A scheduler (pg_cron or a Lightsail cron) could call `sweep_attachments()` so orphans are removed without anyone using the app; no spec change is needed for that.
