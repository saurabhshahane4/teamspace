import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { appBaseUrl } from "@/lib/api/origin";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeCreateInviteLink } from "@/lib/authz/invite-links";
import { knownCode } from "@/lib/channels/actions";
import { CreateInviteLinkBody, type InviteLinkCreated } from "@/lib/contracts/invite-links";
import { newInvitationToken, tokenHashParam } from "@/lib/invitations/token";
import { InviteLinkResult } from "@/lib/invite-links/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6a · POST /api/channels/:id/invite-links → 201 { link, url } (AC-73, ADR-0022).
// The token is made here and only its hash reaches SQL; `url` is the only time the full link is
// returned. create_invite_link writes invite_link.created; a refusal is audited here
// (security rule 1).
export const POST = mutation<RouteContext<"/api/channels/[id]/invite-links">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("channel_not_found");
    const channelId = id.data;
    const input = await parseBody(request, CreateInviteLinkBody);

    const db = createServiceClient();
    const decision = await authorizeCreateInviteLink(db, user.id, { channelId });
    if (!decision.allowed) {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: "invite_link.denied",
          outcome: "denied",
          targetType: "channel",
          targetId: channelId,
          channelId,
          reason: decision.code,
          requestId,
          request,
        });
      throw new ApiFailure(decision.code);
    }

    const token = newInvitationToken();
    const { data, error } = await db.rpc("create_invite_link", {
      p_actor: user.id,
      p_channel: channelId,
      p_role: input.role,
      p_expires_in_days: input.expiresInDays,
      // Generated types can't say "nullable"; null means no use limit.
      p_max_uses: (input.maxUses ?? null) as number,
      p_token_hash: tokenHashParam(token),
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = InviteLinkResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));

    const body: InviteLinkCreated = {
      link: result.link,
      url: `${appBaseUrl(request)}/join/${token}`,
    };
    return NextResponse.json(body, { status: 201, headers: { "cache-control": "no-store" } });
  },
);
