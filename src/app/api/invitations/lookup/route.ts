import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { query } from "@/lib/api/handler";
import { lookupInvitation } from "@/lib/invitations/server";
import { isTokenShape, tokenHashParam } from "@/lib/invitations/token";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6 · GET /api/invitations/lookup?token= (AC-28, AC-30, AC-38). Signed out is
// fine: `anon` reads nothing, so the route asks lookup_invitation with the service client
// (data-model §2 rule 3). Unknown, used or revoked → 404; expired → 410.
export const GET = query(async (request) => {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!isTokenShape(token)) throw new ApiFailure("invitation_not_found");
  const lookup = await lookupInvitation(createServiceClient(), tokenHashParam(token));
  return NextResponse.json(lookup, { headers: { "cache-control": "no-store" } });
});
