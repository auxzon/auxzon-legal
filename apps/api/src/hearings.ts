import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post, Query, type BeforeApplicationShutdown, type OnApplicationBootstrap } from "@nestjs/common";
import { z } from "zod";
import { Alerts } from "./alerts";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Session } from "./http";
import { Mail } from "./mail";

export const text = (n: number) => z.string().trim().max(n), DAY = z.iso.date().refine((d) => d >= "1950-01-01" && d <= `${new Date().getUTCFullYear() + 10}-12-31`, "Check the year.");
export const WHEN = z.object({ date: DAY, time: z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).optional(), purpose: text(200).optional(), place: text(200).optional() });
// Dates leave the database as text. As points in time they would shift by a day in some time zones.
const ROW = "h.id, h.matter_id, h.on_date::text as date, to_char(h.at, 'HH24:MI') as time, h.purpose, h.place, h.result";
const LISTED = `select ${ROW}, m.title, m.case_number, m.court, m.side, (select coalesce(jsonb_agg(u.name order by u.name), '[]') from matter_members x join users u on u.id = x.user_id where x.matter_id = m.id and u.active) as people
  from hearings h join matters m on m.id = h.matter_id`;

export async function addHearing(q: Q, me: Session, m: string, b: z.output<typeof WHEN>) {
  const [r] = await q("insert into hearings (firm_id, matter_id, on_date, at, purpose, place, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id", [me.firmId, m, b.date, b.time || null, b.purpose ?? "", b.place ?? "", me.userId]);
  await audit(q, me, "hearing.added", { matterId: m, entityId: r!.id, detail: { date: b.date } });
  return r!.id as string;
}

@Controller()
export class HearingsController {
  constructor(private db: Db) {}
  private async open(q: Q, m: string, write = false) {
    const [c] = await q("select status from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found.");
    if (write && c.status !== "open") throw new BadRequestException("This case is closed. Reopen it to add a date.");
  }
  private async one(q: Q, m: string, h: string) { const [r] = await q(`select ${ROW} from hearings h where h.id = $1 and h.matter_id = $2`, [id(h), id(m)]); if (!r) throw new NotFoundException("Not found."); return r; }

  /** The calendar. A closed case keeps its past dates and loses the coming ones. */
  @Get("hearings")
  list(@Me() me: Session, @Query() query: unknown) {
    const { from, to } = parse(z.object({ from: DAY, to: DAY }), query);
    if (Date.parse(to) - Date.parse(from) > 62 * 864e5) throw new BadRequestException("Ask for two months at most.");
    return this.db.as(me, (q) => q(`${LISTED} where h.on_date between $1 and $2 and (m.status = 'open' or h.on_date <= today_india())
      order by h.on_date, h.at nulls last, m.court, m.title, h.id`, [from, to]));
  }
  /** What the diary still needs: past dates with no result, and open cases with no date ahead. */
  @Get("hearings/todo")
  todo(@Me() me: Session) {
    return this.db.as(me, async (q) => ({
      today: (await q("select today_india()::text as d"))[0].d as string,
      next: await q(`${LISTED} where m.status = 'open' and h.on_date between today_india() and today_india() + 7 order by h.on_date, h.at nulls last, m.title, h.id`),
      past: await q(`${LISTED} where m.status = 'open' and h.on_date < today_india() and h.result = '' order by h.on_date desc, m.title, h.id limit 200`),
      undated: await q("select m.id, m.title, m.case_number, m.court from matters m where m.status = 'open' and not exists (select 1 from hearings h where h.matter_id = m.id and (h.on_date >= today_india() or h.result = '')) order by m.updated_at desc, m.id limit 200"),
    }));
  }
  @Get("matters/:id/hearings")
  of(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => { await this.open(q, m); return { today: (await q("select today_india()::text as d"))[0].d as string, hearings: await q(`select ${ROW} from hearings h where h.matter_id = $1 order by h.on_date desc, h.at desc nulls last, h.id`, [m]) }; });
  }
  @Post("matters/:id/hearings")
  create(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(WHEN, body);
    return this.db.as(me, async (q) => { await this.open(q, m, true); return { id: await addHearing(q, me, m, b) }; });
  }
  @Patch("matters/:id/hearings/:hearing")
  change(@Me() me: Session, @Param("id") m: string, @Param("hearing") h: string, @Body() body: unknown) {
    const b = parse(WHEN.partial().extend({ result: text(4000).optional() }), body);
    return this.db.as(me, async (q) => {
      const old = await this.one(q, m, h);
      await q("update hearings set on_date = coalesce($2, on_date), at = case when $3::text is null then at else nullif($3, '')::time end, purpose = coalesce($4, purpose), place = coalesce($5, place), result = coalesce($6, result) where id = $1", [h, b.date, b.time ?? null, b.purpose, b.place, b.result]);
      await audit(q, me, "hearing.changed", { matterId: m, entityId: h, detail: { date: b.date ?? old.date, ...(b.date && b.date !== old.date && { was: old.date }), fields: Object.keys(b) } });
      return {};
    });
  }
  /** What happened, and the next date, in one step, so that a case is not left without one by mistake. */
  @Post("matters/:id/hearings/:hearing/result") @HttpCode(200)
  result(@Me() me: Session, @Param("id") m: string, @Param("hearing") h: string, @Body() body: unknown) {
    const b = parse(z.object({ result: text(4000).min(1), next: WHEN.optional() }), body);
    return this.db.as(me, async (q) => {
      const old = await this.one(q, m, h), [{ early }] = await q("select $1::date > today_india() as early", [old.date]) as [{ early: boolean }];
      if (early) throw new BadRequestException("This date has not come yet. Change the date instead if it was moved.");
      if (b.next && b.next.date <= old.date) throw new BadRequestException("The next date has to be after this one.");
      if (b.next) await this.open(q, m, true);
      await q("update hearings set result = $2 where id = $1", [h, b.result]);
      await audit(q, me, "hearing.result", { matterId: m, entityId: h, detail: { date: old.date } });
      return { next: b.next ? await addHearing(q, me, m, b.next) : null };
    });
  }
  @Delete("matters/:id/hearings/:hearing")
  remove(@Me() me: Session, @Param("id") m: string, @Param("hearing") h: string) {
    return this.db.as(me, async (q) => {
      const old = await this.one(q, m, h);
      if (!["partner", "senior", "junior"].includes(me.role)) throw new BadRequestException("Only an advocate can remove a date. You can change it.");
      await q("delete from hearings where id = $1", [h]); await audit(q, me, "hearing.deleted", { matterId: m, entityId: h, detail: { date: old.date } });
      return {};
    });
  }

  @Patch("account/reminders")
  async reminders(@Me() me: Session, @Body() body: unknown) {
    const b = parse(z.object({ on: z.boolean(), tasks: z.boolean() }).partial(), body);
    await this.db.as(me, async (q) => { if (b.on !== undefined) await q("select set_reminders($1)", [b.on]); if (b.tasks !== undefined) await q("select set_task_mail($1)", [b.tasks]); }); return {};
  }
}

