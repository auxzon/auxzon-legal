import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { About, Authorities, Item } from "./authorities";
import { sha256 } from "./crypto";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Roles, Session, Takes } from "./http";
import { Jobs } from "./jobs";
import { Few, LIMIT, nameOf, NO_ROOM, sniff, WRONG_TYPE } from "./matters";
import { find } from "./quotes";
import { Plain, Reader } from "./reader";
import type { Kept } from "./research";
import { Scanner } from "./scan";
import { Hit, search } from "./search";
import { spend } from "./usage";
import { Vault } from "./vault";

const MOST = 2000, OLD = "Someone changed this after you opened it. Reload and read it again.", WHAT = { judgment: "Judgment", act: "Act or rules" } as const;
const text = (n: number) => z.string().trim().max(n).default(""), date = z.union([z.literal(""), z.iso.date("Give a full date.")]).default("");
const DETAILS = z.object({ kind: z.enum(["judgment", "act"]), title: z.string().trim().min(3, "Give the name of the judgment or Act.").max(300), court: text(200), date, citation: text(500), subject: text(500),
  source: z.string().trim().min(5, "Say where this file is from, so that others can check it.").max(500), from: date, to: date, later: text(500) });
function details(body: unknown) {
  const { kind, ...b } = parse(DETAILS, body), judgment = kind === "judgment";
  if (judgment && (!b.court || !b.date)) throw new BadRequestException("Give the court and the date of the judgment.");
  if (judgment && b.date > new Date(Date.now() + 864e5).toISOString().slice(0, 10)) throw new BadRequestException("The date of the judgment is in the future.");
  if (!judgment && b.from && b.to && b.to < b.from) throw new BadRequestException("The last day in force is before the first.");
  return { kind, about: judgment ? { ...b, from: "", to: "" } : { ...b, court: "", date: "" } };
}
const page = (v: string) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 100_000) throw new NotFoundException("Not found."); return n; };

/** Judgments and Acts that the firm added itself. The app has no judgment of its own and looks none up outside. */
@Controller("library")
export class LibraryController {
  constructor(private db: Db, private vault: Vault, private shelf: Authorities, private jobs: Jobs, private scanner: Scanner, private reader: Reader, @Optional() @Inject(AI) private ai: Ai | null) {}
  private show = ({ key: _, ...x }: Item) => x;
  private async one(q: Q, me: Session, x: string, rev?: number) {
    const [r] = await this.shelf.list(q, me, id(x)); if (!r) throw new NotFoundException("Not found.");
    if (rev && r.rev !== rev) throw new ConflictException(OLD); return r;
  }
  private mayEdit(me: Session, x: Item) { if (me.role !== "partner" && me.role !== "senior" && !x.mine) throw new ForbiddenException("Only a partner, a senior advocate or the person who added this can do that."); }
  // The log cannot be corrected, so it names a file only once somebody has checked that it is what it says.
  private named = (x: Item) => ({ name: x.checker ? x.title : WHAT[x.kind] });

