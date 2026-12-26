import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { z } from "zod";
import { audit, Db, Q } from "./db";
import { DAY, text } from "./hearings";
import { id, Me, parse, Session } from "./http";

const FIELDS = z.object({ what: text(200).min(1, "Say what has to be filed."), due: DAY, basis: text(500).default(""), count: z.object({ from: DAY, span: z.number().int().min(1).max(1000), unit: z.enum(["days", "months"]) }).nullable().default(null), checked: z.boolean().default(false) });
const ROW = `t.id, t.matter_id, t.what, t.due::text as due, t.basis, t.start_on::text as "from", t.span, t.unit, t.done_on::text as done, c.name as confirmed_by, t.confirmed_at, u.name as by, t.done_on is null and t.due < today_india() as late`;
const JOINS = "deadlines t join users u on u.id = t.created_by left join users c on c.id = t.confirmed_by";
const lawyer = (me: Session) => ["partner", "senior", "junior"].includes(me.role), CHANGED = "Someone changed this after you opened it. Reload the page and read it again.";

/** Last days for filing. The app only adds up days. Which period applies is for an advocate, who confirms each date. */
@Controller()
export class DeadlinesController {
  constructor(private db: Db) {}
  private async one(q: Q, m: string, d: string) { const [r] = await q(`select ${ROW} from ${JOINS} where t.id = $1 and t.matter_id = $2`, [id(d), id(m)]); if (!r) throw new NotFoundException("Not found."); return r; }
  private async confirm(q: Q, me: Session, m: string, d: string, due: string, what: string) {
    if (!lawyer(me)) throw new ForbiddenException("Only an advocate can confirm a filing date.");
    if (!(await q("select confirm_deadline($1,$2,$3) as ok", [d, due, what]))[0].ok) throw new ConflictException(CHANGED);
    await audit(q, me, "deadline.confirmed", { matterId: m, entityId: d, detail: { date: due } });
  }

  /** Everything still to be filed, in the open cases of this person. */
  @Get("deadlines")
  open(@Me() me: Session) { return this.db.as(me, (q) => q(`select ${ROW}, m.title, m.case_number, m.court from ${JOINS} join matters m on m.id = t.matter_id where t.done_on is null and m.status = 'open' order by t.due, m.title, t.id limit 500`)); }

  @Get("matters/:id/deadlines")
  of(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => { if (!(await q("select 1 from matters where id = $1", [id(m)])).length) throw new NotFoundException("Not found."); return q(`select ${ROW} from ${JOINS} where t.matter_id = $1 order by t.done_on is not null, case when t.done_on is null then t.due end, t.done_on desc, t.id`, [m]); });
  }
  @Post("matters/:id/deadlines")
  add(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(FIELDS, body);
    return this.db.as(me, async (q) => {
      const [c] = await q("select status from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found."); if (c.status !== "open") throw new BadRequestException("This case is closed. Reopen it to add a date.");
      const [r] = await q("insert into deadlines (firm_id, matter_id, what, due, basis, start_on, span, unit, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id", [me.firmId, m, b.what, b.due, b.basis, b.count?.from ?? null, b.count?.span ?? null, b.count?.unit ?? null, me.userId]);
      await audit(q, me, "deadline.added", { matterId: m, entityId: r.id, detail: { date: b.due } }); if (b.checked) await this.confirm(q, me, m, r.id, b.due, b.what); return { id: r.id };
    });
  }
  @Patch("matters/:id/deadlines/:d")
  change(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Body() body: unknown) {
    const b = parse(FIELDS, body);
    return this.db.as(me, async (q) => {
      const old = await this.one(q, m, d); if (old.done) throw new BadRequestException("This is marked as filed. Open it again before you change it.");
      await q("update deadlines set what = $2, due = $3, basis = $4, start_on = $5, span = $6, unit = $7 where id = $1", [d, b.what, b.due, b.basis, b.count?.from ?? null, b.count?.span ?? null, b.count?.unit ?? null]);
      await audit(q, me, "deadline.changed", { matterId: m, entityId: d, detail: { date: b.due, ...(b.due !== old.due && { was: old.due }) } }); if (b.checked) await this.confirm(q, me, m, d, b.due, b.what); return {};
    });
  }
  /** Goes with what the person saw, so that nobody confirms a date that was changed a moment ago. */
  @Post("matters/:id/deadlines/:d/confirm") @HttpCode(200)
  check(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Body() body: unknown) {
    const b = parse(z.object({ due: DAY, what: text(200) }), body);
    return this.db.as(me, async (q) => { await this.one(q, m, d); await this.confirm(q, me, m, d, b.due, b.what); return {}; });
  }
  /** The day it was filed, or nothing to open it again. */
  @Post("matters/:id/deadlines/:d/done") @HttpCode(200)
  done(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Body() body: unknown) {
    const { on } = parse(z.object({ on: DAY.nullable() }), body);
    return this.db.as(me, async (q) => {
      await this.one(q, m, d); if (on && !(await q("select $1::date <= today_india() as ok", [on]))[0].ok) throw new BadRequestException("The day of filing cannot be in the future.");
      await q("update deadlines set done_on = $2 where id = $1", [d, on]); await audit(q, me, on ? "deadline.done" : "deadline.reopened", { matterId: m, entityId: d, detail: on ? { date: on } : {} }); return {};
    });
  }
  @Delete("matters/:id/deadlines/:d")
  remove(@Me() me: Session, @Param("id") m: string, @Param("d") d: string) {
    return this.db.as(me, async (q) => {
      const old = await this.one(q, m, d); if (!lawyer(me)) throw new ForbiddenException("Only an advocate can remove a filing date.");
      await q("delete from deadlines where id = $1", [d]); await audit(q, me, "deadline.deleted", { matterId: m, entityId: d, detail: { date: old.due } }); return {};
    });
  }
}
