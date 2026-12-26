import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { LINES } from "./analysis";
import { cited, cites, print, same, standing } from "./citations";
import { audit, Db, Q } from "./db";
import { DraftRow, Findings, Item } from "./findings";
import { id, Me, parse, Roles, Session, Takes } from "./http";
import { Jobs } from "./jobs";
import { spend } from "./usage";
import { LOOK } from "./look";
import { sniff } from "./matters";
import { ALONE, ANSWERS, DraftKind, KINDS, LABEL, OUTLINE, OUTSIDE } from "./outlines";
import { pdf } from "./pdf";
import { Plain, Reader } from "./reader";
import { Scanner } from "./scan";
import { Vault } from "./vault";
import { court } from "./word";

const CITE = z.object({ n: z.number().int().positive(), line: z.string().max(16), cite: z.string().min(1).max(1000) });
const NAME = z.string().trim().min(1, "Give it a name.").max(120), TEXT = z.string().trim().min(40, "This is too short to be a format.").max(60_000, "This is too long for a format."), REV = z.number().int().positive();

/** The firm's own formats. The AI is given one only after a partner has approved exactly that text. */
@Controller("formats")
export class FormatsController {
  constructor(private db: Db, private vault: Vault, private reader: Reader, private scanner: Scanner) {}

  @Get()
  list(@Me() me: Session) {
    return this.db.as(me, async (q) => ({
      kinds: KINDS.map((k) => ({ kind: k, label: LABEL[k], answers: ANSWERS[k] ?? null, outside: OUTSIDE.includes(k), alone: ALONE.includes(k), outline: OUTLINE[k] })),
      formats: (await q("select f.id, f.kind, f.name, f.body, f.rev, f.made_by, f.approved_at, f.created_at, f.look is not null as own, u.name as by, p.name as approved_by from formats f join users u on u.id = f.made_by left join users p on p.id = f.approved_by order by f.name, f.id"))
        .map(({ made_by, body, ...f }) => ({ ...f, mine: made_by === me.userId, text: this.vault.openFormat(me.firmId, f.id, body) })),
    }));
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post() @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 5e6, files: 1 } }))
  async add(@Me() me: Session, @Body() body: unknown, @UploadedFile() f?: Express.Multer.File) {
    const { kind, name } = parse(z.object({ kind: z.enum(KINDS), name: NAME }), body);
    if (!f) throw new BadRequestException("Choose a file.");
    const mime = sniff(f.buffer), word = !!mime?.includes("wordprocessingml"); let look = null;
    if (!mime || (!word && mime !== "text/plain")) throw new BadRequestException("Use a Word file (.docx).");
    await this.scanner.check(me, f.buffer, name);
    let pages; try { pages = await this.reader.text(mime, f.buffer); if (word) look = await this.reader.look(f.buffer); } catch (e) { if (e instanceof Plain) throw new BadRequestException(e.message); throw e; }
    if (pages.some((p) => p.how !== "file")) throw new BadRequestException("This file uses an old font that cannot be read as text. Save it in Unicode first.");
    const text = parse(TEXT, pages.map((p) => p.text).join("\n").replace(/\n{3,}/g, "\n\n")), x = randomUUID();
    await this.db.as(me, async (q) => {
      await q("insert into formats (id, firm_id, kind, name, body, made_by, look) values ($1,$2,$3,$4,$5,$6,$7)", [x, me.firmId, kind, name, this.vault.sealFormat(me.firmId, x, text), me.userId, look && this.vault.sealLook(me.firmId, x, JSON.stringify(look))]);
      await audit(q, me, "format.added", { entityId: x, detail: { name } });
    });
    return { id: x };
  }
  /** Letterhead, font and margins, for a person to look at before approving. */
  @Get(":f/look")
  look(@Me() me: Session, @Param("f") x: string) {
    return this.db.as(me, async (q) => {
      const [f] = await q("select look from formats where id = $1", [id(x)]); if (!f) throw new NotFoundException("Not found.");
      return { look: f.look ? JSON.parse(this.vault.openLook(me.firmId, x, f.look)) : null };
    });
  }
  private async one(q: Q, x: string, rev: number) {
    const [f] = await q("select name, rev from formats where id = $1 for update", [id(x)]);
    if (!f) throw new NotFoundException("Not found.");
    if (f.rev !== rev) throw new ConflictException("Someone changed this format after you opened it. Reload and read it again.");
    return f;
  }
  /** Any change takes the approval away. */
  @Roles("partner", "senior", "junior") @Patch(":f")
  change(@Me() me: Session, @Param("f") x: string, @Body() body: unknown) {
    const b = parse(z.object({ name: NAME, text: TEXT, rev: REV }), body);
    return this.db.as(me, async (q) => {
      await this.one(q, x, b.rev);
      await q("update formats set name = $2, body = $3, rev = rev + 1, approved_by = null, approved_at = null where id = $1", [x, b.name, this.vault.sealFormat(me.firmId, x, b.text)]);
      await audit(q, me, "format.changed", { entityId: x, detail: { name: b.name } });
      return {};
    });
  }
  @Roles("partner") @Post(":f/approve") @HttpCode(200)
  approve(@Me() me: Session, @Param("f") x: string, @Body() body: unknown) {
    const { rev } = parse(z.object({ rev: REV }), body);
    return this.db.as(me, async (q) => {
      const f = await this.one(q, x, rev);
      await q("update formats set approved_by = $2, approved_at = now() where id = $1", [x, me.userId]);
      await audit(q, me, "format.approved", { entityId: x, detail: { name: f.name } });
      return {};
    });
  }
  @Roles("partner", "senior", "junior") @Delete(":f")
  remove(@Me() me: Session, @Param("f") x: string) {
    return this.db.as(me, async (q) => {
      const [f] = await q("select name from formats where id = $1", [id(x)]); if (!f) throw new NotFoundException("Not found.");
      if (!(await q("delete from formats where id = $1 returning id", [x])).length) throw new ForbiddenException("Only a partner can delete an approved format, or one that someone else added.");
      await audit(q, me, "format.deleted", { entityId: x, detail: { name: f.name } });
      return {};
    });
  }
}

