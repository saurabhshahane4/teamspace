import { z } from "zod";

/**
 * `POST /api/workspaces/:wsId/invitations` (docs/api.md §3.6, AC-28, AC-29). A guest names at
 * least one channel; a member invitation's channels are ignored by `create_invitation`.
 */
export const CreateInvitationBody = z
  .strictObject({
    email: z.string().trim().toLowerCase().pipe(z.email()),
    role: z.enum(["member", "guest"]),
    channelIds: z.array(z.uuid()).max(100).optional(),
  })
  .superRefine((body, ctx) => {
    if (body.role === "guest" && !body.channelIds?.length)
      ctx.addIssue({
        code: "custom",
        path: ["channelIds"],
        message: "Pick at least one channel for a guest.",
      });
  });
export type CreateInvitationBody = z.infer<typeof CreateInvitationBody>;

/** An invitation as admins see it: never the token or its hash (ADR-0009). */
export const Invitation = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  email: z.string(),
  role: z.enum(["member", "guest"]),
  status: z.enum(["pending", "accepted", "revoked", "expired"]),
  channelIds: z.array(z.uuid()),
  invitedBy: z.uuid(),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type Invitation = z.infer<typeof Invitation>;

/** Create and resend answer with the invitation and whether its email went out (Q-S4-5). */
export type InvitationSent = Invitation & { emailSent: boolean };

/** `GET /api/invitations/lookup?token=` (AC-28, AC-30, AC-38): what SCR-14 shows. */
export const InvitationLookup = z.object({
  workspaceName: z.string(),
  role: z.enum(["member", "guest"]),
  email: z.string(),
  accountExists: z.boolean(),
});
export type InvitationLookup = z.infer<typeof InvitationLookup>;

/** `POST /api/invitations/accept` (AC-28, AC-38). Name and password are for a new account. */
export const AcceptInvitationBody = z.strictObject({
  token: z.string().min(1).max(200),
  displayName: z.string().trim().min(1).max(80).optional(),
  password: z.string().min(1).optional(),
});
export type AcceptInvitationBody = z.infer<typeof AcceptInvitationBody>;

export interface AcceptInvitationResult {
  redirectTo: string;
}
