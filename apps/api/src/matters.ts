import { BadRequestException, Body, CallHandler, Controller, Delete, ExecutionContext, Get, HttpCode, HttpException, Inject, Injectable, NestInterceptor, NotFoundException, Optional, Param, Patch, Post, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { randomUUID } from "node:crypto";
import { finalize } from "rxjs";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { TYPES } from "./analysis";
import { sha256 } from "./crypto";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Roles, Session, Takes } from "./http";
import { Jobs } from "./jobs";
import { Scanner } from "./scan";
import { Vault } from "./vault";

const text = (n: number) => z.string().trim().max(n);
/** What kind of case it is. The web app has the same list, in lib/case.tsx. */
export const CASE_TYPES = ["Civil suit", "Property", "Rent control", "Family", "Criminal", "Bail", "Cheque case", "Motor accident", "Consumer", "Labour and service", "Writ petition", "Company and commercial", "Arbitration", "Appeal or revision", "Execution", "Other"] as const;
const fields = z.object({ kind: z.union([z.literal(""), z.enum(CASE_TYPES)]), title: text(300).min(1), caseNumber: text(100), court: text(200), side: text(100), about: text(5000) });
export const FULL = "This is the sample case. Create a case of your own to add papers and people from real work.";
export const LIMIT = 25 * 1024 * 1024;

// A case someone may not see looks exactly like one that does not exist.
async function visible(q: Q, m: string) {
  const [r] = await q("select id, title, restricted, sample, delete_after from matters where id = $1", [id(m)]);
  if (!r) throw new NotFoundException("Not found.");
  return r;
}

@Controller("matters")
export class MattersController {
  constructor(private db: Db, @Optional() @Inject(AI) private ai: Ai | null) {}

