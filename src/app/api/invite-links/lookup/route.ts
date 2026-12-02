import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { query } from "@/lib/api/handler";
import type { InviteLinkLookup } from "@/lib/contracts/invite-links";
import { isTokenShape, tokenHashParam } from "@/lib/invitations/token";
import { lookupInviteLink } from "@/lib/invite-links/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6a · GET /api/invite-links/lookup?token= (AC-75, AC-77). Signed out is fine:
// `anon` reads nothing, so the route asks invite_link_lookup with the service client. Unknown,
// revoked or malformed → 404; expired or used up → 410; neither names the channel. The caller's
// identity comes from getUser() (security rule 5).
export const GET = query(async (request, { supabase }) => {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!isTokenShape(token)) throw new ApiFailure("invite_link_not_found");
  const { data } = await supabase.auth.getUser();
  const found = await lookupInviteLink(
    createServiceClient(),
    tokenHashParam(token),
    data.user?.id ?? null,
  );
  const body: InviteLinkLookup = {
    workspaceName: found.workspaceName,
    channelName: found.channelName,
    visibility: found.visibility,
    role: found.role,
    signedIn: data.user !== null,
    inWorkspace: found.inWorkspace,
    inChannel: found.inChannel,
  };
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
});
