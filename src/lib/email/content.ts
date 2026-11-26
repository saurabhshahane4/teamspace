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

export function invitationEmail({ workspaceName, role, link }: InvitationEmailInput): EmailContent {
  const name = workspaceName.replace(/[\r\n]+/g, " ").trim();
  const subject = `You've been invited to ${name} on teamspace`;
  const intro = `You've been invited to join ${name} on teamspace as a ${role}.`;
  const expiry = "The link works once and expires in 7 days.";
  const text = `${intro}\n\nAccept the invitation:\n${link}\n\n${expiry}\n`;
  const html =
    `<p>${escapeHtml(intro)}</p>` +
    `<p><a href="${escapeHtml(link)}">Accept the invitation</a></p>` +
    `<p>${escapeHtml(expiry)}</p>`;
  return { subject, text, html };
}
