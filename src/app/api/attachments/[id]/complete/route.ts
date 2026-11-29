import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { knownCode } from "@/lib/channels/actions";
import { readHead, auditAttachmentDenied, sweepAbandoned } from "@/lib/files/server";
import { checkType } from "@/lib/files/sniff";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5b · POST /api/attachments/:id/complete (AC-55, AC-56, ADR-0020). Handler order is
// security rule 1: requireUser → Zod (the id) → the uploader's own row → on deny writeAudit +
// apiError → sniff the first bytes → rpc('complete_attachment'). The type is decided here from
// the bytes, never from what the browser declared (Q-S12-4).
const RpcResult = z.union([
  z.object({
    ok: z.literal(true),
    attachment: z.object({
      id: z.uuid(),
      name: z.string(),
      size: z.number(),
      kind: z.enum(["image", "file"]),
      contentType: z.string(),
    }),
  }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);
const Discarded = z.object({ ok: z.boolean() });

export const POST = mutation<RouteContext<"/api/attachments/[id]/complete">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("attachment_not_found");

    const db = createServiceClient();
    const { data: row, error: readError } = await db
      .from("attachment")
      .select("uploader_id, status, name, declared_type, storage_path")
      .eq("id", id.data)
      .maybeSingle();
    if (readError) throw readError;
    const deny = async (code: "attachment_not_found") => {
      await auditAttachmentDenied(db, {
        attachmentId: id.data,
        actorId: user.id,
        code,
        requestId,
        request,
      });
      return new ApiFailure(code);
    };
    if (!row) throw new ApiFailure("attachment_not_found");
    if (row.uploader_id !== user.id || row.status === "attached")
      throw await deny("attachment_not_found");

    const head = await readHead(db, row.storage_path);
    if (!head) throw new ApiFailure("attachment_not_ready");
    const type = checkType(head, row.name, row.declared_type ?? "");
    if (!type.ok) {
      // An SVG or HTML page dressed as an image: the row and the object go (ADR-0020).
      const { data } = await db.rpc("discard_attachment", {
        p_actor: user.id,
        p_attachment: id.data,
      });
      Discarded.parse(data);
      await sweepAbandoned(db).catch(() => {});
      throw new ApiFailure("file_type_mismatch");
    }

    const { data, error } = await db.rpc("complete_attachment", {
      p_actor: user.id,
      p_attachment: id.data,
      p_kind: type.kind,
      p_content_type: type.contentType,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    return NextResponse.json({ attachment: result.attachment }, { status: 200 });
  },
);
