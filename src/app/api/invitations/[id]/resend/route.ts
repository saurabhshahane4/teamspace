import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { appBaseUrl } from "@/lib/api/origin";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeResendInvitation } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import type { InvitationSent } from "@/lib/contracts/invitations";
import { trySendInvitationEmail } from "@/lib/email/send";
import { InvitationResult, workspaceName } from "@/lib/invitations/server";
import { newInvitationToken, tokenHashParam } from "@/lib/invitations/token";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6 · POST /api/invitations/:id/resend → 200 Invitation (AC-30). resend_invitation
// revokes the old token and issues a new invitation with a fresh 7 days; the old link then reads
// as invalid. A refused resend is audited here.
export const POST = mutation<RouteContext<"/api/invitations/[id]/resend">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("invitation_not_found");

    const db = createServiceClient();
    const decision = await authorizeResendInvitation(db, user.id, { invitationId: id.data });
    if (!decision.allowed) {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: "invitation.resent",
          outcome: "denied",
          targetType: "invitation",
          targetId: id.data,
          reason: decision.code,
          requestId,
          request,
        });
      throw new ApiFailure(decision.code);
    }

    const token = newInvitationToken();
    const { data, error } = await db.rpc("resend_invitation", {
      p_actor: user.id,
      p_invitation: id.data,
      p_token_hash: tokenHashParam(token),
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = InvitationResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));

    const emailSent = await trySendInvitationEmail(
      {
        to: result.invitation.email,
        workspaceName: await workspaceName(db, result.invitation.workspaceId),
        role: result.invitation.role,
        link: `${appBaseUrl(request)}/invite/${token}`,
      },
      requestId,
    );
    const body: InvitationSent = { ...result.invitation, emailSent };
    return NextResponse.json(body);
  },
);
