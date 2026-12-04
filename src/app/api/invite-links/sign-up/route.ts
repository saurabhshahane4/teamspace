import { NextResponse } from "next/server";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody } from "@/lib/api/handler";
import { SignUpWithLinkBody, type SignUpWithLinkResult } from "@/lib/contracts/invite-links";
import { isTokenShape, tokenHashParam } from "@/lib/invitations/token";
import { channelPath, lookupInviteLink, redeemInviteLink } from "@/lib/invite-links/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.6a · POST /api/invite-links/sign-up { token, displayName, email, password } → 201
// { redirectTo } (AC-76, ADR-0031). A signed-out newcomer makes an account on the link's page and
// joins at once; no email is sent. Holding a valid token is the permission (as redeem), so there is
// no authorize() step.
// 1. The link is looked up first, so an invalid, expired or used-up link creates no account.
// 2. The account is created confirmed with the Auth admin API (as accepting an invitation does,
//    ADR-0009), with its profile row (data-model §4.1).
// 3. redeem_invite_link joins it as that user: it re-checks the link under a lock, applies the
//    link's role, deactivation and the member cap, counts one use and writes invite_link.redeemed.
//    If anything after the account was made fails, the account is deleted again.
// 4. The person is signed in, and the answer is the channel to open.
export const POST = mutation(async (request, { requestId, supabase }) => {
  const input = await parseBody(request, SignUpWithLinkBody);
  if (!isTokenShape(input.token)) throw new ApiFailure("invite_link_not_found");
  const tokenHash = tokenHashParam(input.token);
  const db = createServiceClient();

  await lookupInviteLink(db, tokenHash, null);

  const created = await db.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
  });
  if (created.error) {
    if (created.error.code === "email_exists") throw new ApiFailure("account_exists");
    const status = created.error.status ?? 500;
    if (status >= 400 && status < 500)
      throw new ApiFailure("validation_failed", {
        fields: { password: "This password can't be used. Choose a longer one." },
      });
    throw created.error;
  }
  const userId = created.data.user.id;

  let joined: { workspaceId: string; channelId: string };
  try {
    const profile = await db.from("profile").insert({
      id: userId,
      display_name: input.displayName,
      avatar_color: 1 + Math.floor(Math.random() * 6),
    });
    if (profile.error) throw profile.error;
    joined = await redeemInviteLink(db, userId, tokenHash, requestId);
  } catch (error) {
    await db.auth.admin.deleteUser(userId);
    throw error;
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });
  if (error) throw error;

  const body: SignUpWithLinkResult = {
    redirectTo: channelPath(joined.workspaceId, joined.channelId),
  };
  return NextResponse.json(body, { status: 201 });
});
