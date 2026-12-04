// Invitation email content (docs/plans/slice-4.md 4.1, AC-28, AC-29, AC-30). Pure, so it's unit
// tested. The workspace name comes from users: escaped in HTML, and line breaks are removed from
// the subject so it can't add headers.

export interface InvitationEmailInput {
  workspaceName: string;
  role: "member" | "guest";
  link: string;
}

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

// Mail clients ignore CSS variables and <style> blocks, so the HTML uses table layout and inline
// styles with the light values of the design tokens (accent, ink, ink-muted, link) written out.
const FONT = "font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const INK = "#172123";
const MUTED = "#55666a";
const ACCENT = "#0e7468";
const LINK = "#2457a6";

const ROLE_DETAIL: Record<InvitationEmailInput["role"], string> = {
  member: "You'll be able to read and join the workspace's public channels and send messages.",
  guest: "As a guest you'll see only the channels you've been invited to.",
};

export function invitationEmail({ workspaceName, role, link }: InvitationEmailInput): EmailContent {
  const name = workspaceName.replace(/[\r\n]+/g, " ").trim();
  const subject = `You've been invited to ${name} on teamspace`;
  const intro = `You've been invited to join ${name} on teamspace as a ${role}.`;
  const detail = ROLE_DETAIL[role];
  const expiry = "The link works once and expires in 7 days.";
  const footer = `You're getting this because this address was invited to ${name}. If you weren't expecting it, you can ignore this email and nothing will happen.`;
  const text = `${intro} ${detail}\n\nAccept the invitation:\n${link}\n\n${expiry}\n\n${footer}\n`;

  const n = escapeHtml(name);
  const href = escapeHtml(link);
  const cell = (padding: string, style: string, content: string) =>
    `<tr><td style="padding:${padding};${FONT}${style}">${content}</td></tr>`;
  const html =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f5;">` +
    `<tr><td align="center" style="padding:28px 8px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #d6e0e0;border-radius:10px;">` +
    cell("24px 32px 0", `font-size:15px;font-weight:700;color:${ACCENT};`, "teamspace") +
    cell(
      "20px 32px 0",
      `font-size:22px;line-height:1.3;font-weight:700;color:${INK};`,
      `Join ${n} on teamspace`,
    ) +
    cell(
      "12px 32px 0",
      `font-size:15px;line-height:1.6;color:${INK};`,
      `You've been invited to join <strong>${n}</strong> as a ${role}. ${escapeHtml(detail)}`,
    ) +
    `<tr><td style="padding:24px 32px 0;">` +
    `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${ACCENT};border-radius:6px;">` +
    `<a href="${href}" style="display:inline-block;padding:12px 22px;${FONT}font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">Accept invitation</a>` +
    `</td></tr></table></td></tr>` +
    cell(
      "20px 32px 0",
      `font-size:13px;line-height:1.6;color:${MUTED};`,
      `${escapeHtml(expiry)} If the button doesn't work, paste this into your browser:<br>` +
        `<a href="${href}" style="color:${LINK};word-break:break-all;">${href}</a>`,
    ) +
    cell(
      "24px 32px 28px",
      `font-size:12px;line-height:1.6;color:${MUTED};`,
      `<div style="border-top:1px solid #e3eaea;padding-top:16px;">${escapeHtml(footer)}</div>`,
    ) +
    `</table></td></tr></table>`;
  return { subject, text, html };
}
