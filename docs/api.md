# teamspace · API and error contract

**Version:** 1.0 · **Date:** 22 November 2026 · **Owner:** Engineering
**Sources:** `docs/prd.md` v1.2, `docs/data-model.md`, ADR-0003, ADR-0004, ADR-0006, ADR-0007, ADR-0009, ADR-0010
**Implements in:** `src/app/api/**/route.ts`, schemas in `src/lib/contracts/`

The app has three interfaces:
1. **Product API**: `/api/*` route handlers. Every write goes here. AC-14 (2) is tested against it.
2. **Direct reads**: supabase-js queries from server components and the browser, filtered by RLS (`docs/data-model.md` §6).
3. **Realtime events**: Supabase Realtime topics (§6).

---

## 1. Conventions

- JSON in and out, `camelCase` fields. Ids are UUID strings. Times are ISO 8601 UTC.
- **Auth:** the Supabase session cookie set by `@supabase/ssr`. Every handler gets the user with `supabase.auth.getUser()` (or `getClaims()`); no user → 401.
- **CSRF:** mutating requests must carry an `Origin` header matching the app's origin, otherwise 403 `forbidden_origin`.
- **Validation:** every body and query string is parsed with its Zod schema from `src/lib/contracts`. Unknown fields are rejected.
- **Request id:** every response has an `x-request-id` header, also returned in error bodies and written to audit rows.
- **Status codes:** 200 read or idempotent repeat, 201 created, 204 no content.

### Handler outline (every write)
```ts
const user = await requireUser(req);                          // 401
const input = Schema.parse(await req.json());                 // 400
const decision = await authorize(user, "channel.post", { channelId });
if (!decision.allowed) {
  await writeAudit({ action: "channel.post_denied", outcome: "denied", reason: decision.code, … });
  return apiError(decision.code);                             // 403 / 404
}
const result = await rpc("post_message", { … });              // re-checks inside the transaction
return result.ok ? json(result.data, 201) : apiError(result.code);
```

---

## 2. Error contract

```json
{ "error": { "code": "not_a_member", "message": "You're not a member of #finance.", "requestId": "b2c1…", "fields": {}, "retryAfter": 0 } }
```
`fields` (validation) and `retryAfter` (seconds) appear only when relevant. The client maps `code` to UI and never parses `message`.

| HTTP | Code | Meaning | UI |
|---|---|---|---|
| 400 | `validation_failed` | Body or query failed its schema; `fields` lists problems | Inline field errors |
| 400 | `invalid_credentials` | Sign-in failed; same for unknown email and wrong password (AC-02) | "Email or password is incorrect" |
| 401 | `unauthenticated` | No or expired session | Go to SCR-01 |
| 403 | `forbidden_origin` | Missing or foreign `Origin` | Generic error |
| 403 | `member_deactivated` | The caller's access to this workspace was turned off by an admin (Slice 14, AC-71) | The workspace page shows "Your access was turned off" with Sign out and a link to any other workspace |
| 403 | `not_a_member` | Caller isn't in the channel | Non-member state, composer disabled with reason (AC-14 (1)) |
| 403 | `forbidden_role` | Caller's role can't do this | Hide or disable the action |
| 404 | `channel_not_found` | Doesn't exist, deleted, or caller may not know it exists. Also a direct message the caller isn't in, and a person they may not message (AC-44, AC-45) | Not found state (AC-37) |
| 404 | `message_not_found` | Doesn't exist or not visible | Toast |
| 404 | `attachment_not_found` | Doesn't exist, isn't the caller's upload, is in another channel, or the caller can't read its message (AC-57) | The file is removed from the composer; a preview shows "Can't load this file" |
| 404 | `join_request_not_found` | Doesn't exist or already decided | Refresh list |
| 404 | `invitation_not_found` | Invalid, used or revoked link | SCR-14 invalid |
| 404 | `invite_link_not_found` | Unknown, revoked or malformed invite link (Slice 15, AC-77) | SCR-18 invalid; SCR-06 refreshes the link list |
| 404 | `scheduled_not_found` | A scheduled message that doesn't exist or isn't the caller's (Slice 19, AC-93) | SCR-21 re-reads the list |
| 404 | `workspace_not_found` | Doesn't exist or caller isn't a member (Q-S4-4) | Go to the sign-in landing |
| 404 | `section_not_found` | A personal sidebar section that doesn't exist, isn't the caller's, or is in another workspace; also an unknown section name when collapsing (Slice 17, AC-83, AC-85) | The sidebar re-reads its sections |
| 409 | `channel_name_taken` | Name used in this workspace (AC-35) | Inline on name |
| 409 | `account_exists` | Signing up on an invite link with an email that already has an account (AC-76, ADR-0031) | "An account with this email already exists. Sign in to join." |
| 409 | `already_member` | Already in the workspace or channel | Inline |
| 409 | `last_admin` | The change would leave the workspace with no admin: demoting or deactivating the only one (AC-71) | Inline on the row: "A workspace needs at least one admin." |
| 409 | `section_name_taken` | The caller already has a sidebar section with that name in this workspace, in any case (Slice 17, AC-85) | Inline on the name: "You already have a section with that name." |
| 409 | `request_pending` | A pending join request exists (AC-32) | "Request pending" |
| 409 | `request_cooldown` | Declined less than 7 days ago; `retryAfter` (AC-33) | "Your request wasn't approved" |
| 409 | `attachment_not_ready` | The upload hasn't finished, is missing or isn't the size it declared (AC-55) | Retry the upload |
| 409 | `limit_reached` | 500 members, 200 channels (BRD §8), 20 distinct emoji on one message (Q-S8-3) more than 8 people in a group conversation (AC-43), or 30 unattached uploads (Q-S12-6); Slice 17: 20 personal sidebar sections per person and workspace (AC-85); Slice 19: 100 waiting scheduled messages or 100 waiting reminders per person (Q-S19-3) | Inline, or the picker does nothing |
| 409 | `scheduled_not_pending` | The scheduled message was already sent (edit, reschedule, delete), or couldn't be sent and can only be deleted (send now) (Slice 19, AC-93) | SCR-21 re-reads the list |
| 410 | `invitation_expired` | Past 7 days (AC-30) | SCR-14 expired |
| 410 | `invite_link_expired` | Invite link past its expiry or out of uses; also when accepting an invitation sent through a link that has since been revoked or used up (Slice 15, AC-77) | SCR-18 expired; SCR-14 expired |
| 410 | `join_request_expired` | Past 14 days (AC-34) | Refresh list |
| 413 | `message_too_long` | Over 4,000 characters (AC-41) | Counter state |
| 413 | `file_too_large` | A file over 25 MB (AC-55) | "name is larger than 25 MB." under the composer |
| 422 | `invalid_parent` | Reply target is itself a reply, deleted, or in another channel | Toast |
| 422 | `too_many_files` | More than 10 files on one message (AC-55) | "You can attach up to 10 files." |
| 422 | `file_type_mismatch` | A file declared as PNG, JPEG, GIF or WebP whose bytes aren't (AC-55, Q-S12-4) | The file is removed with "name isn't a valid image." |
| 429 | `rate_limited` | Too many requests; `retryAfter` | Keep the message as "Not sent" |
| 500 | `internal_error` | Unexpected; logged with `requestId` | "Something went wrong" |

