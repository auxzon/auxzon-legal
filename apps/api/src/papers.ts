import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { bytes, ReviewLine } from "./analysis";
import { cited } from "./citations";
import { differences } from "./compare";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { id, Me, parse, Roles, Session } from "./http";
import { Jobs } from "./jobs";
import { ANSWERS, KINDS, LABEL } from "./outlines";
import { spend } from "./usage";

type Kind = "summary" | "clauses" | "check";
/** What one paper is and says, the clauses of an agreement to look at, and what differs between two papers. */
@Controller("matters/:id")
export class PapersController {
  constructor(private db: Db, private findings: Findings, private jobs: Jobs, @Optional() @Inject(AI) private ai: Ai | null) {}
  /** The case, if it is there for this person and AI may work on it. */
  private async may(q: Q, m: string) {
    const [c] = await q("select status, ai_allowed from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found.");
    if (!this.ai) throw new BadRequestException("AI is not set up on this server.");
    if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case."); await spend(q);
    if (c.status !== "open") throw new BadRequestException("This case is closed. Reopen it first.");
  }

  @Get("documents/:doc/reviews")
  one(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) {
    return this.db.as(me, async (q) => {
      const [x] = await q("select d.id, m.title from documents d join matters m on m.id = d.matter_id where d.id = $1 and d.matter_id = $2", [id(d), id(m)]); if (!x) throw new NotFoundException("Not found.");
      // Jobs first: a finished job then never comes without its result.
      const jobs = await q("select distinct on (kind) kind, status, done, total, message, created_at from jobs where document_id = $1 and kind in ('summary', 'clauses', 'check') order by kind, created_at desc, id", [d]);
      const all = await this.findings.reviews(q, me, m, d), of = (k: Kind) => { const r = all.find((y) => y.kind === k), j = jobs.find((y) => y.kind === k);
        return { job: j ? { status: j.status, done: j.done, total: j.total, message: j.message } : null, made: r ? { ...r, look: r.look && { ...r.look, as: LABEL[r.look.as as (typeof KINDS)[number]] }, lines: r.lines.map((l: ReviewLine) => ({ ...l, judgments: l.k === "judgment" ? [l.text] : cited({ k: "para", text: [l.title, l.text, l.ask].filter(Boolean).join("\n") }, x.title) })) } : null }; };
      return { summary: of("summary"), clauses: of("clauses"), check: of("check") };
    });
  }
  private async ask(me: Session, m: string, d: string, kind: Kind, look?: { as: string; answers?: string }) {
    await this.db.as(me, async (q) => {
      await this.may(q, m); const [x] = await q("select title, no_ai, exists (select 1 from pages p where p.document_id = documents.id and p.how not in ('scan', 'font')) as ready from documents where id = $1 and matter_id = $2", [id(d), m]);
      if (!x) throw new NotFoundException("Not found."); if (x.no_ai) throw new ForbiddenException("This paper is kept from AI.");
      if (!x.ready) throw new BadRequestException("This paper's pages are not read yet. Read them first.");
      if (look?.answers) { const [y] = await q("select d.title, d.no_ai, count(p.n)::int as pages, count(p.n) filter (where p.how in ('scan','font'))::int as unread from documents d left join pages p on p.document_id = d.id where d.id = $1 and d.matter_id = $2 and d.id <> $3 group by d.id", [look.answers, m, d]);
        if (!y) throw new BadRequestException("Choose the paper that the draft answers."); if (y.no_ai) throw new BadRequestException(`${y.title} is kept from AI, so it cannot be used.`); if (!y.pages || y.unread) throw new BadRequestException(`${y.title} has pages that are not read yet. Read them first.`); }
      if (!(await q("insert into jobs (firm_id, matter_id, document_id, kind, requested_by, check_as, check_answers) values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning id", [me.firmId, m, d, kind, me.userId, look?.as ?? null, look?.answers ?? null])).length) throw new BadRequestException("AI is already working on this paper. Try again when it has finished.");
      if (look) await q("update documents set own_draft = true where id = $1", [d]); // from here on it is not evidence
      await audit(q, me, `paper.${kind}_asked`, { matterId: m, entityId: d, detail: { title: x.title } });
    });
    this.jobs.kick();
    return {};
  }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("documents/:doc/summary") @HttpCode(200)
  summary(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) { return this.ask(me, m, d, "summary"); }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("documents/:doc/clauses") @HttpCode(200)
  clauses(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) { return this.ask(me, m, d, "clauses"); }
  /** A draft written elsewhere, against what the team has accepted and the paper it answers. The file itself is never changed. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("documents/:doc/check") @HttpCode(200)
  check(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Body() body: unknown) {
    const b = parse(z.object({ as: z.enum(KINDS), answers: z.string().uuid().optional() }), body), need = ANSWERS[b.as];
    if (need && !b.answers) throw new BadRequestException(`Choose the ${need} being answered.`);
    return this.ask(me, m, d, "check", { as: b.as, answers: need && b.answers });
  }

  /** Every paper that has been read and has no summary yet. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("summaries") @HttpCode(200)
  async all(@Me() me: Session, @Param("id") m: string) {
    const n = await this.db.as(me, async (q) => {
      await this.may(q, m);
      const got = await q(`insert into jobs (firm_id, matter_id, document_id, kind, requested_by) select d.firm_id, d.matter_id, d.id, 'summary', $2 from documents d where d.matter_id = $1 and not d.no_ai and not d.own_draft
        and exists (select 1 from pages p where p.document_id = d.id and p.how not in ('scan', 'font')) and not exists (select 1 from paper_reviews r where r.document_id = d.id and r.kind = 'summary') order by d.created_at, d.id on conflict do nothing returning id`, [m, me.userId]);
      if (got.length) await audit(q, me, "paper.summaries_asked", { matterId: m, detail: { count: got.length } });
      return got.length;
    });
    this.jobs.kick();
    return { started: n };
  }

  private async review(q: Q, m: string, r: string) { const [x] = await q("select r.kind, d.title from paper_reviews r join documents d on d.id = r.document_id where r.id = $1 and r.matter_id = $2", [id(r), id(m)]); if (!x) throw new NotFoundException("Not found. AI may have written a new one. Reload the page."); return x; }
  /** An advocate says that they compared it with the paper. */
  @Roles("partner", "senior", "junior") @Post("reviews/:r/checked") @HttpCode(200)
  checked(@Me() me: Session, @Param("id") m: string, @Param("r") r: string) {
    return this.db.as(me, async (q) => {
      const x = await this.review(q, m, r); if (!(await q("update paper_reviews set state = 'checked', checked_by = $2, checked_at = now() where id = $1 and state = 'new' returning id", [r, me.userId])).length) throw new BadRequestException("Someone has already checked this. Reload the page.");
      await audit(q, me, `paper.${x.kind}_checked`, { matterId: m, entityId: r, detail: { title: x.title } }); return {};
    });
  }
  @Roles("partner", "senior", "junior") @Delete("reviews/:r")
  remove(@Me() me: Session, @Param("id") m: string, @Param("r") r: string) {
    return this.db.as(me, async (q) => { const x = await this.review(q, m, r); await q("delete from paper_reviews where id = $1", [r]); await audit(q, me, `paper.${x.kind}_deleted`, { matterId: m, entityId: r, detail: { title: x.title } }); return {}; });
  }

