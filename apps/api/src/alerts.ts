import { Inject, Injectable } from "@nestjs/common";
import { CONFIG, Config } from "./config";
import { Mail } from "./mail";

/** Tells the people who run the service that something is wrong. Say what broke, never what was in a case. */
@Injectable()
export class Alerts {
  private last = new Map<string, number>();
  constructor(@Inject(CONFIG) private c: Config, private mail: Mail) {}
  /** At most one email an hour for each kind, however often it happens. */
  raise(kind: string, text: string) {
    console.error(`ALERT ${kind}: ${text}`);
    if (!this.c.ALERT_EMAIL || Date.now() - (this.last.get(kind) ?? 0) < 3_600_000) return;
    this.last.set(kind, Date.now());
    this.mail.later(this.c.ALERT_EMAIL, `Auxzon Legal alert: ${kind}`, `${text}\n\nServer: ${this.c.WEB_ORIGIN}\nThis is sent at most once an hour for each kind of problem.`);
  }
  clear(kind: string, text: string) {
    if (!this.last.delete(kind)) return;
    if (this.c.ALERT_EMAIL) this.mail.later(this.c.ALERT_EMAIL, `Auxzon Legal: ${kind} works again`, text);
  }
}
