import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, Db, Q } from "./db";
import { FULL } from "./matters";
import { id, Me, parse, Roles, Session } from "./http";

const text = (n: number) => z.string().trim().max(n), NAME = text(200).min(2), decision = text(500).optional();
const FIELDS = z.object({ name: NAME, phone: text(100), email: z.union([z.literal(""), z.string().trim().email().max(254)]), address: text(1000), note: text(2000) });
export interface Match { kind: "client" | "opponent" | "title"; same: boolean; name: string; matter_id: string | null; title: string | null; client_id: string | null }
export interface Found { matches: Match[]; hidden: boolean }

async function look(q: Q, name: string, side: "client" | "opponent" | "any", here?: string, self?: string): Promise<Found> {
  if (!(await q("select cardinality(name_words($1)) as n", [name]))[0].n) throw new BadRequestException("Enter the full name, not only initials.");
  const rows = await q("select * from conflict_check($1, $2, $3, $4)", [name, side, here ?? null, self ?? null]);
  return { matches: rows.filter((r) => r.kind !== "hidden"), hidden: rows.some((r) => r.kind === "hidden") };
}
/** Nothing is added while the name matches another one, until a partner or senior has looked and written down why it is all right. */
async function clear(q: Q, me: Session, name: string, side: "client" | "opponent", why: string | undefined, here?: string, self?: string): Promise<{ stop?: Found; detail: object }> {
  const f = await look(q, name, side, here, self);
  if (!f.matches.length && !f.hidden) return { detail: {} };
  if (why) {
    if (me.role !== "partner" && me.role !== "senior") throw new ForbiddenException("This name matches another one. A partner or senior advocate has to decide.");
    return { detail: { decision: why, found: f.matches.length, hidden: f.hidden } };
  }
  await audit(q, me, "conflict.checked", { matterId: here, detail: { name, found: f.matches.length, hidden: f.hidden } });
  return { stop: f, detail: {} };
}
const linked = (e: any) => { throw e?.code === "23503" ? new BadRequestException("This client is on a case. Take them off it first.") : e?.code === "23505" ? new BadRequestException("This client is already on the case.") : e; };

@Controller()
export class ClientsController {
  constructor(private db: Db) {}
  private async one(q: Q, c: string) { const [r] = await q("select id, name, phone, email, address, note, created_at from clients where id = $1", [id(c)]); if (!r) throw new NotFoundException("Not found."); return r; }
  private async matter(q: Q, m: string) { const [r] = await q("select id, restricted, sample from matters where id = $1", [id(m)]); if (!r) throw new NotFoundException("Not found."); return r; }

  /** The sample case is left out of conflict checks, so nobody real may be put on it. */
  private async real(q: Q, m: string) { if ((await this.matter(q, m)).sample) throw new BadRequestException(FULL); }

