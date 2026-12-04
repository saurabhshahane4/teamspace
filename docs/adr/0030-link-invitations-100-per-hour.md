# ADR-0030 · Invite links may send 100 invitation emails an hour

**Status:** Accepted · **Date:** 2026-12-04 · **ACs:** AC-76 · **Supersedes:** the "20 email requests per link per hour" rate limit in ADR-0022 · **Builds on:** ADR-0009 (invitations and email), ADR-0022 (channel invite links)

Decided on the owner's request, 2026-12-04: "100 invitation per link I need".

## Context
ADR-0022 capped invitation emails through one invite link at 20 per hour. The owner wants to onboard a group of about 100 people with a single link. With the cap at 20, a single link takes at least five hours. Anyone past the twentieth request in an hour sees an error and has to try again later. The workaround of handing out five links is awkward for one group.

The other limits stay in place:
- 100 invitations per workspace per hour, for emailed and link invitations together (`docs/api.md` §5)
- no second email to the same address through the same link within 10 minutes
- the link's own use limit (1–500) and expiry
- revoking a link at once, which also kills its pending emails

## Options
1. **Keep 20 per link.** This is the safest against a leaked link being used to send unwanted email, but it doesn't meet the need.
2. **Raise the per-link limit to 100.** One link can then use the whole workspace budget for an hour.
3. **Drop the per-link limit and rely on the workspace limit alone.** In practice this behaves the same as option 2 today, but it would silently follow any future change to the workspace limit.

## Decision
Option 2. `request_link_invitation` allows 100 invitations per link per hour (migration `20261204124719_link_invitations_100_per_hour`). The workspace's 100 per hour and the 10-minute per-address guard are unchanged.

## Consequences
- One link can bring in 100 newcomers within an hour.
- A leaked link can now trigger up to 100 emails an hour instead of 20, still only to addresses that can join and never twice to one address within 10 minutes. Revoking the link stops it at once, and every request is audited (`invitation.created` with `inviteLinkId`).
- One busy link can use the whole workspace's hourly invitation budget, which blocks admin email invitations for the rest of that hour.
- The email provider's own sending limits now matter sooner. On a free plan with a daily cap, 100 link invitations can use a whole day's allowance.
- pgTAP `supabase/tests/invite_link_rate_limit.test.sql` covers the 21st request (sent), requests 22 to 100 (sent) and the 101st (`rate_limited`).
