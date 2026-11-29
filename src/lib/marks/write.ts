import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorizeMark, type MarkAction } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import type { AuditAction } from "@/lib/contracts/audit";
import type { ErrorCode } from "@/lib/contracts/errors";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5 · PUT and DELETE /api/messages/:id/pin and /saved → 204 (AC-60, AC-61). Handler
// order is security rule 1: requireUser → Zod → authorizeMark → on deny writeAudit + apiError →
// rpc('pin_message' | 'unpin_message' | 'save_message' | 'unsave_message'). Refusals from the
// function are audited the same way (slice-13.md Q-S13-18). All four are idempotent, so a retry is
// safe. Un-saving needs no authorize(): it touches only the caller's own row, and a person can
// always clear what they saved, even after losing access to the channel (Q-S13-13).
const RpcResult = z.union([
  z.object({ ok: z.literal(true), changed: z.boolean() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

type Route = { params: Promise<{ id: string }> };

export type MarkKind = "pin" | "saved";

export function markRoute(kind: MarkKind, add: boolean) {
  const action: MarkAction = kind === "saved" ? "saved.add" : add ? "pin.add" : "pin.remove";
  const auditAction: AuditAction = kind === "saved" ? "saved.denied" : "pin.denied";
  const fn = {
    pin: add ? "pin_message" : "unpin_message",
    saved: add ? "save_message" : "unsave_message",
  }[kind] as "pin_message" | "unpin_message" | "save_message" | "unsave_message";

  return mutation<Route>(async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("message_not_found");

    const db = createServiceClient();
    let channelId: string | null = null;
    let workspaceId: string | null = null;

    const deny = async (code: ErrorCode) => {
      if (workspaceId)
        await writeAudit(db, {
          workspaceId,
          actorId: user.id,
          action: auditAction,
          outcome: "denied",
          targetType: "message",
          targetId: id.data,
          channelId,
          reason: code,
          requestId,
          request,
          metadata: { operation: add ? "add" : "remove" },
        });
      return new ApiFailure(code);
    };

    if (!(kind === "saved" && !add)) {
      const decision = await authorizeMark(db, user.id, action, { messageId: id.data });
      channelId = decision.channelId;
      workspaceId = decision.workspaceId;
      if (!decision.allowed) throw await deny(decision.code);
    }

    const { data, error } = await db.rpc(fn, { p_actor: user.id, p_message: id.data });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw await deny(knownCode(result.code));
    return new NextResponse(null, { status: 204 });
  });
}
