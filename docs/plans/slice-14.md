# Slice 14 · Settings — plan

**Milestone:** Release 2, seventh and last slice (`docs/roadmap.md` row 14, M9) · **Estimate:** 1.5 weeks (roadmap)
**Sources:** `docs/trd.md` §4.3, §5.3, §6, `docs/prd.md` v1.3 §2.2, §4.14 (AC-65 to AC-72), §5, `docs/decisions.md` §6 (R2-11 to R2-14), `docs/api.md` §2, §3, §5, §6, `docs/data-model.md` §4 to §8, `docs/screens.md` SCR-10, SCR-15, `docs/handoff.md`, ADR-0004, ADR-0005, ADR-0006, ADR-0011, ADR-0017, ADR-0019, ADR-0020, `docs/plans/slice-11.md` (mute, do not disturb, opt-in), `docs/plans/slice-12.md` (private bucket, byte sniffing), `docs/plans/slice-13.md` (profile fields, stack base)

## 1. Goal

> A person has one place, under `/w/:id/settings`, to manage their profile (name, title, time zone, avatar), notifications (browser switch, which kinds notify, muted conversations, a do-not-disturb schedule), appearance (theme and spacing that follow them across devices with no flash) and account (password, other sessions). An admin also renames the workspace and manages its people: roles, deactivation and reactivation, with the last admin protected. **A deactivated person loses every kind of access to that workspace, within a minute at the latest, and their past messages stay attributed to them and labelled "deactivated".**

Exit criteria (`docs/trd.md` §6, §5.3): every settings change saves on its own with an indicator and an inline error that restores the old value; the last admin can't be demoted or deactivated even under concurrency (database function, not UI); a deactivated member reads and writes nothing, in any path that trusts membership (pgTAP), and `/api` refuses their still-valid session (integration).

## 2. Scope

| In | Out (later slice or no AC) |
|---|---|
| AC-65: the Settings area at `/w/:id/settings/<section>`, opened from the profile menu or Ctrl/⌘+, (added to the `?` list); narrow list/section view; admin sections hidden from non-admins and answered with not-found | A settings search, per-workspace personal settings, keyboard remapping |
| AC-66: display name, title, time zone, avatar (PNG/JPEG/WebP, 5 MB, square crop in the browser, byte-sniffed on the server, private bucket) | Animated avatars, an avatar on `auth` metadata, avatar history |
| AC-67: browser switch, per-kind toggles (direct messages, mentions, thread replies), muted conversations with unmute, a do-not-disturb schedule | Per-channel keyword alerts, mobile push, email digests |
| AC-68: theme (Light, Dark, Match system) and spacing (Comfortable, Compact) on the profile and in a cookie; no flash; supersedes the theme part of ADR-0011 (ADR-0021) | Custom colours, a high-contrast theme, font size |
| AC-69: sign-in email, change password with the current one verified server-side and rate-limited, sign out of other sessions | Changing the email, two-factor, a list of devices |
| AC-70: rename the workspace, live for everyone | Workspace icon, deleting the workspace, billing |
| AC-71: members list (role, status, last active, search), member/admin, deactivate/reactivate, last-admin rule, full access loss on deactivation | Bulk actions, hard delete (R2-12), removing a deactivated person's data, a member export |
| AC-72: autosave with a saving indicator, inline error, previous value restored | A "save all" button, undo |

