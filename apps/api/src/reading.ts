import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post, Query, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Roles, Session } from "./http";
import { Jobs } from "./jobs";
import { spend } from "./usage";
import { find } from "./quotes";
import { Plain, Reader } from "./reader";
import { Vault } from "./vault";

const page = (v: string) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 100_000) throw new NotFoundException("Not found."); return n; };

@Controller("matters/:id")
export class ReadingController {
  constructor(private db: Db, private vault: Vault, private reader: Reader, private jobs: Jobs, @Optional() @Inject(AI) private ai: Ai | null) {}
  private async doc(q: Q, m: string, d: string) {
    const [r] = await q("select id, title, type, type_ai, filename, mime, file_key, do_not_quote, no_ai, own_draft from documents where id = $1 and matter_id = $2", [id(d), id(m)]);
    if (!r) throw new NotFoundException("Not found.");
    return r;
  }
  /** One log entry per person and page every ten minutes: the page's text and its picture are fetched together. */
  private seen = new Map<string, number>();
  private async viewed(q: Q, me: Session, m: string, d: string, title: string, n: number) {
    const k = `${me.userId}/${d}/${n}`, now = Date.now();
    if (now - (this.seen.get(k) ?? 0) < 600_000) return;
    if (this.seen.size > 10_000) this.seen.clear();
    this.seen.set(k, now); // before the entry is written, since both requests arrive together
    try { await audit(q, me, "page.viewed", { matterId: m, entityId: d, detail: { title, page: n } }); } catch (e) { this.seen.delete(k); throw e; }
  }
  private checkAi(allowed: boolean) {
    if (!this.ai) throw new BadRequestException("AI is not set up on this server.");
    if (!allowed) throw new ForbiddenException("AI is turned off for this case.");
  }

