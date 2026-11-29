import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiFailure } from "@/lib/api/errors";
import { mutation, requireUser } from "@/lib/api/handler";
import { decideOwnState } from "@/lib/authz/authorize";
import { knownCode } from "@/lib/channels/actions";
import { AVATAR_BUCKET, AVATAR_EXTENSIONS, MAX_AVATAR_BYTES } from "@/lib/files/avatar";
import { sniffFile } from "@/lib/files/sniff";
import { createServiceClient } from "@/lib/supabase/service";

// docs/api.md §3.7 · POST /api/me/avatar (multipart `file`) → 200 { avatarUpdatedAt } and
// DELETE → 204 (AC-66, Q-S14-2). Handler order is security rule 1: requireUser → validate →
// authorize (always allowed: the picture is the caller's own) → upload with the service client →
// rpc('set_avatar'). The bytes decide what the file is, never the declared type: only PNG, JPEG and
// WebP are kept, so an SVG or HTML page dressed as a picture is refused (ADR-0020's rule).
const RpcResult = z.union([
  z.object({
    ok: z.literal(true),
    previous: z.string().nullable().optional(),
    avatarUpdatedAt: z.string().optional(),
  }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

export const POST = mutation(async (request, { supabase }) => {
  const user = await requireUser(supabase);
  const decision = decideOwnState("profile.update", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiFailure("validation_failed", { fields: { file: "Choose a picture." } });
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0)
    throw new ApiFailure("validation_failed", { fields: { file: "Choose a picture." } });
  if (file.size > MAX_AVATAR_BYTES) throw new ApiFailure("file_too_large");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffFile(bytes);
  const extension = AVATAR_EXTENSIONS[sniffed.contentType];
  if (sniffed.kind !== "image" || !extension) throw new ApiFailure("file_type_mismatch");

  const db = createServiceClient();
  const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
  const upload = await db.storage
    .from(AVATAR_BUCKET)
    .upload(path, bytes, { contentType: sniffed.contentType, upsert: false });
  if (upload.error) throw upload.error;

  const { data, error } = await db.rpc("set_avatar", { p_actor: user.id, p_path: path });
  const result = error ? null : RpcResult.parse(data);
  if (error || !result?.ok) {
    await db.storage.from(AVATAR_BUCKET).remove([path]);
    if (error) throw error;
    throw new ApiFailure(knownCode(result && !result.ok ? result.code : "internal_error"));
  }
  if (result.previous) await db.storage.from(AVATAR_BUCKET).remove([result.previous]);
  return NextResponse.json({ avatarUpdatedAt: result.avatarUpdatedAt });
});

export const DELETE = mutation(async (_request, { supabase }) => {
  const user = await requireUser(supabase);
  const decision = decideOwnState("profile.update", user.id);
  if (!decision.allowed) throw new ApiFailure(decision.code);

  const db = createServiceClient();
  const { data, error } = await db.rpc("clear_avatar", { p_actor: user.id });
  if (error) throw error;
  const result = RpcResult.parse(data);
  if (result.ok && result.previous) await db.storage.from(AVATAR_BUCKET).remove([result.previous]);
  return new NextResponse(null, { status: 204 });
});
