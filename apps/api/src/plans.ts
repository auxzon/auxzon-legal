import { Injectable, type BeforeApplicationShutdown, type OnApplicationBootstrap } from "@nestjs/common";
import { Alerts } from "./alerts";
import { Db } from "./db";
import { Mail } from "./mail";

export const ENDED = "Your firm's plan has ended. You can still open, download and delete everything, and keep hearing and filing dates up to date. A partner can go on from Plan and usage.";
const U = "[0-9a-f-]{36}";
/** What still works when a plan is over, besides looking and deleting. Anything not named here is new work. */
const STILL = new RegExp(`^/api/(auth/.*|support/.*|billing(/.*)?|firm(/.*)?|account/.*|matters/${U}|matters/${U}/(delete|delete/cancel|support|remove-sample|search|hearings(/.*)?|deadlines(/.*)?|payments(/.*)?)|knowledge/search|library/(search|match)|find|team/${U}(/reset-two-step|/sign-out)?)$`, "i");
export const stillAllowed = (method: string, path: string) => ["GET", "HEAD", "DELETE"].includes(method) || (STILL.test(path) && !(method === "POST" && path === "/api/matters"));

const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Tells the partners before a trial or plan ends, and when it has. In the daytime, Indian time. */
@Injectable()
export class Plans implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private timer?: NodeJS.Timeout; private now?: Promise<void>;
  constructor(private db: Db, private mail: Mail, private alerts: Alerts) {}
  onApplicationBootstrap() { this.timer = setInterval(() => this.run(), 900_000); this.timer.unref(); this.run(); }
  async beforeApplicationShutdown() { clearInterval(this.timer); await this.now; }
  run(at = new Date()) { return (this.now ??= this.work(at).catch((e) => this.alerts.raise("plan reminders", `Plan reminders did not go out: ${e.message}`)).finally(() => { this.now = undefined; })); }

  private async work(at: Date) {
    const hour = new Date(at.getTime() + 5.5 * 36e5).getUTCHours(); if (hour < 9 || hour >= 18) return;
    for (const n of await this.db.anyone((q) => q<{ firm_id: string; until: string; total: number; emails: string[] }>("select firm_id, until::text as until, total, emails from renewals_due()"))) {
      const sent = await Promise.allSettled(n.emails.map((to) => this.mail.send(to, `Your yearly payment is due after ${day(n.until)}`, `Your year of Auxzon Legal ends on ${day(n.until)}. The next year, ₹${(n.total / 100).toLocaleString("en-IN")} with GST, is then taken by itself.\n\nTo change or cancel your plan before that:\n${this.mail.page("/usage")}`)));
      if (sent.length && sent.every((s) => s.status === "rejected")) { await this.db.anyone((q) => q("select plan_notice_failed($1,$2,14)", [n.firm_id, n.until])); this.alerts.raise("plan reminders", "A notice about a yearly payment could not be sent. It is tried again."); }
    }
    for (const n of await this.db.anyone((q) => q<{ firm_id: string; plan: string; until: string; kind: number; emails: string[] }>("select firm_id, plan, until::text as until, kind, emails from plan_notices_due()"))) {
      const what = n.plan === "trial" ? "free trial" : "plan", keep = "You can still open, download and delete everything, and keep hearing and filing dates up to date. New cases, papers, drafts and AI work stop. Nothing is deleted.";
      const text = n.kind ? `Your ${what} of Auxzon Legal ends after ${day(n.until)}. After that:\n\n${keep}` : `Your ${what} of Auxzon Legal ended after ${day(n.until)}.\n\n${keep}`;
      const sent = await Promise.allSettled(n.emails.map((to) => this.mail.send(to, n.kind ? `Your ${what} ends after ${day(n.until)}` : `Your ${what} has ended`, `${text}\n\nTo go on, open your plan:\n${this.mail.page("/usage")}`)));
      // Tried again later only if nobody got it, so that no partner gets it twice.
      if (sent.length && sent.every((s) => s.status === "rejected")) { await this.db.anyone((q) => q("select plan_notice_failed($1,$2,$3)", [n.firm_id, n.until, n.kind])); this.alerts.raise("plan reminders", "A plan reminder could not be sent. It is tried again."); }
    }
  }
}
