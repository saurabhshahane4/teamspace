import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody } from "@/lib/api/handler";
import { landingPath } from "@/lib/auth/landing";
import { AcceptInvitationBody, type AcceptInvitationResult } from "@/lib/contracts/invitations";
import { acceptInvitation, lookupInvitation } from "@/lib/invitations/server";
import { channelPath } from "@/lib/invite-links/server";
import { isTokenShape, tokenHashParam } from "@/lib/invitations/token";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6 · POST /api/invitations/accept { token, displayName?, password? } → 200
// { redirectTo } (AC-28, AC-30, AC-38, ADR-0009).
// - The email already has an account: the caller must be signed in as it (getUser(), security
//   rule 5); otherwise 401 and no account is made. accept_invitation checks the email matches.
// - A new person: name and password required. The user is created with the Auth admin API, the
//   email confirmed (the link proves it), the profile row made in the same request
//   (data-model §4.1), then accept_invitation; if that fails the user is deleted again. Then
//   they're signed in.
// - Slice 15 (AC-76): an invitation sent through an invite link opens its channel; others land as
//   before. A link used up since the email was sent answers 410 invite_link_expired.
export const POST = mutation(async (request, { requestId, supabase }) => {
  const input = await parseBody(request, AcceptInvitationBody);
  if (!isTokenShape(input.token)) throw new ApiFailure("invitation_not_found");
  const tokenHash = tokenHashParam(input.token);
  const db = createServiceClient();
  const invitation = await lookupInvitation(db, tokenHash);

  let userId: string;
  let accepted: { workspaceId: string; channelId?: string };
  if (invitation.accountExists) {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw new ApiFailure("unauthenticated");
    userId = data.user.id;
    accepted = await acceptInvitation(db, userId, tokenHash, requestId);
  } else {
    const { displayName, password } = input;
    if (!displayName || !password) {
      const fields: Record<string, string> = {};
      if (!displayName) fields.displayName = "Enter your name.";
      if (!password) fields.password = "Choose a password.";
      throw new ApiFailure("validation_failed", { fields });
    }

    const created = await db.auth.admin.createUser({
      email: invitation.email,
      password,
      email_confirm: true,
    });
    if (created.error) {
      // Someone made the account since the lookup: they sign in to accept, like AC-38.
      if (created.error.code === "email_exists") throw new ApiFailure("unauthenticated");
      const status = created.error.status ?? 500;
      if (status >= 400 && status < 500)
        throw new ApiFailure("validation_failed", {
          fields: { password: "This password can't be used. Choose a longer one." },
        });
      throw created.error;
    }
    userId = created.data.user.id;

    try {
      const profile = await db.from("profile").insert({
        id: userId,
        display_name: displayName,
        avatar_color: 1 + Math.floor(Math.random() * 6),
      });
      if (profile.error) throw profile.error;
      accepted = await acceptInvitation(db, userId, tokenHash, requestId);
    } catch (error) {
      await db.auth.admin.deleteUser(userId);
      throw error;
    }

    const { error } = await supabase.auth.signInWithPassword({
      email: invitation.email,
      password,
    });
    if (error) throw error;
  }

  const body: AcceptInvitationResult = {
    redirectTo: accepted.channelId
      ? channelPath(accepted.workspaceId, accepted.channelId)
      : await landingPath(supabase, userId),
  };
  return NextResponse.json(body);
});
