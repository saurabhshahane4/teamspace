import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { query, requireUser } from "@/lib/api/handler";
import { auditAttachmentDenied, signedDownloadUrl } from "@/lib/files/server";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.5b · GET /api/attachments/:id/content → 302 to a signed link that lives 300
// seconds (AC-56, AC-57, ADR-0020). Access is exactly "can read the message": the row is read as
// the caller, under RLS, and only attached files in channels the caller can read are visible. No
// row means 404 attachment_not_found, the same answer for a missing file and a forbidden one;
// when the file exists the refusal is audited as attachment.denied. The client links to this
// route and never to a signed URL, so following it again renews an expired link.
export const GET = query<RouteContext<"/api/attachments/[id]/content">>(
  async (request, { requestId, supabase }, { params }) => {
    const user = await requireUser(supabase);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new ApiFailure("attachment_not_found");

    const { data: row, error } = await supabase
      .from("attachment")
      .select("name, storage_path")
      .eq("id", id.data)
      .maybeSingle();
    if (error) throw error;

    const db = createServiceClient();
    if (!row) {
      await auditAttachmentDenied(db, {
        attachmentId: id.data,
        actorId: user.id,
        code: "attachment_not_found",
        requestId,
        request,
      });
      throw new ApiFailure("attachment_not_found");
    }

    const url = await signedDownloadUrl(db, row.storage_path, row.name);
    if (!url) throw new ApiFailure("attachment_not_found");
    const response = NextResponse.redirect(url, 302);
    // A minute of reuse keeps a page of previews from asking again on every render; the link
    // itself still dies after five (Q-S12-10).
    response.headers.set("cache-control", "private, max-age=60");
    return response;
  },
);
