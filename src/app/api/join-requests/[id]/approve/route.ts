import { decideJoinRequestRoute } from "@/lib/join-requests/decide";

// docs/api.md §3.4 · POST /api/join-requests/:id/approve → 200 JoinRequest (AC-33, AC-14 (5)).
// decide_join_request adds the requester through add_channel_member, so membership.changed
// reaches their open channel and it enables without a reload.
export const POST = decideJoinRequestRoute("join_request.approve");
