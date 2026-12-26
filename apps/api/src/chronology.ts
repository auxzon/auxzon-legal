import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post, Query, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { cited } from "./citations";
import { BASIS, Body as Text, POINTS, realDate } from "./analysis";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { id, Me, parse, Roles, Session, Takes } from "./http";
import { Jobs } from "./jobs";
import { spend } from "./usage";
import { word } from "./word";

const t = (n: number) => z.string().trim().max(n);
const FIELDS = z.object({ date: t(10).refine((s) => !s || realDate(s), "Enter a real date."), text: t(4000).min(1, "Write something first."), basis: z.enum(BASIS), type: z.enum(POINTS), title: t(300).min(1), role: t(300), ours: t(2000), theirs: t(2000) }).partial();
export const SOURCES = z.array(z.object({ doc: z.string().uuid(), page: z.number().int().positive(), quote: t(1000) })).max(8);
const USES: Record<string, (keyof Text)[]> = { event: ["date", "text", "basis"], point: ["type", "title", "text"], party: ["text", "role"], dispute: ["text", "ours", "theirs"], summary: ["text"] };
const pick = (kind: string, b: Partial<Text>) => Object.fromEntries(USES[kind]!.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));

/** Where the last run stands, and what a new one would read. Asked before the entries: read the other way round, a run finishing in between would look done with its old entries. */
export async function standing(q: Q, m: string, kind: "chronology" | "strategy") {
  const [job] = await q("select status, done, total, message, created_at, finished_at from jobs where matter_id = $1 and kind = $2 order by created_at desc, id limit 1", [m, kind]);
  const [last] = await q("select max(created_at) as at from jobs where matter_id = $1 and kind = $2 and status = 'done'", [m, kind]);
  const [n] = await q(`select count(*) filter (where p.how not in ('scan','font') and not d.no_ai)::int as ready, count(*) filter (where p.how in ('scan','font'))::int as unread, count(distinct d.id) filter (where d.no_ai)::int as kept,
    coalesce(bool_or(greatest(p.updated_at, d.created_at) > $2) filter (where not d.no_ai and p.how not in ('scan','font')), false) as changed from pages p join documents d on d.id = p.document_id where d.matter_id = $1 and not d.own_draft`, [m, last.at ?? new Date(8.64e15 / 1000)]);
  return { job: job ?? null, ...n } as { job: any; ready: number; unread: number; kept: number; changed: boolean };
}
export function sendWord(res: Response, title: string, file: Buffer) {
  const name = `${title}.docx`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ");
  res.set({ "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`, "Cache-Control": "no-store" }).end(file);
}

@Controller("matters/:id/chronology")
export class ChronologyController {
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
      const c = await this.matter(q, m), s = await standing(q, m, "chronology"), k = `${me.userId}/${m}`, now = Date.now(), items = await this.findings.load(q, me, m);
      if (items.length && now - (this.seen.get(k) ?? 0) > 600_000) { if (this.seen.size > 10_000) this.seen.clear(); this.seen.set(k, now); await audit(q, me, "chronology.viewed", { matterId: m }); }
      return { ...c, ai: !!this.ai, ...s, items: items.map((i) => ({ ...i, judgments: cited({ k: "para", text: [i.body.title, i.body.text, i.body.ours, i.body.theirs].filter(Boolean).join("\n") }, c.title) })), documents: await q("select d.id, d.title, (select count(*)::int from pages p where p.document_id = d.id) as pages from documents d where d.matter_id = $1 order by d.created_at, d.id", [m]) };
    });
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("run") @HttpCode(200)
  async run(@Me() me: Session, @Param("id") m: string) {
    await this.db.as(me, async (q) => {
      const c = await this.matter(q, m);
      if (!this.ai) throw new BadRequestException("AI is not set up on this server.");
      if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case."); await spend(q);
      if (!(await q("insert into jobs (firm_id, matter_id, kind, requested_by) values ($1,$2,'chronology',$3) on conflict do nothing returning id", [me.firmId, m, me.userId])).length) throw new BadRequestException("A chronology is already being made for this case.");
    });
    this.jobs.kick();
    return {};
  }

  @Roles("partner", "senior", "junior") @Post("entries")
  add(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(FIELDS.required({ text: true }).extend({ kind: z.enum(["event", "point", "party", "dispute", "summary"]), sources: SOURCES.default([]) }), body);
    if (b.kind === "point" && !b.title) throw new BadRequestException("Give the point a title.");
    return this.db.as(me, async (q) => {
      await this.matter(q, m); await this.findings.mustBeThere(q, me, m, b.sources);
      const base = b.kind === "event" ? { date: "", basis: "unclear" } : b.kind === "point" ? { type: "Weakness" } : {};
      await this.findings.add(q, me, m, "person", [{ kind: b.kind, body: { ...base, ...pick(b.kind, b) } as Text, sources: b.sources }]);
      await audit(q, me, "chronology.added", { matterId: m, detail: { kind: b.kind } });
      return {};
    });
  }

  /** Accept, reject, put back, or edit. Editing accepts it too, and keeps what the AI first wrote. */
  @Roles("partner", "senior", "junior") @Patch("entries/:entry")
  change(@Me() me: Session, @Param("id") m: string, @Param("entry") e: string, @Body() body: unknown) {
    const { state, sources, ...b } = parse(FIELDS.extend({ state: z.enum(["new", "accepted", "rejected"]).optional(), sources: SOURCES.optional() }), body);
    return this.db.as(me, async (q) => {
      await this.matter(q, m); if (sources) await this.findings.mustBeThere(q, me, m, sources);
      const n = await this.findings.cites(q, m, id(e)); if (sources && n + sources.length > 12) throw new BadRequestException("This entry has enough sources.");
      const edit = Object.keys(b).length > 0, kind = await this.findings.change(q, me, m, e, (old, k) => (edit ? { ...old, ...pick(k, b) } : null), state);
      if (sources) await this.findings.cite(q, me, m, e, sources, n);
      await audit(q, me, "chronology.reviewed", { matterId: m, entityId: e, detail: { kind, state: state ?? "accepted", edited: edit } });
      return {};
    });
  }

  /** The list of dates for use outside, or a full note for the office. Rejected entries are never in it. */
  @Takes() @Get("word")
  async word(@Me() me: Session, @Param("id") m: string, @Query("full") full: string, @Query("unreviewed") unreviewed: string, @Res() res: Response) {
    const { c, items } = await this.db.as(me, async (q) => {
      const c = await this.matter(q, m), items = (await this.findings.load(q, me, m)).filter((i) => i.state === "accepted" || (i.state === "new" && unreviewed === "1"));
      await audit(q, me, "chronology.exported", { matterId: m, detail: { full: full === "1", unreviewed: unreviewed === "1" } });
      return { c, items };
    });
    // A list of dates may go to the other side, so nothing resting on a confidential paper is in it.
    const file = word(c, full === "1" ? items : items.filter((i) => i.kind === "event" && !i.held && !i.sources.some((s) => s.doNotQuote)), full === "1");
    sendWord(res, `${full === "1" ? "Case note" : "Chronology"} - ${c.title}`, file);
  }
}
