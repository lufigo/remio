import nodemailer from "nodemailer";
import type { Config } from "../config.js";

export type Mailer = { enabled: boolean; send(to: string, subject: string, text: string): Promise<void> };

export const noMail: Mailer = {
  enabled: false,
  async send() { throw new Error("SMTP is not configured"); },
};

/** SMTP only over TLS (D-022): implicit TLS on 465, STARTTLS required on any other port. */
export function createMailer(c: Config): Mailer {
  if (!c.SMTP_HOST) return noMail;
  const t = nodemailer.createTransport({
    host: c.SMTP_HOST, port: c.SMTP_PORT, secure: c.SMTP_PORT === 465, requireTLS: c.SMTP_PORT !== 465,
    auth: c.SMTP_USER ? { user: c.SMTP_USER, pass: c.SMTP_PASSWORD! } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  return {
    enabled: true,
    async send(to, subject, text) { await t.sendMail({ from: c.SMTP_FROM, to: { name: "", address: to }, subject, text }); },
  };
}