  /** Two papers of the same case, word for word. Nothing is sent to AI. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Get("compare")
  async compare(@Me() me: Session, @Param("id") m: string, @Query("a") a?: string, @Query("b") b?: string) {
    if (!a || !b) throw new BadRequestException("Choose two papers."); if (id(a) === id(b)) throw new BadRequestException("Choose two different papers.");
    const [x, y] = await this.db.as(me, async (q) => {
      if (!(await q("select 1 from matters where id = $1", [id(m)])).length) throw new NotFoundException("Not found.");
      const all = await this.findings.papers(q, me, m, [a, b]), x = all.find((d) => d.id === a), y = all.find((d) => d.id === b); if (!x || !y) throw new NotFoundException("Not found.");
      await audit(q, me, "papers.compared", { matterId: m, entityId: a, detail: { title: x.title, with: y.title } });
      return [x, y];
    });
    for (const d of [x, y]) if (!d.pages.length) throw new BadRequestException(`No page of ${d.title} has been read yet. Read it first.`);
    if (bytes([x, y]) > 3_000_000) throw new BadRequestException("These papers are too long to compare here.");
    const r = differences(x.pages, y.pages), about = (d: typeof x) => ({ id: d.id, title: d.title, unread: d.unread, unchecked: d.unchecked });
    // Two long papers that have nothing in common have no differences worth listing.
    const apart = r.same < 0.1 && r.changes.reduce((n, c) => n + c.before.length + c.after.length, 0) > 3000;
    return { a: about(x), b: about(y), same: r.same, apart, changes: apart ? [] : r.changes };
  }
}