  /** Each question is written to the activity log, since it can show that a case exists. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("conflicts") @HttpCode(200)
  check(@Me() me: Session, @Body() body: unknown) {
    const { name } = parse(z.object({ name: NAME }), body);
    return this.db.as(me, async (q) => { const f = await look(q, name, "any"); await audit(q, me, "conflict.checked", { detail: { name, found: f.matches.length, hidden: f.hidden } }); return f; });
  }

  @Get("clients")
  list(@Me() me: Session) {
    return this.db.as(me, (q) => q(`select c.id, c.name, c.phone, c.email, count(m.id)::int as cases, count(m.id) filter (where m.status = 'open')::int as open
      from clients c left join parties p on p.client_id = c.id left join matters m on m.id = p.matter_id group by c.id, c.name, c.phone, c.email order by lower(c.name), c.id`));
  }
  @Get("clients/:id")
  get(@Me() me: Session, @Param("id") c: string) {
    return this.db.as(me, async (q) => ({ ...(await this.one(q, c)), cases: await q("select m.id, m.title, m.case_number, m.court, m.status, case when m.status = 'open' then (select min(h.on_date)::text from hearings h where h.matter_id = m.id and h.on_date >= today_india()) end as next from parties p join matters m on m.id = p.matter_id where p.client_id = $1 order by m.status desc, m.updated_at desc", [c]) }));
  }
  /** With a case, the client is put on it at the same time. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("clients")
  add(@Me() me: Session, @Body() body: unknown) {
    const b = parse(FIELDS.partial().required({ name: true }).extend({ matterId: z.string().uuid().optional(), decision }), body), c = randomUUID();
    return this.db.as(me, async (q) => {
      if (b.matterId) await this.real(q, b.matterId);
      const ok = await clear(q, me, b.name, "client", b.decision, b.matterId); if (ok.stop) return { id: null, ...ok.stop };
      await q("insert into clients (id, firm_id, created_by, name, phone, email, address, note) values ($1,$2,$3,$4,$5,$6,$7,$8)", [c, me.firmId, me.userId, b.name, b.phone ?? "", b.email ?? "", b.address ?? "", b.note ?? ""]);
      if (b.matterId) await q("insert into parties (firm_id, matter_id, client_id) values ($1,$2,$3)", [me.firmId, b.matterId, c]);
      await audit(q, me, "client.added", { matterId: b.matterId, entityId: c, detail: { name: b.name, ...ok.detail } });
      return { id: c };
    });
  }
  @Roles("partner", "senior", "junior") @Patch("clients/:id")
  change(@Me() me: Session, @Param("id") c: string, @Body() body: unknown) {
    const b = parse(FIELDS.partial().extend({ decision }), body);
    return this.db.as(me, async (q) => {
      if ((await q("select 1 from parties p join matters m on m.id = p.matter_id where p.client_id = $1 and m.sample", [id(c)])).length) throw new BadRequestException("This client is invented and belongs to the sample case. Add your own clients under New client.");
      const old = await this.one(q, c), about = await this.hush(q, c), ok = b.name && b.name !== old.name ? await clear(q, me, b.name, "client", b.decision, about, c) : { detail: {} };
      if (ok.stop) return { id: null, ...ok.stop };
      await q("update clients set name = coalesce($2, name), phone = coalesce($3, phone), email = coalesce($4, email), address = coalesce($5, address), note = coalesce($6, note) where id = $1", [c, b.name, b.phone, b.email, b.address, b.note]);
      await audit(q, me, "client.changed", { matterId: about, entityId: c, detail: { name: b.name ?? old.name, fields: Object.keys(b).filter((k) => k !== "decision"), ...ok.detail } });
      return { id: c };
    });
  }
  /** If all the client's cases are restricted, the entry in the activity log is tied to one of them, so that it does not give the name away. */
  private async hush(q: Q, c: string): Promise<string | undefined> {
    const rows = await q("select m.id, m.restricted from parties p join matters m on m.id = p.matter_id where p.client_id = $1", [c]);
    return rows.length && rows.every((r) => r.restricted) ? rows[0].id : undefined;
  }
  @Roles("partner", "senior") @Delete("clients/:id")
  remove(@Me() me: Session, @Param("id") c: string) {
    return this.db.as(me, async (q) => {
      const old = await this.one(q, c);
      await q("delete from clients where id = $1", [c]).catch(linked);
      await audit(q, me, "client.deleted", { entityId: c, detail: { name: old.name } });
      return {};
    });
  }

  /** Someone on a case: one of our clients by id, or an opponent by name. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("matters/:id/parties")
  join(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(z.union([z.object({ clientId: z.string().uuid(), decision }).strict(), z.object({ name: NAME, decision }).strict()]), body), p = randomUUID();
    return this.db.as(me, async (q) => {
      await this.real(q, m);
      const c = "clientId" in b ? b.clientId : undefined, name = "clientId" in b ? (await this.one(q, b.clientId)).name as string : b.name;
      const ok = await clear(q, me, name, c ? "client" : "opponent", b.decision, m, c); if (ok.stop) return { id: null, ...ok.stop };
      await q("insert into parties (id, firm_id, matter_id, client_id, name) values ($1,$2,$3,$4,$5)", [p, me.firmId, m, c ?? null, c ? null : name]).catch(linked);
      await audit(q, me, "party.added", { matterId: m, entityId: p, detail: { name, side: c ? "client" : "opponent", ...ok.detail } });
      return { id: p };
    });
  }
  @Roles("partner", "senior", "junior") @Delete("matters/:id/parties/:party")
  leave(@Me() me: Session, @Param("id") m: string, @Param("party") p: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m), [old] = await q("select p.client_id, coalesce(c.name, p.name) as name from parties p left join clients c on c.id = p.client_id where p.id = $1 and p.matter_id = $2", [id(p), m]);
      if (!old) throw new NotFoundException("Not found.");
      await q("delete from parties where id = $1", [p]);
      // A client left on no case is seen by every partner, which would give away who the restricted case is for.
      if (c.restricted && old.client_id && !(await q("select 1 from parties where client_id = $1", [old.client_id])).length) {
        if (me.role === "junior") throw new ForbiddenException("This client is on no other case, and this case is restricted. A partner or senior advocate has to take them off.");
        await q("delete from clients where id = $1", [old.client_id]).catch(linked);
      }
      await audit(q, me, "party.removed", { matterId: m, entityId: p, detail: { name: old.name } });
      return {};
    });
  }
}