  @Get()
  list(@Me() me: Session) {
    return this.db.as(me, async (q) => {
      const jobs = new Map((await q("select distinct on (authority_id) authority_id, kind, status, done, total, message from jobs where authority_id is not null and kind <> 'digest' order by authority_id, created_at desc, id")).map(({ authority_id, ...j }) => [authority_id, j]));
      return { items: (await this.shelf.list(q, me)).map((x) => ({ ...this.show(x), job: jobs.get(x.id) ?? null })).sort((a, b) => Number(!!a.checker) - Number(!!b.checker) || (b.date || b.from).localeCompare(a.date || a.from) || a.title.localeCompare(b.title)) };
    });
  }
  /** Words inside the files. Nothing is sent to AI. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post("search") @HttpCode(200)
  async find(@Me() me: Session, @Body() body: unknown) {
    const b = parse(z.object({ words: z.string().trim().min(2, "Type at least two letters.").max(200), only: z.array(z.string().uuid()).max(MOST).optional() }), body), only = b.only && new Set(b.only);
    const items = (await this.db.as(me, (q) => this.shelf.list(q, me))).filter((x) => !only || only.has(x.id)), hits: Hit[] = []; let total = 0;
    const files = new Set<string>();
    for await (const p of this.shelf.read(me, items)) { const r = search([{ doc: p.item.id, n: p.n, text: p.text }], b.words, 1); if (!r.total) continue; total++; files.add(p.item.id); if (hits.length < 100) hits.push(...r.hits); }
    return { total, files: files.size, unread: items.reduce((n, x) => n + x.unread, 0), hits };
  }
  /** Which of the judgments that a text names are in the library. It does not say that a judgment is right for the point. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post("match") @HttpCode(200)
  match(@Me() me: Session, @Body() body: unknown) { return this.shelf.match(me, parse(z.object({ cites: z.array(z.object({ cite: z.string().min(1).max(600), text: z.string().max(20_000).optional() })).max(200) }), body).cites); }

  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post() @UseInterceptors(Few, FileInterceptor("file", { limits: { fileSize: LIMIT, files: 1 } }))
  async add(@Me() me: Session, @Body() body: any, @UploadedFile() f?: Express.Multer.File) {
    if (!f) throw new BadRequestException("Choose a file.");
    if (body?.published !== "true") throw new BadRequestException("Confirm that this is a published judgment or Act, and not a client's paper.");
    const { kind, about } = details(body), mime = sniff(f.buffer); if (!mime) throw new BadRequestException(WRONG_TYPE);
    const filename = nameOf(f), x = randomUUID(), place = this.shelf.place(me.firmId, x), hash = sha256(f.buffer);
    await this.db.as(me, async (q) => {
      if ((await q("select 1 from authorities where sha256 = $1 limit 1", [hash])).length) throw new ConflictException("This file is already in the library.");
      if ((await q("select count(*)::int as n from authorities"))[0].n >= MOST) throw new BadRequestException(`The library holds up to ${MOST} files.`);
    });
    await this.scanner.check(me, f.buffer, filename);
    const key = await this.vault.put(place, f.buffer);
    try {
      await this.db.as(me, async (q) => {
        await q("insert into authorities (id, firm_id, kind, about, file_key, mime, size, sha256, made_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [x, me.firmId, kind, this.shelf.seal(me.firmId, x, key, { ...about, filename }), key, mime, f.size, hash, me.userId]);
        await q("insert into jobs (firm_id, authority_id, kind, requested_by) values ($1,$2,'extract',$3)", [me.firmId, x, me.userId]);
        await audit(q, me, "library.added", { entityId: x, detail: { name: WHAT[kind] } });
      });
    } catch (e: any) { await this.vault.remove(place).catch(() => {}); throw e?.code === "AX002" ? new BadRequestException(NO_ROOM) : e; }
    this.jobs.kick();
    return { id: x };
  }

  @Get(":x")
  get(@Me() me: Session, @Param("x") x: string) {
    return this.db.as(me, async (q) => ({ ...this.show(await this.one(q, me, x)), ai: !!this.ai, list: await q("select n, how from authority_pages where authority_id = $1 order by n", [x]),
      job: (await q("select kind, status, done, total, message from jobs where authority_id = $1 and kind <> 'digest' order by created_at desc, id limit 1", [x]))[0] ?? null }));
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Patch(":x")
  change(@Me() me: Session, @Param("x") x: string, @Body() body: unknown) {
    const { rev } = parse(z.object({ rev: z.number().int().positive() }), body), { kind, about } = details(body);
    return this.db.as(me, async (q) => {
      const old = await this.one(q, me, x, rev); this.mayEdit(me, old); const a: About = { ...about, filename: old.filename };
      if (!(await q("update authorities set kind = $2, about = $3 where id = $1 and rev = $4 returning id", [x, kind, this.shelf.seal(me.firmId, x, old.key, a), rev])).length) throw new ConflictException(OLD);
      await audit(q, me, "library.changed", { entityId: x, detail: { name: WHAT[kind] } }); return {};
    });
  }
  /** Someone says that they compared the file and its details with the source. The app cannot do that. From then on the whole firm sees it. */
  @Roles("partner", "senior") @Post(":x/check") @HttpCode(200)
  check(@Me() me: Session, @Param("x") x: string, @Body() body: unknown) {
    const { rev } = parse(z.object({ rev: z.number().int().positive() }), body);
    return this.db.as(me, async (q) => {
      const r = await this.one(q, me, x, rev); if (!r.pages || r.pages === r.unread) throw new BadRequestException("No page of this file has been read yet.");
      if ((await q("select pass_authority($1, $2) as said", [x, rev]))[0].said !== "ok") throw new ConflictException(OLD);
      await audit(q, me, "library.checked", { entityId: x, detail: { name: r.title } }); return {};
    });
  }
  @Roles("partner", "senior", "junior") @Delete(":x")
  async remove(@Me() me: Session, @Param("x") x: string) {
    await this.db.as(me, async (q) => {
      const r = await this.one(q, me, x); if (!(await q("delete from authorities where id = $1 returning id", [x])).length) throw new ForbiddenException("Only a partner or a senior advocate can delete a checked file, or one that someone else added.");
      await audit(q, me, "library.deleted", { entityId: x, detail: this.named(r) });
    });
    await this.vault.remove(this.shelf.place(me.firmId, x)).catch((e) => console.error("Encrypted file left behind:", e.message));
    return {};
  }