  @Get()
  list(@Me() me: Session) {
    return this.db.as(me, (q) => q(`select m.id, m.title, m.kind, m.case_number, m.court, m.side, m.status, m.restricted, m.sample, m.ai_allowed, m.updated_at, m.delete_after,
      (select count(*)::int from documents d where d.matter_id = m.id) as documents,
      exists (select 1 from matter_members x where x.matter_id = m.id and x.user_id = $1) as mine,
      (select coalesce(jsonb_agg(u.name order by u.name), '[]') from matter_members x join users u on u.id = x.user_id where x.matter_id = m.id and u.active) as people,
      (select count(*)::int from pages p join documents d on d.id = p.document_id where d.matter_id = m.id and p.how in ('scan', 'font')) as unread,
      (select count(*)::int from pages p join documents d on d.id = p.document_id where d.matter_id = m.id and p.how = 'ai') as unchecked,
      (select count(*)::int from documents d where d.matter_id = m.id and not exists (select 1 from pages p where p.document_id = d.id)
        and (select j.status from jobs j where j.document_id = d.id and j.kind in ('extract', 'transcribe') order by j.created_at desc, j.id limit 1) = 'failed') as failed,
      (select count(*)::int from findings f where f.matter_id = m.id and f.kind = 'event' and f.state = 'accepted') as events,
      (select count(*)::int from findings f where f.matter_id = m.id and f.kind in ('event', 'party', 'dispute') and f.state = 'new') as fresh,
      (select count(*)::int from drafts d where d.matter_id = m.id) as drafts,
      (select count(*)::int from drafts d where d.matter_id = m.id and (select v.approved_at from draft_versions v where v.draft_id = d.id order by v.n desc limit 1) is not null) as approved,
      (select min(h.on_date)::text from hearings h where h.matter_id = m.id and h.on_date >= today_india()) as next
      from matters m order by m.status desc, m.updated_at desc`, [me.userId]));
  }
  @Roles("partner", "senior", "junior") @Post()
  create(@Me() me: Session, @Body() body: unknown) {
    const b = parse(fields.partial().required({ title: true }), body), m = randomUUID();
    return this.db.as(me, async (q) => {
      await q("insert into matters (id, firm_id, created_by, title, case_number, court, side, about, kind) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [m, me.firmId, me.userId, b.title, b.caseNumber ?? "", b.court ?? "", b.side ?? "", b.about ?? "", b.kind ?? ""]);
      await audit(q, me, "case.created", { matterId: m, detail: { title: b.title } });
      return { id: m };
    });
  }
  @Get(":id")
  one(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      await visible(q, m);
      return {
        ...(await q("select id, title, kind, case_number, court, side, about, status, restricted, sample, ai_allowed, created_at, closed_at, delete_after, (select name from users where id = delete_by) as delete_by, (select max(expires_at) from support_grants g where g.matter_id = matters.id and g.revoked_at is null and g.expires_at > now()) as support_until from matters where id = $1", [m]))[0],
        ai: !!this.ai,
        // Where the work stands. The database's own rules decide what is counted, so a person sees only their own tasks here.
        ...(await q(`select today_india()::text as today,
          (select jsonb_build_object('id', h.id, 'date', h.on_date, 'time', to_char(h.at, 'HH24:MI'), 'purpose', h.purpose, 'place', h.place) from hearings h where h.matter_id = $1 and h.on_date >= today_india() and h.result = '' order by h.on_date, h.at nulls last, h.id limit 1) as next,
          (select jsonb_build_object('id', t.id, 'date', t.due, 'what', t.what, 'sure', t.confirmed_by is not null) from deadlines t where t.matter_id = $1 and t.done_on is null order by t.due, t.id limit 1) as filing,
          (select count(*)::int from hearings h where h.matter_id = $1 and h.on_date < today_india() and h.result = '') as owed,
          (select count(*)::int from tasks t where t.matter_id = $1 and t.status <> 'approved') as tasks,
          (select count(*)::int from tasks t where t.matter_id = $1 and t.status in ('open', 'returned') and t.due < today_india()) as late,
          (select count(*)::int from findings f where f.matter_id = $1 and f.kind = 'event' and f.state = 'accepted') as events,
          (select count(*)::int from findings f where f.matter_id = $1 and f.kind <> 'strategy' and f.state = 'new') as fresh,
          (select count(*)::int from findings f where f.matter_id = $1 and f.kind = 'strategy' and f.state = 'accepted') as strategy,
          (select count(*)::int from findings f where f.matter_id = $1 and f.kind = 'strategy' and f.state = 'new') as strategy_new,
          (select count(*)::int from drafts d where d.matter_id = $1) as drafts,
          (select count(*)::int from drafts d where d.matter_id = $1 and (select v.approved_by is not null from draft_versions v where v.draft_id = d.id order by v.n desc limit 1)) as approved`, [m]))[0],
        people: await q("select u.id, u.name, u.role, u.active from matter_members x join users u on u.id = x.user_id where x.matter_id = $1 order by u.name", [m]),
        parties: await q("select p.id, p.client_id, coalesce(c.name, p.name) as name, c.phone from parties p left join clients c on c.id = p.client_id where p.matter_id = $1 order by p.client_id is null, p.created_at, p.id", [m]),
        documents: await q(`select d.id, d.title, d.type, d.type_ai, exists (select 1 from paper_reviews r where r.document_id = d.id and r.kind = 'summary') as summary, exists (select 1 from jobs j where j.document_id = d.id and j.kind in ('summary', 'clauses', 'check') and j.status in ('queued', 'running')) as thinking, d.filename, d.mime, d.size, d.do_not_quote, d.no_ai, d.own_draft, d.created_at, u.name as uploaded_by,
          (select count(*)::int from pages p where p.document_id = d.id) as pages, (select count(*)::int from pages p where p.document_id = d.id and p.how in ('scan', 'font')) as unread,
          (select count(*)::int from pages p where p.document_id = d.id and p.how = 'ai') as unchecked,
          (select jsonb_build_object('kind', j.kind, 'status', j.status, 'done', j.done, 'total', j.total, 'message', j.message) from jobs j where j.document_id = d.id and j.kind in ('extract', 'transcribe') order by j.created_at desc, j.id limit 1) as job
          from documents d join users u on u.id = d.uploaded_by where d.matter_id = $1 order by d.created_at, d.id`, [m]),
      };
    });
  }
  @Roles("partner", "senior") @Patch(":id")
  update(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(fields.extend({ status: z.enum(["open", "closed"]), restricted: z.boolean(), aiAllowed: z.boolean() }).partial(), body);
    return this.db.as(me, async (q) => {
      const old = await visible(q, m);
      if (old.sample && [b.title, b.kind, b.caseNumber, b.court, b.side, b.about].some((v) => v !== undefined)) throw new BadRequestException("The sample case keeps its details. Create a case of your own for real work.");
      if (b.status === "open" && old.delete_after) throw new BadRequestException("This case is going to be deleted. A partner has to stop that first.");
      // Whoever restricts a case stays on it, so it cannot end up with nobody.
      if (b.restricted && !old.restricted) await q("insert into matter_members (matter_id, user_id, firm_id) values ($1,$2,$3) on conflict do nothing", [m, me.userId, me.firmId]);
      await q(`update matters set title = coalesce($2, title), case_number = coalesce($3, case_number), court = coalesce($4, court), side = coalesce($5, side),
        about = coalesce($6, about), status = coalesce($7, status), restricted = coalesce($8, restricted), ai_allowed = coalesce($9, ai_allowed), kind = coalesce($10, kind), updated_at = now() where id = $1`,
        [m, b.title, b.caseNumber, b.court, b.side, b.about, b.status, b.restricted, b.aiAllowed, b.kind]);
      await audit(q, me, "case.changed", { matterId: m, detail: { fields: Object.keys(b), ...(b.status && { status: b.status }), ...(b.restricted !== undefined && { restricted: b.restricted }), ...(b.aiAllowed !== undefined && { aiAllowed: b.aiAllowed }) } });
      return {};
    });
  }

  @Roles("partner", "senior") @Post(":id/people") @HttpCode(200)
  add(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const { userId } = parse(z.object({ userId: z.string().uuid() }), body);
    return this.db.as(me, async (q) => {
      await visible(q, m);
      const [p] = await q("select name from users where id = $1 and active", [userId]);
      if (!p) throw new NotFoundException("Not found.");
      await q("insert into matter_members (matter_id, user_id, firm_id) values ($1,$2,$3) on conflict do nothing", [m, userId, me.firmId]);
      await audit(q, me, "case.person_added", { matterId: m, entityId: userId, detail: { name: p.name } });
      return {};
    });
  }
  @Roles("partner", "senior") @Delete(":id/people/:user")
  remove(@Me() me: Session, @Param("id") m: string, @Param("user") u: string) {
    return this.db.as(me, async (q) => {
      await visible(q, m);
      await q("select pg_advisory_xact_lock(hashtextextended('case:' || $1, 0))", [m]);
      const left = await q("select 1 from matter_members x join users u on u.id = x.user_id where x.matter_id = $1 and x.user_id <> $2 and u.active", [m, id(u)]);
      if (!left.length) throw new BadRequestException("A case needs at least one person. Add someone else first.");
      const gone = await q("delete from matter_members where matter_id = $1 and user_id = $2 returning 1", [m, u]);
      if (!gone.length) throw new NotFoundException("Not found.");
      await audit(q, me, "case.person_removed", { matterId: m, entityId: u });
      return {};
    });
  }
}