Notes:
- **One pull request**, stacked on Slice 13 (#63, on #62, #61, #60, #59), commits in the order plan and spec → tests (seen failing) → database → API → app logic → UI.
- **CI is blocked** by a GitHub billing problem at the time of writing, so local runs are the gate.
- **Migration file name.** `supabase migration new` takes the clock time, which sorts before the Slice 12 and 13 files (`20261129120000` to `20261129140000`), so the file is renamed to `20261129150000_slice14_settings.sql` after creating it.
- **New ADR:** ADR-0021 (theme on the profile and in a cookie) supersedes the theme part of ADR-0011. Deactivation is a design in this plan (Q-S14-6), not an ADR, because it only applies ADR-0004's rule "membership rows are the access rule" to a new state.
- New error codes `last_admin` and `member_deactivated` (`docs/api.md` §2 and `src/lib/contracts/errors.ts` together). New audit actions are in `docs/trd.md` §4.3.

---

## 3. Work plan

### 3.1 Database (one migration)

| Task | Detail |
|---|---|
| 1 | `profile`: `avatar_path`, `avatar_updated_at`, `theme`, `density`, `notify_dms`, `notify_mentions`, `notify_replies`; `workspace_member.last_active_at`. `update_profile` also takes `displayName` |
| 2 | **Deactivation by moving rows.** `workspace_member_deactivated` and `channel_member_dormant` (RLS on, SELECT-only grants). `set_member_status` moves a person's `workspace_member` and `channel_member` rows out of the live tables and back. Every policy, helper and function that trusts those tables then denies without being edited (Q-S14-6) |
| 3 | `set_member_role`, `set_member_status` (admin only inside the function; an advisory lock per workspace makes the last-admin check safe under concurrency; audit row in the same transaction), `list_members` (service role only, joins the email), `touch_member` |
| 4 | `rename_workspace` and a trigger that sends `workspace.renamed` on `workspace:{id}` |
| 5 | `dnd_schedule` (RLS as `do_not_disturb`, SELECT-only grant) with `set_dnd_schedule` and the existing `dnd.changed` trigger; `update_preferences`; `set_avatar`, `clear_avatar`; bucket `avatars` |
| 6 | Profile visibility of a deactivated person: `profile_select_deactivated` and `workspace_member_deactivated_select`; `user_status` and `do_not_disturb` policies read `private.can_see_person` so a deactivated person's status and schedule stop showing |
| 7 | `accept_invitation` refuses a deactivated person (`member_deactivated`); `access.changed` event on `user:{id}` |
| 8 | pgTAP (see 3.4) |

### 3.2 API (`src/app/api/**`)

| Task | Detail |
|---|---|
| 1 | `PATCH /api/me/profile` (+ `displayName`), `POST` / `DELETE /api/me/avatar`, `GET /api/avatars/:userId` |
| 2 | `PATCH /api/me/preferences`, `PUT /api/me/dnd-schedule` |
| 3 | `POST /api/me/password`, `POST /api/me/sessions/revoke-others` |
| 4 | `PATCH /api/workspaces/:wsId`, `GET /api/workspaces/:wsId/members`, `PATCH /api/workspaces/:wsId/members/:userId`, `POST /api/workspaces/:wsId/heartbeat` |
| 5 | Contracts in `src/lib/contracts/settings.ts`; new codes; `authorizeWorkspaceAdmin` in `src/lib/authz/` |

### 3.3 App logic and UI

| Task | Detail |
|---|---|
| 1 | `src/lib/settings/`: `useAutosave` (saving, saved, error, revert), theme and density cookie logic (`theme.ts`), DND schedule evaluation (`schedule.ts`), notification kind filter (`decide.ts` extended) |
| 2 | Root layout reads the cookies and sets `data-theme` and `data-density` on `<html>` before paint; `themeScript` stays plain script text; `ThemeSync` writes the cookie and applies a change at once |
| 3 | Settings pages (server components) with small client controls; the narrow list/section view; the Ctrl/⌘+, shortcut and the `?` row; the profile menu's "Settings" link |
| 4 | `AvatarsProvider`, `Avatar` shows the picture; "deactivated" label on message rows; `AccessWatch` (heartbeat every 30 s and on `access.changed`) and the deactivated notice in the workspace layout |

### 3.4 Tests (first, seen failing)

pgTAP: `member_management` (role changes, last admin, permissions per role, audit), `deactivation` (a deactivated member loses every path in section 5.1), `settings_tables` (new tables and columns, RLS, grants), plus `grants` extended. Integration: one file per area (`settings-profile`, `settings-account`, `settings-workspace`, `members`), including two admins demoting each other at once. Unit: theme cookie and script, DND schedule across zones and midnight, notification kind filter, contracts. e2e (`@smoke`, axe at 360 and 1280 px): `settings.spec.ts`.

---

## 4. Definition of done (`docs/trd.md` §5.6)

- [ ] AC-65 to AC-72 have passing tests at the layers above
- [ ] New tables ship with RLS, SELECT-only grants and pgTAP in the same migration; `pnpm db:check-rls` green
- [ ] A deactivated member loses every access path in 5.1 (pgTAP) and `/api` refuses their session (integration)
- [ ] The last admin can't be demoted or deactivated, also by two admins at once (integration)
- [ ] Passwords are never logged or audited; wrong current password and the rate limit are tested
- [ ] No message content in any Realtime event; no `dangerouslySetInnerHTML`; the theme script is plain script text
- [ ] The service-role key still appears only in `src/lib/supabase/service.ts`
- [ ] axe clean on every settings section at 360 and 1280 px; keyboard and VoiceOver pass recorded in the PR (needs a human)
- [ ] `done-acs.json` lists only fully tested ACs; `pnpm trace` green

## 5. Deactivation: the access audit

### 5.1 Every path that trusts membership, and how it fails closed

A deactivated person has **no row** in `workspace_member` and none in `channel_member` for that workspace (their rows sit in `workspace_member_deactivated` and `channel_member_dormant`). Every path below reads one of the two live tables, directly or through a helper, so each one answers "not a member". The pgTAP file `deactivation.test.sql` proves each, as the deactivated person, against a control (the same call as an active member succeeds).

| Path | Trusts | Result for a deactivated person |
|---|---|---|
| `private.ws_role`, `private.shares_workspace` and the `workspace`, `workspace_member`, `profile` policies | `workspace_member` | null / false / zero rows |
| `private.can_read_channel`, `private.is_channel_member`, `private.actor_can_read_channel`, `private.shares_channel` | both | false |
| `private.share_live_channel`, `private.may_message`, `private.can_message` (DM candidates, `start_dm`, posting to a DM) | both | false: no new DM, no post to an old one |
| Policies on `channel`, `channel_member`, `message`, `message_mention`, `message_revision`, `reaction`, `attachment`, `message_pin`, `saved_message`, `channel_mute`, `join_request`, `invitation*` | helpers above | zero rows |
| `search_messages`, `activity_feed`, `activity_unread_count`, `sidebar_state`, `dm_state`, `mention_candidates`, `find_people`, `dm_candidates` | helpers / `channel_member` under RLS | zero rows |
| Write functions (`post_message`, `edit_message`, `delete_message`, `add_reaction`, `pin_message`, `save_message`, `mark_read`, `leave_channel`, `set_channel_mute`, `create_attachment`, `create_channel`, `start_dm`, …) | `workspace_member`, `channel_member`, `actor_can_read_channel` | `not_a_member` / `channel_not_found` |
| `user_status`, `do_not_disturb`, `dnd_schedule` | `private.can_see_person` | not visible to those who no longer share a workspace |
| Realtime `realtime.messages` policies (`channel:`, `typing:`, `workspace:`) | `can_read_channel`, `ws_role` | cannot listen; the `user:{id}` topic is their own and carries ids only |
| Storage (`attachments`, `avatars`) | none for the client: the private buckets have no client policy; URLs are signed by `/api` after `authorize()` | no signed link; an avatar link answers 404 unless the profile is visible |
| `/api` `authorize*` functions | `workspace_member` and RLS-checked channel facts | `not_a_member`, `workspace_not_found`; denial audited |
| `accept_invitation` and `request_join` | `workspace_member` | refused with `member_deactivated` / `not_a_member` (no re-entry through an old invitation) |
| Pages | the workspace layout reads `workspace_member`; a deactivated person sees a notice instead of the page | |
| The open tab | `AccessWatch`: `access.changed` on `user:{id}` re-reads the layout at once; a heartbeat every 30 s is the backstop (so at most about 30 s) | the notice replaces the page |

A deactivated person's **past messages** keep `author_id`; their `profile` row is readable by people who share the workspace through `profile_select_deactivated`, so rows show their name, and the client labels the name "deactivated" from `workspace_member_deactivated`.

### 5.2 Why moving rows and not a column

A `deactivated_at` column on `workspace_member` would make about thirty functions and ten policies each need a new condition, and the first one forgotten is a leak (the access audit of section 5.1 found paths, such as `can_read_channel`, that trust `channel_member` alone). Moving the rows makes denial the default and puts the exception in one place, the visibility of the profile and the label. Reactivation moves them back, so the role, join date and read state return as they were.

---

## 6. Risks

| Risk | Mitigation |
|---|---|
| A path that trusts something other than the two tables (a cached JWT claim, a stored role) | The audit above found none; pgTAP and integration prove each path; `getUser()` is used server-side, not claims |
| Two admins demote each other at once and leave no admin | `pg_advisory_xact_lock` on the workspace inside `set_member_role` and `set_member_status`; integration test with `Promise.all` |
| Reactivation fails on a DM guard or the member cap | The function sets `teamspace.dm_members` for the restore; the cap of 500 is checked first (`limit_reached`) |
| Avatar upload of a disguised file | Byte sniff (PNG, JPEG, WebP only), content type set from the bytes, private bucket, served only by redirect to a signed link |
| Theme flash | The server sets `data-theme` from the cookie; for "system" the existing inline script runs before paint |
| Local Auth throttle (30 sign-ins per 5 minutes per IP) makes password tests flaky | The password check uses one sign-in call per attempt; tests wait out or reuse sessions; the throttle isn't changed |

## 7. Questions and decisions

The owner delegated these: **decided by Claude on the owner's behalf, 2026-11-29.** The "Spec" column says where the spec changed in this pull request.

| # | Question | Decision | Spec |
|---|---|---|---|
| Q-S14-1 | A non-admin opens `/settings/workspace` or `/settings/members` | The same not-found page as AC-37, status 404, nothing in the page says the section exists; the section list doesn't show them. The `/api` routes answer 403 `forbidden_role` and audit the denial | `screens.md` SCR-15, `api.md` §3.2 |
| Q-S14-2 | Where do avatars live and who sees them | Private bucket `avatars`, path `{userId}/{uuid}.{png\|jpg\|webp}`; `profile.avatar_path` names it. `GET /api/avatars/:userId` reads the profile as the viewer (RLS: exactly AC-09 visibility), then answers 302 to a signed link of five minutes with `Cache-Control: private, max-age=240`; a person who can't see the profile gets 404. The browser crops to 256 by 256 and sends WebP (PNG if the browser can't); the server checks size (5 MB), sniffs the bytes and ignores the declared type. SVG is never accepted | `data-model.md` §4.1, §7.3, `api.md` §3.7 |
| Q-S14-3 | Where do avatars appear | Everywhere `Avatar` renders a person: `AvatarsProvider` (one read of `id, avatar_updated_at` for the profiles the viewer can see) tells `Avatar` which people have a picture; others get initials. A change shows for the person at once and for others on their next navigation or reload (no event, to keep the event list short) | `screens.md` SCR-15 |
| Q-S14-4 | Do the notification kind toggles also filter Activity | No. They filter browser notifications only. Activity (AC-51) stays a complete record and its badge keeps counting, as muting and do not disturb already work (AC-53, AC-54). The toggles live on the profile, so they follow the person across devices; the browser on/off switch stays per browser (ADR-0019) | `screens.md` SCR-15, `data-model.md` §4.1 |
| Q-S14-5 | Thread-reply notifications | A reply in a thread the person is in (`activity.created`) can now show a browser notification, kind `reply`, under the same rules as a direct message (a muted conversation silences it). All three kinds default to on | `trd`, ADR-0019 note in `api.md` §6 |
| Q-S14-6 | How deactivation removes access | Rows move out of `workspace_member` and `channel_member` into `workspace_member_deactivated` and `channel_member_dormant` (section 5.2). Reactivation moves them back. Pending join requests of the person are cancelled, `profile.last_workspace_id` is cleared if it was this workspace, and their mutes are dropped by the existing trigger | `data-model.md` §4.3a, §4.5a |
| Q-S14-7 | "Signed out within a minute" | Not an Auth sign-out (they may belong to other workspaces): the person loses the workspace. `access.changed` on `user:{id}` makes an open tab re-read the layout (the notice shows at once); `AccessWatch` also calls `POST /api/workspaces/:id/heartbeat` every 30 s while the tab is visible, which answers 403 `member_deactivated`; the next navigation or request is refused as well. A person with no other workspace sees the notice and "Sign out" | `api.md` §3.2, `screens.md` SCR-15 |
| Q-S14-8 | Can admins change a guest's role | No. Role change is member and admin only; a guest can be deactivated and reactivated. A request to change a guest's role answers 400 `validation_failed` (`fields.role`); promoting a guest is a new AC if wanted | `api.md` §3.2 |
| Q-S14-9 | Can an admin deactivate themselves | No: 400 `validation_failed` (`fields.userId`, "Ask another admin"). An admin can demote themselves when another admin exists. The last admin rule (409 `last_admin`) covers demoting or deactivating the only admin by anyone | `api.md` §3.2 |
| Q-S14-10 | "Invited" in the Members list | Not listed. Status is `active` or `deactivated`; pending invitations stay on the Invite page (AC-28). The list has no "invited" status, so it has no duplicate of that page | `screens.md` SCR-15 |
| Q-S14-11 | What is "last active" | `workspace_member.last_active_at`, written by `touch_member` at most once every 5 minutes from the heartbeat (a signed-in person with the workspace open). Shown as a relative time; "Never" before the first heartbeat | `data-model.md` §4.3 |
| Q-S14-12 | Theme storage | `profile.theme` and `profile.density`, mirrored in the cookies `ts-theme` and `ts-density` (one year, `SameSite=Lax`, not `HttpOnly` so the client can write it at once). ADR-0021 | ADR-0021 |
| Q-S14-13 | A second device picks the theme up | Sign-in writes the cookies from the profile; `ThemeSync` in the workspace layout rewrites them and applies the profile's value when they differ (one change, no reload), and on window focus re-reads | `screens.md` SCR-15 |
| Q-S14-14 | Verifying the current password | The route signs in once with the person's email and the current password using a throwaway client that stores no session; failure is `invalid_credentials` on `fields.currentPassword`, audited as `account.password_failed` (no password anywhere), and five failures in 15 minutes answer 429 `rate_limited` with `retryAfter`. On success `updateUser` sets the new password and other sessions are revoked | `api.md` §3.1 |
| Q-S14-15 | Do-not-disturb schedule shape | One schedule per person: days of the week and a daily start and end time ("22:00" to "07:00" may cross midnight; the window belongs to the day it starts on), in the time zone of the profile (the browser's if none). It is a table, `dnd_schedule`, visible to those who can see the profile, because every client works out the moon on an avatar itself; that shows colleagues the hours, which is accepted and said in the UI | `data-model.md` §4.7i |
| Q-S14-16 | Rate of saves | Text fields save on blur or Enter, switches and choices on change; each field keeps its own indicator; one request in flight per field, the last value wins | `screens.md` SCR-15 |
| Q-S14-17 | Muted conversations list | Read from `channel_mute` joined to the conversations the person can still read; "Unmute" calls the existing mute route (AC-53) | `screens.md` SCR-15 |
| Q-S14-18 | Settings in the narrow layout | `/settings` is the list; a section hides the list and shows a "Settings" back link. At 768 px and wider both show, and `/settings` redirects to Profile | `screens.md` SCR-15 |

## 8. Results

Filled in when the pull request is opened (see the PR description for the exact local runs).

Findings during the build, recorded here because they are decisions:

- **Workspace name had no place on screen.** AC-70 says the new name appears for everyone, but no page showed it. The workspace layout's top bar now shows it (`data-workspace-name`, from 768 px), and `workspace.renamed` makes every open tab re-read it.
- **Concurrent demotion.** Two admins demoting (or deactivating) each other at once leave exactly one admin: one request wins, the other gets 403 `forbidden_role` (its actor is no longer an admin by the time it holds the lock) or 409 `last_admin`.
- **Authorization read order.** `loadStanding` reads the live row first and the deactivated row only when it's missing, one after the other, because a deactivation moves the row in one transaction and two parallel reads could see neither (found as a flaky concurrency test).
- **Sign-in writes the theme cookies** from the profile (ADR-0021), so a second device's first page is right; a change made elsewhere shows after the next load or window focus, with one correction (`ThemeSync`).
- **Passwords:** the new one needs at least 8 characters (Supabase's own rules apply on top).
- **Day buttons** carry their short name as the accessible name: axe's `label-content-name-mismatch` rejected a longer `aria-label`.
