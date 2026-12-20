import nodemailer from "nodemailer";
import type { Config } from "../config.js";

/**
 * An iMIP message (D-107): plain text with a text/calendar part and the same .ics attached. Booking e-mails (D-108)
 * go the same way, some without the .ics.
 */
export type InviteMail = {
  to: string; subject: string; text: string; fromName: string; replyTo?: string;
  ics?: { method: "REQUEST" | "CANCEL"; content: string };
};

export type Mailer = {
  enabled: boolean;
  send(to: string, subject: string, text: string): Promise<void>;
  invite?(m: InviteMail): Promise<void>;
};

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
    async invite(m) {
      // the organizer's name in front of the server's own address: the mail comes from this server, replies go to them
      await t.sendMail({
        from: { name: m.fromName, address: fromAddress(c.SMTP_FROM!) }, to: { name: "", address: m.to },
        replyTo: m.replyTo ? { name: m.fromName, address: m.replyTo } : undefined,
        subject: m.subject, text: m.text,
        icalEvent: m.ics ? { method: m.ics.method.toLowerCase(), filename: "invite.ics", content: m.ics.content } : undefined,
      });
    },
  };
}

/** The address of `SMTP_FROM`, which may be written as `Name <address>`. */
export const fromAddress = (from: string) => /<([^>]+)>/.exec(from)?.[1]?.trim() ?? from.trim();
