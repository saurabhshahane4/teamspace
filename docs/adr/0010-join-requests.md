# ADR-0010 · Join requests for private channels

**Status:** Accepted (browser notifications for mentions and DMs are added by ADR-0019; join requests themselves still raise no browser notification) · **Date:** 2026-11-22 · **Answers:** A14 (PRD Q5, appflow F1, F5) · **ACs:** AC-07, AC-14 (5), AC-32–AC-34

## Context
A non-member who opens a private channel link sees "Request to join" (AC-07). The PRD leaves open who approves (Q5) and whether a decline is shown (F5). The SCR-06 join-requests section is undesigned.

## Options
1. Only the creator approves — stalls when the creator leaves or is away.
2. Only admins approve — admins become a bottleneck in a 500-person workspace.
3. **Any channel member approves** — matches AC-08 (any member can already add people).

## Decision
- `join_request (id, channel_id, requester_id, status, decided_by, decided_at, created_at, expires_at)`; status `pending | approved | declined | expired | cancelled`. One pending request per (channel, requester).
- Who can request: workspace members (not guests, who get 404 per ADR-0004). Admins see "Join channel" instead.
- Who decides: any current channel member. Approval adds the member and publishes `membership.changed`, so the requester's open channel enables without reload (AC-14 (5)).
- Approvers are told through the UI only (no notification centre in the MVP): a pending count on the channel header's members button and a "Requests" section at the top of SCR-06, both live via `join_request.created` on the `channel:{id}` topic, which only members can join. The requester gets `join_request.decided` on their `user:{id}` topic.
- Requests expire after 14 days. A declined requester sees "Your request wasn't approved" on their next visit and can request again after 7 days. They aren't pushed a notification.
- Every create, approve and decline is audited (ADR-0005).

## Consequences
- Design needs to add the SCR-06 Requests section and the "Request declined" state on SCR-04.
- Rate limit: requests share the user's mutation rate limit.
