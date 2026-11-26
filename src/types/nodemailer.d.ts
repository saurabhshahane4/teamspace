// nodemailer ships no types; this declares the one call src/lib/email/send.ts uses.
declare module "nodemailer" {
  interface SendMailOptions {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }
  interface Transporter {
    sendMail(options: SendMailOptions): Promise<unknown>;
  }
  const nodemailer: { createTransport(url: string): Transporter };
  export default nodemailer;
}
