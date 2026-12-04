import { z } from "zod";

/**
 * Channel invite links (docs/api.md §3.6a, ADR-0022; AC-73 to AC-77). The token travels only in
 * the `/join/<token>` URL; requests that carry it are checked for its shape before any query.
 */

const Token = z.string().min(1).max(200);

/** `POST /api/channels/:id/invite-links` (AC-73). */
export const CreateInviteLinkBody = z.strictObject({
  role: z.enum(["member", "guest"]).default("guest"),
  expiresInDays: z.union([z.literal(1), z.literal(7), z.literal(30)]).default(7),
  maxUses: z.number().int().min(1).max(500).optional(),
});
export type CreateInviteLinkBody = z.infer<typeof CreateInviteLinkBody>;

/** A link as admins see it: never the token or its hash (AC-74). */
export const InviteLink = z.object({
  id: z.uuid(),
  channelId: z.uuid(),
  role: z.enum(["member", "guest"]),
  createdBy: z.uuid(),
  createdAt: z.string(),
  expiresAt: z.string(),
  maxUses: z.number().int().nullable(),
  useCount: z.number().int(),
});
export type InviteLink = z.infer<typeof InviteLink>;

/** The create answer: the full link, the only time it is returned (AC-73). */
export interface InviteLinkCreated {
  link: InviteLink;
  url: string;
}

/** `GET /api/invite-links/lookup?token=` (AC-75, AC-77): what SCR-18 shows for a valid link. */
export const InviteLinkLookup = z.object({
  workspaceName: z.string(),
  channelName: z.string(),
  visibility: z.enum(["public", "private"]),
  role: z.enum(["member", "guest"]),
  signedIn: z.boolean(),
  inWorkspace: z.boolean(),
  inChannel: z.boolean(),
});
export type InviteLinkLookup = z.infer<typeof InviteLinkLookup>;

/** `POST /api/invite-links/redeem` (AC-75, AC-76). */
export const RedeemInviteLinkBody = z.strictObject({ token: Token });
export type RedeemInviteLinkBody = z.infer<typeof RedeemInviteLinkBody>;

export interface RedeemInviteLinkResult {
  redirectTo: string;
}

/** `POST /api/invite-links/request` (AC-76): a signed-out newcomer asks for an invitation. */
export const RequestLinkInvitationBody = z.strictObject({
  token: Token,
  email: z.string().trim().toLowerCase().pipe(z.email()),
});
export type RequestLinkInvitationBody = z.infer<typeof RequestLinkInvitationBody>;

/**
 * `POST /api/invite-links/sign-up` (AC-76, ADR-0031): a signed-out newcomer makes an account on the
 * link's page and joins at once. Field messages are what SCR-18 shows under each field.
 */
export const SignUpWithLinkBody = z.strictObject({
  token: Token,
  displayName: z.string().trim().min(1, "Enter your name.").max(80, "Use 80 characters or fewer."),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email.")),
  password: z.string().min(1, "Choose a password.").max(200),
});
export type SignUpWithLinkBody = z.infer<typeof SignUpWithLinkBody>;

export interface SignUpWithLinkResult {
  redirectTo: string;
}
