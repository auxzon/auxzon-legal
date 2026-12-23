import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { CONFIG, Config } from "./config";
import { open, seal, sha256 } from "./crypto";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Roles, Session } from "./http";
import { Storage } from "./storage";

const text = (n: number) => z.string().trim().max(n);
const fields = z.object({ title: text(300).min(1), caseNumber: text(100), court: text(200), side: text(100), about: text(5000) });
const LIMIT = 25 * 1024 * 1024;

// A case someone may not see looks exactly like one that does not exist.
async function visible(q: Q, m: string) {
  const [r] = await q("select id, title, restricted from matters where id = $1", [id(m)]);
  if (!r) throw new NotFoundException("Not found.");
  return r;
}

@Controller("matters")
export class MattersController {
  constructor(private db: Db) {}

  @Get()
  list(@Me() me: Session) {
    return this.db.as(me, (q) => q(`select m.id, m.title, m.case_number, m.court, m.side, m.status, m.restricted, m.updated_at,
      (select count(*)::int from documents d where d.matter_id = m.id) as documents,
      exists (select 1 from matter_members x where x.matter_id = m.id and x.user_id = $1) as mine
      from matters m order by m.status desc, m.updated_at desc`, [me.userId]));
  }
  @Roles("partner", "senior", "junior") @Post()
  create(@Me() me: Session, @Body() body: unknown) {
    const b = parse(fields.partial().required({ title: true }), body), m = randomUUID();
    return this.db.as(me, async (q) => {
      await q("insert into matters (id, firm_id, created_by, title, case_number, court, side, about) values ($1,$2,$3,$4,$5,$6,$7,$8)", [m, me.firmId, me.userId, b.title, b.caseNumber ?? "", b.court ?? "", b.side ?? "", b.about ?? ""]);
      await audit(q, me, "case.created", { matterId: m, detail: { title: b.title } });
      return { id: m };
    });
  }
  @Get(":id")
  one(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      await visible(q, m);
      return {
        ...(await q("select id, title, case_number, court, side, about, status, restricted, created_at from matters where id = $1", [m]))[0],
        people: await q("select u.id, u.name, u.role, u.active from matter_members x join users u on u.id = x.user_id where x.matter_id = $1 order by u.name", [m]),
        documents: await q("select d.id, d.title, d.filename, d.mime, d.size, d.do_not_quote, d.created_at, u.name as uploaded_by from documents d join users u on u.id = d.uploaded_by where d.matter_id = $1 order by d.created_at, d.id", [m]),
      };
    });
  }
  @Roles("partner", "senior") @Patch(":id")
  update(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(fields.extend({ status: z.enum(["open", "closed"]), restricted: z.boolean() }).partial(), body);
    return this.db.as(me, async (q) => {
      const old = await visible(q, m);
      // Whoever restricts a case stays on it, so it cannot end up with nobody.
      if (b.restricted && !old.restricted) await q("insert into matter_members (matter_id, user_id, firm_id) values ($1,$2,$3) on conflict do nothing", [m, me.userId, me.firmId]);
      await q(`update matters set title = coalesce($2, title), case_number = coalesce($3, case_number), court = coalesce($4, court), side = coalesce($5, side),
        about = coalesce($6, about), status = coalesce($7, status), restricted = coalesce($8, restricted), updated_at = now() where id = $1`,
        [m, b.title, b.caseNumber, b.court, b.side, b.about, b.status, b.restricted]);
      await audit(q, me, "case.changed", { matterId: m, detail: { fields: Object.keys(b), ...(b.status && { status: b.status }), ...(b.restricted !== undefined && { restricted: b.restricted }) } });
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

@Controller("matters/:id/documents")
export class DocumentsController {
  private master: Buffer;
  constructor(private db: Db, private store: Storage, @Inject(CONFIG) c: Config) { this.master = Buffer.from(c.MASTER_KEY, "base64"); }
  private key(firm: string, m: string, d: string) { return `${firm}/${m}/${d}`; }

  @Post() @UseInterceptors(FileInterceptor("file", { limits: { fileSize: LIMIT, files: 1 } }))
  async upload(@Me() me: Session, @Param("id") m: string, @UploadedFile() f?: Express.Multer.File) {
    if (!f) throw new BadRequestException("Choose a file.");
    await this.db.as(me, (q) => visible(q, m));
    const mime = sniff(f.buffer);
    if (!mime) throw new BadRequestException("This type of file is not accepted. Use PDF, Word (.docx), text, JPEG, PNG or WebP.");
    // Multer reads names as Latin-1, which breaks Malayalam file names.
    const name = Buffer.from(f.originalname, "latin1").toString("utf8").replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(0, 200) || "document";
    const d = randomUUID(), where = this.key(me.firmId, m, d), fileKey = randomBytes(32);
    await this.store.put(where, seal(fileKey, f.buffer, where));
    try {
      return await this.db.as(me, async (q) => {
        await q("insert into documents (id, firm_id, matter_id, title, filename, mime, size, sha256, file_key, uploaded_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [d, me.firmId, m, name.replace(/\.[^.]+$/, "") || name, name, mime, f.size, sha256(f.buffer), seal(this.master, fileKey, where).toString("base64"), me.userId]);
        await audit(q, me, "document.added", { matterId: m, entityId: d, detail: { filename: name } });
        return { id: d };
      });
    } catch (e) { await this.store.remove(where).catch(() => {}); throw e; }
  }

  @Get(":doc/file")
  async download(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Res() res: Response) {
    const r = await this.db.as(me, async (q) => {
      const [r] = await q("select filename, mime, file_key from documents where id = $1 and matter_id = $2", [id(d), id(m)]);
      if (!r) throw new NotFoundException("Not found.");
      await audit(q, me, "document.opened", { matterId: m, entityId: d, detail: { filename: r.filename } });
      return r;
    });
    const where = this.key(me.firmId, m, d);
    const data = open(open(this.master, Buffer.from(r.file_key, "base64"), where), await this.store.get(where), where);
    res.set({ "Content-Type": r.mime, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(r.filename).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`, "Cache-Control": "no-store" });
    res.end(data);
  }

  @Roles("partner", "senior", "junior") @Patch(":doc")
  update(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string, @Body() body: unknown) {
    const b = parse(z.object({ title: text(300).min(1), doNotQuote: z.boolean() }).partial(), body);
    return this.db.as(me, async (q) => {
      const r = await q("update documents set title = coalesce($3, title), do_not_quote = coalesce($4, do_not_quote) where id = $1 and matter_id = $2 returning 1", [id(d), id(m), b.title, b.doNotQuote]);
      if (!r.length) throw new NotFoundException("Not found.");
      await audit(q, me, "document.changed", { matterId: m, entityId: d, detail: b });
      return {};
    });
  }

  /** Removing the row removes the file's only key, so even a leftover or backed-up copy of the file cannot be read. */
  @Roles("partner", "senior") @Delete(":doc")
  async remove(@Me() me: Session, @Param("id") m: string, @Param("doc") d: string) {
    await this.db.as(me, async (q) => {
      const [r] = await q("delete from documents where id = $1 and matter_id = $2 returning filename", [id(d), id(m)]);
      if (!r) throw new NotFoundException("Not found.");
      await audit(q, me, "document.deleted", { matterId: m, entityId: d, detail: { filename: r.filename } });
    });
    await this.store.remove(this.key(me.firmId, m, d)).catch((e) => console.error("Encrypted file left behind:", e.message));
    return {};
  }
}
