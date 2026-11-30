import { z } from "zod";

/** `POST /api/channels/:id/attachments` body (docs/api.md §3.5b). The 25 MB limit is the API's: 413 file_too_large. */
export const CreateAttachmentBody = z.strictObject({
  name: z.string().min(1).max(1000),
  size: z.number().int().min(1),
  /** What the browser says the file is; informational, the server sniffs the bytes (Q-S12-4). */
  contentType: z.string().max(255).default(""),
});
export type CreateAttachmentBody = z.infer<typeof CreateAttachmentBody>;

/** A file on a message as the API and the UI see it (docs/api.md §3.5). Never carries a URL. */
export interface Attachment {
  id: string;
  name: string;
  size: number;
  kind: "image" | "file";
  contentType: string;
}

/** The route that serves a file: it checks access, then redirects to a link that lives 5 minutes. */
export const attachmentHref = (id: string) => `/api/attachments/${id}/content`;
