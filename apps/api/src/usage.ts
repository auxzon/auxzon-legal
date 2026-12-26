import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch } from "@nestjs/common";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { audit, Db, Q } from "./db";
import { Fresh, id, Me, parse, Roles, Session } from "./http";

export const SPENT = "Your firm has used this month's AI allowance. AI work starts again next month, or when Auxzon raises the allowance. Everything else keeps working.";
/** Asked before AI work is added. The database refuses it too. */
export async function spend(q: Q) { if (!(await q("select ai_open() as ok"))[0].ok) throw new ForbiddenException(SPENT); }

const KINDS = ["transcribe", "chronology", "answer", "draft", "order", "update", "summary", "clauses", "check", "strategy", "research", "notes", "translate", "dictate", "digest"] as const;
type Month = { month: string } & Record<(typeof KINDS)[number], number>;

/** What the firm's partners see of their own use. */
@Controller("usage")
export class UsageController {
  constructor(private db: Db, @Optional() @Inject(AI) private ai: Ai | null) {}
  @Roles("partner") @Get()
  mine(@Me() me: Session) {
    return this.db.as(me, async (q) => {
      const [n] = await q("select ai_percent() as percent, india_month(now())::text as month"), rows = await q<{ month: string; kind: (typeof KINDS)[number]; n: number }>("select month::text, kind, n from my_ai_months()");
      const months = new Map<string, Month>(), at = (m: string) => months.get(m) ?? (months.set(m, { month: m, ...Object.fromEntries(KINDS.map((k) => [k, 0])) } as Month), months.get(m)!);
      at(n.month); for (const r of rows) at(r.month)[r.kind] = r.n;
      const [plan] = await q("select plan, plan_until::text as until, not support and coalesce(plan_until < today_india(), false) as ended, support, seats, renews, (select count(*)::int from users where active) as people, (select count(*)::int from email_tokens where used_at is null and expires_at > now()) as invited from firms"), [room] = await q("select used, most from my_storage()");
      return { plan, storage: room && { used: Number(room.used), most: Number(room.most) }, ai: !!this.ai, percent: n.percent, months: [...months.values()] };
    });
  }
}

/** For our support team: each firm's plan, use and allowance. No case, paper or person is named. */
@Controller("support/firms")
export class FirmsController {
  constructor(private db: Db) {}
  private staff(me: Session) { if (!me.staff) throw new NotFoundException("Not found."); }
  @Get()
  async list(@Me() me: Session) {
    this.staff(me); const usd = (v: string) => Number(v) / 1e6;
    const [firms, paying] = await this.db.identity(async (q) => [await q("select *, plan_until::text as plan_until from firms_usage($1)", [me.userId]), new Map((await q("select * from firms_paying($1)", [me.userId])).map((p) => [p.firm_id, p.status]))] as const);
    return firms.map((f: any) => ({ ...f, paying: paying.get(f.id) ?? null, allowance: usd(f.allowance), spent: usd(f.spent), before: usd(f.before) }));
  }
  @Fresh() @Patch(":firm") @HttpCode(200)
  change(@Me() me: Session, @Param("firm") f: string, @Body() body: unknown) {
    this.staff(me);
    const b = parse(z.object({ allowance: z.number().min(0).max(10_000), plan: z.enum(["trial", "solo", "professional", "firm"]), until: z.iso.date().nullable(), seats: z.number().int().min(1).max(1000) }).partial().strict(), body), to = b.allowance === undefined ? null : Math.round(b.allowance * 1e6);
    return this.db.identity(async (q) => {
      const [old] = await q("select plan, plan_until::text as until, seats, allowance from set_plan($1,$2,$3,$4,$5,$6,$7)", [me.userId, id(f), b.plan ?? null, b.until !== undefined, b.until ?? null, b.seats ?? null, to])
        .catch((e) => { throw e.constraint === "trial_ends" ? new BadRequestException("A trial needs a last day.") : e; });
      if (!old) throw new NotFoundException("Not found.");
      const who = { firmId: f, userId: me.userId, ip: me.ip, support: me.name }, now = { plan: b.plan ?? old.plan, until: b.until === undefined ? old.until : b.until, seats: b.seats ?? old.seats };
      if (now.plan !== old.plan || now.until !== old.until || now.seats !== old.seats) await audit(q, who, "plan.changed", { detail: now });
      if (to !== null && to !== Number(old.allowance)) await audit(q, who, "ai.allowance", { detail: { change: to > Number(old.allowance) ? "raised" : "lowered" } });
      return {};
    });
  }
}
