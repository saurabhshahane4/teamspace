import "server-only";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { knownCode } from "@/lib/channels/actions";
import { InviteLink } from "@/lib/contracts/invite-links";
import type { createServiceClient } from "@/lib/supabase/service";

// Shared by the invite-link routes and SCR-18 (docs/api.md §3.6a, ADR-0022): the SQL functions'
// results, parsed, with their refusals turned into ApiFailure (docs/api.md §2). Tokens use the
// invitation helpers (src/lib/invitations/token.ts): 256 random bits, only the SHA-256 reaches SQL.

type Db = ReturnType<typeof createServiceClient>;

const Failure = z.object({ ok: z.literal(false), code: z.string() });

export const InviteLinkResult = z.union([
  z.object({ ok: z.literal(true), link: InviteLink }),
  Failure,
]);

/** `invite_link_lookup` with the ids the server needs; never shown for a bad link (AC-77). */
export const InviteLinkFound = z.object({
  workspaceId: z.uuid(),
  channelId: z.uuid(),
  workspaceName: z.string(),
  channelName: z.string(),
  visibility: z.enum(["public", "private"]),
  role: z.enum(["member", "guest"]),
  inWorkspace: z.boolean(),
  inChannel: z.boolean(),
});
export type InviteLinkFound = z.infer<typeof InviteLinkFound>;

/** The link behind a token hash, as `actorId` (null when signed out) sees it; 404 or 410 otherwise. */
export async function lookupInviteLink(
  db: Db,
  tokenHash: string,
  actorId: string | null,
): Promise<InviteLinkFound> {
  const { data, error } = await db.rpc("invite_link_lookup", {
    p_token_hash: tokenHash,
    ...(actorId ? { p_actor: actorId } : {}),
  });
  if (error) throw error;
  const result = z.union([InviteLinkFound.extend({ ok: z.literal(true) }), Failure]).parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return InviteLinkFound.parse(result);
}

/** `redeem_invite_link`: the channel to open, or the refusal as its error code. */
export async function redeemInviteLink(
  db: Db,
  actorId: string,
  tokenHash: string,
  requestId: string,
): Promise<{ workspaceId: string; channelId: string }> {
  const { data, error } = await db.rpc("redeem_invite_link", {
    p_actor: actorId,
    p_token_hash: tokenHash,
    p_request_id: requestId,
  });
  if (error) throw error;
  const result = z
    .union([z.object({ ok: z.literal(true), workspaceId: z.uuid(), channelId: z.uuid() }), Failure])
    .parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return result;
}

/** `request_link_invitation`: whether to send, and what the email needs when it should. */
export const LinkInvitationResult = z.union([
  z.object({ ok: z.literal(true), send: z.literal(false) }),
  z.object({
    ok: z.literal(true),
    send: z.literal(true),
    email: z.string(),
    role: z.enum(["member", "guest"]),
    workspaceName: z.string(),
  }),
  Failure,
]);

/** The channel's page in the app. */
export const channelPath = (workspaceId: string, channelId: string) =>
  `/w/${workspaceId}/c/${channelId}`;
