import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { knownCode } from "@/lib/channels/actions";
import { auditAttachmentDenied, sweepAbandoned } from "@/lib/files/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5b · DELETE /api/attachments/:id → 204 (AC-55): the uploader drops a file that
// isn't on a message yet (the composer's Remove button). Handler order is security rule 1:
// requireUser → Zod → rpc('discard_attachment'), which checks the uploader; a refusal is audited
// as attachment.denied. The object is removed from Storage right after.
const RpcResult = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const DELETE = mutation<RouteContext<"/api/attachments/[id]">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("attachment_not_found");

    const db = createServiceClient();
    const { data, error } = await db.rpc("discard_attachment", {
      p_actor: user.id,
      p_attachment: id.data,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) {
      const code = knownCode(result.code);
      await auditAttachmentDenied(db, {
        attachmentId: id.data,
        actorId: user.id,
        code,
        requestId,
        request,
      });
      throw new ApiFailure(code);
    }
    await sweepAbandoned(db).catch(() => {});
    return new NextResponse(null, { status: 204 });
  },
);