type Shown = Omit<DraftRow, "src"> & { sources: Item["sources"]; lost: number };
/** What stands in the way of approval. */
function stops(lines: Shown[]) {
  const n = (f: (l: Shown) => boolean) => lines.filter(f).length, s = (k: number, one: string, many: string) => (k ? [`${k} ${k === 1 ? one : many}`] : []);
  return [...s(n((l) => l.k === "gap"), "gap to complete", "gaps to complete"), ...s(n((l) => l.sources.some((x) => x.check === "missing")), "paragraph has a quote that is not on its page", "paragraphs have a quote that is not on its page"),
    ...s(n((l) => l.sources.some((x) => x.doNotQuote)), "paragraph rests on a “Do not quote” paper", "paragraphs rest on a “Do not quote” paper"), ...s(n((l) => l.lost > 0), "paragraph rests on a deleted paper", "paragraphs rest on a deleted paper")];
}

@Controller("matters/:id/drafts")
export class DraftsController {
  constructor(private db: Db, private findings: Findings, private jobs: Jobs, private vault: Vault, @Optional() @Inject(AI) private ai: Ai | null) {}
  private seen = new Map<string, number>();
  private async matter(q: Q, m: string) {
    const [r] = await q("select id, title, case_number, court, side, ai_allowed from matters where id = $1", [id(m)]);
    if (!r) throw new NotFoundException("Not found.");
    return r;
  }
  private async draft(q: Q, m: string, d: string) {
    const [r] = await q("select d.id, d.kind, d.format_name, d.note, d.look, d.made_by, d.created_at, u.name as by, a.title as answers, a.id as answers_id from drafts d join users u on u.id = d.made_by left join documents a on a.id = d.answers_id where d.id = $1 and d.matter_id = $2", [id(d), id(m)]);
    if (!r) throw new NotFoundException("Not found.");
    return r;
  }
  private async lines(q: Q, me: Session, m: string, d: string, v: { id: string; body: Buffer }): Promise<Shown[]> {
    const k = await this.findings.key(q, me, m), src = await this.findings.draftSources(q, me, m, d);
    return (JSON.parse(k.openText(`d/${v.id}`, v.body)) as DraftRow[]).map(({ src: ids, ...l }) => { const sources = ids.flatMap((i) => src.get(i) ?? []); return { ...l, sources, lost: ids.length - sources.length }; });
  }
  private async cited(q: Q, me: Session, m: string, d: string, own: string, lines: Shown[]) { return standing(lines, own, await this.findings.checks(q, me, m, d)); }
  private async usable(q: Q, m: string) {
    const c = await this.matter(q, m);
    if (!this.ai) throw new BadRequestException("AI is not set up on this server.");
    if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case."); await spend(q);
  }

