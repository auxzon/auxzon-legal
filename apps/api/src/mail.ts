import { Inject, Injectable } from "@nestjs/common";
import { createTransport, Transporter } from "nodemailer";
import { CONFIG, Config } from "./config";

@Injectable()
export class Mail {
  /** Kept only when no mail server is set, for local development and tests. */
  readonly outbox: { to: string; subject: string; text: string; name?: string; replyTo?: string }[] = [];
  private smtp?: Transporter;
  constructor(@Inject(CONFIG) private c: Config) { if (c.SMTP_URL) this.smtp = createTransport({ url: c.SMTP_URL, requireTLS: c.NODE_ENV === "production" }); } // never in the clear

  /** `as`: sent for a firm, so its name is shown and answers go to a person there. The address stays ours, or the email would be taken for a forgery. */
  async send(to: string, subject: string, text: string, as?: { name: string; replyTo: string }) {
    if (this.smtp) { await this.smtp.sendMail({ from: as ? { name: as.name, address: /<([^<>]+)>\s*$/.exec(this.c.MAIL_FROM)?.[1] ?? this.c.MAIL_FROM } : this.c.MAIL_FROM, to: as ? { name: "", address: to } : to, subject, text, ...(as && { replyTo: { name: "", address: as.replyTo } }) }); return; }
    this.outbox.push({ to, subject, text, ...as });
    if (this.outbox.length > 50) this.outbox.shift();
    if (this.c.NODE_ENV !== "test") console.log(`\n--- Email (not sent, no SMTP_URL) ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n---\n`);
  }
  /** For requests that must look the same whether or not an account exists: do not wait, do not fail. */
  later(to: string, subject: string, text: string) { this.send(to, subject, text).catch((e) => console.error("Email failed:", e.message)); }
  /** Whether the mail server lets us in. Nothing is sent. */
  async check() { if (this.smtp) await this.smtp.verify(); }
  get on() { return !!this.smtp; }
  page(path: string) { return this.c.WEB_ORIGIN + path; }
  /** The token goes after #, so it never reaches a server log. */
  link(path: string, token: string) { return `${this.c.WEB_ORIGIN}${path}#${token}`; }
}
