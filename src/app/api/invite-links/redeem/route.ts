import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { RedeemInviteLinkBody, type RedeemInviteLinkResult } from "@/lib/contracts/invite-links";
import { isTokenShape, tokenHashParam } from "@/lib/invitations/token";
import { channelPath, redeemInviteLink } from "@/lib/invite-links/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6a · POST /api/invite-links/redeem { token } → 200 { redirectTo } (AC-75, AC-76,
// AC-77). Signed in only. Holding a valid token is the permission, so there is no authorize()
// step: redeem_invite_link checks the link, deactivation and the member cap inside one
// transaction, locking the link so two people can't both take its last use, and writes
// invite_link.redeemed. Someone already in the channel gets the same answer and uses nothing.
export const POST = mutation(async (request, { requestId, supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, RedeemInviteLinkBody);
  if (!isTokenShape(input.token)) throw new ApiFailure("invite_link_not_found");

  const joined = await redeemInviteLink(
    createServiceClient(),
    user.id,
    tokenHashParam(input.token),
    requestId,
  );
  const body: RedeemInviteLinkResult = {
    redirectTo: channelPath(joined.workspaceId, joined.channelId),
  };
  return NextResponse.json(body);
});
