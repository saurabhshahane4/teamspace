import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody } from "@/lib/api/handler";
import { appBaseUrl } from "@/lib/api/origin";
import { knownCode } from "@/lib/channels/actions";
import { RequestLinkInvitationBody } from "@/lib/contracts/invite-links";
import { trySendInvitationEmail } from "@/lib/email/send";
import { isTokenShape, newInvitationToken, tokenHashParam } from "@/lib/invitations/token";
import { LinkInvitationResult } from "@/lib/invite-links/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6a · POST /api/invite-links/request { token, email } → 202 { ok: true } (AC-76,
// ADR-0022). For a signed-out newcomer: request_link_invitation creates a normal invitation
// (ADR-0009) for the link's role and channel, and this route sends its email. The answer is the
// same 202 whatever the email, so the page can't be used to learn who has an account; nothing
// is sent to members, deactivated people, holders of an admin's invitation, or repeats within 10
// minutes. An email failure is logged by request id and still answers 202 (as Q-S4-5).
export const POST = mutation(async (request, { requestId }) => {
  const input = await parseBody(request, RequestLinkInvitationBody);
  if (!isTokenShape(input.token)) throw new ApiFailure("invite_link_not_found");

  const invitationToken = newInvitationToken();
  const { data, error } = await createServiceClient().rpc("request_link_invitation", {
    p_token_hash: tokenHashParam(input.token),
    p_email: input.email,
    p_invitation_token_hash: tokenHashParam(invitationToken),
    p_request_id: requestId,
  });
  if (error) throw error;
  const result = LinkInvitationResult.parse(data);
  if (!result.ok) {
    if (result.code === "validation_failed")
      throw new ApiFailure("validation_failed", { fields: { email: "Enter a valid email." } });
    throw new ApiFailure(knownCode(result.code));
  }

  if (result.send)
    await trySendInvitationEmail(
      {
        to: result.email,
        workspaceName: result.workspaceName,
        role: result.role,
        link: `${appBaseUrl(request)}/invite/${invitationToken}`,
      },
      requestId,
    );
  return NextResponse.json({ ok: true }, { status: 202 });
});
