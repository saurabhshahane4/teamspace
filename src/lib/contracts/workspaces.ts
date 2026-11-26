import { z } from "zod";

/** `POST /api/workspaces` (docs/api.md §3.2, AC-04, AC-39): a name of 1–80 characters. */
export const CreateWorkspaceBody = z.strictObject({
  name: z.string().trim().min(1).max(80),
});
export type CreateWorkspaceBody = z.infer<typeof CreateWorkspaceBody>;

/** A workspace as the caller sees it: `create_workspace`'s result (AC-39). */
export const Workspace = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(["member", "admin", "guest"]),
});
export type Workspace = z.infer<typeof Workspace>;
