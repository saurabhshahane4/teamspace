# ADR-0022 · Channel invite links

**Status:** Accepted; per-link rate limit superseded by ADR-0030; newcomers' invitation email superseded by ADR-0031 (they sign up on the link page) · **Date:** 2026-12-02 · **Answers:** `docs/decisions.md` §7 (IL-1 to IL-8) · **ACs:** AC-73 to AC-77 · **Builds on:** ADR-0004 (authorization), ADR-0009 (invitations and email), ADR-0010 (join requests)

## Context
The owner asked for an invite link: an admin creates a link and people use it to join a channel. Today there are three ways in, and each brings in one person at a time:
- an email invitation from an admin (ADR-0009)
- "Add people" by a channel member (AC-08)
- a join request that a member approves (ADR-0010)

A link is different in four ways:
- **It is a bearer credential.** Anyone holding it can use it, including someone it was forwarded to.
- **It can be used many times.**
- **It doesn't prove an email address.** An email invitation does, because only the inbox owner gets the link.
- **Nobody can sign up on their own** (Q-S4-1). Accounts come only from invitations, so a person new to teamspace has no way to create an account from a link alone.

## Options
1. **Email invitations only.** No change. Inviting 30 people means 30 invitations, and existing members still need "Add people" or a join request.
2. **Links for people already in the workspace only.** Safe and simple, but doesn't bring anyone new in, which is half of what was asked.
3. **A link that creates accounts on the spot** (name, email, password on the link page). Fast, but nobody proves they own the email: anyone with the link can create accounts in any name, including someone else's address. Self-service sign-up also needs email confirmation turned on, which teamspace doesn't use.
4. **A link for people in the workspace, plus an email invitation for newcomers.** People already in the workspace join the channel straight away. A newcomer types their email and gets a normal invitation (ADR-0009) for the link's role and channel. Accepting it proves the email and reuses the existing account-creation path.

## Decision
Option 4.

- **Who creates links:** workspace admins only, for a live channel with `kind = 'channel'` (public or private, never a direct message). Only admins can bring people into the workspace (RULE-2), and a link can.
- **What a link holds:** `channel_invite_link (workspace_id, channel_id, role, token_hash, created_by, expires_at, max_uses, use_count, revoked_at, revoked_by)`.
  - `role` (`guest` by default, or `member`) applies only to people new to the workspace. With the default, a leaked link exposes one channel, not the workspace.
  - Expiry is 1, 7 or 30 days.
  - `max_uses` is optional, from 1 to 500.
- **The token:** 256 random bits in the URL (`/join/<token>`), stored only as a SHA-256 hash that users can't select, as in ADR-0009.
  - The full link is returned once, by the create call. To share again, the admin creates a new link.
  - A database read therefore can't rebuild working links.
- **Using a link while signed in** (`redeem_invite_link`, one transaction):
  - The link is locked first, so two people can't both take the last use.
  - Someone in the workspace (any role, guests included) is added to the channel; their role stays as it is. This deliberately lets a guest into a channel, and lets a member into a private channel without a join request: the admin chose to share the link.
  - A signed-in person who isn't in the workspace yet is added to it with the link's role, and then to the channel. Their account came from an invitation, so its email is already proven.
  - A person already in the channel uses nothing.
  - A deactivated person is refused (`member_deactivated`). The 500-member cap is checked when someone joins the workspace (`limit_reached`).
- **Newcomers who aren't signed in:** `request_link_invitation` creates an `invitation` with `invite_link_id` set, the link's role, the link's channel in `invitation_channel`, and `invited_by` = the link's creator. The route sends the usual invitation email.
  - The response is the same 202 whatever the email: already a member, deactivated, or a fresh address. No email is sent in the first two cases, so the page can't be used to find out who has an account.
  - `accept_invitation` adds every `invitation_channel` row for any role, not only guests. For a link invitation it locks the link, re-checks that it isn't revoked or used up, and counts one use.
- **Revoking:** sets `revoked_at` and revokes the link's pending invitations in the same transaction.
- **Errors:**
  - Unknown, revoked or malformed token → 404 `invite_link_not_found`.
  - Expired or used up → 410 `invite_link_expired`.
  - Lookup shows the workspace and channel names only for a valid link.
- **Audit:**
  - The functions write `invite_link.created`, `invite_link.revoked` and `invite_link.redeemed` (`metadata.via`: `direct` or `invitation`).
  - Routes write `invite_link.denied` when a non-admin tries to create or revoke.
  - Link invitations write `invitation.created` with `metadata.inviteLinkId`.
- **Rate limits:**
  - 50 links created per workspace per hour.
  - ~~20 email requests per link per hour.~~ 100 per link per hour since 2026-12-04 (superseded by ADR-0030).
  - No second email to the same address from the same link within 10 minutes.
  - Link invitations also count towards the existing 100 invitations per workspace per hour.

## Consequences
- **Guest access changes on purpose.** "A guest sees only channels they have been invited to" (AC-09) now includes channels reached through a link an admin made. The guest RLS matrix needs a row for that.
- **A private channel's name is shown to anyone holding a valid link.** That's the admin's choice when sharing it; an invalid link shows nothing.
- **No link can be shown again.** An admin who loses one revokes it and makes another.
- **Changes to existing tables and functions:** `invitation` gains a nullable `invite_link_id` (expand only), and `accept_invitation` changes as described above.
- **Tests:**
  - pgTAP for the table's RLS and hidden hash, every refusal, and the last-use race.
  - Integration tests for every endpoint and code.
  - Playwright for the member, newcomer, expired and revoked journeys.
