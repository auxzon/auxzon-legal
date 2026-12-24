import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { addHearing, DAY, text, WHEN } from "./hearings";
import { id, Me, parse, Roles, Session } from "./http";
import { Jobs } from "./jobs";
import { spend } from "./usage";

/** Next dates and directions read from orders. AI only suggests. A person puts them on the calendar. */
@Controller("matters/:id")
export class OrdersController {
  constructor(private db: Db, private findings: Findings, private jobs: Jobs, @Optional() @Inject(AI) private ai: Ai | null) {}
  private async matter(q: Q, m: string) { const [c] = await q("select status, ai_allowed from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found."); return c; }

  @Get("orders")
  list(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m);
      // Jobs first: a finished job then never comes without its reading.
      const papers = await q(`select d.id, d.title, d.no_ai, j.status, case when j.status = 'failed' and j.created_at > now() - interval '1 day' then j.message end as failed, (select count(*)::int from pages p where p.document_id = d.id and p.how not in ('scan', 'font')) as ready
        from documents d left join lateral (select status, message, created_at from jobs where document_id = d.id and kind = 'order' order by created_at desc, id limit 1) j on true where d.matter_id = $1 order by d.created_at desc, d.id`, [m]);
      return { ai: !!this.ai, allowed: c.ai_allowed, papers, readings: (await this.findings.orders(q, me, m)).filter((r) => r.state === "new") };
    });
  }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("documents/:doc/order") @HttpCode(200)
  async read(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) {
    await this.db.as(me, async (q) => {
      const c = await this.matter(q, m), [x] = await q("select title, no_ai, exists (select 1 from pages p where p.document_id = documents.id and p.how not in ('scan', 'font')) as ready from documents where id = $1 and matter_id = $2", [id(d), m]);
      if (!x) throw new NotFoundException("Not found.");
      if (!this.ai) throw new BadRequestException("AI is not set up on this server.");
      if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case."); await spend(q);
      if (x.no_ai) throw new ForbiddenException("This paper is kept from AI.");
      if (c.status !== "open") throw new BadRequestException("This case is closed. Reopen it first.");
      if (!x.ready) throw new BadRequestException("This paper's pages are not read yet. Read them first.");
      if (!(await q("insert into jobs (firm_id, matter_id, document_id, kind, requested_by) values ($1,$2,$3,'order',$4) on conflict do nothing returning id", [me.firmId, m, d, me.userId])).length) throw new BadRequestException("This paper is already being read.");
      await audit(q, me, "order.asked", { matterId: m, entityId: d, detail: { title: x.title } });
    });
    this.jobs.kick();
    return {};
  }
  private async review(q: Q, me: Session, m: string, r: string, state: "confirmed" | "dismissed") {
    const [x] = await q("select d.title from order_readings r join documents d on d.id = r.document_id where r.id = $1 and r.matter_id = $2", [id(r), id(m)]); if (!x) throw new NotFoundException("Not found.");
    if (!(await q("update order_readings set state = $2, reviewed_by = $3, reviewed_at = now() where id = $1 and state = 'new' returning id", [r, state, me.userId])).length) throw new BadRequestException("Someone has already dealt with this. Reload the page.");
    await audit(q, me, `order.${state}`, { matterId: m, entityId: r, detail: { title: x.title } });
  }
  /** Puts on the calendar what the person has checked, which may differ from what AI suggested. All of it, or none. */
  @Post("orders/:r/confirm") @HttpCode(200)
  confirm(@Me() me: Session, @Param("id") m: string, @Param("r") r: string, @Body() body: unknown) {
    const b = parse(z.object({ held: z.object({ date: DAY, result: text(4000).min(1, "Write what happened.") }).optional(), next: WHEN.optional() }).refine((x) => x.held || x.next, "Choose what to put on the calendar."), body);
    return this.db.as(me, async (q) => {
      if ((await this.matter(q, m)).status !== "open") throw new BadRequestException("This case is closed. Reopen it first.");
      await this.review(q, me, m, r, "confirmed");
      if (b.held) {
        const [{ early }] = await q("select $1::date > today_india() as early", [b.held.date]) as [any]; if (early) throw new BadRequestException("The date of the order has not come yet. Check it.");
        if (b.next && b.next.date <= b.held.date) throw new BadRequestException("The next date has to be after the date of the order.");
        const on = await q("select id, result from hearings where matter_id = $1 and on_date = $2 order by result <> '', at nulls last, id", [m, b.held.date]);
        if (on[0]?.result) throw new BadRequestException("What happened on that date is already entered. Change it in the list of hearings.");
        const h = on[0]?.id ?? await addHearing(q, me, m, { date: b.held.date });
        await q("update hearings set result = $2 where id = $1", [h, b.held.result]);
        await audit(q, me, "hearing.result", { matterId: m, entityId: h, detail: { date: b.held.date } });
      }
      if (b.next) {
        if ((await q("select 1 from hearings where matter_id = $1 and on_date = $2", [m, b.next.date])).length) throw new BadRequestException("The next date is already on the calendar. Turn it off here, or change it in the list of hearings.");
        await addHearing(q, me, m, b.next);
      }
      return {};
    });
  }
  @Post("orders/:r/dismiss") @HttpCode(200)
  dismiss(@Me() me: Session, @Param("id") m: string, @Param("r") r: string) { return this.db.as(me, async (q) => { await this.review(q, me, m, r, "dismissed"); return {}; }); }
}
