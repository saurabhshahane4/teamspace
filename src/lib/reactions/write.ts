import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeReaction, type ReactionAction } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import type { ErrorCode } from "@/lib/contracts/errors";
import { Emoji } from "@/lib/contracts/reactions";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5 · PUT and DELETE /api/messages/:id/reactions/:emoji → 204 (AC-46). Handler order
// is security rule 1: requireUser → Zod → authorizeReaction → on deny writeAudit + apiError →
// rpc('add_reaction' | 'remove_reaction'). Refusals from the function are audited the same way
// (slice-8.md Q-S8-6). Both are idempotent, so a retry is safe.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), changed: z.boolean() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

type Route = { params: Promise<{ id: string; emoji: string }> };

/** The emoji in the path is URL-encoded; one that doesn't decode isn't an emoji. */
function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function reactionRoute(action: ReactionAction) {
  const add = action === "reaction.add";

  return mutation<Route>(async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const raw = await params;
    const id = z.uuid().safeParse(raw.id);
    if (!id.success) throw new ApiFailure("message_not_found");
    const emoji = Emoji.parse(decode(raw.emoji));

    const db = createServiceClient();
    const decision = await authorizeReaction(db, user.id, action, { messageId: id.data });

    const deny = async (code: ErrorCode) => {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: "reaction.denied",
          outcome: "denied",
          targetType: "message",
          targetId: id.data,
          channelId: decision.channelId,
          reason: code,
          requestId,
          request,
          metadata: { operation: add ? "add" : "remove" },
        });
      return new ApiFailure(code);
    };

    if (!decision.allowed) throw await deny(decision.code);

    const { data, error } = add
      ? await db.rpc("add_reaction", {
          p_actor: user.id,
          p_message: id.data,
          p_emoji: emoji,
          p_request_id: requestId,
        })
      : await db.rpc("remove_reaction", {
          p_actor: user.id,
          p_message: id.data,
          p_emoji: emoji,
        });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw await deny(knownCode(result.code));
    return new NextResponse(null, { status: 204 });
  });
}
