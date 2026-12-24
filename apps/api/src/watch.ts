import { Controller, Get, Inject, Injectable, NotFoundException, Query, Res, type BeforeApplicationShutdown, type OnApplicationBootstrap } from "@nestjs/common";
import type { Response } from "express";
import { randomBytes } from "node:crypto";
import { Alerts } from "./alerts";
import { CONFIG, Config } from "./config";
import { Db } from "./db";
import { Me, Public, Session } from "./http";
import { Mail } from "./mail";
import { Throttle } from "@nestjs/throttler";
import { Reader } from "./reader";
import { ping } from "./scan";
import { Storage } from "./storage";

const within = <T>(p: Promise<T>, ms = 8000) => { let t: NodeJS.Timeout; return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("no answer in time")), ms); })]).finally(() => clearTimeout(t)); };

export interface Check { name: string; ok: boolean; why: string; since: Date }

/** Checks every five minutes that what the service needs is working, and sends an alert when it is not. */
@Injectable()
export class Watch implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private timer?: NodeJS.Timeout; private at = 0; private bad: string[] = []; private now?: Promise<string[]>; private before = new Set<string>(); private state = new Map<string, Check>();
  constructor(@Inject(CONFIG) private c: Config, private db: Db, private store: Storage, private alerts: Alerts, private reader: Reader, private mail: Mail) {}
  onApplicationBootstrap() { this.timer = setInterval(() => this.look(), 300_000); this.timer.unref(); }
  beforeApplicationShutdown() { clearInterval(this.timer); }

  /** What is not working. Asked often, it gives the answer from up to 30 seconds ago. */
  look(maxAge = 0): Promise<string[]> {
    if (this.now) return this.now;
    if (Date.now() - this.at < maxAge) return Promise.resolve(this.bad);
    return (this.now = this.run().finally(() => { this.now = undefined; }));
  }
  private note(name: string, why: string) { const old = this.state.get(name), ok = !why; this.state.set(name, { name, ok, why, since: old?.ok === ok ? old.since : new Date() }); }
  /** For our own team: every check, and the mail server, which cannot report its own failure by email. */
  async report(maxAge: number) {
    await this.look(maxAge); if (this.mail.on) await within(this.mail.check()).then(() => this.note("mail server", ""), (e) => this.note("mail server", String(e?.message ?? e).slice(0, 300)));
    return { at: new Date(this.at), checks: [...this.state.values()], off: [...(this.c.CLAMAV_HOST ? [] : ["malware scanner"]), ...(this.c.READER_SOCKET ? [] : ["file reader"]), ...(this.mail.on ? [] : ["mail server"]), ...(this.c.BACKUP_ALERT_HOURS ?? (this.c.NODE_ENV === "production" ? 26 : 0) ? [] : ["backup"])], alerts: !!this.c.ALERT_EMAIL, ai: this.c.AI_PROVIDER !== "none", payments: this.c.PAYMENTS };
  }
  private async run() {
    const hours = this.c.BACKUP_ALERT_HOURS ?? (this.c.NODE_ENV === "production" ? 26 : 0), key = "health/check", body = randomBytes(16);
    const checks: [string, () => Promise<unknown>][] = [
      ["database", () => Promise.all([this.db.anyone((q) => q("select 1")), this.db.identity((q) => q("select 1"))])],
      ["storage", async () => { await this.store.put(key, body); if ((await this.store.get(key)).length !== 16) throw new Error("the test file came back different"); }],
    ];
    if (this.c.CLAMAV_HOST) checks.push(["malware scanner", () => ping(this.c.CLAMAV_HOST!, this.c.CLAMAV_PORT)]);
    if (this.c.READER_SOCKET) checks.push(["file reader", () => this.reader.ping()]);
    if (hours) checks.push(["backup", async () => {
      const [r] = await this.db.anyone((q) => q("select at, at < now() - make_interval(hours => $1) as old from last_done where what = 'backup'", [hours]));
      if (!r || r.old) throw new Error(r ? `the last one was made at ${r.at.toISOString()}` : "none has ever been made");
    }]);
    const bad: string[] = [];
    await Promise.all(checks.map(async ([name, fn]) => {
      try { await within(fn()); this.note(name, ""); this.before.delete(name); this.alerts.clear(name, `The check of the ${name} passes again.`); }
      catch (e: any) {
        const why = String(e?.message || e?.code || e).slice(0, 300); bad.push(name); this.note(name, why);
        // Twice in a row, so that a short hiccup wakes nobody. A late backup is no hiccup.
        if (this.before.has(name) || name === "backup") this.alerts.raise(name, `The check of the ${name} fails: ${why}`);
        this.before.add(name);
      }
    }));
    this.at = Date.now();
    return (this.bad = bad);
  }
}

@Controller("health")
export class HealthController {
  constructor(private watch: Watch) {}
  /** The process is up. */
  @Public() @Get() ok() { return { ok: true }; }
  /** Everything it needs is up too. For an uptime monitor outside our own servers. It does not say what is broken. */
  @Public() @Get("ready")
  async ready(@Res({ passthrough: true }) res: Response) { const ok = !(await this.watch.look(30_000)).length; if (!ok) res.status(503); return { ok }; }
}

/** For our support team: what works, and how the background work is going. It names no firm, case or person. */
@Controller("support/health")
export class TeamHealthController {
  constructor(private watch: Watch, private db: Db) {}
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Get()
  async see(@Me() me: Session, @Query("now") now?: string) {
    if (!me.staff) throw new NotFoundException("Not found.");
    const [r, [w]] = await Promise.all([this.watch.report(now ? 0 : 30_000), this.db.identity((q) => q("select * from work_health($1)", [me.userId]))]);
    return { ...r, work: w };
  }
}