  /** AI's summary of a judgment. Every quote is looked for on its page again now. */
  @Get(":x/summary")
  summary(@Me() me: Session, @Param("x") x: string) {
    return this.db.as(me, async (q) => {
      const r = await this.one(q, me, x), [j] = await q("select status, done, total, message from jobs where authority_id = $1 and kind = 'digest' order by created_at desc, id limit 1", [x]);
      const [d] = await q("select d.body, d.unread, d.created_at as at, u.name as by, c.name as checker, d.checked_at from digests d join users u on u.id = d.made_by left join users c on c.id = d.checked_by where d.id = $1", [x]); if (!d) return { job: j ?? null, made: null };
      const { body, ...rest } = d, lines = this.lines(me, x, body), at = [...new Set(lines.flatMap((l) => l.sources.map((s) => s.page)))], pages = new Map((await q("select n, body, how from authority_pages where authority_id = $1 and n = any($2)", [x, at])).map((p) => [p.n, { how: p.how as string, text: this.vault.openPage(this.shelf.place(me.firmId, x), r.key, p.n, p.body) }]));
      return { job: j ?? null, made: { ...rest, lines: lines.map((l) => ({ ...l, sources: l.sources.map((s) => { const p = pages.get(s.page); return { ...s, check: p && find(p.text, s.quote) ? (p.how === "ai" ? "ai" : "found") : "missing" }; }) })) } };
    });
  }
  private lines(me: Session, x: string, body: Buffer) { return JSON.parse(this.vault.openDigest(me.firmId, x, body)) as { k: string; text: string; sources: { page: number; quote: string }[] }[]; }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post(":x/summary") @HttpCode(200)
  async summarise(@Me() me: Session, @Param("x") x: string) {
    await this.db.as(me, async (q) => {
      const r = await this.one(q, me, x); if (!this.ai) throw new BadRequestException("AI is not set up on this server."); if (r.kind !== "judgment") throw new BadRequestException("Only a judgment can be summarised."); if (r.pages === r.unread) throw new BadRequestException("No page of this file has been read yet."); await spend(q);
      if (!(await q("insert into jobs (firm_id, authority_id, kind, requested_by) values ($1,$2,'digest',$3) on conflict do nothing returning id", [me.firmId, x, me.userId])).length) throw new BadRequestException("AI is already working on this file. Try again when it has finished.");
      await audit(q, me, "library.summary_asked", { entityId: x, detail: this.named(r) });
    });
    this.jobs.kick(); return {};
  }
  /** An advocate says that they compared the summary with the judgment. `at` names the one they read. */
  @Roles("partner", "senior", "junior") @Post(":x/summary/checked") @HttpCode(200)
  passed(@Me() me: Session, @Param("x") x: string, @Body() body: unknown) {
    const { at } = parse(z.object({ at: z.iso.datetime() }), body);
    return this.db.as(me, async (q) => { const r = await this.one(q, me, x); if (!(await q("update digests set checked_by = $2, checked_at = now() where id = $1 and checked_by is null and date_trunc('milliseconds', created_at) = $3 returning id", [x, me.userId, at])).length) throw new ConflictException(OLD); await audit(q, me, "library.summary_checked", { entityId: x, detail: this.named(r) }); return {}; });
  }
  @Roles("partner", "senior", "junior") @Delete(":x/summary")
  unsummarise(@Me() me: Session, @Param("x") x: string) { return this.db.as(me, async (q) => { const r = await this.one(q, me, x); if (!(await q("delete from digests where id = $1 returning id", [x])).length) throw new NotFoundException("Not found."); await audit(q, me, "library.summary_deleted", { entityId: x, detail: this.named(r) }); return {}; }); }

