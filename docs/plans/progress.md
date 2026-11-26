# Overnight build progress

One row per planned PR. Status: `todo`, `in-review`, `done`, `needs-human`, `blocked`.
Slices 1–7 get their remaining rows when the slice's plan PR (`docs/plans/slice-<n>.md`) lands.

| Slice | PR | Branch | Depends on | Status | Note |
|---|---|---|---|---|---|
| 0 | 1 · Scaffold and tooling | `slice-0/pr-1-scaffold` | — | done | #3. Also brought forward `scripts/check-rls.sql` (2.3) and `rls_enabled.test.sql` (2.4) so CI's `database` job could pass. |
| 0 | 2 · Database | `slice-0/pr-2-database` | 0.1 | done | #4. Migrations 0001–0006 (Slice 0 parts), seed, pgTAP, generated types |
| 0 | 3 · Auth | `slice-0/pr-3-auth` | 0.2 | done | #5. AC-01, AC-02 (API); `src/proxy.ts` is Next 16's name for `middleware.ts` |
| 0 | 4 · Messaging vertical | `slice-0/pr-4-messaging` | 0.3 | done | #6. AC-13, AC-31 guard, not_a_member audited. Two-browser live delivery is proven by the AC-16 e2e in PR 5 |
| 0 | 5 · E2E, health, staging | `slice-0/pr-5-e2e-health` | 0.4 | done | #7. 5.1–5.2 (health, AC-16 e2e, axe). 5.3–5.6 are the needs-human row below |
| 0 | 5 (staging part) · tasks 5.3–5.6, prerequisites P3–P7 | — | 0.5 | needs-human | Staging Supabase/Vercel projects, GitHub `staging` secrets, staging users, manual check |
| 1 | 1 · Slice 1 plan | `slice-1/pr-1-plan` | 0.5 | done | #8. Docs only. `docs/plans/slice-1.md`; open questions Q-S1-1, Q-S1-2 there |
| 1 | 2 · Database | `slice-1/pr-2-database` | 1.1 | done | #9. `channel_preview`, `join_channel`, `add_channel_member`, `leave_channel`, `sidebar_state`, `membership.changed`, RLS matrix pgTAP. Join/add/leave take an optional `p_request_id` for audit rows. Members adding to a public channel refused (`forbidden_role`) pending an answer |
| 1 | 3 · API | `slice-1/pr-3-api` | 1.2 | done | #10. `GET /api/channels/:id`, join, members, leave; AC-14 c2–c6, AC-07, AC-15 integration |
| 1 | 4 · UI and e2e | `slice-1/pr-4-ui-e2e` | 1.3 | done | #11. Channel page states from ChannelView (non-member, admin not joined, not found), live `membership.changed` on `user:{id}`, unsent text kept on 403, minimal sidebar; AC-14 c1/c4/c5/c6, AC-07, AC-12 e2e + axe; done-acs |
| 2 | 1 · Slice 2 plan | `slice-2/pr-1-plan` | 1.4 | done | #12. Docs only. `docs/plans/slice-2.md`; open questions Q-S2-1 to Q-S2-4 there |
| 2 | 2 · Database | `slice-2/pr-2-database` | 2.1 | done | #13. `message_revision`, `edit_message`, `delete_message`, `post_message` rate limit, `message.updated` / `message.deleted`; pgTAP |
| 2 | 3 · API | `slice-2/pr-3-api` | 2.2 | done | #14. `PATCH`/`DELETE /api/messages/:id`, 429 `rate_limited` with `retryAfter`; `authorizeMessage` (author only, `message_not_found` when the channel isn't readable); AC-18, AC-31, AC-41 integration. Denied edits/deletes not audited, 403 is `forbidden_role` (Q-S2-1) |
| 2 | 4 · History, avatars, edit and delete | `slice-2/pr-4-history-edit` | 2.3 | done | #15. Avatars, "(edited)", older pages on scroll, inline edit, delete dialog, live updated/deleted via `applyChange`; AC-17, AC-18, AC-19 e2e + axe. AC-19 seeds 60 messages in `#project-x` as Meera (rate limit vs parallel e2e). Long-press menu replaced by always-visible actions below `tablet` |
| 2 | 5 · Send reliability | `slice-2/pr-5-send-reliability` | 2.4 | done | #16. Retry with the same `clientMsgId` (AC-31), 429 stays "Not sent", counter from 3,500 and Send disabled above 4,000, 413 keeps the text (AC-41); e2e with route interception, lost-response case stubs the Realtime socket |
| 2 | 6 · Reconnect and catch-up | `slice-2/pr-6-reconnect` | 2.5 | done | #17. `catch-up.ts` (gap or rejoin → read by `change_seq` under RLS), "Reconnecting…" banner, offline sends queued and flushed with the same `clientMsgId`; done-acs gains AC-17, AC-18, AC-19, AC-31, AC-41. E2E drops the Realtime socket via `page.routeWebSocket` (plan §5 risk) |
| 2 | Staging NFR-01 / NFR-04 measurement | — | 2.6 | needs-human | Needs the Slice 0 staging work |
| 3 | 1 · Slice 3 plan | `slice-3/pr-1-plan` | 2.6 | done | #18. Docs only. `docs/plans/slice-3.md`; open questions Q-S3-1 to Q-S3-4 there |
| 3 | 2 · Database | `slice-3/pr-2-database` | 3.1 | done | #19. `create_channel`, `update_channel_topic`; pgTAP incl. browse RLS cells (`rls_browse.test.sql`). Names lowered before the check (Q-S3-1); guests can't set the topic (Q-S3-2) |
| 3 | 3 · API | `slice-3/pr-3-api` | 3.2 | done | #20. `POST /api/workspaces/:wsId/channels`, `PATCH /api/channels/:id`; AC-05, AC-35, AC-11, AC-08, AC-10, AC-06 integration |
| 3 | 4 · Create, browse, preview, header | `slice-3/pr-4-create-browse` | 3.3 | done | #21. SCR-07, SCR-13, public preview, channel header, AC-37 text |
| 3 | 5 · Members and settings | `slice-3/pr-5-members-settings` | 3.4 | done | #22 (SCR-06, add people, settings, leave, empty state; done-acs) + #24. #22 was merged by the owner before its e2e finished; that job failed 1 of 59 (AC-10 empty-state locator also matched the narrow menu's copy). #24 fixed the locator: 59/59. Red check #23 at `fcc626c`: all 8 new e2e tests failed for the expected reasons |
| 3 | Remove member (J-07 X6) | — | — | blocked | No AC; Q-S3-3 in `docs/plans/slice-3.md` |
| 4 | 1 · Slice 4 plan | `slice-4/pr-1-plan` | slice 3 | done | #25. Docs only. `docs/plans/slice-4.md`; open questions Q-S4-1 to Q-S4-7 there |
| 4 | 2 · Database | `slice-4/pr-2-database` | 4.1 | done | #26. Migration `slice4_invitations`: `invitation`, `invitation_channel` (admins only, `token_hash` excluded by column grants), `create_workspace`, `open_workspace` (Q-S4-4), `create_invitation` (re-invite revokes the earlier pending row, Q-S4-7), `resend_invitation`, `accept_invitation`, `lookup_invitation`; `add_channel_member` takes invited guests (Q-S1-2 closed). Guest RLS matrix `rls_guest.test.sql`. Seed guest Meera has no invitation row, so she can't be added back if she leaves |
| 4 | 3 · API: workspaces and auth | `slice-4/pr-3-workspaces-auth` | 4.2 | done | #27. `POST /api/workspaces`, `POST /api/workspaces/:wsId/open` (`workspace_not_found` 404 added to api.md §2 and `errors.ts`, Q-S4-4), sign-in lands on `/workspaces/new` with no workspace (the page comes in 4.5; `/` keeps its placeholder until then), `reset-password` (same 200 `{ ok: true }` for every 4xx incl. Supabase 429, Q-S4-8), `update-password`; AC-03, AC-04, AC-39, AC-40 integration, AC-02 re-run. Mail catcher helper `tests/integration/support/mail.ts` (Mailpit), `MAIL_CATCHER_URL` from `local-supabase-env.sh` |
| 4 | 4 · API: invitations and email | `slice-4/pr-4-invitations-api` | 4.3 | done | #28. Create, resend (admins; denials audited), lookup (signed out), accept (existing account must be signed in as that email; new account created confirmed, deleted again if accepting fails). `src/lib/email`: `resend`, `postmark` or `smtp` (nodemailer 10.4.1 to the mail catcher; `EMAIL_SMTP_URL` new), failed send → `emailSent: false` (Q-S4-5). AC-09, AC-28, AC-29, AC-30, AC-38 integration. `local-supabase-env.sh` exports `EMAIL_PROVIDER=smtp` for CI; e2e in 4.6 needs it on the app server too |
| 4 | 5 · UI: sign-in, reset, create workspace | `slice-4/pr-5-auth-ui` | 4.4 | in-review | SCR-01 reset, `/reset-password` (Q-S4-3), SCR-03; AC-02, AC-03, AC-04, AC-39, AC-40 e2e + axe |
| 4 | 6 · UI: invite, accept, guests | `slice-4/pr-6-invite-ui` | 4.5 | todo | SCR-12, SCR-14; AC-09, AC-28, AC-29, AC-30, AC-38 e2e + axe; done-acs |
| 4 | Staging email and invitation check | — | 4.6 | needs-human | Email provider account, staging SMTP, `EMAIL_*` secrets; needs the Slice 0 staging work |
| 5 | 1 · Slice 5 plan | `slice-5/pr-1-plan` | slice 4 | todo | Docs only |
| 6 | 1 · Slice 6 plan | `slice-6/pr-1-plan` | slice 5 | todo | Docs only |
| 7 | 1 · Slice 7 plan | `slice-7/pr-1-plan` | slice 6 | todo | Needs SCR-06 Requests design in `docs/screens.md` / `docs/handoff.md`, else blocked |