const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), full = (d: string) => new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const count = (n: number) => (n === 1 ? "1 hearing" : `${n} hearings`);

/** From six in the evening, India time, each person gets one email about the next day. What was missed is sent until nine in the morning. */
@Injectable()
export class Reminders implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private timer?: NodeJS.Timeout; private now?: Promise<void>;
  constructor(private db: Db, private mail: Mail, private alerts: Alerts) {}
  onApplicationBootstrap() { this.timer = setInterval(() => this.run(), 300_000); this.timer.unref(); this.run(); }
  async beforeApplicationShutdown() { clearInterval(this.timer); await this.now; }
  run(at = new Date()) { return (this.now ??= this.work(at).catch((e) => this.alerts.raise("reminders", `Hearing reminders did not go out: ${e.message}`)).finally(() => { this.now = undefined; })); }

  private async work(at: Date) {
    const india = new Date(at.getTime() + 5.5 * 36e5).toISOString(), today = india.slice(0, 10), hour = Number(india.slice(11, 13));
    if (hour >= 9 && hour < 18) return;
    const day = hour >= 18 ? plus(today, 1) : today;
    for (let r; ([r] = await this.db.anyone((q) => q("select * from claim_reminder($1)", [day]))), r;) try {
      // Emails are easily read by others: no case, court or name.
      const file = (n: number) => (n === 1 ? "1 filing" : `${n} filings`), on = (n: number) => full(plus(day, n)), filings = r.missed + r.due + r.due3 + r.due7;
      const about = [r.hearings && `${count(r.hearings)} on ${full(day)}`, (r.due && `${file(r.due)} due on ${on(0)}`) || (r.missed && `${file(r.missed)} not marked as done`) || (r.due3 && `${file(r.due3)} due on ${on(2)}`) || (r.due7 && `${file(r.due7)} due on ${on(6)}`)].filter(Boolean).join(", ");
      await this.mail.send(r.email, about || (r.week ? `${count(r.week)} on ${on(6)}` : "Filing dates to confirm"), [
        r.hearings && `You have ${count(r.hearings)} on ${full(day)}${r.first_at ? `, the first at ${r.first_at.slice(0, 5)}` : ""}.`, r.week && `A week ahead, on ${full(plus(day, 6))}, you have ${count(r.week)}.`,
        filings > 0 && [r.missed && `${file(r.missed)} due on ${on(-1)} and not marked as filed.`, r.due && `${file(r.due)} due on ${on(0)}.`, r.due3 && `${file(r.due3)} due on ${on(2)}.`, r.due7 && `${file(r.due7)} due on ${on(6)}.`].filter(Boolean).join("\n"),
        r.loose && `${r.loose === 1 ? "1 filing date" : `${r.loose} filing dates`} within a week or just passed: no advocate has confirmed ${r.loose === 1 ? "it" : "them"} yet. Check, and confirm or correct.`,
        `See the list:\n${this.mail.page(`/calendar?day=${r.hearings ? day : plus(day, 6)}`)}`, "Check the court's own cause list too. You can turn these emails off under Your account."].filter(Boolean).join("\n\n"));
      await this.db.anyone((q) => q("select reminder_sent($1, $2)", [r.user_id, day]));
    } catch (e: any) { this.alerts.raise("reminders", `A hearing reminder could not be sent: ${e.message}. It is tried again.`); }
  }
}
