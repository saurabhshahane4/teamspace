import { NextResponse } from "next/server";
import { z } from "zod";
import { mutation, requireUser } from "@/lib/api/handler";
import { authorizeScheduled } from "@/lib/authz/timers";
import { messageById } from "@/lib/messages/read";
import { createServiceClient } from "@/lib/supabase/service";
import { deny, idFrom, Refused } from "@/lib/timers/server";

// docs/api.md §3.5c · POST /api/scheduled/:id/send → 201 Message (200 when it was already sent).
// AC-93 "Send now". requireUser → authorizeScheduled (the author only) → on deny writeAudit +
// apiError → rpc("send_scheduled_now"), which posts through post_message as the author: the same
// checks as a normal post, now. A refusal (they left, lost access, were deactivated) marks the
// row "Not sent" and is audited as scheduled.denied with the code.
type Route = { params: Promise<{ id: string }> };

const RpcResult = z.union([
  z.object({
    ok: z.literal(true),
    created: z.boolean(),
    message: z.object({ id: z.uuid() }).nullable(),
  }),
  Refused,
]);

export const POST = mutation<Route>(async (request, { requestId, supabase }, { params }) => {
  const user = await requireUser(supabase);
  const id = await idFrom(params, "scheduled_not_found");
  const db = createServiceClient();
  const decision = await authorizeScheduled(db, user.id, "scheduled.send", { id });
  const denial = {
    db,
    actorId: user.id,
    workspaceId: decision.workspaceId,
    action: "scheduled.denied" as const,
    targetType: "scheduled_message" as const,
    targetId: id,
    channelId: decision.channelId,
    requestId,
    request,
    operation: "send",
  };
  if (!decision.allowed) throw await deny(decision.code, denial);

  const { data, error } = await db.rpc("send_scheduled_now", { p_actor: user.id, p_id: id });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw await deny(result.code, denial, result.retryAfter);
  if (!result.message) return new NextResponse(null, { status: 204 });

  // Read back as the caller, under RLS (as POST /api/channels/:id/messages).
  const message = await messageById(supabase, decision.workspaceId, result.message.id, user.id);
  if (!message) return new NextResponse(null, { status: 204 });
  return NextResponse.json(message, { status: result.created ? 201 : 200 });
});
