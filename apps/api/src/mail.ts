import { Inject, Injectable } from "@nestjs/common";
import { createTransport, Transporter } from "nodemailer";
import { CONFIG, Config } from "./config";

@Injectable()
export class Mail {
  /** Kept only when no mail server is set, for local development and tests. */
  readonly outbox: { to: string; subject: string; text: string }[] = [];
  private smtp?: Transporter;
  constructor(@Inject(CONFIG) private c: Config) { if (c.SMTP_URL) this.smtp = createTransport(c.SMTP_URL); }

  async send(to: string, subject: string, text: string) {
    if (this.smtp) { await this.smtp.sendMail({ from: this.c.MAIL_FROM, to, subject, text }); return; }
    this.outbox.push({ to, subject, text });
    if (this.outbox.length > 50) this.outbox.shift();
    if (this.c.NODE_ENV !== "test") console.log(`\n--- Email (not sent, no SMTP_URL) ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n---\n`);
  }
  /** For requests that must look the same whether or not an account exists: do not wait, do not fail. */
  later(to: string, subject: string, text: string) { this.send(to, subject, text).catch((e) => console.error("Email failed:", e.message)); }
  page(path: string) { return this.c.WEB_ORIGIN + path; }
  /** The token goes after #, so it never reaches a server log. */
  link(path: string, token: string) { return `${this.c.WEB_ORIGIN}${path}#${token}`; }
}
