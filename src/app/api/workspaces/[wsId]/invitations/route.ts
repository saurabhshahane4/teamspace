import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { appBaseUrl } from "@/lib/api/origin";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeCreateInvitation } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { CreateInvitationBody, type InvitationSent } from "@/lib/contracts/invitations";
import { trySendInvitationEmail } from "@/lib/email/send";
import { InvitationResult, workspaceName } from "@/lib/invitations/server";
import { newInvitationToken, tokenHashParam } from "@/lib/invitations/token";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6 · POST /api/workspaces/:wsId/invitations → 201 Invitation (RULE-2, AC-28,
// AC-29). The token is made here and only its hash reaches SQL (ADR-0009). create_invitation
// writes invitation.created; a refused invite is audited here (security rule 1). If the email
// can't be sent the invitation stays pending and the answer says emailSent: false (Q-S4-5).
export const POST = mutation<RouteContext<"/api/workspaces/[wsId]/invitations">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const wsId = z.uuid().safeParse((await params).wsId);
    if (!wsId.success) throw new ApiFailure("forbidden_role");
    const workspaceId = wsId.data;
    const input = await parseBody(request, CreateInvitationBody);

    const db = createServiceClient();
    const decision = await authorizeCreateInvitation(db, user.id, { workspaceId });
    if (!decision.allowed) {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: "invitation.created",
          outcome: "denied",
          targetType: "invitation",
          reason: decision.code,
          requestId,
          request,
        });
      throw new ApiFailure(decision.code);
    }

    const token = newInvitationToken();
    const { data, error } = await db.rpc("create_invitation", {
      p_actor: user.id,
      p_workspace: workspaceId,
      p_email: input.email,
      p_role: input.role,
      p_channel_ids: input.role === "guest" ? (input.channelIds ?? []) : [],
      p_token_hash: tokenHashParam(token),
      p_request_id: requestId,
    });
    if (error) throw error;
    const result = InvitationResult.parse(data);
    if (!result.ok) {
      if (result.code === "validation_failed")
        throw new ApiFailure("validation_failed", {
          fields:
            input.role === "guest"
              ? { channelIds: "Pick channels of this workspace." }
              : { email: "Enter a valid email." },
        });
      throw new ApiFailure(knownCode(result.code));
    }

    const emailSent = await trySendInvitationEmail(
      {
        to: result.invitation.email,
        workspaceName: await workspaceName(db, workspaceId),
        role: result.invitation.role,
        link: `${appBaseUrl(request)}/invite/${token}`,
      },
      requestId,
    );
    const body: InvitationSent = { ...result.invitation, emailSent };
    return NextResponse.json(body, { status: 201 });
  },
);
