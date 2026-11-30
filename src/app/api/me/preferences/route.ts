import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { UpdatePreferencesBody } from "@/lib/contracts/settings";
import { COOKIE_MAX_AGE, DENSITY_COOKIE, THEME_COOKIE } from "@/lib/settings/theme";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.7 · PATCH /api/me/preferences → 200 with the values now stored (AC-67, AC-68,
// ADR-0021). Handler order is security rule 1: requireUser → Zod → authorize (always allowed: the
// preferences are the caller's own, so there is no denial to audit) → rpc. When theme or density
// changes, the cookies the server reads before first paint are set on the same response.
const RpcResult = z.union([
  z.object({
    ok: z.literal(true),
    theme: z.string(),
    density: z.string(),
    notifyDms: z.boolean(),
    notifyMentions: z.boolean(),
    notifyReplies: z.boolean(),
  }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const PATCH = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const input = await parseBody(request, UpdatePreferencesBody);
  const decision = decideOwnState("preferences.update", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  const db = createServiceClient();
  const { data, error } = await db.rpc("update_preferences", { p_actor: user.id, p_patch: input });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (!result.ok) throw new ApiFailure(knownCode(result.code));

  const response = NextResponse.json({
    theme: result.theme,
    density: result.density,
    notifyDms: result.notifyDms,
    notifyMentions: result.notifyMentions,
    notifyReplies: result.notifyReplies,
  });
  const cookie = { path: "/", maxAge: COOKIE_MAX_AGE, sameSite: "lax" as const };
  if (input.theme !== undefined) response.cookies.set(THEME_COOKIE, result.theme, cookie);
  if (input.density !== undefined) response.cookies.set(DENSITY_COOKIE, result.density, cookie);
  return response;
});