Codes live in `src/lib/contracts/errors.ts` as one exported `const` object. Adding a code means updating this table.

Slice 18 (Unreads and Threads) adds no code: its refusals reuse `message_not_found`, `validation_failed`, `not_a_member` and `workspace_not_found` (docs/plans/slice-18.md Q-S18-10).

---

## 3. Endpoints

**Who** uses the PRD §2.2 roles. "Channel member" means the caller has a `channel_member` row.

### 3.1 Auth (wrappers around Supabase Auth, so errors match §2)

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/auth/sign-in` | anyone | `{ email, password }` → 200 `{ redirectTo }` (last workspace, or create-workspace) | 400 `invalid_credentials`*, 429 | AC-01, AC-02, AC-03, AC-04 |
| `POST /api/auth/sign-up` | anyone | `{ email, password, displayName }` → 201 `{ confirmationSent: true }` | 400 | AC-04 |
| `POST /api/auth/sign-out` | signed in | — → 204 | | |
| `POST /api/auth/reset-password` | anyone | `{ email }` → 200 always | 429 | AC-40 |
| `POST /api/auth/update-password` | signed in via reset link | `{ password }` → 204 | 400 | AC-40 |
| `POST /api/me/password` | signed in | `{ currentPassword, newPassword }` → 204 (Slice 14, Q-S14-14). The current password is verified first with a throwaway sign-in that stores no session; on success the new password is set and every other session is signed out | 400 `invalid_credentials` (`fields.currentPassword`), 400 `validation_failed` (`fields.newPassword`), 429 `rate_limited` (5 failures in 15 minutes, with `retryAfter`) | AC-69 |
| `POST /api/me/sessions/revoke-others` | signed in | — → 204. Signs out every session but this one | | AC-69 |

\* `invalid_credentials` (400): "Email or password is incorrect". The same response whether or not the email exists (AC-02).

### 3.2 Workspaces

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/workspaces` | signed in | `{ name }` → 201 `Workspace` (caller is admin) | 400 | AC-04, AC-39 |
| `POST /api/workspaces/:wsId/open` | workspace member | — → 204 (sets `last_workspace_id`) | 404 `workspace_not_found` | AC-03 |
| `PATCH /api/workspaces/:wsId` | admin | `{ name }` (strict, 1 to 80 characters after trimming) → 200 `{ name }`; `workspace.renamed` goes to everyone on `workspace:{id}` | 400, 403 `forbidden_role` (audited `workspace.denied`), 404 `workspace_not_found` | AC-70 |
| `GET /api/workspaces/:wsId/members?q=` | admin | → 200 `{ members: [{ userId, displayName, email, role, status: "active" \| "deactivated", lastActiveAt }] }`, everyone in the workspace sorted by name; `q` (at most 80 characters) matches name or email, case-insensitive | 403 `forbidden_role` (audited `member.denied`), 404 | AC-71 |
| `PATCH /api/workspaces/:wsId/members/:userId` | admin | `{ role: "member" \| "admin" }` or `{ status: "active" \| "deactivated" }` (strict, exactly one key) → 200 `{ role, status }` | 400 (a guest's role, one's own deactivation; Q-S14-8, Q-S14-9), 403 `forbidden_role`, 404 `workspace_not_found` / a person who isn't in the workspace, 409 `last_admin`, 409 `limit_reached` (reactivating into a full workspace) | AC-71 |
| `POST /api/workspaces/:wsId/heartbeat` | workspace member | — → 200 `{ role }`; records `last_active_at` at most every 5 minutes (Q-S14-11). The open tab's `AccessWatch` calls it every 30 s while visible, so it is also how a deactivated person's tab finds out (Q-S14-7) | 403 `member_deactivated`, 404 `workspace_not_found` | AC-71 |

