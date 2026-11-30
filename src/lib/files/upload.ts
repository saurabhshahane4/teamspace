import { ERRORS, type ErrorBody, type ErrorCode } from "@/lib/contracts/errors";
import type { Attachment } from "@/lib/contracts/files";

// Browser side of an upload (docs/api.md §3.5b, ADR-0020): ask the API for a signed upload URL,
// send the bytes to it with progress, then ask the API to check them. Nothing here talks to
// Storage with the person's session: the signed URL is the only credential.

export type UploadResult =
  { ok: true; attachment: Attachment } | { ok: false; code?: ErrorCode; message: string };

async function failure(response: Response, name: string): Promise<UploadResult> {
  const body = await (response.json() as Promise<ErrorBody>).catch(() => null);
  const code = body?.error.code;
  if (!code) return { ok: false, message: `Couldn't upload ${name}.` };
  const message =
    code === "file_too_large"
      ? `${name} is larger than 25 MB.`
      : code === "file_type_mismatch"
        ? `${name} isn't a valid image.`
        : code === "attachment_not_ready"
          ? `Couldn't upload ${name}.`
          : ERRORS[code].message;
  return { ok: false, code, message };
}

/** PUTs the file to its signed URL, reporting 0 to 100. */
function putWithProgress(
  url: string,
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => resolve(request.status >= 200 && request.status < 300);
    request.onerror = () => resolve(false);
    request.onabort = () => resolve(false);
    signal?.addEventListener("abort", () => request.abort(), { once: true });
    // The same body supabase-js sends: the Storage API reads the file from the unnamed part.
    const form = new FormData();
    form.append("cacheControl", "3600");
    form.append("", file);
    request.send(form);
  });
}

export async function uploadFile(
  channelId: string,
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<UploadResult> {
  const name = file.name;
  try {
    const created = await fetch(`/api/channels/${channelId}/attachments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, size: file.size, contentType: file.type }),
      signal,
    });
    if (!created.ok) return await failure(created, name);
    const { attachment, upload } = (await created.json()) as {
      attachment: { id: string };
      upload: { url: string };
    };

    const sent = await putWithProgress(upload.url, file, onProgress, signal);
    if (!sent) {
      void discardUpload(attachment.id);
      return { ok: false, message: `Couldn't upload ${name}.` };
    }

    const completed = await fetch(`/api/attachments/${attachment.id}/complete`, {
      method: "POST",
      signal,
    });
    if (!completed.ok) return await failure(completed, name);
    const body = (await completed.json()) as { attachment: Attachment };
    return { ok: true, attachment: body.attachment };
  } catch {
    return { ok: false, message: `Couldn't upload ${name}.` };
  }
}

/** Drops an upload that isn't on a message (the composer's Remove). Best effort: the sweep is the backstop. */
export async function discardUpload(id: string): Promise<void> {
  try {
    await fetch(`/api/attachments/${id}`, { method: "DELETE", keepalive: true });
  } catch {
    // Swept after a day.
  }
}
