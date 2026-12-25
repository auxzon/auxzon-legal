import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Optional, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Ai, AI } from "./ai";
import type { LawLine } from "./analysis";
import { Authorities, line } from "./authorities";
import { cited } from "./citations";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Roles, Session } from "./http";
import { Jobs } from "./jobs";
import { namesIn } from "./knowledge";
import { find } from "./quotes";
import { spend } from "./usage";
import { Vault } from "./vault";

/** An answer as it is stored. `doc` is the id of a file in the library, and `title` keeps its name in case the file goes. */
export type Kept = Omit<LawLine, "sources"> & { sources: { doc: string; title: string; page: number; quote: string }[] };
const MOST = 100;

/** Questions of law, answered from the firm's library and nothing else. Only the person who asked sees them. */
@Controller("research")
export class ResearchController {
  constructor(private db: Db, private vault: Vault, private shelf: Authorities, private jobs: Jobs, @Optional() @Inject(AI) private ai: Ai | null) {}
  private async start(q: Q, me: Session, x: string) {
    if (!this.ai) throw new BadRequestException("AI is not set up on this server."); await spend(q);
    if (!(await q("select 1 from authority_pages where how not in ('scan', 'font') limit 1")).length) throw new BadRequestException("The library has no text to answer from yet. Add judgments and Acts first.");
    return q("insert into jobs (firm_id, research_id, kind, requested_by) values ($1,$2,'research',$3) on conflict do nothing returning id", [me.firmId, x, me.userId]);
  }

  @Get()
  async list(@Me() me: Session) {
    const { rows, items, mine } = await this.db.as(me, async (q) => ({ items: await this.shelf.list(q, me), mine: (await q("select count(*)::int as n from research"))[0].n as number,
      rows: await q(`select x.id, x.body, x.answer, x.pages_read, x.pages_total, x.created_at, x.answered_at, j.status, j.message from research x
        left join lateral (select status, message from jobs where research_id = x.id order by created_at desc, id limit 1) j on true order by x.created_at desc limit ${MOST}`) }));
    const answers = new Map(rows.filter((r) => r.answer).map((r) => [r.id as string, JSON.parse(this.vault.openResearch(me.firmId, r.id, r.answer, true)) as Kept[]])), at = new Map(items.map((x) => [x.id, x]));
    // Every passage is looked for on its page again now, not when the answer was written.
    const need = new Map<string, Set<number>>(); for (const a of answers.values()) for (const l of a) for (const s of l.sources) need.set(s.doc, (need.get(s.doc) ?? new Set()).add(s.page));
    const pages = new Map<string, { text: string; how: string }>(); for await (const p of this.shelf.read(me, items.filter((x) => need.has(x.id)), need)) pages.set(`${p.item.id}#${p.n}`, p);
    const newest = items.reduce((t, x) => Math.max(t, +x.at), 0);
    return { ai: !!this.ai, files: items.length, ready: items.reduce((n, x) => n + x.pages - x.unread, 0), unread: items.reduce((n, x) => n + x.unread, 0), more: mine > MOST, questions: rows.map((r) => ({
      id: r.id, question: this.vault.openResearch(me.firmId, r.id, r.body), at: r.created_at, answeredAt: r.answered_at, status: r.status, message: r.message, read: r.pages_read, total: r.pages_total, old: !!r.answered_at && newest > +r.answered_at,
      lines: answers.get(r.id)?.map((l) => ({ kind: l.kind, text: l.text, judgments: cited({ k: "para", text: l.text }, ""), sources: l.sources.map((s) => {
        const x = at.get(s.doc), p = pages.get(`${s.doc}#${s.page}`);
        return { doc: s.doc, page: s.page, quote: s.quote, title: x?.title ?? s.title, line: x ? line(x) : "", later: x?.later ?? "", checked: !!x?.checker, check: !x ? "gone" : p && find(p.text, s.quote) ? (p.how === "ai" ? "ai" : "found") : "missing" };
      }) })) ?? null })) };
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post()
  async ask(@Me() me: Session, @Body() body: unknown) {
    const { question, sure } = parse(z.object({ question: z.string().trim().min(8, "Write the question of law.").max(1500), sure: z.boolean().default(false) }), body), x = randomUUID();
    const names = await this.db.as(me, async (q) => {
      // A question of law needs no client's name, and the question goes to the outside AI service.
      const names = sure ? [] : await namesIn(q, question); if (names.length) return names;
      await q("insert into research (id, firm_id, asked_by, body) values ($1,$2,$3,$4)", [x, me.firmId, me.userId, this.vault.sealResearch(me.firmId, x, question)]);
      await this.start(q, me, x); await audit(q, me, "research.asked", { entityId: x }); return [];
    });
    if (names.length) return { names };
    this.jobs.kick(); return { id: x };
  }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post(":x/again") @HttpCode(200)
  async again(@Me() me: Session, @Param("x") x: string) {
    await this.db.as(me, async (q) => {
      if (!(await q("select 1 from research where id = $1", [id(x)])).length) throw new NotFoundException("Not found.");
      if (!(await this.start(q, me, x)).length) throw new BadRequestException("This question is already being answered.");
      await audit(q, me, "research.asked", { entityId: x });
    });
    this.jobs.kick(); return {};
  }
  @Delete(":x")
  remove(@Me() me: Session, @Param("x") x: string) {
    return this.db.as(me, async (q) => { if (!(await q("delete from research where id = $1 returning id", [id(x)])).length) throw new NotFoundException("Not found."); await audit(q, me, "research.deleted", { entityId: x }); return {}; });
  }
}
