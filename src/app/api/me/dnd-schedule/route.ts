import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { DndScheduleBody } from "@/lib/contracts/settings";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.7 · PUT /api/me/dnd-schedule { enabled, days, start, end } → 200 the same (AC-67,
// Q-S14-15). Handler order is security rule 1: requireUser → Zod → authorize (always allowed: the
// schedule is the caller's own, nothing to audit) → rpc('set_dnd_schedule'). The `dnd.changed`
// trigger tells everyone on the workspace topics, so the moon on the avatar follows.
const RpcResult = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const PUT = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, DndScheduleBody);
  const decision = decideOwnState("preferences.update", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  const db = createServiceClient();
  const { data, error } = await db.rpc("set_dnd_schedule", { p_actor: user.id, p_patch: input });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return NextResponse.json(input);
});
