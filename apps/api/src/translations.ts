import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post, Query, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Roles, Session, Takes } from "./http";
import { Jobs } from "./jobs";
import { Kept, print, Tongue, TONGUE, Translations, wrong } from "./translate";
import { spend } from "./usage";
import { Vault } from "./vault";

const LANG = z.enum(["en", "ml"]), PAGE = z.coerce.number().int().min(1).max(100_000), MOST_TERMS = 1000;
const lang = (v: string): Tongue => { const r = LANG.safeParse(v); if (!r.success) throw new NotFoundException("Not found."); return r.data; };
const page = (v: string) => { const r = PAGE.safeParse(v); if (!r.success) throw new NotFoundException("Not found."); return r.data; };
@Controller("matters/:id/documents/:doc/translations")
export class TranslationsController {
  constructor(private db: Db, private vault: Vault, private jobs: Jobs, private work: Translations, @Optional() @Inject(AI) private ai: Ai | null) {}
  private async doc(q: Q, m: string, d: string) { const [x] = await q("select id, title, file_key, no_ai from documents where id = $1 and matter_id = $2", [id(d), id(m)]); if (!x) throw new NotFoundException("Not found."); return x; }

  @Get()
  list(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) {
    return this.db.as(me, async (q) => {
      await this.doc(q, m, d);
      const [job] = await q("select j.status, j.done, j.total, j.message, t.lang from jobs j join translations t on t.id = j.translation_id where j.document_id = $1 order by j.created_at desc, j.id limit 1", [d]), made = [];
      for (const l of LANG.options) { const t = await this.work.all(q, me, m, d, l); if (t) made.push({ lang: l, by: t.by, at: t.at, pages: t.pages.map((p) => ({ n: p.n, state: p.text === null ? (p.unread ? "unread" : p.from.trim() ? "none" : "blank") : p.stale ? "stale" : p.checker ? "checked" : p.faults && wrong(p.faults) ? "look" : "new" })) }); }
      const pages = await q("select n, how, body from pages where document_id = $1 order by n", [d]), [x] = await q("select file_key from documents where id = $1", [d]);
      const text = pages.filter((p) => p.how !== "scan" && p.how !== "font").map((p) => this.vault.openPage({ firm: me.firmId, matter: m, doc: d }, x!.file_key, p.n, p.body)).join("\n");
      // Offered first: the language that the paper is mostly not in.
      const ml = (text.match(/\p{Script=Malayalam}/gu) ?? []).length, en = (text.match(/\p{Script=Latin}/gu) ?? []).length;
      return { made, job: job ?? null, suggest: ml * 3 > en ? "en" : "ml", ready: text.trim().length > 0 };
    });
  }
  @Get(":lang/pages/:n")
  one(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Param("lang") l: string, @Param("n") n: string) {
    return this.db.as(me, async (q) => {
      const x = await this.doc(q, m, d), t = await this.work.all(q, me, m, d, lang(l), page(n)), p = t?.pages.find((y) => y.n === page(n)); if (!p) throw new NotFoundException("Not found.");
      await audit(q, me, "page.viewed", { matterId: m, entityId: d, detail: { title: x.title, page: p.n } }); return p;
    });
  }
  /** Translates the pages that have no translation yet, or exactly the pages named. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post() @HttpCode(200)
  async start(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Body() body: unknown) {
    const b = parse(z.object({ lang: LANG, pages: z.array(z.number().int().positive()).min(1).max(1500).optional() }), body);
    await this.db.as(me, async (q) => {
      const x = await this.doc(q, m, d), [c] = await q("select status, ai_allowed from matters where id = $1", [m]);
      if (!this.ai) throw new BadRequestException("AI is not set up on this server."); if (!c!.ai_allowed) throw new ForbiddenException("AI is turned off for this case."); await spend(q);
      if (c!.status !== "open") throw new BadRequestException("This case is closed. Reopen it first."); if (x.no_ai) throw new ForbiddenException("This paper is kept from AI.");
      if (!(await q("select 1 from pages where document_id = $1 and how not in ('scan', 'font') limit 1", [d])).length) throw new BadRequestException("This paper's pages are not read yet. Read them first.");
      await q("insert into translations (id, firm_id, matter_id, document_id, lang, asked_by) values ($1,$2,$3,$4,$5,$6) on conflict do nothing", [randomUUID(), me.firmId, m, d, b.lang, me.userId]);
      if (!(await q("insert into jobs (firm_id, matter_id, document_id, kind, translation_id, only_pages, requested_by) select $1,$2,$3,'translate',t.id,$4,$5 from translations t where t.document_id = $3 and t.lang = $6 on conflict do nothing returning id", [me.firmId, m, d, b.pages ?? null, me.userId, b.lang])).length) throw new BadRequestException("AI is already working on this paper. Try again when it has finished.");
      await audit(q, me, "paper.translation_asked", { matterId: m, entityId: d, detail: { title: x.title, language: TONGUE[b.lang] } });
    });
    this.jobs.kick(); return {};
  }
  /** An advocate compared this page with the original, and corrected it where needed. */
  @Roles("partner", "senior", "junior") @Patch(":lang/pages/:n")
  check(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Param("lang") l: string, @Param("n") n: string, @Body() body: unknown) {
    const b = parse(z.object({ rev: z.number().int().positive(), text: z.string().trim().min(1, "Write the translation.").max(100_000).optional() }), body);
    return this.db.as(me, async (q) => {
      const x = await this.doc(q, m, d), t = await this.work.all(q, me, m, d, lang(l), page(n)), p = t?.pages.find((y) => y.n === page(n)); if (!t || !p || p.text === null) throw new NotFoundException("Not found.");
      const late = new ConflictException("This page was changed after you opened it. Reload it and compare again."); if (p.rev !== b.rev) throw late;
      const text = b.text?.replace(/\r\n?/g, "\n") ?? p.text, kept: Kept = { text, of: print(p.from), ...(p.same && text === p.text && { same: true }) }, changed = text !== p.text || p.stale;
      const done = await q(`update translation_pages set ${changed ? "body = $5, by_ai = false, " : ""}checked_by = $4, checked_at = now() where translation_id = $1 and n = $2 and rev = $3 returning 1`, [t.id, p.n, b.rev, me.userId, ...(changed ? [this.vault.sealTranslated({ firm: me.firmId, matter: m, doc: d }, x.file_key, t.id, p.n, JSON.stringify(kept))] : [])]);
      if (!done.length) throw late;
      await audit(q, me, "paper.translation_checked", { matterId: m, entityId: d, detail: { title: x.title, page: p.n, language: TONGUE[lang(l)] } }); return {};
    });
  }
  @Roles("partner", "senior", "junior") @Delete(":lang")
  remove(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Param("lang") l: string) {
    return this.db.as(me, async (q) => {
      const x = await this.doc(q, m, d); if (!(await q("delete from translations where document_id = $1 and lang = $2 returning 1", [d, lang(l)])).length) throw new NotFoundException("Not found.");
      await audit(q, me, "paper.translation_deleted", { matterId: m, entityId: d, detail: { title: x.title, language: TONGUE[lang(l)] } }); return {};
    });
  }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Takes() @Get(":lang/file")
  async file(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Param("lang") l: string, @Query("as") as: string | undefined, @Res() res: Response) {
    const f = await this.db.as(me, async (q) => { const x = await this.doc(q, m, d), f = await this.work.file(q, me, m, d, lang(l)); if (!f) throw new NotFoundException("Not found."); await audit(q, me, "paper.translation_downloaded", { matterId: m, entityId: d, detail: { title: x.title, language: TONGUE[lang(l)] } }); return f; });
    const word = as !== "pdf", data = word ? f.word() : await f.pdf();
    res.set({ "Content-Type": word ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${f.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")}.${word ? "docx" : "pdf"}`).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`, "Cache-Control": "no-store" }).end(data);
  }
}

/** The firm's own words. They go to AI with a page that has one of them, so no client's details belong here. */
@Controller("terms")
export class TermsController {
  constructor(private db: Db, private vault: Vault, private work: Translations) {}
  @Get()
  list(@Me() me: Session) { return this.db.as(me, async (q) => ({ terms: (await this.work.terms(q, me)).sort((a, b) => a.en.localeCompare(b.en)) })); }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post()
  add(@Me() me: Session, @Body() body: unknown) {
    const word = z.string().trim().min(2, "Write the word in both languages.").max(100).refine((s) => !/[\r\n]/.test(s)), t = parse(z.object({ en: word.regex(/\p{Script=Latin}/u, "Write the first one in English."), ml: word.regex(/\p{Script=Malayalam}/u, "Write the second one in Malayalam.") }), body);
    return this.db.as(me, async (q) => {
      const all = await this.work.terms(q, me); if (all.length >= MOST_TERMS) throw new BadRequestException(`The list holds up to ${MOST_TERMS} words.`);
      if (all.some((x) => x.ml === t.ml || x.en.toLowerCase() === t.en.toLowerCase())) throw new BadRequestException("One of these words is already in the list. Delete that entry first.");
      const x = randomUUID(); await q("insert into terms (id, firm_id, body, made_by) values ($1,$2,$3,$4)", [x, me.firmId, this.vault.sealTerm(me.firmId, x, JSON.stringify(t)), me.userId]);
      await audit(q, me, "term.added", { entityId: x }); return { id: x };
    });
  }
  @Roles("partner", "senior", "junior") @Delete(":t")
  remove(@Me() me: Session, @Param("t") t: string) {
    return this.db.as(me, async (q) => {
      if (!(await q("select 1 from terms where id = $1", [id(t)])).length) throw new NotFoundException("Not found.");
      if (!(await q("delete from terms where id = $1 returning 1", [t])).length) throw new ForbiddenException("Only a partner, a senior advocate or the person who added this can delete it.");
      await audit(q, me, "term.deleted", { entityId: t }); return {};
    });
  }
}
