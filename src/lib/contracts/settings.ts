import { z } from "zod";

// Slice 14 contracts (docs/api.md §3.1, §3.2, §3.7; docs/plans/slice-14.md): the request bodies of
// the settings routes. Strict, so an unknown key is a 400 (docs/api.md §1).

export const THEMES = ["system", "light", "dark"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;
export type Theme = (typeof THEMES)[number];
export type Density = (typeof DENSITIES)[number];

/** `PATCH /api/me/preferences` (AC-67, AC-68): at least one of the five. */
export const UpdatePreferencesBody = z
  .strictObject({
    theme: z.enum(THEMES).optional(),
    density: z.enum(DENSITIES).optional(),
    notifyDms: z.boolean().optional(),
    notifyMentions: z.boolean().optional(),
    notifyReplies: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), {
    message: "Send at least one preference.",
  });
export type UpdatePreferencesBody = z.infer<typeof UpdatePreferencesBody>;

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 22:00.");

/** `PUT /api/me/dnd-schedule` (AC-67, Q-S14-15): days 0 (Sunday) to 6 and a daily window. */
export const DndScheduleBody = z
  .strictObject({
    enabled: z.boolean(),
    days: z
      .array(z.number().int().min(0).max(6))
      .max(7)
      .refine((days) => new Set(days).size === days.length, "Each day once."),
    start: Time,
    end: Time,
  })
  .superRefine((value, ctx) => {
    if (!value.enabled) return;
    if (value.days.length === 0)
      ctx.addIssue({ code: "custom", path: ["days"], message: "Choose at least one day." });
    if (value.start === value.end)
      ctx.addIssue({ code: "custom", path: ["end"], message: "Start and end must differ." });
  });
export type DndScheduleBody = z.infer<typeof DndScheduleBody>;

export const MIN_PASSWORD = 8;

/** `POST /api/me/password` (AC-69): the current password, then a different one of at least 8 characters. */
export const ChangePasswordBody = z
  .strictObject({
    currentPassword: z.string().min(1, "Enter your current password.").max(256),
    newPassword: z
      .string()
      .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters.`)
      .max(256, "That password is too long."),
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    path: ["newPassword"],
    message: "Choose a password you haven't used here.",
  });
export type ChangePasswordBody = z.infer<typeof ChangePasswordBody>;

/** `PATCH /api/workspaces/:wsId` (AC-70). */
export const RenameWorkspaceBody = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name.")
    .max(80, "A name can be up to 80 characters.")
    .refine((value) => !/[\u0000-\u001f\u007f-\u009f]/.test(value), "A name is plain text."),
});
export type RenameWorkspaceBody = z.infer<typeof RenameWorkspaceBody>;

/** `PATCH /api/workspaces/:wsId/members/:userId` (AC-71): exactly one of role or status. */
export const MemberChangeBody = z.union([
  z.strictObject({ role: z.enum(["member", "admin"]) }),
  z.strictObject({ status: z.enum(["active", "deactivated"]) }),
]);
export type MemberChangeBody = z.infer<typeof MemberChangeBody>;

/** `GET /api/workspaces/:wsId/members?q=` (AC-71). */
export const MembersQuery = z.strictObject({
  q: z.string().trim().max(80, "Search for up to 80 characters.").optional(),
});
export type MembersQuery = z.infer<typeof MembersQuery>;

/** A person in the members list. */
export interface MemberRow {
  userId: string;
  displayName: string;
  email: string;
  role: "admin" | "member" | "guest";
  status: "active" | "deactivated";
  lastActiveAt: string | null;
}
