import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · POST /api/threads/:id/read → 204 (AC-87). Handler order is security rule 1:
// requireUser → Zod (the id) → authorize (always allowed: own state) → rpc('mark_thread_read').
// Nothing to audit: the function moves only the caller's own read mark, and ignores threads they
// don't follow or can't read, so the answer is the same whether or not a message exists (as POST
// /api/activity/read). Idempotent.
const RpcResult = z.object({ ok: z.literal(true), changed: z.boolean() });

export const POST = mutation<RouteContext<"/api/threads/[id]/read">>(
  async (_request, { supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("validation_failed", { fields: { id: "Not a uuid." } });

    const decision = decideOwnState("thread.read", user.id);
    if (!decision.allowed) throw new ApiFailure(decision.code);

    const db = createServiceClient();
    const { data, error } = await db.rpc("mark_thread_read", {
      p_actor: user.id,
      p_message: id.data,
    });
    if (error) throw error;
    RpcResult.parse(data);
    return new NextResponse(null, { status: 204 });
  },
);