  @Get(":x/pages/:n")
  text(@Me() me: Session, @Param("x") x: string, @Param("n") n: string, @Query("from") from?: string) {
    return this.db.as(me, async (q) => {
      const r = await this.one(q, me, x), [p] = await q("select body, how from authority_pages where authority_id = $1 and n = $2", [x, page(n)]); if (!p) throw new NotFoundException("Not found.");
      const text = this.vault.openPage(this.shelf.place(me.firmId, x), r.key, page(n), p.body), [ask, line, at] = (from ?? "").split("."), own = ask === "summary" && (await q("select body from digests where id = $1", [x]))[0], [a] = ask !== "summary" && ask && line && at ? await q("select answer from research where id = $1 and answer is not null", [id(ask)]) : [];
      // The passage is looked up in the person's own answer, so that no words travel in an address.
      const s = a && (JSON.parse(this.vault.openResearch(me.firmId, ask!, a.answer, true)) as Kept[])[Number(line)]?.sources[Number(at)];
      if (own) { const w = this.lines(me, x, own.body)[Number(line)]?.sources[Number(at)]; return { n: page(n), how: p.how, text, mark: w ? find(text, w.quote) : undefined }; }
      return { n: page(n), how: p.how, text, mark: s?.doc === x ? find(text, s.quote) : undefined };
    });
  }
  @Get(":x/pages/:n/picture")
  async picture(@Me() me: Session, @Param("x") x: string, @Param("n") n: string, @Res() res: Response) {
    const r = await this.db.as(me, async (q) => { const r = await this.one(q, me, x); if (!(await q("select 1 from authority_pages where authority_id = $1 and n = $2", [x, page(n)])).length) throw new NotFoundException("Not found."); return r; });
    if (r.mime !== "application/pdf" && !r.mime.startsWith("image/")) throw new NotFoundException("This kind of file has no page picture.");
    let jpeg: Buffer; try { jpeg = await this.reader.picture(r.mime, await this.vault.get(this.shelf.place(me.firmId, x), r.key), page(n)); } catch (e) { if (e instanceof Plain) throw new BadRequestException(e.message); throw e; }
    res.set({ "Content-Type": "image/jpeg", "Cache-Control": "no-store" }).end(jpeg);
  }
  @Takes() @Get(":x/file")
  async download(@Me() me: Session, @Param("x") x: string, @Res() res: Response) {
    const r = await this.db.as(me, async (q) => { const r = await this.one(q, me, x); await audit(q, me, "library.opened", { entityId: x, detail: this.named(r) }); return r; }), data = await this.vault.get(this.shelf.place(me.firmId, x), r.key);
    res.set({ "Content-Type": r.mime, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(r.filename).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`, "Cache-Control": "no-store" }).end(data);
  }
  /** Reads scanned pages with AI, or tries the file itself again if nothing could be read. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post(":x/read") @HttpCode(200)
  async again(@Me() me: Session, @Param("x") x: string) {
    await this.db.as(me, async (q) => {
      const r = await this.one(q, me, x); this.mayEdit(me, r);
      if (r.pages && !r.unread) throw new BadRequestException("Every page has been read.");
      if (r.pages) { if (!this.ai) throw new BadRequestException("AI is not set up on this server."); await spend(q); }
      if (!(await q("insert into jobs (firm_id, authority_id, kind, requested_by) values ($1,$2,$3,$4) on conflict do nothing returning id", [me.firmId, x, r.pages ? "transcribe" : "extract", me.userId])).length) throw new BadRequestException("This file is already being read.");
    });
    this.jobs.kick(); return {};
  }
}
