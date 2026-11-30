import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { ActivityRead } from "@/lib/contracts/activity";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5a · POST /api/activity/read { messageIds } → 204 (AC-51). Handler order is
// security rule 1: requireUser → Zod → authorize (always allowed) → rpc. There is nothing to audit: the
// function writes only the caller's own rows and ignores messages they can't read, so the answer is
// the same whether or not a message exists (as POST /api/mentions/seen). Idempotent.
const RpcResult = z.object({ ok: z.literal(true), marked: z.number().int() });

export const POST = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, ActivityRead);

  const decision = decideOwnState("activity.read", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  const db = createServiceClient();
  const { data, error } = await db.rpc("mark_activity_read", {
    p_actor: user.id,
    p_message_ids: input.messageIds,
  });
  if (error) throw error;
  RpcResult.parse(data);
  return new NextResponse(null, { status: 204 });
});