/** Decided from the file's own bytes. The name and the browser's claim are not trusted. */
export function sniff(b: Buffer): string | null {
  const at = (o: number, s: string) => b.subarray(o, o + s.length).toString("latin1") === s;
  if (at(0, "%PDF-")) return "application/pdf";
  if (at(0, "PK\x03\x04") && b.includes("word/document.xml")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (at(0, "\xff\xd8\xff")) return "image/jpeg";
  if (at(0, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  try { if (!b.includes(0) && b.length) { new TextDecoder("utf-8", { fatal: true }).decode(b); return "text/plain"; } } catch { /* not text */ }
  return null;
}

/** Multer reads names as Latin-1, which breaks Malayalam file names. */
export const nameOf = (f: Express.Multer.File) => Buffer.from(f.originalname, "latin1").toString("utf8").replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(0, 200) || "document";
export const WRONG_TYPE = "This type of file is not accepted. Use PDF, Word (.docx), text, JPEG, PNG or WebP.", NO_ROOM = "Your firm's storage is full, so this was not added. Delete papers you no longer need, or contact Auxzon for more.";

/** A file is held in memory while it is checked and locked, so each person adds only a few at the same time. */
@Injectable()
export class Few implements NestInterceptor {
  private now = new Map<string, number>();
  intercept(c: ExecutionContext, next: CallHandler) {
    const u = c.switchToHttp().getRequest<{ session: Session }>().session.userId, n = this.now.get(u) ?? 0;
    if (n >= 3) throw new HttpException("Other files of yours are still being added. Try this one again in a moment.", 429);
    this.now.set(u, n + 1);
    return next.handle().pipe(finalize(() => { const n = this.now.get(u)! - 1; if (n) this.now.set(u, n); else this.now.delete(u); }));
  }
}

@Controller("matters/:id/documents")
export class DocumentsController {
  constructor(private db: Db, private vault: Vault, private jobs: Jobs, private scanner: Scanner) {}

  @Throttle({ default: { limit: 120, ttl: 60_000 } }) @Post() @UseInterceptors(Few, FileInterceptor("file", { limits: { fileSize: LIMIT, files: 1 } }))
  async upload(@Me() me: Session, @Param("id") m: string, @UploadedFile() f?: Express.Multer.File) {
    if (!f) throw new BadRequestException("Choose a file.");
    if ((await this.db.as(me, (q) => visible(q, m))).sample) throw new BadRequestException(FULL);
    const mime = sniff(f.buffer);
    if (!mime) throw new BadRequestException(WRONG_TYPE);
    const name = nameOf(f);
    await this.scanner.check(me, f.buffer, name, m);
    const d = randomUUID(), place = { firm: me.firmId, matter: m, doc: d }, key = await this.vault.put(place, f.buffer);
    try {
      await this.db.as(me, async (q) => {
        await q("insert into documents (id, firm_id, matter_id, title, filename, mime, size, sha256, file_key, uploaded_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [d, me.firmId, m, name.replace(/\.[^.]+$/, "") || name, name, mime, f.size, sha256(f.buffer), key, me.userId]);
        await audit(q, me, "document.added", { matterId: m, entityId: d, detail: { filename: name } });
        await q("insert into jobs (firm_id, matter_id, document_id, kind, requested_by) values ($1,$2,$3,'extract',$4)", [me.firmId, m, d, me.userId]);
      });
    } catch (e: any) {
      await this.vault.remove(place).catch(() => {});
      throw e?.code === "AX002" ? new BadRequestException(NO_ROOM) : e;
    }
    this.jobs.kick();
    return { id: d };
  }

  @Takes() @Get(":doc/file")
  async download(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Res() res: Response) {
    const r = await this.db.as(me, async (q) => {
      const [r] = await q("select filename, mime, file_key from documents where id = $1 and matter_id = $2", [id(d), id(m)]);
      if (!r) throw new NotFoundException("Not found.");
      await audit(q, me, "document.opened", { matterId: m, entityId: d, detail: { filename: r.filename } });
      return r;
    });
    const data = await this.vault.get({ firm: me.firmId, matter: m, doc: d }, r.file_key);
    res.set({ "Content-Type": r.mime, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(r.filename).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`, "Cache-Control": "no-store" });
    res.end(data);
  }

  @Roles("partner", "senior", "junior") @Patch(":doc")
  update(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Body() body: unknown) {
    const b = parse(z.object({ title: text(300).min(1), type: z.union([z.enum(TYPES), z.literal("")]), doNotQuote: z.boolean(), noAi: z.boolean(), ownDraft: z.boolean() }).partial(), body);
    return this.db.as(me, async (q) => {
      const r = await q("update documents set title = coalesce($3, title), do_not_quote = coalesce($4, do_not_quote), no_ai = coalesce($5, no_ai), own_draft = coalesce($7, own_draft), type = coalesce($6, type), type_ai = type_ai and $6::text is null where id = $1 and matter_id = $2 returning 1", [id(d), id(m), b.title, b.doNotQuote, b.noAi, b.type, b.ownDraft]);
      if (!r.length) throw new NotFoundException("Not found.");
      await audit(q, me, "document.changed", { matterId: m, entityId: d, detail: b });
      return {};
    });
  }

  /** Removing the row removes the file's only key, so even a leftover or backed-up copy of the file cannot be read. */
  @Roles("partner", "senior") @Delete(":doc")
  async remove(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) {
    await this.db.as(me, async (q) => {
      // Unreviewed AI writing that rests on this paper goes with it. So does what names no source, and the summary, since they may draw on any paper.
      await q("delete from findings where matter_id = $2 and origin = 'ai' and state = 'new' and first_body is null and (kind = 'summary' or id in (select finding_id from finding_sources where document_id = $1) or not exists (select 1 from finding_sources s where s.finding_id = findings.id))", [id(d), id(m)]);
      // An answer resting on it goes too, and so does one that does not say what it rests on. The question stays, to be asked again.
      await q("with gone as (update questions set answer = null, withdrawn = true, unsourced = false, answered_at = null where matter_id = $2 and answer is not null and (unsourced or id in (select question_id from answer_sources where document_id = $1)) returning id) delete from answer_sources where question_id in (select id from gone)", [id(d), id(m)]);
      // A check of a draft that was given this paper may repeat what it said.
      await q("delete from paper_reviews where matter_id = $2 and $1 = any(used)", [id(d), id(m)]);
      const [r] = await q("delete from documents where id = $1 and matter_id = $2 returning filename", [id(d), id(m)]);
      if (!r) throw new NotFoundException("Not found.");
      await audit(q, me, "document.deleted", { matterId: m, entityId: d, detail: { filename: r.filename } });
    });
    await this.vault.remove({ firm: me.firmId, matter: m, doc: d }).catch((e) => console.error("Encrypted file left behind:", e.message));
    return {};
  }
}

/** Finds a case, client, paper or task by its name, from anywhere in the app. Words inside papers are searched in the case itself. */
@Controller("find")
export class FindController {
  constructor(private db: Db) {}
  // Sent as a body, so that a client's name is never part of an address that gets logged.
  @Throttle({ default: { limit: 120, ttl: 60_000 } }) @Post() @HttpCode(200)
  find(@Me() me: Session, @Body() body: unknown) {
    const { words } = parse(z.object({ words: z.string().trim().min(2, "Type at least two letters.").max(100) }), body), w = words.toLowerCase().split(/\s+/).slice(0, 8);
    const has = (x: string) => `(select bool_and(position(w in lower(${x})) > 0) from unnest($1::text[]) w)`;
    return this.db.as(me, async (q) => ({
      cases: await q(`select m.id, m.title, m.case_number, m.court, m.status from matters m where ${has("concat_ws(' ', m.title, m.case_number, m.court)")} order by m.status desc, m.updated_at desc, m.id limit 6`, [w]),
      clients: await q(`select c.id, c.name, c.phone from clients c where ${has("concat_ws(' ', c.name, c.phone)")} order by lower(c.name), c.id limit 5`, [w]),
      papers: await q(`select d.id, d.matter_id, d.title, m.title as matter from documents d join matters m on m.id = d.matter_id where ${has("d.title")} order by m.status desc, d.created_at desc, d.id limit 6`, [w]),
      tasks: await q(`select t.id, t.matter_id, t.title, m.title as matter from tasks t join matters m on m.id = t.matter_id where t.status <> 'approved' and m.status = 'open' and ${has("t.title")} order by t.due nulls last, t.id limit 5`, [w]),
    }));
  }
}
