import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Ai, AI } from "./ai";
import type { Line } from "./analysis";
import { cited } from "./citations";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { id, Me, parse, Roles, Session } from "./http";
import { Jobs } from "./jobs";
import { spend } from "./usage";
import { search } from "./search";

const MOST = 100;

@Controller("matters/:id")
export class QuestionsController {
  constructor(private db: Db, private findings: Findings, private jobs: Jobs, @Optional() @Inject(AI) private ai: Ai | null) {}
  private async matter(q: Q, m: string) {
    const [r] = await q("select id, title, case_number, court, ai_allowed from matters where id = $1", [id(m)]);
    if (!r) throw new NotFoundException("Not found.");
    return r;
  }
  private counts(q: Q, m: string) {
    return q(`select count(*) filter (where p.how not in ('scan','font') and not d.no_ai)::int as ready, count(*) filter (where p.how in ('scan','font'))::int as unread, count(distinct d.id) filter (where d.no_ai)::int as kept,
      max(greatest(p.updated_at, d.created_at)) filter (where not d.no_ai and p.how not in ('scan','font')) as changed from pages p join documents d on d.id = p.document_id where d.matter_id = $1 and not d.own_draft`, [m]).then(([r]) => r);
  }
  private async start(q: Q, me: Session, m: string, question: string) {
    const c = await this.matter(q, m);
    if (!this.ai) throw new BadRequestException("AI is not set up on this server.");
    if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case."); await spend(q);
    return q("insert into jobs (firm_id, matter_id, question_id, kind, requested_by) values ($1,$2,$3,'answer',$4) on conflict do nothing returning id", [me.firmId, m, question, me.userId]);
  }

  /** Saved questions, newest first. */
  @Get("questions")
  list(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m), { changed, ...n } = await this.counts(q, m);
      // The job is read in the same statement as the answer, so a finished job never comes with an old answer.
      const rows = await q(`select x.id, x.body, x.answer, x.pages_read, x.pages_total, x.withdrawn, x.asked_by, x.created_at, x.answered_at, u.name, j.status, j.message
        from questions x join users u on u.id = x.asked_by left join lateral (select status, message from jobs where question_id = x.id order by created_at desc, id limit 1) j on true
        where x.matter_id = $1 order by x.created_at desc limit ${MOST + 1}`, [m]);
      const shown = rows.slice(0, MOST), k = shown.length ? await this.findings.key(q, me, m) : null, src = await this.findings.answerSources(q, me, m, shown.map((r) => r.id));
      return { ...c, ai: !!this.ai, ...n, more: rows.length > MOST, questions: shown.map((r) => ({
        id: r.id, question: k!.openText(`q/${r.id}`, r.body), by: r.name, mine: r.asked_by === me.userId, at: r.created_at, answeredAt: r.answered_at, status: r.status, message: r.message, withdrawn: r.withdrawn,
        read: r.pages_read, total: r.pages_total, old: !!r.answered_at && !!changed && changed > r.answered_at,
        lines: r.answer && (JSON.parse(k!.openText(`a/${r.id}`, r.answer)) as Omit<Line, "sources">[]).map((l, i) => ({ ...l, judgments: cited({ k: "para", text: l.text }, c.title), sources: src.get(`${r.id}/${i}`) ?? [] })),
      })) };
    });
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("questions")
  async ask(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const { question } = parse(z.object({ question: z.string().trim().min(3, "Write a question first.").max(1000) }), body), x = randomUUID();
    await this.db.as(me, async (q) => {
      const c = await this.matter(q, m);
      if (!this.ai) throw new BadRequestException("AI is not set up on this server.");
      if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case."); await spend(q);
      if (!(await this.counts(q, m)).ready) throw new BadRequestException("There is no text to answer from yet. Add papers, or read the scanned pages first.");
      const k = await this.findings.key(q, me, m);
      await q("insert into questions (id, firm_id, matter_id, body, asked_by) values ($1,$2,$3,$4,$5)", [x, me.firmId, m, k.sealText(`q/${x}`, question), me.userId]);
      await this.start(q, me, m, x);
      await audit(q, me, "question.asked", { matterId: m, entityId: x });
    });
    this.jobs.kick();
    return { id: x };
  }
  /** The same question again, for example after papers were added. The earlier answer stays until the new one is ready. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("questions/:q/again") @HttpCode(200)
  async again(@Me() me: Session, @Param("id") m: string, @Param("q") x: string) {
    await this.db.as(me, async (q) => {
      if (!(await q("select 1 from questions where id = $1 and matter_id = $2", [id(x), id(m)])).length) throw new NotFoundException("Not found.");
      if (!(await this.start(q, me, m, x)).length) throw new BadRequestException("This question is already being answered.");
      await audit(q, me, "question.asked", { matterId: m, entityId: x });
    });
    this.jobs.kick();
    return {};
  }
  @Delete("questions/:q")
  remove(@Me() me: Session, @Param("id") m: string, @Param("q") x: string) {
    return this.db.as(me, async (q) => {
      if (!(await q("select 1 from questions where id = $1 and matter_id = $2", [id(x), id(m)])).length) throw new NotFoundException("Not found.");
      if (!(await q("delete from questions where id = $1 returning id", [x])).length) throw new ForbiddenException("Only the person who asked, a partner or a senior advocate can delete this.");
      await audit(q, me, "question.deleted", { matterId: m, entityId: x });
      return {};
    });
  }

  /** Words in the case's papers. Nothing is sent to AI. A POST, so that what is searched for stays out of address logs. */
  @Throttle({ default: { limit: 40, ttl: 60_000 } }) @Post("search") @HttpCode(200)
  find(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const { words } = parse(z.object({ words: z.string().trim().min(2, "Write at least two letters.").max(200) }), body);
    return this.db.as(me, async (q) => {
      await this.matter(q, m);
      const docs = await this.findings.papers(q, me, m), title = new Map(docs.map((d) => [d.id, d.title])), pages = docs.flatMap((d) => d.pages.map((p) => ({ doc: d.id, ...p })));
      const { hits, total } = search(pages, words);
      await audit(q, me, "case.searched", { matterId: m });
      return { total, unread: docs.reduce((n, d) => n + d.unread, 0), hits: hits.map((h) => ({ ...h, title: title.get(h.doc) })) };
    });
  }
}
