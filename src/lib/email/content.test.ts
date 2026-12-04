import { describe, expect, it } from "vitest";
import { invitationEmail } from "./content";

describe("invitationEmail", () => {
  const link = "http://localhost:3000/invite/AbC_-123";

  it("AC-28 · names the workspace and the role and carries the link, as text and HTML", () => {
    const mail = invitationEmail({ workspaceName: "Acme", role: "member", link });
    expect(mail.subject).toBe("You've been invited to Acme on teamspace");
    expect(mail.text).toContain("Acme");
    expect(mail.text).toContain("as a member");
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`href="${link}"`);
  });

  it("AC-29 · tells a guest they're invited as a guest", () => {
    const mail = invitationEmail({ workspaceName: "Acme", role: "guest", link });
    expect(mail.text).toContain("as a guest");
  });

  it("AC-29 · tells a guest they'll see only the channels they're invited to, in text and HTML", () => {
    const guest = invitationEmail({ workspaceName: "Acme", role: "guest", link });
    expect(guest.text).toContain("only the channels you've been invited to");
    expect(guest.html).toContain("only the channels you&#39;ve been invited to");
    const member = invitationEmail({ workspaceName: "Acme", role: "member", link });
    expect(member.text).not.toContain("only the channels");
  });

  it("AC-28 · the HTML has an Accept invitation button and the link written out as a fallback", () => {
    const mail = invitationEmail({ workspaceName: "Acme", role: "member", link });
    expect(mail.html).toContain(">Accept invitation</a>");
    expect(mail.html.split(`href="${link}"`)).toHaveLength(3);
    expect(mail.html).toContain(`>${link}</a>`);
    expect(mail.html).toContain("Join Acme on teamspace");
  });

  it("AC-28 · says the email can be ignored if it wasn't expected", () => {
    const mail = invitationEmail({ workspaceName: "Acme", role: "member", link });
    expect(mail.text).toContain("you can ignore this email");
    expect(mail.html).toContain("you can ignore this email");
  });

  it("AC-30 · says the link lasts 7 days", () => {
    expect(invitationEmail({ workspaceName: "Acme", role: "member", link }).text).toContain(
      "7 days",
    );
  });

  it("never puts the workspace name into the HTML unescaped", () => {
    const mail = invitationEmail({
      workspaceName: `<img src=x onerror="alert(1)"> & Co's`,
      role: "member",
      link,
    });
    expect(mail.html).not.toContain("<img");
    expect(mail.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; Co&#39;s");
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it("keeps header injection out of the subject", () => {
    const mail = invitationEmail({ workspaceName: "Acme\r\nBcc: x@y.test", role: "member", link });
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });
});
