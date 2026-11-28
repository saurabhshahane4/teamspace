import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { writeAudit } from "@/lib/audit/writeAudit";
import type { Database } from "@/lib/supabase/database.types";
import { BUCKET, LINK_TTL_SECONDS } from "./limits";

// Storage as seen from the /api routes (ADR-0020). Every function takes the service client the
// route already made: nothing here reads the service-role key.

type Db = SupabaseClient<Database>;

/**
 * A signed download link for an object. `download` makes Storage answer with
 * `Content-Disposition: attachment; filename=…`, so opening the link as a page never renders
 * anything (an `<img>` still shows an image). Null when the object isn't there.
 */
export async function signedDownloadUrl(
  db: Db,
  path: string,
  name: string,
  ttlSeconds = LINK_TTL_SECONDS,
): Promise<string | null> {
  const { data, error } = await db.storage
    .from(BUCKET)
    .createSignedUrl(path, ttlSeconds, { download: name });
  return error || !data ? null : data.signedUrl;
}

/** The first `length` bytes of an object, or null when it can't be read (missing or not uploaded). */
export async function readHead(db: Db, path: string, length = 32): Promise<Uint8Array | null> {
  const url = await signedDownloadUrl(db, path, "head", 60);
  if (!url) return null;
  // Abort rather than cancel the reader: once enough is read the rest of the body is dropped by
  // aborting the request (awaiting reader.cancel() on a live body can hang under Next's fetch).
  const controller = new AbortController();
  const response = await fetch(url, {
    headers: { range: `bytes=0-${length - 1}` },
    signal: controller.signal,
  });
  if (!response.ok || !response.body) {
    controller.abort();
    return null;
  }
  // Storage may ignore Range; read only what is needed.
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < length) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
  } finally {
    controller.abort();
  }
  const head = new Uint8Array(Math.min(total, length));
  let offset = 0;
  for (const chunk of chunks) {
    const take = Math.min(chunk.length, head.length - offset);
    head.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return head;
}

const BATCH = 50;

/**
 * Removes what is waiting to be removed from Storage (ADR-0020, Q-S12-12, Q-S12-13): the objects
 * of deleted messages and discarded uploads, and, first, the objects of uploads that were never
 * posted and are older than `olderThan`. Bounded to three batches of 50 per call, and best
 * effort: whatever isn't removed stays queued for the next call. Returns how many were removed.
 */
export async function sweepAbandoned(db: Db, olderThan?: string): Promise<number> {
  let removed = 0;
  for (let round = 0; round < 3; round++) {
    const { data, error } = await db.rpc("sweep_attachments", {
      ...(olderThan ? { p_older_than: olderThan } : {}),
      p_limit: BATCH,
    });
    if (error) throw error;
    const paths = ((data as { paths?: string[] } | null)?.paths ?? []) as string[];
    if (paths.length === 0) break;
    const gone = await db.storage.from(BUCKET).remove(paths);
    if (gone.error) break;
    const done = await db.rpc("finish_attachment_cleanup", { p_paths: paths });
    if (done.error) throw done.error;
    removed += paths.length;
    if (paths.length < BATCH) break;
  }
  return removed;
}

/**
 * Audits a refused file request (Q-S12-19) when the attachment exists, so there is a workspace to
 * put it in: `attachment.denied`, with the reason code and the channel, never the name.
 */
export async function auditAttachmentDenied(
  db: Db,
  entry: {
    attachmentId: string;
    actorId: string;
    code: string;
    requestId: string;
    request: Request;
  },
) {
  const { data } = await db
    .from("attachment")
    .select("workspace_id, channel_id")
    .eq("id", entry.attachmentId)
    .maybeSingle();
  if (!data) return;
  await writeAudit(db, {
    workspaceId: data.workspace_id,
    actorId: entry.actorId,
    action: "attachment.denied",
    outcome: "denied",
    targetType: "attachment",
    targetId: entry.attachmentId,
    channelId: data.channel_id,
    reason: entry.code,
    requestId: entry.requestId,
    request: entry.request,
  });
}
