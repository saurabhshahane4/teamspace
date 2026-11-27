import { decideJoinRequestRoute } from "@/lib/join-requests/decide";

// docs/api.md §3.4 · POST /api/join-requests/:id/decline → 200 JoinRequest (AC-33). The
// requester sees "Your request wasn't approved" and may ask again after 7 days.
export const POST = decideJoinRequestRoute("join_request.decline");
