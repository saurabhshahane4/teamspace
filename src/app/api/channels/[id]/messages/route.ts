import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorize } from "@/lib/authz/authorize";
import { ERRORS, type ErrorCode } from "@/lib/contracts/errors";
import { PostMessageBody } from "@/lib/contracts/messages";
import { messageById } from "@/lib/messages/read";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5 · AC-13, AC-14 (2)(3), AC-20, AC-22, AC-31, AC-41. Handler order is security rule 1.
const RpcResult = z.union([
  z.object({ ok: z.literal(true), created: z.boolean(), message: z.object({ id: z.uuid() }) }),
  z.object({ ok: z.literal(false), code: z.string(), retryAfter: z.number().int().optional() }),
]);

export const POST = mutation<RouteContext<"/api/channels/[id]/messages">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = z.uuid().safeParse((await params).id);
    if (!channelId.success) throw new ApiFailure("channel_not_found");
    const input = await parseBody(request, PostMessageBody);

    const db = createServiceClient();
    const decision = await authorize(db, user.id, "channel.post", { channelId: channelId.data });
    if (!decision.allowed) {
      if (decision.workspaceId) {
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: "channel.post_denied",
          outcome: "denied",
          targetType: "channel",
          targetId: channelId.data,
          channelId: channelId.data,
          reason: decision.code,
          requestId,
          request,
        });
      }
      throw new ApiFailure(decision.code);
    }

    const { data, error } = await db.rpc("post_message", {
      p_actor: user.id,
      p_channel: channelId.data,
      // A reply (AC-20): post_message checks the parent (top level, same channel, not deleted)
      // and answers invalid_parent (422) otherwise. null for a top-level message.
      p_parent: input.parentId as string,
      p_body: input.body,
      p_client_msg_id: input.clientMsgId,
      // AC-55: uploads made for this channel; post_message checks each one again (Q-S12-8).
      p_attachments: input.attachmentIds,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    // rate_limited carries retryAfter in seconds (docs/api.md §2, §5); the client keeps the
    // message as "Not sent" (AC-31).
    if (!result.ok) throw new ApiFailure(knownCode(result.code), { retryAfter: result.retryAfter });

    // Read back as the caller, under RLS, joined to the author's profile and role.
    const message = await messageById(supabase, decision.workspaceId, result.message.id, user.id);
    if (!message) throw new Error(`message ${result.message.id} not readable by its author`);
    return NextResponse.json(message, { status: result.created ? 201 : 200 });
  },
);

function knownCode(code: string): ErrorCode {
  return code in ERRORS ? (code as ErrorCode) : "internal_error";
}
