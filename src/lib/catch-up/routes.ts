import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeThread, type ThreadAction } from "@/lib/authz/follows";
import { knownCode } from "@/lib/channels/actions";
import type { AuditAction } from "@/lib/contracts/audit";
import type { ErrorCode } from "@/lib/contracts/errors";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5c · PUT and DELETE /api/messages/:id/follow (AC-90) and POST
// /api/messages/:id/unread (AC-88). Handler order is security rule 1: requireUser → Zod (the id) →
// authorizeThread → on deny writeAudit + apiError → rpc('set_thread_follow' | 'mark_unread').
// Refusals from the function are audited the same way. Following is idempotent; so is marking the
// same message unread again.

type Route = { params: Promise<{ id: string }> };

const FollowResult = z.union([
  z.object({ ok: z.literal(true), changed: z.boolean(), following: z.boolean() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);
const UnreadResult = z.union([
  z.object({ ok: z.literal(true), channelId: z.uuid(), lastReadSeq: z.number().int() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

function threadRoute(action: ThreadAction, auditAction: AuditAction, run: RouteBody) {
  return mutation<Route>(async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("message_not_found");

    const db = createServiceClient();
    const decision = await authorizeThread(db, user.id, action, { messageId: id.data });
    const deny = async (code: ErrorCode) => {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: auditAction,
          outcome: "denied",
          targetType: "message",
          targetId: id.data,
          channelId: decision.channelId,
          reason: code,
          requestId,
          request,
          metadata: { operation: action },
        });
      return new ApiFailure(code);
    };
    if (!decision.allowed) throw await deny(decision.code);
    return run(db, user.id, id.data, deny);
  });
}

type RouteBody = (
  db: ReturnType<typeof createServiceClient>,
  actorId: string,
  messageId: string,
  deny: (code: ErrorCode) => Promise<ApiFailure>,
) => Promise<NextResponse>;

/** PUT (follow) or DELETE (unfollow) a thread → 204. */
export function followRoute(following: boolean) {
  return threadRoute(
    following ? "thread.follow" : "thread.unfollow",
    "thread.follow_denied",
    async (db, actorId, messageId, deny) => {
      const { data, error } = await db.rpc("set_thread_follow", {
        p_actor: actorId,
        p_message: messageId,
        p_following: following,
      });
      if (error) throw error;
      const result = FollowResult.parse(data);
      if (!result.ok) throw await deny(knownCode(result.code));
      return new NextResponse(null, { status: 204 });
    },
  );
}

/** POST: the read position moves to just before the message → 200 `{ channelId, lastReadSeq }`. */
export const markUnreadRoute = () =>
  threadRoute(
    "message.mark_unread",
    "message.unread_denied",
    async (db, actorId, messageId, deny) => {
      const { data, error } = await db.rpc("mark_unread", {
        p_actor: actorId,
        p_message: messageId,
      });
      if (error) throw error;
      const result = UnreadResult.parse(data);
      if (!result.ok) throw await deny(knownCode(result.code));
      return NextResponse.json({ channelId: result.channelId, lastReadSeq: result.lastReadSeq });
    },
  );
