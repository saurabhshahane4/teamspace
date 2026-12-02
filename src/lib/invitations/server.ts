import "server-only";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { knownCode } from "@/lib/channels/actions";
import { Invitation, InvitationLookup } from "@/lib/contracts/invitations";
import type { createServiceClient } from "@/lib/supabase/service";

// Shared by the invitation route handlers: the write and lookup functions' results, parsed, with
// their error codes turned into ApiFailure (docs/api.md §2).

type Db = ReturnType<typeof createServiceClient>;

const Failure = z.object({ ok: z.literal(false), code: z.string() });

export const InvitationResult = z.union([
  z.object({ ok: z.literal(true), invitation: Invitation }),
  Failure,
]);

/** `lookup_invitation`: 404 invitation_not_found, 410 invitation_expired, else what SCR-14 shows. */
export async function lookupInvitation(db: Db, tokenHash: string): Promise<InvitationLookup> {
  const { data, error } = await db.rpc("lookup_invitation", { p_token_hash: tokenHash });
  if (error) throw error;
  const result = z.union([InvitationLookup.extend({ ok: z.literal(true) }), Failure]).parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return InvitationLookup.parse(result);
}

/**
 * `accept_invitation` for `userId`; its refusals become their error codes. An invitation sent
 * through an invite link (Slice 15, AC-76) also names the channel to open.
 */
export async function acceptInvitation(
  db: Db,
  userId: string,
  tokenHash: string,
  requestId: string,
): Promise<{ workspaceId: string; channelId?: string }> {
  const { data, error } = await db.rpc("accept_invitation", {
    p_user: userId,
    p_token_hash: tokenHash,
    p_request_id: requestId,
  });
  if (error) throw error;
  const result = z
    .union([
      z
        .object({ ok: z.literal(true), workspaceId: z.uuid(), channelId: z.uuid().optional() })
        .loose(),
      Failure,
    ])
    .parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return { workspaceId: result.workspaceId, channelId: result.channelId };
}

/** The workspace's name for the email. */
export async function workspaceName(db: Db, workspaceId: string): Promise<string> {
  const { data, error } = await db.from("workspace").select("name").eq("id", workspaceId).single();
  if (error) throw error;
  return data.name;
}