  @Get()
  list(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m);
      const [n] = await q("select count(*) filter (where kind = 'event' and state = 'accepted')::int as accepted, count(*) filter (where kind in ('event','party','dispute') and state = 'new')::int as fresh from findings where matter_id = $1", [m]);
      return { ...c, ai: !!this.ai, ...n,
        drafts: await q(`select d.id, d.kind, d.format_name, d.created_at, u.name as by, d.made_by = ctx_user() as mine, j.status, j.message, v.n, v.origin, v.created_at as saved_at, w.name as saved_by, v.approved_at, p.name as approved_by, exists (select 1 from draft_versions x where x.draft_id = d.id and x.approved_by is not null) as ever
          from drafts d join users u on u.id = d.made_by left join lateral (select status, message from jobs where draft_id = d.id order by created_at desc, id limit 1) j on true
          left join lateral (select * from draft_versions where draft_id = d.id order by n desc limit 1) v on true left join users w on w.id = v.made_by left join users p on p.id = v.approved_by where d.matter_id = $1 order by d.created_at desc`, [m]),
        checks: await q(`select r.document_id as doc, d.title, r.state, r.created_at as at, u.name as by from paper_reviews r join documents d on d.id = r.document_id left join users u on u.id = r.checked_by where r.matter_id = $1 and r.kind = 'check' order by r.created_at desc, r.id`, [m]),
        documents: await q(`select d.id, d.title, d.do_not_quote, d.no_ai, d.own_draft, count(p.n)::int as pages, count(p.n) filter (where p.how in ('scan','font'))::int as unread from documents d left join pages p on p.document_id = d.id where d.matter_id = $1 group by d.id order by d.created_at, d.id`, [m]) };
    });
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post()
  async start(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(KINDS), format: z.union([z.literal("standard"), z.string().uuid()]), answers: z.string().uuid().optional(), note: z.string().trim().max(4000).default("") }), body), d = randomUUID();
    await this.db.as(me, async (q) => {
      await this.usable(q, m);
      let name = "Standard outline", look: Buffer | null = null;
      if (b.format !== "standard") {
        const [f] = await q("select name, kind, approved_by, look from formats where id = $1", [b.format]);
        if (!f || f.kind !== b.kind) throw new BadRequestException("Choose a format of the same kind.");
        if (!f.approved_by) throw new BadRequestException("A partner has not approved this format yet.");
        name = f.name; look = f.look;
      }
      const need = ANSWERS[b.kind as DraftKind];
      if (need) {
        const [p] = b.answers ? await q("select d.title, d.do_not_quote, ai_may_read(d.id) as ok, count(p.n)::int as pages, count(p.n) filter (where p.how in ('scan','font'))::int as unread from documents d left join pages p on p.document_id = d.id where d.id = $1 and d.matter_id = $2 group by d.id", [b.answers, m]) : [];
        if (!p) throw new BadRequestException(`Choose the ${need} being answered.`);
        if (p.do_not_quote || !p.ok) throw new BadRequestException(`${p.title} is kept from AI or marked “Do not quote”, so it cannot be used.`);
        if (!p.pages || p.unread) throw new BadRequestException(`${p.title} has pages that are not read yet. Read them first.`);
      }
      const alone = ALONE.includes(b.kind); if (alone && !b.note) { if (!(await q("select 1 from findings where matter_id = $1 and kind = 'event' and state = 'accepted' limit 1", [m])).length) throw new BadRequestException("Write the terms in the instructions, or accept events on the Chronology page first."); }
      else if (!alone && !(await q("select 1 from findings where matter_id = $1 and kind = 'event' and state = 'accepted' limit 1", [m])).length) throw new BadRequestException("Accept at least one event on the Chronology page first. A draft uses only what your team has accepted.");
      const k = await this.findings.key(q, me, m);
      await q("insert into drafts (id, firm_id, matter_id, kind, format_id, standard, format_name, answers_id, note, made_by, look) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [d, me.firmId, m, b.kind, b.format === "standard" ? null : b.format, b.format === "standard", name, need ? b.answers : null, k.sealText(`n/${d}`, b.note), me.userId, look && k.sealText(`l/${d}`, this.vault.openLook(me.firmId, b.format, look))]);
      await q("insert into jobs (firm_id, matter_id, draft_id, kind, requested_by) values ($1,$2,$3,'draft',$4)", [me.firmId, m, d, me.userId]);
      await audit(q, me, "draft.started", { matterId: m, entityId: d, detail: { name: LABEL[b.kind] } });
    });
    this.jobs.kick();
    return { id: d };
  }
  /** Only for a draft the AI never finished. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post(":d/again") @HttpCode(200)
  async again(@Me() me: Session, @Param("id") m: string, @Param("d") d: string) {
    await this.db.as(me, async (q) => {
      await this.usable(q, m); await this.draft(q, m, d);
      if ((await q("select 1 from draft_versions where draft_id = $1", [d])).length) throw new BadRequestException("This draft is already written. Start a new one to have the AI draft again.");
      if (!(await q("insert into jobs (firm_id, matter_id, draft_id, kind, requested_by) values ($1,$2,$3,'draft',$4) on conflict do nothing returning id", [me.firmId, m, d, me.userId])).length) throw new BadRequestException("This is already being drafted.");
    });
    this.jobs.kick();
    return {};
  }

  @Get(":d")
  one(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Query("v") want?: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m), { note, made_by, look, ...x } = await this.draft(q, m, d);
      const [job] = await q("select status, message from jobs where draft_id = $1 order by created_at desc, id limit 1", [d]); // before the versions, as in the chronology
      const all = await q("select v.id, v.n, v.origin, v.as_role, v.created_at, v.approved_at, u.name as by, p.name as approved_by from draft_versions v join users u on u.id = v.made_by left join users p on p.id = v.approved_by where v.draft_id = $1 order by v.n desc", [d]);
      const at = want ? all.find((v) => String(v.n) === want) : all[0];
      if (want && !at) throw new NotFoundException("Not found.");
      const [v] = at ? await q("select id, body from draft_versions where id = $1", [at.id]) : [], lines = v ? await this.lines(q, me, m, d, v as any) : [];
      const s = `${me.userId}/${d}`, now = Date.now();
      if (at && now - (this.seen.get(s) ?? 0) > 600_000) { if (this.seen.size > 10_000) this.seen.clear(); this.seen.set(s, now); await audit(q, me, "draft.viewed", { matterId: m, entityId: d, detail: { name: LABEL[x.kind as DraftKind] } }); }
      const k = await this.findings.key(q, me, m), comments = (await q("select c.id, c.line, c.body, c.created_at as at, c.made_by, c.resolved_at, u.name as by, r.name as resolved_by from draft_comments c join users u on u.id = c.made_by left join users r on r.id = c.resolved_by where c.draft_id = $1 order by c.created_at, c.id", [d]))
        .map(({ body, made_by, ...c }) => ({ ...c, mine: made_by === me.userId, text: k.openText(`c/${c.id}`, body) }));
      return { matter: c, ...x, own: !!look, comments, label: LABEL[x.kind as DraftKind], mine: made_by === me.userId, note: k.openText(`n/${d}`, note), ai: !!this.ai, job: job ?? null, versions: all.map(({ id, ...v }) => v), n: at?.n ?? 0, lines, stops: stops(lines), cited: await this.cited(q, me, m, d, c.title, lines) };
    });
  }

  /** Saving always makes a new version. Earlier ones stay as they were. */
  @Roles("partner", "senior", "junior") @Post(":d/versions")
  save(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Body() body: unknown) {
    const b = parse(z.object({ base: REV, lines: z.array(z.object({ id: z.string().regex(/^[a-z0-9]{1,16}$/), k: z.enum(LINES), text: z.string().trim().min(1, "A paragraph is empty. Write in it or remove it.").max(20_000), src: z.array(z.string().uuid()).max(12) })).min(1, "The draft is empty.").max(1000) }), body);
    if (new Set(b.lines.map((l) => l.id)).size !== b.lines.length) throw new BadRequestException("Two paragraphs have the same id.");
    return this.db.as(me, async (q) => {
      await this.draft(q, m, d);
      await q("select pg_advisory_xact_lock(hashtextextended('draft:' || $1, 0))", [d]);
      const [last] = await q("select v.id, v.n, v.body, u.name from draft_versions v join users u on u.id = v.made_by where v.draft_id = $1 order by v.n desc limit 1", [d]);
      if (!last) throw new BadRequestException("There is nothing to edit yet.");
      if (last.n !== b.base) throw new ConflictException(`${last.name} saved version ${last.n} while you were editing. Your changes are not saved. Copy what you need, then reload.`);
      const k = await this.findings.key(q, me, m), old = JSON.parse(k.openText(`d/${last.id}`, last.body)) as DraftRow[];
      const known = new Set([...old.flatMap((l) => l.src), ...(await q("select id from draft_sources where draft_id = $1", [d])).map((r) => r.id as string)]);
      if (b.lines.some((l) => l.src.some((s) => !known.has(s)))) throw new BadRequestException("A source does not belong to this draft.");
      const lines: DraftRow[] = b.lines.map((l) => ({ id: l.id, k: l.k, text: l.text, src: l.k === "para" ? l.src : [] }));
      if (JSON.stringify(lines) === JSON.stringify(old)) throw new BadRequestException("Nothing has changed.");
      const v = randomUUID();
      await q("insert into draft_versions (id, draft_id, firm_id, n, origin, body, made_by, as_role) values ($1,$2,$3,$4,'person',$5,$6,ctx_role())", [v, d, me.firmId, last.n + 1, k.sealText(`d/${v}`, JSON.stringify(lines)), me.userId]);
      await audit(q, me, "draft.saved", { matterId: m, entityId: d, detail: { version: last.n + 1 } });
      return { n: last.n + 1 };
    });
  }

  @Roles("partner", "senior") @Post(":d/versions/:n/approve") @HttpCode(200)
  approve(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Param("n") n: string, @Body() body: unknown) {
    const { unverified } = parse(z.object({ unverified: z.number().int().min(0).default(0) }), body ?? {});
    return this.db.as(me, async (q) => {
      await this.draft(q, m, d); const own = (await this.matter(q, m)).title;
      await q("select pg_advisory_xact_lock(hashtextextended('draft:' || $1, 0))", [d]);
      const [v] = await q("select id, n, body, approved_by from draft_versions where draft_id = $1 order by n desc limit 1", [d]);
      if (!v || String(v.n) !== n) throw new ConflictException("There is a newer version. Read that one first.");
      if (v.approved_by) throw new BadRequestException("This version is already approved.");
      const lines = await this.lines(q, me, m, d, v as any), stop = stops(lines);
      if (stop.length) throw new BadRequestException(`Not ready: ${stop.join(", ")}.`);
      // The advocate may approve with a judgment nobody opened, but only knowingly, and the activity log says so.
      const open = (await this.cited(q, me, m, d, own, lines)).filter((c) => c.state !== "verified").length;
      if (open !== unverified) throw new ConflictException(`${open} cited judgment${open === 1 ? " is" : "s are"} not verified. Reload and look at the list before you approve.`);
      if (!(await q("update draft_versions set approved_by = $2, approved_at = now() where id = $1 returning id", [v.id, me.userId])).length) throw new ForbiddenException("You cannot approve this.");
      await audit(q, me, "draft.approved", { matterId: m, entityId: d, detail: { version: v.n, ...(open && { unverified: open }) } });
      return {};
    });
  }

  /** An advocate says that they opened a judgment and compared it with this paragraph. The app cannot check one, and AI never calls this. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post(":d/judgments")
  verify(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Body() body: unknown) { return this.judged(me, m, d, parse(CITE.extend({ source: z.string().trim().min(5, "Say where you read the judgment.").max(500) }), body)); }
  @Roles("partner", "senior", "junior") @Post(":d/judgments/undo") @HttpCode(200)
  unverify(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Body() body: unknown) { return this.judged(me, m, d, parse(CITE, body)); }
  private judged(me: Session, m: string, d: string, b: { n: number; line: string; cite: string; source?: string }) {
    return this.db.as(me, async (q) => {
      const own = (await this.matter(q, m)).title; await this.draft(q, m, d);
      await q("select pg_advisory_xact_lock(hashtextextended('draft:' || $1, 0))", [d]);
      const [v] = await q("select id, n, body from draft_versions where draft_id = $1 order by n desc limit 1", [d]), k = await this.findings.key(q, me, m);
      if (!v || v.n !== b.n) throw new ConflictException("There is a newer version. Read that one first.");
      const l = (JSON.parse(k.openText(`d/${v.id}`, v.body)) as DraftRow[]).find((x) => x.id === b.line), on = l && print(l.text), cite = l && cited(l, own).find((c) => same(c, b.cite));
      if (!on || !cite) throw new BadRequestException("That judgment is not in this paragraph.");
      const mine = (await this.findings.checks(q, me, m, d)).filter((c) => c.on === on && same(c.cite, cite)).map((c) => c.id);
      if (b.source !== undefined) {
        if (mine.length) throw new ConflictException("Someone has already verified this. Reload the page.");
        const x = randomUUID(); await q("insert into draft_citations (id, draft_id, firm_id, body, checked_by) values ($1,$2,$3,$4,$5)", [x, d, me.firmId, k.sealText(`j/${x}`, JSON.stringify({ cite, on, source: b.source })), me.userId]);
      } else if (!mine.length || !(await q("delete from draft_citations where id = any($1) returning id", [mine])).length) throw new ConflictException("This is already not verified. Reload the page.");
      await audit(q, me, b.source !== undefined ? "draft.judgment_verified" : "draft.judgment_unverified", { matterId: m, entityId: d, detail: { version: v.n } });
      return {};
    });
  }

  /** Checked now, and kept with the draft. It shows on a paragraph once a version that names it is saved. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post(":d/sources")
  source(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Body() body: unknown) {
    const s = parse(z.object({ doc: z.string().uuid(), page: z.number().int().positive(), quote: z.string().trim().min(1, "Copy the words from the page.").max(1000) }), body);
    return this.db.as(me, async (q) => { await this.draft(q, m, d); return this.findings.sourceByHand(q, me, m, d, s); });
  }

  /** Everyone on the case may comment, interns too. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post(":d/comments")
  comment(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Body() body: unknown) {
    const b = parse(z.object({ line: z.string(), text: z.string().trim().min(1, "Write a comment first.").max(4000) }), body), x = randomUUID();
    return this.db.as(me, async (q) => {
      await this.draft(q, m, d);
      const [v] = await q("select id, body from draft_versions where draft_id = $1 order by n desc limit 1", [d]), k = await this.findings.key(q, me, m);
      if (!v || !(JSON.parse(k.openText(`d/${v.id}`, v.body)) as DraftRow[]).some((l) => l.id === b.line)) throw new BadRequestException("That paragraph is not in the newest version.");
      await q("insert into draft_comments (id, draft_id, firm_id, line, body, made_by) values ($1,$2,$3,$4,$5,$6)", [x, d, me.firmId, b.line, k.sealText(`c/${x}`, b.text), me.userId]);
      await audit(q, me, "draft.commented", { matterId: m, entityId: d });
      return { id: x };
    });
  }
  @Roles("partner", "senior", "junior") @Post(":d/comments/:c/resolve") @HttpCode(200)
  resolve(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Param("c") c: string) {
    return this.db.as(me, async (q) => {
      await this.draft(q, m, d);
      if (!(await q("update draft_comments set resolved_by = $3, resolved_at = now() where id = $1 and draft_id = $2 and resolved_by is null returning id", [id(c), d, me.userId])).length) throw new NotFoundException("This comment was already resolved or deleted.");
      await audit(q, me, "draft.comment_resolved", { matterId: m, entityId: d });
      return {};
    });
  }
  @Delete(":d/comments/:c")
  uncomment(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Param("c") c: string) {
    return this.db.as(me, async (q) => {
      await this.draft(q, m, d);
      if (!(await q("delete from draft_comments where id = $1 and draft_id = $2 returning id", [id(c), d])).length) throw new ForbiddenException("You can delete only your own comments.");
      await audit(q, me, "draft.comment_deleted", { matterId: m, entityId: d });
      return {};
    });
  }

  @Takes() @Get(":d/word") word(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Query("v") v: string, @Query("notes") notes: string, @Res() res: Response) { return this.file("docx", me, m, d, v, notes, res); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Takes() @Get(":d/pdf") pdf(@Me() me: Session, @Param("id") m: string, @Param("d") d: string, @Query("v") v: string, @Query("notes") notes: string, @Res() res: Response) { return this.file("pdf", me, m, d, v, notes, res); }
  private async file(type: "docx" | "pdf", me: Session, m: string, d: string, want: string, notes: string, res: Response) {
    const { lines, by, look, name } = await this.db.as(me, async (q) => {
      const c = await this.matter(q, m), x = await this.draft(q, m, d);
      const [v] = await q("select v.id, v.n, v.body, v.approved_at, p.name as approved_by from draft_versions v left join users p on p.id = v.approved_by where v.draft_id = $1 and v.n::text = $2", [d, String(want)]);
      if (!v) throw new NotFoundException("Not found.");
      await audit(q, me, "draft.exported", { matterId: m, entityId: d, detail: { version: v.n, type, sources: notes === "1" } });
      const look = x.look ? LOOK.parse(JSON.parse((await this.findings.key(q, me, m)).openText(`l/${d}`, x.look))) : null, at = await this.lines(q, me, m, d, v as any), list = notes === "1" ? await this.cited(q, me, m, d, c.title, at) : [], lines = at.map((l) => ({ ...l, cites: cites(list, l.id) }));
      if (type === "pdf" && lines.reduce((n, l) => n + l.text.length, 0) > 500_000) throw new BadRequestException("This draft is too long for a PDF from here. Download it in Word and save it as PDF there.");
      return { lines, look, by: v.approved_by ? `Version ${v.n}, approved by ${v.approved_by}` : "", name: `${LABEL[x.kind as DraftKind]} - ${c.title} - version ${v.n}${v.approved_by ? "" : " DRAFT"}.${type}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ") };
    });
    const file = type === "pdf" ? await pdf(lines, by, notes === "1", name.replace(/\.pdf$/, ""), look) : court(lines, by, notes === "1", look);
    res.set({ "Content-Type": type === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`, "Cache-Control": "no-store" }).end(file);
  }

  @Roles("partner", "senior", "junior") @Delete(":d")
  remove(@Me() me: Session, @Param("id") m: string, @Param("d") d: string) {
    return this.db.as(me, async (q) => {
      const x = await this.draft(q, m, d);
      if (!(await q("delete from drafts where id = $1 returning id", [d])).length) throw new ForbiddenException("Only a partner or senior advocate can delete this draft.");
      await audit(q, me, "draft.deleted", { matterId: m, entityId: d, detail: { name: LABEL[x.kind as DraftKind] } });
      return {};
    });
  }
}

/** Every draft in the cases a person can open, newest work first. */
@Controller("drafts")
export class AllDraftsController {
  constructor(private db: Db) {}
  @Get()
  list(@Me() me: Session) {
    return this.db.as(me, async (q) => (await q(`select d.id, d.kind, d.matter_id, m.title as matter, m.sample, u.name as by, d.made_by = ctx_user() as mine, j.status, v.n, v.origin, coalesce(v.created_at, d.created_at) as saved_at, w.name as saved_by, p.name as approved_by, exists (select 1 from draft_versions x where x.draft_id = d.id and x.approved_by is not null) as ever
      from drafts d join matters m on m.id = d.matter_id join users u on u.id = d.made_by left join lateral (select status from jobs where draft_id = d.id order by created_at desc, id limit 1) j on true
      left join lateral (select * from draft_versions where draft_id = d.id order by n desc limit 1) v on true left join users w on w.id = v.made_by left join users p on p.id = v.approved_by
      order by coalesce(v.created_at, d.created_at) desc, d.id limit 300`)).map((d) => ({ ...d, label: LABEL[d.kind as DraftKind] })));
  }
}
