import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch } from "@nestjs/common";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { audit, Db, Q } from "./db";
import { Fresh, id, Me, parse, Roles, Session } from "./http";

export const SPENT = "Your firm has used this month's AI allowance. AI work starts again next month, or when Auxzon raises the allowance. Everything else keeps working.";
/** Asked before AI work is added. The database refuses it too. */
export async function spend(q: Q) { if (!(await q("select ai_open() as ok"))[0].ok) throw new ForbiddenException(SPENT); }

const KINDS = ["transcribe", "chronology", "answer", "draft", "order", "update"] as const;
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
      return { ai: !!this.ai, percent: n.percent, months: [...months.values()] };
    });
  }
}

/** For our support team: each firm's use and allowance. No case, paper or person is named. */
@Controller("support/firms")
export class FirmsController {
  constructor(private db: Db) {}
  private staff(me: Session) { if (!me.staff) throw new NotFoundException("Not found."); }
  @Get()
  async list(@Me() me: Session) {
    this.staff(me); const usd = (v: string) => Number(v) / 1e6;
    return (await this.db.identity((q) => q("select * from firms_usage($1)", [me.userId]))).map((f: any) => ({ ...f, allowance: usd(f.allowance), spent: usd(f.spent), before: usd(f.before) }));
  }
  @Fresh() @Patch(":firm") @HttpCode(200)
  change(@Me() me: Session, @Param("firm") f: string, @Body() body: unknown) {
    this.staff(me); const { allowance } = parse(z.object({ allowance: z.number().min(0).max(10_000) }).strict(), body), to = Math.round(allowance * 1e6);
    return this.db.identity(async (q) => {
      const [{ old }] = await q("select set_allowance($1,$2,$3) as old", [me.userId, id(f), to]); if (old === null) throw new NotFoundException("Not found.");
      await audit(q, { firmId: f, userId: me.userId, ip: me.ip, support: me.name }, "ai.allowance", { detail: { change: to > Number(old) ? "raised" : to < Number(old) ? "lowered" : "kept" } });
      return {};
    });
  }
}
