import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post, Query, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { Body as Text, STRATEGY } from "./analysis";
import { sendWord, SOURCES, standing } from "./chronology";
import { cited } from "./citations";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { id, Me, parse, Roles, Session, Takes } from "./http";
import { Jobs } from "./jobs";
import { spend } from "./usage";
import { strategyNote } from "./word";

const t = (n: number) => z.string().trim().max(n);
const FIELDS = z.object({ title: t(600).min(1, "Write something first."), text: t(4000), reply: t(4000), role: t(300), basis: z.enum(["ours", "theirs"]) }).partial();
/** What each kind of point has besides its title and text. */
const USES: Record<(typeof STRATEGY)[number], (keyof Text)[]> = { Strength: [], Weakness: ["reply"], Gap: ["reply"], Argument: ["reply"], Question: ["role", "basis"], Law: [] };
const pick = (type: (typeof STRATEGY)[number], b: Partial<Text>) => Object.fromEntries((["title", "text", ...USES[type]] as (keyof Text)[]).filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));
const KIND = ["strategy"] as const;

/** Help with thinking a case through. It is never a prediction, and nothing here goes into a draft or to a client. */
@Controller("matters/:id/strategy")
export class StrategyController {
  constructor(private db: Db, private findings: Findings, private jobs: Jobs, @Optional() @Inject(AI) private ai: Ai | null) {}
  private seen = new Map<string, number>();
  private async matter(q: Q, m: string) {
    const [r] = await q("select id, title, case_number, court, side, status, ai_allowed from matters where id = $1", [id(m)]);
    if (!r) throw new NotFoundException("Not found.");
    return r;
  }

  @Get()
  one(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m), s = await standing(q, m, "strategy"), items = await this.findings.load(q, me, m, KIND), k = `${me.userId}/${m}`, now = Date.now();
      if (items.length && now - (this.seen.get(k) ?? 0) > 600_000) { if (this.seen.size > 10_000) this.seen.clear(); this.seen.set(k, now); await audit(q, me, "strategy.viewed", { matterId: m }); }
      return { ...c, ai: !!this.ai, ...s, items: items.map((i) => ({ ...i, judgments: cited({ k: "para", text: [i.body.title, i.body.text, i.body.reply].filter(Boolean).join("\n") }, c.title) })), documents: await q("select d.id, d.title, (select count(*)::int from pages p where p.document_id = d.id) as pages from documents d where d.matter_id = $1 order by d.created_at, d.id", [m]) };
    });
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("run") @HttpCode(200)
  async run(@Me() me: Session, @Param("id") m: string) {
    await this.db.as(me, async (q) => {
      const c = await this.matter(q, m);
      if (!this.ai) throw new BadRequestException("AI is not set up on this server.");
      if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case.");
      if (!c.side.trim()) throw new BadRequestException("Write which side you act for first, in the case details on the Overview page."); await spend(q);
      if (!(await q("insert into jobs (firm_id, matter_id, kind, requested_by) values ($1,$2,'strategy',$3) on conflict do nothing returning id", [me.firmId, m, me.userId])).length) throw new BadRequestException("AI is already working on the strategy of this case.");
    });
    this.jobs.kick();
    return {};
  }

  @Roles("partner", "senior", "junior") @Post("entries")
  add(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(FIELDS.required({ title: true }).extend({ type: z.enum(STRATEGY), sources: SOURCES.default([]) }), body);
    return this.db.as(me, async (q) => {
      await this.matter(q, m); await this.findings.mustBeThere(q, me, m, b.sources);
      await this.findings.add(q, me, m, "person", [{ kind: "strategy", body: { type: b.type, ...(b.type === "Question" && { basis: "theirs" }), text: "", ...pick(b.type, b) } as Text, sources: b.sources }]);
      await audit(q, me, "strategy.added", { matterId: m, detail: { type: b.type } });
      return {};
    });
  }

  /** Accept, reject, put back, or edit. Editing accepts it too, and keeps what the AI first wrote. */
  @Roles("partner", "senior", "junior") @Patch("entries/:entry")
  change(@Me() me: Session, @Param("id") m: string, @Param("entry") e: string, @Body() body: unknown) {
    const { state, sources, ...b } = parse(FIELDS.extend({ state: z.enum(["new", "accepted", "rejected"]).optional(), sources: SOURCES.optional() }), body);
    return this.db.as(me, async (q) => {
      await this.matter(q, m); if (sources) await this.findings.mustBeThere(q, me, m, sources);
      const n = await this.findings.cites(q, m, id(e), KIND); if (sources && n + sources.length > 12) throw new BadRequestException("This entry has enough sources.");
      const edit = Object.keys(b).length > 0; await this.findings.change(q, me, m, e, (old) => (edit ? { ...old, ...pick(old.type as (typeof STRATEGY)[number], b) } : null), state);
      if (sources) await this.findings.cite(q, me, m, e, sources, n);
      await audit(q, me, "strategy.reviewed", { matterId: m, entityId: e, detail: { state: state ?? "accepted", edited: edit } });
      return {};
    });
  }

  /** A note for the office. Rejected points are never in it. */
  @Takes() @Get("word")
  async word(@Me() me: Session, @Param("id") m: string, @Query("unreviewed") unreviewed: string, @Res() res: Response) {
    const { c, items } = await this.db.as(me, async (q) => {
      const c = await this.matter(q, m), items = (await this.findings.load(q, me, m, KIND)).filter((i) => i.state === "accepted" || (i.state === "new" && unreviewed === "1"));
      await audit(q, me, "strategy.exported", { matterId: m, detail: { unreviewed: unreviewed === "1" } });
      return { c, items };
    });
    sendWord(res, `Case strategy - ${c.title}`, strategyNote(c, items));
  }
}
