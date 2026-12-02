import { z } from "zod";

// Slice 17 contracts (docs/api.md §3.5c, §6; docs/plans/slice-17.md): stars, personal sections,
// "Move to…" and collapsed sections (AC-83 to AC-85). The database checks the same rules again.

/** At most this many personal sections per person and workspace (AC-85). */
export const MAX_SECTIONS = 20;
/** A section name is 1 to this many characters after trimming (AC-85). */
export const MAX_SECTION_NAME = 40;

/** The built-in sections that can be collapsed (AC-83). Personal sections are named by id. */
export const BUILT_IN_SECTIONS = ["starred", "channels", "dms"] as const;
export type BuiltInSection = (typeof BUILT_IN_SECTIONS)[number];

/** A section name: trimmed, 1 to 40 characters, no control characters. */
export const SectionName = z
  .string()
  .trim()
  .min(1, "Enter a name.")
  .max(MAX_SECTION_NAME, `Use at most ${MAX_SECTION_NAME} characters.`)
  .refine((name) => !/[\u0000-\u001f\u007f]/.test(name), "Use letters, numbers and spaces.");

/** `POST /api/workspaces/:wsId/sidebar-sections`. */
export const CreateSectionBody = z.strictObject({ name: SectionName });
export type CreateSectionBody = z.infer<typeof CreateSectionBody>;

/** `PATCH /api/sidebar-sections/:id`. */
export const RenameSectionBody = z.strictObject({ name: SectionName });

/** `PUT /api/channels/:id/section`: one of the caller's sections, or null for Channels / DMs. */
export const MoveBody = z.strictObject({ sectionId: z.uuid().nullable() });

/** `PUT /api/workspaces/:wsId/sidebar-collapsed`. */
export const CollapseBody = z.strictObject({
  section: z.union([z.enum(BUILT_IN_SECTIONS), z.uuid()]),
  collapsed: z.boolean(),
});
export type CollapseBody = z.infer<typeof CollapseBody>;

/** A personal section as the API and the sidebar see it. */
export const SidebarSection = z.object({
  id: z.uuid(),
  name: z.string(),
  collapsed: z.boolean(),
});
export type SidebarSection = z.infer<typeof SidebarSection>;

/** What a `{ ok: true }` write function returns for a section. */
export const SectionResult = z.union([
  z.object({ ok: z.literal(true), section: SidebarSection }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

/** What the idempotent writes return. */
export const ChangedResult = z.union([
  z.object({ ok: z.literal(true), changed: z.boolean().optional() }),
  z.object({ ok: z.literal(false), code: z.string() }),
]);

/**
 * Sent to user:{id} when the person's sidebar changes in any tab or device (AC-83 to AC-85): a
 * star, a section, a move or a collapse. The workspace id only; clients re-read under RLS.
 */
export const SidebarChanged = z.strictObject({
  type: z.literal("sidebar.changed"),
  workspaceId: z.uuid(),
  v: z.literal(1),
});
export type SidebarChanged = z.infer<typeof SidebarChanged>;

/** A `sidebar.changed` broadcast, or null. Contract keys only (Realtime adds an `id`). */
export function parseSidebarChanged(payload: unknown): SidebarChanged | null {
  if (typeof payload !== "object" || payload === null) return null;
  const rest: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
  delete rest.id;
  const parsed = SidebarChanged.safeParse(rest);
  return parsed.success ? parsed.data : null;
}
