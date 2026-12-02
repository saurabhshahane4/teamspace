import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { authorizeOpenWorkspace } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { MarkConversationsRead } from "@/lib/contracts/catch-up";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · POST /api/workspaces/:wsId/unreads/read { conversations } → 204 (AC-86).
// "Mark as read" sends one conversation, "Mark all as read" every one shown, each with the newest
// seq the person was shown. Handler order is security rule 1: requireUser → Zod → authorize (a
// member of the workspace; an outsider gets workspace_not_found and, being outside it, no audit row,
// Q-S4-4) → rpc('mark_conversations_read'). Conversations the caller isn't in are ignored without a
// word. read_state.updated then clears the counts in every tab (AC-26). Idempotent.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), marked: z.number().int() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/workspaces/[wsId]/unreads/read">>(
  async (request, { supabase }, { params }) => {
    const user = await requireUser(supabase);
    const wsId = z.uuid().safeParse((await params).wsId);
    if (!wsId.success) throw new ApiFailure("workspace_not_found");
    const input = await parseBody(request, MarkConversationsRead);

    const db = createServiceClient();
    const decision = await authorizeOpenWorkspace(db, user.id, { workspaceId: wsId.data });
    if (!decision.allowed) throw new ApiFailure(decision.code);

    const { data, error } = await db.rpc("mark_conversations_read", {
      p_actor: user.id,
      p_workspace: wsId.data,
      p_channels: input.conversations.map((c) => c.channelId),
      p_seqs: input.conversations.map((c) => c.seq),
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return new NextResponse(null, { status: 204 });
  },
);