### 3.3 Channels

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/workspaces/:wsId/channels` | member, admin | `{ name, visibility, topic? }` → 201 `Channel` | 400, 403 `forbidden_role`, 409 `channel_name_taken` / `limit_reached` | AC-05, AC-35 |
| `GET /api/channels/:id` | workspace member | → 200 `ChannelView` (below) | 404 `channel_not_found` | AC-07, AC-11, AC-37 |
| `PATCH /api/channels/:id` | channel member (not a guest) | `{ topic }` (at most 250 characters, empty clears) → 200 `Channel`. When the topic changed, a system line is posted in the channel in the same transaction (Slice 13, Q-S13-16): a `message.created` with `kind: "system"` that every member's client applies and uses to re-read the header | 400, 403 `forbidden_role` (guest, or a direct message; audited as `channel.topic_denied`), 403 `not_a_member` (audited), 404 | AC-11, AC-64 |
| `POST /api/channels/:id/join` | member, admin (public); admin (private) | — → 200 `ChannelView` | 403 `forbidden_role`, 404 | AC-06, AC-14 (6) |
| `POST /api/channels/:id/leave` | channel member | — → 204 | 403 | AC-10 |
| `POST /api/channels/:id/members` | channel member (private), admin | `{ userId }` → 201 | 403, 404, 409 `already_member` | AC-08 |
| `DELETE /api/channels/:id/members/:userId` | admin | — → 204 | 403, 404 | J-07 X6 |
| `POST /api/channels/:id/read` | channel member | `{ seq }` → 204 | 400, 403 `not_a_member` (audited as `channel.read_denied`), 404 | AC-27 |

`ChannelView`:
```ts
{
  id: string; name: string; visibility: "public" | "private";
  kind: "channel" | "dm" | "group_dm";   // Slice 9; "channel" when absent. For a DM, `name` is the other participants' names and visibility is "private"
  participants?: { id: string; displayName: string; avatarColor: number; role: "member" | "admin" | "guest" }[];  // DMs only: every current participant, the caller included
  membership: "member" | "none";
  // present only when membership = "member", or public and role isn't guest:
  topic?: string; memberCount?: number; lastSeq?: number; lastReadSeq?: number;
  // present only when membership = "none":
  canJoin?: boolean;                  // public (member/admin) or private (admin)
  joinRequest?: { status: "pending" | "declined"; retryAfter?: number } | null;
  // joinRequest (private channels): the caller's own pending request, or a decline less than
  // 7 days old with retryAfter = seconds until they may ask again (decided_at + 7 days; Q-S7-11)
  // present only for a member (not a guest) of a private channel:
  pendingRequests?: number;           // join requests pending and not past expires_at (AC-33, AC-34; Q-S7-4)
}
```
A guest or outsider opening a channel they can't see gets 404 `channel_not_found`, never a `ChannelView` (AC-37). The same holds for a direct message and anyone who isn't a participant, admins included: a `ChannelView` of a DM exists only for its participants (AC-45).

### 3.3a Direct messages (Slice 9, ADR-0017)

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/workspaces/:wsId/dms` | workspace member (any role) | `{ userIds: string[] }`, 1 to 7 other people → **201** `ChannelView` for a new conversation (`kind` `dm` for one person, `group_dm` for 2 to 7), or **200** with the existing one-to-one | 400 `validation_failed` (none, yourself, duplicates, more than 7), 404 `channel_not_found` (anyone the caller may not message, AC-44; for a group, any pair that includes a guest and shares no channel), 404 `workspace_not_found` | AC-42, AC-43, AC-44 |
| `POST /api/channels/:id/participants` | participant of a group DM | `{ userIds: string[] }`, 1 to 7 → 201 `ChannelView` (atomic: all or none) | 400, 403 `forbidden_role` (a one-to-one can't be extended), 404 `channel_not_found` (not a participant, admins included; or someone the caller may not message), 409 `already_member`, 409 `limit_reached` (more than 8 in all) | AC-43, AC-44 |
| `POST /api/channels/:id/leave` | participant of a group DM | — → 204 | 403 `forbidden_role` (a one-to-one can't be left), 404 | AC-43 |

Every other channel endpoint treats a DM as a channel the caller can't see unless they are a participant: `GET /api/channels/:id`, `…/messages`, `…/read`, `…/join`, `…/members`, `…/join-requests` answer 404 `channel_not_found` to a non-participant (audited, with the DM id as the channel), and for a participant `join` is 409 `already_member` while `members`, `PATCH` (topic) and `join-requests` are 403 `forbidden_role`/409 `already_member`. There is no endpoint that lets someone become a DM participant except these two (Q-S9-8).

### 3.4 Join requests

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/channels/:id/join-requests` | member, admin | — → 201 `JoinRequest` | 403 `forbidden_role` (public channel), 404 `channel_not_found` (guests and outsiders, ADR-0004 A12; Q-S7-2), 409 `request_pending` / `request_cooldown` / `already_member`, 429 `rate_limited` | AC-32, AC-33 |
| `POST /api/join-requests/:id/approve` | channel member (not a guest) | — → 200 `JoinRequest` | 403 `not_a_member` / `forbidden_role` (guest), 404 `join_request_not_found`, 410 `join_request_expired` | AC-33, AC-34, AC-14 (5) |
| `POST /api/join-requests/:id/decline` | channel member (not a guest) | — → 200 `JoinRequest` | 403 `not_a_member` / `forbidden_role` (guest), 404 `join_request_not_found`, 410 `join_request_expired` | AC-33, AC-34 |

`JoinRequest` (Q-S7-3):
```ts
{
  id: string; channelId: string; requesterId: string;
  status: "pending" | "approved" | "declined" | "expired" | "cancelled"; // pending past expiresAt reads "expired" (AC-34)
  createdAt: string; expiresAt: string;
  decidedAt: string | null; decidedBy: string | null;
}
```
Approval adds the requester through `add_channel_member`, so `membership.changed` reaches them (AC-14 (5)). Every create, approve and decline is audited, allowed or denied; refusals carry the error code as the reason (ADR-0005; `docs/plans/slice-7.md` Q-S7-8).

### 3.5 Messages

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/channels/:id/messages` | channel member | `{ body, clientMsgId, parentId?, attachmentIds? }` → **201** `Message`, or **200** with the existing message when `clientMsgId` repeats (its `attachmentIds` are then ignored). `body` may be empty only with at least one id (Slice 12, Q-S12-5) | 400, **403 `not_a_member`** (audited), 404 (also `attachment_not_found`), 409 `attachment_not_ready`, 413, 422 (also `too_many_files`), 429 | AC-13, **AC-14 (2) (3)**, AC-20, AC-22, AC-31, AC-41, AC-55 |
| `PATCH /api/messages/:id` | author | `{ body }` → 200 `Message` | 403, 404, 413 | AC-18 |
| `DELETE /api/messages/:id` | author | — → 204 | 403, 404 | AC-18, AC-36 |
| `PUT /api/messages/:id/reactions/:emoji` | channel member (any role) | — → 204. Idempotent; `:emoji` is one emoji, URL-encoded (Q-S8-3, Q-S8-4) | 400 `validation_failed` (not one emoji), 403 `not_a_member` (audited as `reaction.denied`), 404 `message_not_found` (also deleted messages and channels the caller can't read), 409 `limit_reached` (20 distinct emoji) | AC-46 |
| `DELETE /api/messages/:id/reactions/:emoji` | channel member (any role) | — → 204. Idempotent: removing a reaction you don't have is 204 too | 400, 403 `not_a_member`, 404 | AC-46 |
| `PUT /api/messages/:id/pin` | channel member (any role) or DM participant | — → 204. Idempotent. Top-level messages only; at most 100 pins per conversation (Q-S13-10, Q-S13-11) | 400 `validation_failed` (a reply), 403 `not_a_member` (audited as `pin.denied`), 404 `message_not_found` (also deleted messages, system lines and conversations the caller can't read), 409 `limit_reached` | AC-60 |
| `DELETE /api/messages/:id/pin` | same | — → 204. Idempotent | 403, 404 | AC-60 |
| `PUT /api/messages/:id/saved` | whoever can read the message | — → 204. Idempotent. At most 500 per person (Q-S13-13) | 404 `message_not_found` (also deleted messages, system lines and conversations the caller can't read; audited as `saved.denied` for a workspace member), 409 `limit_reached` | AC-61 |
| `DELETE /api/messages/:id/saved` | the person who saved it | — → 204. Idempotent; works whether or not the caller can still read the message | 404 (not a uuid) | AC-61 |
| `POST /api/mentions/seen` | signed in | `{ messageIds: string[] }` (max 100) → 204 | 400 | AC-23 |

`Message`:
```ts
{
  id: string; channelId: string; parentId: string | null;
  author: { id: string; displayName: string; avatarColor: number; role: "member" | "admin" | "guest" };
  body: string;                 // "" when deleted
  seq: number; changeSeq: number;
  createdAt: string; editedAt: string | null; deleted: boolean;
  replyCount: number; lastReplyAt: string | null;
  repliers?: { id: string; displayName: string; avatarColor: number }[]; // Slice 20 (AC-95): up to 3 different recent repliers, newest first; read in the browser under RLS from `message` and `profile`, [] or absent otherwise
  mentions: string[];           // user ids
  attachments: Attachment[];    // in upload order; [] when none (Slice 12)
  clientMsgId?: string;         // only on the author's own messages
  kind: "user" | "system";      // Slice 13: a system line is posted by the server only (the topic changed)
  system: { event: "topic_changed"; topic: string | null } | null; // set for a system line; its `body` is ""
}
```

A system line is a top-level `Message` by the person who changed the topic. `POST /api/channels/:id/messages` can't make one (the contract has no `kind`; `post_message` always writes `user`); `PATCH` and `DELETE /api/messages/:id` answer 403 `forbidden_role`, replying answers 422 `invalid_parent`, and reacting, pinning or saving answer 404 `message_not_found`.

`Attachment` (never a URL: open a file through `GET /api/attachments/:id/content`):
```ts
{ id: string; name: string; size: number; kind: "image" | "file"; contentType: string }
```

### 3.5b Files (Slice 12, ADR-0020)

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/channels/:id/attachments` | whoever can post in the channel or conversation | `{ name, size, contentType }` → **201** `{ attachment: Attachment & { status: "pending" }, upload: { url, method: "PUT" } }`. `url` is a signed Storage upload URL, valid for two hours and one object. Also sweeps up to 50 abandoned uploads | 400, 401, **403 `not_a_member`** (audited as `attachment.denied`), 404, 409 `limit_reached` (30 unattached uploads), 413 `file_too_large`, 429 | AC-55 |
| `POST /api/attachments/:id/complete` | the uploader | — → 200 `{ attachment }` with `kind` and `contentType` from the bytes. Reads the first 32 bytes, checks the object exists at the declared size | 404 `attachment_not_found`, 409 `attachment_not_ready`, 422 `file_type_mismatch` (row and object removed) | AC-55, AC-56 |
| `DELETE /api/attachments/:id` | the uploader | — → 204 (404 once it is gone); a file already on a message can't be removed | 403 `forbidden_role` (attached), 404 | AC-55 |
| `GET /api/attachments/:id/content` | whoever can read the message | — → **302** to a signed Storage URL valid for **300 seconds**, with `Content-Disposition: attachment`; `Cache-Control: private, max-age=60`. The link is minted per request, so following it again renews it | 401, 404 `attachment_not_found` (audited as `attachment.denied` when the file exists) | AC-56, AC-57 |

`DELETE /api/messages/:id` also deletes the message's files (rows at once, objects right after; AC-57).

### 3.5a Activity and mute (Slice 11, ADR-0019)

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/activity/read` | signed in | `{ messageIds: string[] }` (1 to 100) → 204. Marks those activity items read for the caller; messages the caller can't read are ignored, so the call never tells them whether a message exists. Idempotent | 400 | AC-51 |
| `PUT /api/channels/:id/mute` | channel member (any role), or participant of a conversation | — → 204. Idempotent | 403 `not_a_member` (a public channel the caller can read but isn't in; audited as `channel.mute_denied`), 404 `channel_not_found` (a private channel or conversation the caller isn't in, an admin included, a guest outside it; audited as `channel.mute_denied` when the channel exists) | AC-53 |
| `DELETE /api/channels/:id/mute` | same | — → 204. Idempotent | same | AC-53 |

### 3.5c Sidebar sections (Slice 17, ADR-0024)

Every role, for themselves only (PRD §2.2). Denials are audited as `sidebar.denied` (with `metadata.operation`) when the caller is in the workspace; an outsider's attempt names no workspace and isn't audited. Each change sends `sidebar.changed` to the caller's own topic (§6).

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `PUT /api/channels/:id/star` | channel member (any role), or participant of a conversation | — → 204. Idempotent | 403 `not_a_member` (a public channel the caller can read but isn't in), 404 `channel_not_found` (unknown, deleted, a private channel or conversation the caller isn't in, an admin included, a guest outside it) | AC-84 |
| `DELETE /api/channels/:id/star` | same | — → 204. Idempotent | same | AC-84 |
| `PUT /api/channels/:id/section` | same | `{ sectionId: uuid \| null }` (strict) → 204. Null puts the conversation back in Channels or Direct messages. Idempotent | 400, 403 / 404 as for a star, 404 `section_not_found` (not the caller's, or in another workspace) | AC-85 |
| `POST /api/workspaces/:wsId/sidebar-sections` | any member of the workspace (guests too) | `{ name }` (strict; trimmed, 1 to 40 characters, no control characters) → 201 `{ id, name, collapsed }` | 400, 403 `member_deactivated`, 404 `workspace_not_found`, 409 `section_name_taken`, 409 `limit_reached` (20 per person and workspace) | AC-85 |
| `PATCH /api/sidebar-sections/:id` | the section's owner | `{ name }` (as above) → 200 `{ id, name, collapsed }` | 400, 403 `member_deactivated`, 404 `section_not_found`, 409 `section_name_taken` | AC-85 |
| `DELETE /api/sidebar-sections/:id` | the section's owner | — → 204; its conversations go back to Channels or Direct messages | 403 `member_deactivated`, 404 `section_not_found` | AC-85 |
| `PUT /api/workspaces/:wsId/sidebar-collapsed` | any member of the workspace | `{ section: "starred" \| "channels" \| "dms" \| <section id>, collapsed: boolean }` (strict) → 204. Idempotent | 400, 403 `member_deactivated`, 404 `workspace_not_found`, 404 `section_not_found` | AC-83 |

### 3.5d Unreads, threads and mark unread (Slice 18, ADR-0026)

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `PUT /api/messages/:id/follow` | whoever can read the thread (a member reading a public channel without joining it too) | — → 204. Idempotent; following starts the thread read | 400 `validation_failed` (a reply), 404 `message_not_found` (unknown, a system line, a deleted message without replies, or a conversation the caller can't read; audited as `thread.follow_denied` for a workspace member) | AC-90 |
| `DELETE /api/messages/:id/follow` | same | — → 204. Idempotent; the unfollow is kept, so later replies by others don't follow the starter again | same | AC-90 |
| `POST /api/messages/:id/unread` | channel member or DM participant | — → **200** `{ channelId, lastReadSeq }`: the read position is now the message's seq minus one; `read_state.updated` (with `back: true`) tells every tab | 400 `validation_failed` (a reply), 403 `not_a_member` (reading a public channel without joining it), 404 `message_not_found`; denials audited as `message.unread_denied` | AC-88 |
| `POST /api/threads/:id/read` | signed in | — → 204. Marks a followed thread read up to its newest reply; a thread the caller doesn't follow or can't read is ignored, so the answer never says whether it exists. Idempotent | 400 (not a uuid) | AC-87 |
| `POST /api/workspaces/:wsId/unreads/read` | workspace member | `{ conversations: { channelId, seq }[] }` (1 to 500; `seq` is the newest the person was shown) → 204. "Mark as read" sends one, "Mark all as read" every one shown. Each read position moves forward (never past the conversation's last message) and the caller's unseen mentions in those messages are marked seen; conversations the caller isn't in are ignored | 400, 404 `workspace_not_found` | AC-86, AC-23 |

Replying in the Threads view uses `POST /api/channels/:id/messages` with `parentId` (§3.5); the reply follows the thread and marks it read for its author.
### 3.5e Scheduled messages and reminders (Slice 19, ADR-0025)

Times are ISO 8601 with an offset. The browser works out the presets in the person's time zone (AC-59): "In 30 minutes", "Tomorrow at 9:00", "Next Monday at 9:00" (scheduling) and "In 20 minutes", "In 1 hour", "In 3 hours", "Tomorrow at 9:00", "Next week" (= next Monday 9:00) (reminders), or a date and time typed in that zone. Every time must be in the future and at most 120 days away (400 `validation_failed` with `fields.sendAt` / `fields.remindAt`).

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/scheduled` | whoever can post in the channel or conversation (`authorize("channel.post")`) | `{ channelId, parentId?, body, sendAt, requestId }` → **201** `ScheduledMessage`, or **200** with the same one when `requestId` repeats. Text only (Q-S19-4) | 400, 401, **403 `not_a_member`** / 404 `channel_not_found` (audited as `scheduled.denied`), 409 `limit_reached` (100 waiting), 413 `message_too_long`, 422 `invalid_parent` | AC-93 |
| `PATCH /api/scheduled/:id` | the author | `{ body?, sendAt? }` (at least one) → 200 `ScheduledMessage` | 400, 404 `scheduled_not_found` (not the caller's; audited as `scheduled.denied`), 409 `scheduled_not_pending` (already sent, or failed), 413 | AC-93 |
| `POST /api/scheduled/:id/send` | the author | — → **201** `Message` ("Send now"), **200** with the message when it was already sent. Posted through `post_message` as the author, with every check of §3.5 now | 403 `not_a_member` / 404 `channel_not_found` (they can't post there any more: the row is marked "Not sent"; audited as `scheduled.denied`), 404 `scheduled_not_found`, 409 `scheduled_not_pending` (a failed one can only be deleted), 429 | AC-93 |
| `DELETE /api/scheduled/:id` | the author | — → 204 (a waiting or failed one) | 404 `scheduled_not_found`, 409 `scheduled_not_pending` (sent) | AC-93 |
| `POST /api/reminders` | whoever can read the message | `{ messageId, remindAt }` → **201** `Reminder`, or **200** when a waiting reminder on that message was moved | 400, 401, 404 `message_not_found` (also deleted messages and system lines; audited as `reminder.denied` for a workspace member), 409 `limit_reached` (100 waiting) | AC-94 |
| `DELETE /api/reminders/:id` | the person who set it | — → 204. Idempotent; the same answer for an unknown id or someone else's (nothing to audit) | 400 (not a uuid) | AC-94 |
| `POST /api/reminders/read` | signed in | `{ reminderIds: string[] }` (1 to 100) → 204. The Activity "Reminder" items that were opened; other ids are ignored | 400 | AC-94 |

`ScheduledMessage` is `{ id, channelId, parentId, body, sendAt, status: "pending" | "sent" | "failed", failureCode, messageId, createdAt }` (`body` holds `<@id>` mention tokens, as a message). `Reminder` is `{ id, messageId, channelId, remindAt, status: "pending" | "fired" }`.

Nothing waits on these calls to post: `public.run_timers()` (pg_cron, every minute) posts due messages as their authors and fires due reminders (ADR-0025).

### 3.6 Invitations

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/workspaces/:wsId/invitations` | admin | `{ email, role: "member" \| "guest", channelIds?: string[] }` → 201 `Invitation` (email sent) | 400 (guest without channels), 403, 409 `already_member` | RULE-2, AC-28, AC-29 |
| `POST /api/invitations/:id/resend` | admin | — → 200 `Invitation` (old link revoked) | 403, 404 | AC-30 |
| `GET /api/invitations/lookup?token=` | anyone with the link | → 200 `{ workspaceName, role, email, accountExists }` | 404 `invitation_not_found`, 410 `invitation_expired` | AC-28, AC-30, AC-38 |
| `POST /api/invitations/accept` | anyone with the link | `{ token, displayName?, password? }` → 200 `{ redirectTo }`. New account: name and password required. Existing account: must be signed in as that email | 400, 401, 404, 410 | AC-28, AC-30, AC-38 |

### 3.6a Invite links (Slice 15, ADR-0022)

The token is 256 random bits, base64url, in the path `/join/<token>`. Only its SHA-256 hash is stored. Route handlers for signed-out callers use the service-role client (`src/lib/supabase/service.ts`), as the invitation routes do.

| Method · Path | Who | Body → Response | Errors | AC |
|---|---|---|---|---|
| `POST /api/channels/:id/invite-links` | admin | `{ role: "guest" \| "member" (default "guest"), expiresInDays: 1 \| 7 \| 30 (default 7), maxUses?: 1–500 }` → 201 `{ link: InviteLink, url }`. `url` is the only time the full link is returned | 400 `validation_failed`, 403 `forbidden_role` (audited as `invite_link.denied`), 404 `channel_not_found` (a direct message, a deleted channel, or one in a workspace the caller isn't in), 429 `rate_limited` | AC-73 |
| `POST /api/invite-links/:id/revoke` | admin | — → 204. Idempotent; also revokes the link's pending invitations | 403 `forbidden_role` (audited as `invite_link.denied`), 404 `invite_link_not_found` | AC-74 |
| `GET /api/invite-links/lookup?token=` | anyone with the link | → 200 `{ workspaceName, channelName, visibility, role, signedIn, inWorkspace, inChannel }` (`inWorkspace` and `inChannel` are false when signed out) | 404 `invite_link_not_found`, 410 `invite_link_expired` | AC-75, AC-77 |
| `POST /api/invite-links/redeem` | signed in | `{ token }` → 200 `{ redirectTo }` (the channel). Already in the channel: same response, no use counted | 401, 403 `member_deactivated`, 404 `invite_link_not_found`, 409 `limit_reached` (500 members), 410 `invite_link_expired` | AC-75, AC-76, AC-77 |
| `POST /api/invite-links/sign-up` | signed out, anyone with the link | `{ token, displayName, email, password }` → 201 `{ redirectTo }` (the channel). Creates a confirmed account and profile, then `redeem_invite_link` as that user (the link's role and channel, one use); if joining fails the account is deleted. Signs the person in. No email is sent (ADR-0031) | 400 `validation_failed` (`fields.displayName`, `fields.email`, `fields.password`), 404 `invite_link_not_found`, 409 `account_exists`, 409 `limit_reached` (500 members), 410 `invite_link_expired` | AC-76 |
| `POST /api/invite-links/request` | anyone with the link (no longer used by SCR-18 since ADR-0031; kept for one release, then removed) | `{ token, email }` → 202 `{ ok: true }` whatever the email (already a member, deactivated, or new). Sends the invitation email (SCR-14 link) only when the function says to | 400 `validation_failed` (email format), 404 `invite_link_not_found`, 410 `invite_link_expired`, 429 `rate_limited` | AC-76 |

`InviteLink` is `{ id, channelId, role, createdBy, createdAt, expiresAt, maxUses, useCount }`. The same shape, without `url`, is read directly for the admin list (§4).

Accepting an invitation that came through a link uses `POST /api/invitations/accept` (§3.6) unchanged. It can now also answer 410 `invite_link_expired` when the link was revoked or used up after the email was sent.

### 3.7 Profile and health

| Method · Path | Who | Body → Response | AC |
|---|---|---|---|
| `PATCH /api/me` | signed in | Replaced in Slice 14 by `PATCH /api/me/profile` with `displayName` (below) | SCR-10 |
| `PATCH /api/me/profile` | signed in | Slice 14 adds `displayName?: string` (1 to 80 characters after trimming, never null; AC-66) to the body and the response `{ displayName, title, timeZone }`. Body `{ title?: string \| null, timeZone?: string \| null }` (strict; a missing key is unchanged; at least one key) → 200 `{ title, timeZone }`. `title` is trimmed, at most 80 characters, empty or `null` clears it. `timeZone` is an IANA name the server knows (checked with `Intl` and `pg_timezone_names`), `null` clears it (Q-S13-6); the SCR-10 editor always sends a zone, and the layout saves the browser's once for a person who has none (Q-S13-7) | 400 `validation_failed` (too long, unknown zone) | AC-59 |
| `PUT /api/me/status` | signed in | `{ emoji, text, clearAt: string \| null }` → 200 `{ emoji, text, clearAt }`. `emoji` is exactly one emoji, `text` is 0 to 100 characters, `clearAt` is an ISO 8601 time in the future and at most 8 days away, or `null` for "don't clear". The browser works out "30 minutes", "1 hour", "today" (next midnight) and "this week" (next Monday 00:00) in its own time zone (Q-S13-2) | 400 `validation_failed` | AC-58 |
| `DELETE /api/me/status` | signed in | — → 204. Idempotent | | AC-58 |
| `PUT /api/me/dnd` | signed in | `{ until: string \| null }` → 200 `{ until }`. `until` is an ISO 8601 time in the future and at most 72 hours away, or `null` for "until turned off". The browser works out "30 minutes", "1 hour" and "tomorrow" (09:00 the next calendar day in its own time zone) and sends the time (Q-S11-13) | 400 `validation_failed` (past, too far, not a time) | AC-54 |
| `DELETE /api/me/dnd` | signed in | — → 204. Idempotent | | AC-54 |
| `POST /api/me/avatar` | signed in | `multipart/form-data` with one `file` of PNG, JPEG or WebP up to 5 MB (AC-66, Q-S14-2). The bytes are sniffed; the declared type is ignored; SVG and anything else is refused. → 200 `{ avatarUpdatedAt }` | 400 `validation_failed` (`fields.file`: too big, wrong kind), 413 `file_too_large`, 422 `file_type_mismatch` | AC-66 |
| `DELETE /api/me/avatar` | signed in | — → 204. Idempotent; the object is removed | | AC-66 |
| `GET /api/avatars/:userId` | signed in | → 302 to a signed link (five minutes), `Cache-Control: private, max-age=240`. 404 when the person has no avatar or the viewer can't see their profile (AC-09) | 401, 404 `attachment_not_found` | AC-66 |
| `PATCH /api/me/preferences` | signed in | `{ theme?: "system" \| "light" \| "dark", density?: "comfortable" \| "compact", notifyDms?: boolean, notifyMentions?: boolean, notifyReplies?: boolean }` (strict, at least one key) → 200 with the values now stored. Sets the cookies `ts-theme` and `ts-density` when theme or density is present (ADR-0021) | 400 | AC-67, AC-68 |
| `PUT /api/me/dnd-schedule` | signed in | `{ enabled: boolean, days: number[], start: "HH:MM", end: "HH:MM" }` (days are 0 Sunday to 6 Saturday, at least one when enabled; start and end differ) → 200 the same | 400 | AC-67 |
| `GET /api/health` | anyone | → 200 `{ ok: true, db: "up" }` or 503 | ADR-0013 |

---

## 4. Direct reads (supabase-js, under RLS)

These read straight from Supabase with the user's session. RLS guarantees they return only what the caller may see. A non-member simply gets no rows, not an error.

| Read | Query | Used by | AC |
|---|---|---|---|
| Sidebar | `rpc('sidebar_state', { ws })` (channels only) | SCR-02 | AC-12, AC-23, AC-26 |
| Direct messages | `rpc('dm_state', { ws })`: id, kind, unread, mentions, the other participants, newest activity first | SCR-02 | AC-23, AC-26, AC-45 |
| People to message | `rpc('dm_candidates', { ws, prefix })`: only people the caller may message (AC-44), max 20 | SCR-09 | AC-42, AC-44 |
| Sidebar sections (Slice 17) | `sidebar_star` (`channel_id`), `sidebar_section` where `workspace_id` (`id, name, collapsed`, oldest first), `sidebar_placement` (`channel_id, section_id`), `sidebar_collapsed` where `workspace_id` (`section`): the caller's own rows, and only stars and placements of conversations they can read now (RLS). Read once per request on the server for the first paint and again in the browser on `sidebar.changed`, `membership.changed` and a rejoin of `user:{id}` (`src/lib/sidebar/personal.ts`) | SCR-02, SCR-04 | AC-83, AC-84, AC-85 |
| Search | `rpc('search_messages', { ws, p_words, p_phrases, p_prefix, p_in, p_authors, p_before_at, p_before_id, p_limit })`: messages and thread replies the caller can read now, newest first, 20 per page (asks for 21). The application parses the box text (`src/lib/search/query.ts`), resolves `from:@name` to ids through `profile` as the caller, and reads author names as the caller. There is no endpoint, no audit row and no new error code: what the caller can't read is simply absent (ADR-0018) | SCR-08 | AC-48, AC-07, AC-21, AC-45 |
| Quick switcher | `channel` where `workspace_id`, `kind = 'channel'` (own and public channels under RLS), `rpc('dm_state')`, `rpc('find_people', { ws, q })` (max 8); choosing a person calls `POST /api/workspaces/:wsId/dms` (§3.3a) | SCR-04 | AC-50, AC-44 |
| Activity | `rpc('activity_feed', { ws, p_before_at, p_before_id, p_limit, p_unread_only })` (20 per page, asks for 21) and `rpc('activity_unread_count', { ws })`. As search, the application reads author names and conversation titles as the caller; there is no endpoint, no audit row and no new error code | SCR-11, SCR-02 | AC-51 |
| Unreads (Slice 18) | `rpc('unread_conversations', { ws })`, then per conversation the newest 50 top-level messages with `seq > last_read_seq` (not deleted, kind `user`) by id as the caller, their authors under `profile` RLS, DM titles through `dm_state`. No endpoint, no audit row | SCR-19 | AC-86 |
| Threads (Slice 18) | `rpc('followed_threads', { ws, p_before_at, p_before_id, p_limit })` (20 per page, asks for 21), then the parents and each thread's latest 3 replies by id as the caller | SCR-20 | AC-87 |
| Unreads and Threads marks (Slice 18) | `rpc('unread_conversations', { ws })` (its length) and `rpc('thread_unread_count', { ws })`; on a conversation page the Unreads mark comes from the sidebar's live counts instead | SCR-02 | AC-89 |
| Follow state (Slice 18) | `thread_follow` where `channel_id`, `following` (the caller's own rows, RLS) | SCR-04, SCR-05 | AC-90 |
| Scheduled (Slice 19) | `scheduled_message` (own rows, `status in (pending, failed)`, soonest first) and `reminder` (own pending rows; RLS hides those on messages the reader can't read), then the reminders' messages, authors and conversation names as the caller | SCR-21 | AC-93, AC-94 |
| Reminder items (Slice 19) | `rpc('reminder_feed', { ws, p_before_at, p_before_id, p_limit })` and `rpc('reminder_unread_count', { ws })`, merged with Activity's reads by time (same cursor) | SCR-11, SCR-02 | AC-94 |
| Mutes and DND | `channel_mute` (own rows), `do_not_disturb` (own and visible people's rows in force) | SCR-02, SCR-04, SCR-10 | AC-53, AC-54 |
| Statuses | `user_status` (rows in force of people whose profile the caller can read); the layout reads them once and again on `status.changed` | SCR-04, SCR-06, SCR-10, SCR-17 | AC-58, AC-09 |
| Profile card | `profile` by id (`display_name`, `avatar_color`, `title`, `time_zone`) and `workspace_member.role`, as the caller; no row = "not available" | SCR-17 | AC-59, AC-09 |
| Pins | `message_pin` where `channel_id` (count and ids), then the messages by id as the caller; two small reads, no endpoint | SCR-04 | AC-60 |
| Saved | `saved_message` of the caller (RLS hides what they can't read), then the messages by id, their authors and channels as the caller; 20 per page, keyset on `(created_at, message_id)`; the open channel reads its own saved ids to mark rows | SCR-16, SCR-04 | AC-61 |
| Notification text | `message` by id, with its author's `profile` and its `channel`, read in the browser as the caller just before showing a notification; no row, no notification | ADR-0019 | AC-52 |
| Open at a message | `message` by id (for its `seq`), then 25 top-level messages with `seq <=` it and 25 with `seq >` it, as for "Open at first unread"; the page reads `?at=<messageId>` | SCR-04 | AC-49, AC-19 |
| Latest messages | `message` where `channel_id`, `parent_id is null`, order `seq desc`, limit 50 | SCR-04 | AC-17, AC-19 |
| Older or newer page | same with `seq < cursor` or `seq > cursor` | SCR-04 | AC-19 |
| Open at first unread | 25 with `seq <= last_read_seq` + 25 with `seq > last_read_seq` | SCR-04 | AC-27 |
| Catch-up | `message` where `channel_id` and `change_seq > n`, order `change_seq` | Reconnect | NFR-Reconnect |
| One message (after an event) | `message` by id, joined to `profile` | Realtime | AC-16 |
| Thread replies | `message` where `parent_id`, order `seq` | SCR-05 | AC-20, AC-21 |
| Reactions | `reaction` where `message_id in (…)`, joined to `profile` for the name | SCR-04, SCR-05 | AC-46 |
| Members | `channel_member` joined to `profile`, `workspace_member.role` | SCR-06 | AC-11, AC-24 |
| Mention menu | `rpc('mention_candidates', { channel, prefix })` | Composer | AC-21, AC-22 |
| Browse | `channel` where `workspace_id`, `visibility = 'public'` | SCR-13 | AC-06, AC-07 |
| Join requests | `join_request` where `channel_id`, `status = 'pending'`, `expires_at > now`, oldest first | SCR-06 | AC-33, AC-34 |
| Invitations | `invitation` where `workspace_id` (admins) | SCR-12 | AC-28, AC-30 |
| Invite links (Slice 15) | `channel_invite_link` where `channel_id`, `revoked_at is null`, `expires_at > now`, newest first, joined to `profile` for the creator's name; used-up links are dropped on the client (`useCount >= maxUses`) (admins) | SCR-06 | AC-74 |

Server components use the same queries with the server client for the first render (ADR-0011).

---

## 5. Rate limits

| What | Limit | Enforced in | Response |
|---|---|---|---|
| Sign-in attempts | Supabase Auth defaults, tuned in dashboard | Supabase Auth | 429 |
| Password reset emails | Supabase Auth defaults | Supabase Auth | 429 (UI still shows the same message) |
| Messages | 10 per user per 10 s | `post_message` | 429 `rate_limited` |
| Join requests | 10 per user per hour (every request created, whatever its status; Q-S7-10) | `request_join` | 429 `rate_limited` with `retryAfter` |
| Reactions | none beyond 20 distinct emoji per message (`add_reaction`, 409 `limit_reached`; Q-S8-8) | `add_reaction` | 409 |
| Direct messages | none beyond 8 people per conversation (`add_dm_participants`, 409 `limit_reached`) and the message limit above (Q-S9-18) | `start_dm`, `add_dm_participants` | 409 |
| Invitations | 100 per workspace per hour (link invitations count too) | `create_invitation`, `request_link_invitation` | 429 |
| Invite links created | 50 per workspace per hour | `create_invite_link` | 429 `rate_limited` |
| Invitation emails through a link | 100 per link per hour (ADR-0030); at most one per email per link per 10 minutes (a repeat answers 202 and sends nothing) | `request_link_invitation` | 429 `rate_limited` |
| Files | none beyond 10 per message, 25 MB per file (`file_too_large`, `too_many_files`) and 30 unattached uploads per person (`create_attachment`, 409 `limit_reached`; Q-S12-6); each upload is also a request to the Storage service | `create_attachment`, `post_message` | 413, 422, 409 |
| Password change attempts | 5 wrong current passwords per person per 15 minutes (counted from the audit log, Q-S14-14) | `/api/me/password` | 429 `rate_limited` with `retryAfter` |
| Avatar uploads | one request at a time per person is enough; 5 MB per file | `/api/me/avatar` | 413 |
| Scheduled messages and reminders | 100 waiting of each per person, up to 120 days ahead; a scheduled message counts toward the message limit when it posts (a `rate_limited` one waits for the next run) | `schedule_message`, `set_reminder`, `post_message` | 409 `limit_reached` |
| Typing broadcasts | 1 per 3 s per user per channel | Client | — |

---

## 6. Realtime events

Topics, permissions and triggers are defined in `docs/data-model.md` §7. Payload types are in `src/lib/contracts/realtime.ts`. Every server event payload includes `v: 1` for versioning.

| Event | Topic | Payload | Client does | AC |
|---|---|---|---|---|
| `message.created` | `channel:{id}` | `{ messageId, parentId, authorId, seq, changeSeq, kind }` (`kind` is `user` or `system`, Slice 13: a `system` line isn't counted unread, and the client re-reads the channel view because the topic changed) | Gap check; fetch message; append, or bump reply count; update sidebar unread | AC-16, AC-20, AC-26 |
| `message.updated` | `channel:{id}` | `{ messageId, parentId, changeSeq }` | Refetch; show "(edited)" or new reply count | AC-18 |
| `message.deleted` | `channel:{id}` | `{ messageId, parentId, changeSeq }` | Remove, or show placeholder if it has replies | AC-18, AC-36 |
| `reaction.changed` | `channel:{id}` | `{ messageId }` | Reread that message's reactions under RLS (and every watched message after a rejoin) | AC-46 |
| `dm.message.created` | `user:{id}` (direct messages only) | `{ channelId, messageId, parentId, authorId, seq, changeSeq }` | Count it as an unread top-level message of that conversation, unless it is the open one (its own `channel:{id}` topic counts it) | AC-26, AC-45 |
| `participants.changed` | `channel:{id}` (direct messages only) | `{ channelId }` | Re-read the conversation's `ChannelView` (header and participants list) | AC-43 |
| `pin.changed` | `channel:{id}` | `{ messageId }` | Re-read the conversation's pins under RLS: the header count, the list and the pin mark on rows | AC-60 |
| `saved.changed` | `user:{id}` | `{ messageId }` | Re-read the person's saved ids (and the Saved list if open) | AC-61 |
| `sidebar.changed` | `user:{id}` | `{ workspaceId }` | Re-read the person's stars, sections, placements and collapsed sections under RLS (another tab or device, or this one) | AC-83, AC-84, AC-85 |
| `status.changed` | `workspace:{id}` | `{ userId }` | Re-read `user_status` under RLS: show, change or clear that person's status emoji | AC-58 |
| `typing` | `typing:{channelId}` (client-sent by members; ADR-0015) | `{ userId }` | Show indicator for 5 s | AC-25 |
| `join_request.created` | `channel:{id}` | `{ requestId }` | Bump Requests count in header and SCR-06 | AC-33 |
| `membership.changed` | `user:{id}` | `{ channelId, change }` | Added: join topic, load channel, enable composer. Removed: leave topic, hide messages, disable composer | AC-14 (5), AC-12, J-07 X6 |
| `read_state.updated` | `user:{id}` | `{ channelId, lastReadSeq, back? }` (`back: true` only when the position moved back, Slice 18) | Clear the count in every tab; with `back`, re-read the counts and, in the open conversation, move the "New messages" line | AC-27, AC-88 |
| `mention.created` | `user:{id}` | `{ messageId, channelId }` | Bump mention badge | AC-23 |
| `join_request.decided` | `user:{id}` | `{ requestId, channelId, status }` | Update the request state | AC-33 |
| `activity.created` | `user:{id}` | `{ messageId, channelId }` | A reply in a thread the person follows (Slice 18; before it, one they started or replied in): re-read the Activity count (and list), and the Threads count and view, under RLS | AC-51, AC-87, AC-90 |
| `thread.changed` | `user:{id}` | `{ threadId }` | One of the person's follows or thread read marks changed (Slice 18): re-read the Threads view and count and the Follow buttons under RLS | AC-87, AC-89, AC-90 |
| `activity.read` | `user:{id}` | `{ messageId }` | Items were opened in another tab or device: re-read the count and list | AC-51 |
| `mute.changed` | `user:{id}` | `{ channelId, muted }` | Re-read mutes: bold, unread badge and notifications follow | AC-53 |
| `workspace.renamed` | `workspace:{id}` | `{ workspaceId }` | Re-read the workspace name under RLS (`router.refresh()`): header, sidebar, tab title | AC-70 |
| `access.changed` | `user:{id}` | `{ workspaceId, change: "deactivated" \| "reactivated" }` | Re-read the workspace layout: the "access turned off" notice replaces the page, or the workspace comes back | AC-71 |
| `dnd.changed` | `workspace:{id}` | `{ userId }` | Re-read `do_not_disturb` and `dnd_schedule` under RLS: show or clear the mark on that person's avatar; for the person themselves, stop or resume browser notifications | AC-54 |
| (browser notification) | — | Not an event: `mention.created`, `activity.created` (a thread reply, Slice 14) and `dm.message.created` on `user:{id}` make a tab read the message under RLS and, if the rules in ADR-0019 say so, show it | Show one notification in one tab | AC-52 |
| `reminder.fired` | `user:{id}` | `{ reminderId, messageId, channelId }` | Re-read the Activity count and list; read the message under RLS and show a browser notification if the ADR-0019 rules allow (a reminder ignores the kind switches and mutes, but not do-not-disturb or the browser switch) | AC-94, AC-52 |
| `timers.changed` | `user:{id}` | `{ kind: "scheduled" \| "reminder", timerId }` | Re-read SCR-21 (and the Activity count for a reminder) under RLS | AC-93, AC-94 |
| presence | `workspace:{id}` | `{ userId, status: "online" \| "away" }` | Update dots | AC-24 |

**Client rules:** apply events idempotently by id and `changeSeq`; on a gap or a resubscribe, run catch-up (§4) before applying newer events; never trust an event's content, always refetch under RLS.
