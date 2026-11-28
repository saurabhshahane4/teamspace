import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, parseBody, requireUser } from "@/lib/api/handler";
import { writeAudit } from "@/lib/audit/writeAudit";
import { authorize } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { CreateAttachmentBody } from "@/lib/contracts/files";
import { BUCKET, MAX_FILE_BYTES, cleanFileName } from "@/lib/files/limits";
import { sweepAbandoned } from "@/lib/files/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5b · POST /api/channels/:id/attachments (AC-55, ADR-0020). Handler order is
// security rule 1: requireUser → Zod → authorize("channel.post") → on deny writeAudit + apiError →
// rpc('create_attachment'). The browser then PUTs the bytes to the signed URL returned here.
const RpcResult = z.union([
  z.object({
    ok: z.literal(true),
    attachment: z.object({
      id: z.uuid(),
      name: z.string(),
      size: z.number(),
      status: z.string(),
      storagePath: z.string(),
    }),
  }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation<RouteContext<"/api/channels/[id]/attachments">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const channelId = z.uuid().safeParse((await params).id);
    if (!channelId.success) throw new ApiFailure("channel_not_found");
    const input = await parseBody(request, CreateAttachmentBody);

    const db = createServiceClient();
    const decision = await authorize(db, user.id, "channel.post", { channelId: channelId.data });
    if (!decision.allowed) {
      if (decision.workspaceId)
        await writeAudit(db, {
          workspaceId: decision.workspaceId,
          actorId: user.id,
          action: "attachment.denied",
          outcome: "denied",
          targetType: "channel",
          targetId: channelId.data,
          channelId: channelId.data,
          reason: decision.code,
          requestId,
          request,
          metadata: { operation: "create" },
        });
      throw new ApiFailure(decision.code);
    }
    if (input.size > MAX_FILE_BYTES) throw new ApiFailure("file_too_large");

    const { data, error } = await db.rpc("create_attachment", {
      p_actor: user.id,
      p_channel: channelId.data,
      p_name: cleanFileName(input.name),
      p_size: input.size,
      p_declared_type: input.contentType,
    });
    if (error) throw error;
    const result = RpcResult.parse(data);
    if (!result.ok) throw new ApiFailure(knownCode(result.code));
    const { attachment } = result;

    const signed = await db.storage.from(BUCKET).createSignedUploadUrl(attachment.storagePath);
    if (signed.error || !signed.data) {
      await db.rpc("discard_attachment", { p_actor: user.id, p_attachment: attachment.id });
      throw signed.error ?? new Error("no signed upload URL");
    }

    // There is no scheduler: abandoned uploads are swept when someone asks for a new one (Q-S12-12).
    await sweepAbandoned(db).catch((failure) =>
      console.error(JSON.stringify({ requestId, sweep: String(failure) })),
    );

    return NextResponse.json(
      {
        attachment: {
          id: attachment.id,
          name: attachment.name,
          size: attachment.size,
          status: "pending",
        },
        upload: { url: signed.data.signedUrl, method: "PUT" },
      },
      { status: 201 },
    );
  },
);