  /** Every scanned page in the case that nobody has read yet. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("read-scans") @HttpCode(200)
  async readAll(@Me() me: Session, @Param("id") m: string) {
    const n = await this.db.as(me, async (q) => {
      const [c] = await q("select ai_allowed from matters where id = $1", [id(m)]);
      if (!c) throw new NotFoundException("Not found.");
      this.checkAi(c.ai_allowed); await spend(q);
      return (await q(`insert into jobs (firm_id, matter_id, document_id, kind, requested_by) select d.firm_id, d.matter_id, d.id, 'transcribe', $2 from documents d
        where d.matter_id = $1 and not d.no_ai and exists (select 1 from pages p where p.document_id = d.id and p.how in ('scan', 'font')) order by d.created_at on conflict do nothing returning id`, [m, me.userId])).length;
    });
    this.jobs.kick();
    return { started: n };
  }

  @Get("documents/:doc")
  one(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) {
    return this.db.as(me, async (q) => {
      const { file_key, ...r } = await this.doc(q, m, d);
      return {
        ...r, ai: !!this.ai, ...(await q("select ai_allowed, title as matter from matters where id = $1", [m]))[0],
        pages: await q("select n, how from pages where document_id = $1 order by n", [d]),
        job: (await q("select kind, status, done, total, message from jobs where document_id = $1 and kind in ('extract', 'transcribe') order by created_at desc, id limit 1", [d]))[0] ?? null,
      };
    });
  }
  @Get("documents/:doc/pages/:n")
  text(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Param("n") n: string, @Query("source") source?: string) {
    return this.db.as(me, async (q) => {
      const r = await this.doc(q, m, d), place = { firm: me.firmId, matter: m, doc: d };
      const [p] = await q("select p.body, p.how, p.before_edit, p.updated_at, u.name from pages p left join users u on u.id = p.edited_by where p.document_id = $1 and p.n = $2", [d, page(n)]);
      if (!p) throw new NotFoundException("Not found.");
      await this.viewed(q, me, m, d, r.title, page(n));
      const text = this.vault.openPage(place, r.file_key, page(n), p.body);
      const [s] = source ? await q("select id, quote from finding_sources where id = $1 and document_id = $2 and n = $3 union all select id, quote from answer_sources where id = $1 and document_id = $2 and n = $3 union all select id, quote from draft_sources where id = $1 and document_id = $2 and n = $3 union all select id, quote from order_sources where id = $1 and document_id = $2 and n = $3 union all select id, quote from review_sources where id = $1 and document_id = $2 and n = $3", [id(source), d, page(n)]) : [];
      return { n: page(n), how: p.how, text, mark: s ? find(text, this.vault.openQuote(place, r.file_key, s.id, s.quote)) : undefined, before: p.before_edit && this.vault.openPage(place, r.file_key, page(n), p.before_edit), by: p.name, at: p.updated_at };
    });
  }
  @Get("documents/:doc/pages/:n/picture")
  async picture(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Param("n") n: string, @Res() res: Response) {
    const r = await this.db.as(me, async (q) => {
      const r = await this.doc(q, m, d);
      if (!(await q("select 1 from pages where document_id = $1 and n = $2", [d, page(n)])).length) throw new NotFoundException("Not found.");
      await this.viewed(q, me, m, d, r.title, page(n));
      return r;
    });
    if (r.mime !== "application/pdf" && !r.mime.startsWith("image/")) throw new NotFoundException("This kind of file has no page picture.");
    let jpeg: Buffer;
    try { jpeg = await this.reader.picture(r.mime, await this.vault.get({ firm: me.firmId, matter: m, doc: d }, r.file_key), page(n)); }
    catch (e) { if (e instanceof Plain) throw new BadRequestException(e.message); throw e; }
    res.set({ "Content-Type": "image/jpeg", "Cache-Control": "no-store" }).end(jpeg);
  }

  /** A person's version replaces the text in use. The text before the first correction is kept beside it. */
  @Roles("partner", "senior", "junior") @Patch("documents/:doc/pages/:n")
  correct(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Param("n") n: string, @Body() body: unknown) {
    const { text } = parse(z.object({ text: z.string().max(100_000) }), body);
    return this.db.as(me, async (q) => {
      const r = await this.doc(q, m, d), sealed = this.vault.sealPage({ firm: me.firmId, matter: m, doc: d }, r.file_key, page(n), text.replace(/\r\n?/g, "\n"));
      const done = await q(`update pages set before_edit = case when how in ('file', 'ai') then body else before_edit end, body = $3, how = 'person', edited_by = $4, updated_at = now()
        where document_id = $1 and n = $2 returning 1`, [d, page(n), sealed, me.userId]);
      if (!done.length) throw new NotFoundException("Not found.");
      await audit(q, me, "page.corrected", { matterId: m, entityId: d, detail: { title: r.title, page: page(n) } });
      return {};
    });
  }

  /** Reads this paper's unread pages with AI, or exactly the pages named. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("documents/:doc/read") @HttpCode(200)
  async read(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Body() body: unknown) {
    const { pages } = parse(z.object({ pages: z.array(z.number().int().positive()).min(1).max(1500).optional() }), body ?? {});
    await this.db.as(me, async (q) => {
      const r = await this.doc(q, m, d);
      this.checkAi((await q("select ai_allowed from matters where id = $1", [m]))[0].ai_allowed); await spend(q);
      if (r.no_ai) throw new ForbiddenException("This paper is kept from AI.");
      if (r.mime !== "application/pdf" && !r.mime.startsWith("image/")) throw new BadRequestException("Only PDFs and pictures can be read this way.");
      const added = await q("insert into jobs (firm_id, matter_id, document_id, kind, only_pages, requested_by) values ($1,$2,$3,'transcribe',$4,$5) on conflict do nothing returning id", [me.firmId, m, d, pages ?? null, me.userId]);
      if (!added.length) throw new BadRequestException("This paper is already being read.");
    });
    this.jobs.kick();
    return {};
  }
  /** Tries again after the file itself could not be read. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post("documents/:doc/retry") @HttpCode(200)
  async retry(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) {
    await this.db.as(me, async (q) => {
      await this.doc(q, m, d);
      if ((await q("select 1 from pages where document_id = $1 limit 1", [d])).length) throw new BadRequestException("This paper has already been read.");
      await q("insert into jobs (firm_id, matter_id, document_id, kind, requested_by) values ($1,$2,$3,'extract',$4) on conflict do nothing", [me.firmId, m, d, me.userId]);
    });
    this.jobs.kick();
    return {};
  }
}
