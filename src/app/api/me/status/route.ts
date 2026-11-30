import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { checkStatusClearAt, StatusBody } from "@/lib/contracts/profile";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.7 · PUT /api/me/status { emoji, text, clearAt } → 200 and DELETE → 204 (AC-58).
// Handler order is security rule 1: requireUser → Zod → authorize (always allowed) → rpc. A status
// belongs to the caller alone, so there is no denial to audit; a bad end time is a validation
// error. The browser works out "30 minutes", "1 hour", "today" and "this week" in its own time
// zone (Q-S13-2).
const RpcResult = z.union([
  z.object({ ok: z.literal(true) }).passthrough(),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const PUT = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, StatusBody);
  const decision = decideOwnState("status.set", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);
  const problem = checkStatusClearAt(input.clearAt, Date.now());
  if (problem) throw new ApiFailure("validation_failed", { fields: { clearAt: problem } });

  const db = createServiceClient();
  // null is "doesn't clear"; the generated type for a function argument has no null.
  const { data, error } = await db.rpc("set_status", {
    p_actor: user.id,
    p_emoji: input.emoji,
    p_text: input.text,
    p_clear_at: input.clearAt as unknown as string,
  });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));
  return NextResponse.json({ emoji: input.emoji, text: input.text, clearAt: input.clearAt });
});

export const DELETE = mutation(async (_request, { supabase }) => {
  const user = await requireUser(supabase);
  const decision = decideOwnState("status.clear", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);
  const db = createServiceClient();
  const { error } = await db.rpc("clear_status", { p_actor: user.id });
  if (error) throw error;
  return new NextResponse(null, { status: 204 });
});
