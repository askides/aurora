import { createTransport, type Transporter } from "nodemailer";

/**
 * Outgoing mail, for reports and alerts. Off unless both variables are set:
 * Aurora has no mail of its own to fall back on, and a self-hosted instance
 * that never configured SMTP should say so rather than pretend to send.
 */
export function mailConfigured() {
  return Boolean(process.env.AURORA_SMTP_URL?.trim() && process.env.AURORA_MAIL_FROM?.trim());
}

let transport: Transporter | undefined;

export type Mail = { to: string; subject: string; text: string; html: string };

export async function sendMail(mail: Mail) {
  if (!mailConfigured()) {
    throw new Error("Mail is not configured: set AURORA_SMTP_URL and AURORA_MAIL_FROM.");
  }

  transport ??= createTransport(process.env.AURORA_SMTP_URL!.trim());

  await transport.sendMail({ from: process.env.AURORA_MAIL_FROM!.trim(), ...mail });
}
