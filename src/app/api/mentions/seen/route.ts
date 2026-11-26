import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideMention } from "@/lib/authz/authorize";
import { MarkMentionsSeenBody } from "@/lib/contracts/messages";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5 · POST /api/mentions/seen (AC-23). Handler order is security rule 1. The
// function marks only the caller's own unseen rows, so a denial can't happen for a signed-in user
// and there's nothing to audit.
const RpcResult = z.object({ ok: z.literal(true), seen: z.number().int() });

export const POST = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, MarkMentionsSeenBody);

  const decision = decideMention("mention.seen", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  const db = createServiceClient();
  const { data, error } = await db.rpc("mark_mentions_seen", {
    p_actor: user.id,
    p_message_ids: input.messageIds,
  });
  if (error) throw error;
  RpcResult.parse(data);
  return new NextResponse(null, { status: 204 });
});
