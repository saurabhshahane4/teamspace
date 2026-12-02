import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeRevokeInviteLink } from "@/lib/authz/invite-links";
import { knownCode } from "@/lib/channels/actions";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6a · POST /api/invite-links/:id/revoke → 204 (AC-74, ADR-0022). Idempotent;
// revoke_invite_link also revokes the link's pending invitations and writes invite_link.revoked.
// A refusal is audited here (security rule 1).
export const POST = mutation<RouteContext<"/api/invite-links/[id]/revoke">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("invite_link_not_found");
    const linkId = id.data;

    const db = createServiceClient();
    const decision = await authorizeRevokeInviteLink(db, user.id, { linkId });
    if (!decision.allowed) {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: "invite_link.denied",
          outcome: "denied",
          targetType: "channel",
          targetId: decision.channelId ?? null,
          channelId: decision.channelId ?? null,
          reason: decision.code,
          requestId,
          request,
          metadata: { linkId },
        });
      throw new ApiFailure(decision.code);
    }

    const { data, error } = await db.rpc("revoke_invite_link", {
      p_actor: user.id,
      p_link: linkId,
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = z
      .union([
        z.object({ ok: z.literal(true) }),
        z.object({ ok: z.literal(false), code: z.string() }),
      ])
      .parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return new NextResponse(null, { status: 204 });
  },
);
