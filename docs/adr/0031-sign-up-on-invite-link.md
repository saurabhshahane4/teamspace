# ADR-0031 · Newcomers sign up on the invite link page, with no invitation email

**Status:** Accepted · **Date:** 2026-12-04 · **ACs:** AC-76 · **Supersedes:** ADR-0022's "newcomers prove their email through an invitation" for invite links · **Builds on:** ADR-0004 (authorization), ADR-0009 (invitations and email), ADR-0022 (channel invite links), ADR-0030 (100 link invitations an hour)

Decided by the owner, 2026-12-04: "I just want people to get into app once the link is shared with them". Chosen over keeping the email step and over Sign in with Google.

## Context
Under ADR-0022, a signed-out newcomer who opens an invite link types their email, receives an invitation email, opens it and sets a password. The email proves they own the address. For the owner's use, though, it gets in the way:
- **Every newcomer needs their inbox.** Some stop there.
- **Every newcomer costs one email.** On a free email plan, about 100 a day, that caps how many people one link can bring in on one day.
- **Hourly caps apply.** The per-link and per-workspace hourly limits (ADR-0030) still stop a group larger than 100 within an hour.

The owner shares links directly with a known group and wants opening the link to be enough.

## Options
1. **Keep the email step (ADR-0022).** The address is proven, but the three problems above remain.
2. **Sign up on the link page:** name, email and password, then straight into the channel. No email is sent.
3. **Sign in with Google on the link page.** The address is proven by Google and it takes one click, but it needs a Google Cloud OAuth app connected to each Supabase project, and it only works for people with Google accounts.

## Decision
Option 2.

- **Endpoint:** `POST /api/invite-links/sign-up { token, displayName, email, password }`, signed out (`docs/api.md` §3.6a).
- **Link check first:** the route looks the link up (`invite_link_lookup`) and creates nothing for an invalid, expired or used-up link.
- **Account:** it creates the account with the Auth admin API and `email_confirm: true`, so the person can sign in at once, and makes the profile row. This is the same as accepting an invitation (ADR-0009).
- **Joining:** it then calls `redeem_invite_link` as the new user, the same function a signed-in person uses (AC-75 and AC-76). That function checks the link again under a lock, applies the link's role, the member cap and deactivation, counts one use and writes `invite_link.redeemed`. If it fails, the new account is deleted again.
- **Sign-in:** it then signs them in and answers with the channel path.
- **Existing account:** if the email already has an account, the answer is 409 `account_exists`, and the page offers "Sign in to join".
- **Old endpoint kept:** `POST /api/invite-links/request` (the email flow) stays for one release so a page already open keeps working (expand, then contract). The page no longer uses it.

## Consequences
- **Opening the link is enough.** A newcomer is in the channel after one form. No email is sent, so email quotas and the hourly invitation limits no longer apply to link sign-ups. The link's own use limit, expiry and revoke still do, and so does the 500-member cap.
- **The email address is not proven.** Someone holding the link could sign up with another person's address. The account's name and email are then whatever they typed. A later password reset for that address goes to the real owner of the inbox, who could take the account over. Admins should share links only with the group they mean, use a use limit and expiry, and revoke a link that leaks. Every sign-up is audited (`invite_link.redeemed`).
- **Whether an email has an account can be checked.** `account_exists` tells someone holding a valid link whether an address has a teamspace account. The old flow hid this. It's limited to holders of a valid link, and the link page already offers sign-in.
- **Accounts can be created up to the link's use limit.** A leaked link without one can fill the workspace up to its 500-member cap, so revoking it matters.
- **Tests:** `tests/integration/invite-links.test.ts` (AC-76 sign-up: joins with the link's role, `account_exists`, an invalid or used-up link creates no account) and `e2e/invite-links.spec.ts` (signs up on the link page and lands in the channel).
