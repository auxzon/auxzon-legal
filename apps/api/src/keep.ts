import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post, type BeforeApplicationShutdown, type OnApplicationBootstrap } from "@nestjs/common";
import { z } from "zod";
import { Alerts } from "./alerts";
import { audit, Db, Q } from "./db";
import { Fresh, id, Me, parse, Roles, Session } from "./http";
import { Mail } from "./mail";
import { Storage } from "./storage";

const on = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** Carries out deletions once their waiting time is over. The database refuses any that are not due. */
@Injectable()
export class Eraser implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private timer?: NodeJS.Timeout; private now?: Promise<void>;
  constructor(private db: Db, private store: Storage, private mail: Mail, private alerts: Alerts) {}
  onApplicationBootstrap() { this.timer = setInterval(() => this.run(), 600_000); this.timer.unref(); this.run(); }
  async beforeApplicationShutdown() { clearInterval(this.timer); await this.now; }
  run() { return (this.now ??= this.work().catch((e) => this.alerts.raise("deletion", `Deleting data that is due did not work: ${e.message}`)).finally(() => { this.now = undefined; })); }

  private async work() {
    await this.db.anyone((q) => q("select sweep()"));
    for (const d of await this.db.anyone((q) => q<{ kind: string; id: string }>("select * from due_deletions()"))) try {
      if (d.kind === "case") { if (!(await this.db.anyone((q) => q("select erase_matter($1) as done", [d.id])))[0].done) continue; }
      else { const who = await this.db.anyone((q) => q("select * from erase_firm($1)", [d.id])); if (!who.length) continue; for (const p of who) this.mail.later(p.email, "Your firm's account was deleted", `${p.firm} and everything in it has been deleted from Auxzon Legal, as a partner asked. Only invoices for payments are kept, as tax law asks. Encrypted backups that still hold it are removed as they expire.`); }
      // Kept outside the database: after restoring an older backup, these have to be deleted again.
      console.log(`DELETED ${d.kind} ${d.id}`);
    } catch (e: any) { this.alerts.raise("deletion", `Deleting ${d.kind} ${d.id} did not work: ${e.message}. It is tried again every ten minutes.`); }
    let failed = 0, why = "";
    for (let after = "", list; (list = await this.db.anyone((q) => q<{ place: string }>("select place from next_files_to_remove($1) place", [after]))).length; after = list.at(-1)!.place)
      for (const { place } of list) try { await this.store.remove(place); await this.db.anyone((q) => q("select file_removed($1)", [place])); } catch (e: any) { failed++; why = e.message; }
    if (failed) this.alerts.raise("deletion", `${failed} encrypted files of deleted documents could not be removed from storage: ${why}. They are tried again every ten minutes.`);
  }
}

@Controller()
export class KeepController {
  constructor(private db: Db, private mail: Mail) {}
  private async one(q: Q, m: string) {
    const [c] = await q("select id, title, status, delete_after from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found.");
    return c;
  }

  @Roles("partner") @Get("firm")
  firm(@Me() me: Session) {
    return this.db.as(me, async (q) => ({
      ...(await q("select f.name, f.keep_years, f.delete_after, u.name as delete_by, hidden_matters() as hidden, (select count(*)::int from matters) as cases, (select count(*)::int from documents) as documents from firms f left join users u on u.id = f.delete_by"))[0],
      leaving: await q("select m.id, m.title, m.delete_after, u.name as by from matters m left join users u on u.id = m.delete_by where m.delete_after is not null order by m.delete_after, m.id"),
      past: await q("select m.id, m.title, m.case_number, m.closed_at from matters m, firms f where m.delete_after is null and m.closed_at < now() - make_interval(years => f.keep_years) order by m.closed_at, m.id"),
      support: await q("select g.matter_id as id, m.title, g.expires_at, u.name as by from support_grants g join matters m on m.id = g.matter_id join users u on u.id = g.granted_by where g.revoked_at is null and g.expires_at > now() order by g.expires_at"),
    }));
  }
  /** After this many years a closed case is put on a list. Nothing is deleted until a partner says so. */
  @Roles("partner") @Patch("firm")
  keep(@Me() me: Session, @Body() body: unknown) {
    const { keepYears } = parse(z.object({ keepYears: z.number().int().min(1).max(30).nullable() }), body);
    return this.db.as(me, async (q) => { await q("update firms set keep_years = $1", [keepYears]); await audit(q, me, "firm.retention", { detail: { years: keepYears } }); return {}; });
  }

  @Roles("partner") @Fresh() @Post("matters/:id/delete") @HttpCode(200)
  async remove(@Me() me: Session, @Param("id") m: string) {
    const { at, to } = await this.db.as(me, async (q) => {
      const c = await this.one(q, m);
      if (c.status !== "closed") throw new BadRequestException("Close the case first. Only a closed case can be deleted.");
      if (c.delete_after) throw new BadRequestException("This case is already going to be deleted.");
      const [{ at }] = await q("select schedule_matter($1, true) as at", [m]) as [{ at: Date }];
      await audit(q, me, "case.delete_planned", { matterId: m, detail: { on: at } });
      return { at, to: await q("select u.email from matter_members x join users u on u.id = x.user_id where x.matter_id = $1 and u.active", [m]) };
    });
    // Emails are easily read by others, so the case is not named.
    for (const { email } of to) this.mail.later(email, "A case you work on will be deleted", `${me.name} has asked to delete a case you are on. It will be deleted for good on ${on(at)}. Until then a partner can stop it from the case's page:\n\n${this.mail.page(`/cases/${m}`)}`);
    return { at };
  }
  @Roles("partner") @Post("matters/:id/delete/cancel") @HttpCode(200)
  cancel(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      if (!(await this.one(q, m)).delete_after) throw new BadRequestException("This case is not going to be deleted.");
      await q("select schedule_matter($1, false)", [m]); await audit(q, me, "case.delete_stopped", { matterId: m });
      return {};
    });
  }

  @Roles("partner") @Fresh() @Post("firm/delete") @HttpCode(200)
  async close(@Me() me: Session) {
    const { at, firm, to } = await this.db.as(me, async (q) => {
      const [f] = await q("select name, delete_after from firms"); if (f.delete_after) throw new BadRequestException("The account is already going to be deleted.");
      if ((await q("select 1 from subscriptions where status in ('active', 'failing')")).length) throw new BadRequestException("Cancel your plan first, under Plan and usage, so that no more payments are taken.");
      const [{ at }] = await q("select schedule_firm(true) as at") as [{ at: Date | null }]; if (!at) throw new BadRequestException("This account cannot be deleted.");
      await audit(q, me, "firm.delete_planned", { detail: { on: at } });
      return { at, firm: f.name as string, to: await q("select email from users where active") };
    });
    for (const { email } of to) this.mail.later(email, `${firm.replace(/[\r\n]/g, " ")} will be deleted from Auxzon Legal`, `${me.name} has asked to delete the account of ${firm}. All its cases and papers will be deleted for good on ${on(at)}. Until then any partner can stop it under Data and retention, and download a copy of everything:\n\n${this.mail.page("/data")}`);
    return { at };
  }
  @Roles("partner") @Post("firm/delete/cancel") @HttpCode(200)
  keepOpen(@Me() me: Session) {
    return this.db.as(me, async (q) => {
      if (!(await q("select delete_after from firms"))[0].delete_after) throw new BadRequestException("The account is not going to be deleted.");
      await q("select schedule_firm(false)"); await audit(q, me, "firm.delete_stopped");
      return {};
    });
  }
}
