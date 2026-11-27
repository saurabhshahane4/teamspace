import "server-only";
import nodemailer from "nodemailer";
import { type InvitationEmailInput, invitationEmail } from "./content";

// One sender for the app's own emails (ADR-0009). EMAIL_PROVIDER picks the transport:
// `resend` or `postmark` (staging, production: EMAIL_API_KEY, EMAIL_FROM), or `smtp` for the
// local and CI mail catcher (EMAIL_SMTP_URL). Unset means not configured: sending throws, and
// callers report `emailSent: false` (Q-S4-5). Never logs the link: it holds the token.

const DEFAULT_FROM = "teamspace <no-reply@teamspace.local>";

interface Outgoing {
  to: string;
  subject: string;
  text: string;
  html: string;
}

async function deliver(mail: Outgoing): Promise<void> {
  const provider = process.env.EMAIL_PROVIDER;
  const from = process.env.EMAIL_FROM || DEFAULT_FROM;
  const key = process.env.EMAIL_API_KEY;

  switch (provider) {
    case "smtp": {
      const url = process.env.EMAIL_SMTP_URL;
      if (!url) throw new Error("EMAIL_SMTP_URL must be set when EMAIL_PROVIDER is smtp.");
      await nodemailer.createTransport(url).sendMail({ from, ...mail });
      return;
    }
    case "resend": {
      if (!key) throw new Error("EMAIL_API_KEY must be set for resend.");
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          from,
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        }),
      });
      if (!response.ok) throw new Error(`resend responded ${response.status}`);
      return;
    }
    case "postmark": {
      if (!key) throw new Error("EMAIL_API_KEY must be set for postmark.");
      const response = await fetch("https://api.postmarkapp.com/email", {
        method: "POST",
        headers: {
          "x-postmark-server-token": key,
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          From: from,
          To: mail.to,
          Subject: mail.subject,
          TextBody: mail.text,
          HtmlBody: mail.html,
          MessageStream: "outbound",
        }),
      });
      if (!response.ok) throw new Error(`postmark responded ${response.status}`);
      return;
    }
    default:
      throw new Error("EMAIL_PROVIDER is not configured (resend, postmark or smtp).");
  }
}

/** Sends an invitation email. Throws when it couldn't be handed to the provider. */
export async function sendInvitationEmail(input: InvitationEmailInput & { to: string }) {
  await deliver({ to: input.to, ...invitationEmail(input) });
}

/**
 * Sends and reports whether it worked, logging a failure with the request id only (no address,
 * no link).
 */
export async function trySendInvitationEmail(
  input: InvitationEmailInput & { to: string },
  requestId: string,
): Promise<boolean> {
  try {
    await sendInvitationEmail(input);
    return true;
  } catch (error) {
    console.error(JSON.stringify({ requestId, invitationEmail: String(error) }));
    return false;
  }
}
