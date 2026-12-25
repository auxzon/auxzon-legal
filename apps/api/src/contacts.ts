import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Ai, AI } from "./ai";
import type { NotedLine } from "./analysis";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { DAY } from "./hearings";
import { id, Me, parse, Roles, Session } from "./http";
import { Jobs } from "./jobs";
import { datesIn, find } from "./quotes";
import { spend } from "./usage";

export const TALK = { meeting: "Meeting", call: "Phone call", message: "Message", email: "Email", letter: "Letter" } as const;
type Talk = { subject: string; who: string; text: string };
const text = (n: number) => z.string().trim().max(n), FIELDS = z.object({ kind: z.enum(["meeting", "call", "message", "email", "letter"]), date: DAY, clientId: z.union([z.literal(""), z.string().uuid()]).nullish(), who: text(200), subject: text(200).min(1), text: text(20_000), lawyersOnly: z.boolean() });
const ROW = `select x.id, x.matter_id, x.kind, x.on_date::text as date, x.lawyers_only, x.body, x.summary, x.rev, x.client_id, x.created_at, x.checked_at, x.made_by = ctx_user() or is_lead() as may, c.name as client, u.name as by, v.name as checked_by, j.status as job, j.message
  from contacts x join users u on u.id = x.made_by left join clients c on c.id = x.client_id left join users v on v.id = x.checked_by left join lateral (select status, message from jobs where contact_id = x.id order by created_at desc, id limit 1) j on true`;

/** Calls, meetings and other contact about a case, with the notes of each. */
@Controller()
export class ContactsController {
  constructor(private db: Db, private findings: Findings, private jobs: Jobs, @Optional() @Inject(AI) private ai: Ai | null) {}
  private async matter(q: Q, m: string) { const [c] = await q("select id, ai_allowed from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found."); return c; }
  private async one(q: Q, m: string, c: string) { const [x] = await q(`${ROW} where x.id = $1 and x.matter_id = $2`, [id(c), id(m)]); if (!x) throw new NotFoundException("Not found."); return x; }
  private async onCase(q: Q, m: string, c: string) { if (!(await q("select 1 from parties where matter_id = $1 and client_id = $2", [m, c])).length) throw new BadRequestException("Choose a client who is on this case."); }
  private may(x: any) { if (!x.may) throw new ForbiddenException("Only the person who wrote this, a partner or a senior advocate can change it."); }
  private when(b: { date?: string }, today: string) { if (b.date && b.date > today) throw new BadRequestException("This day has not come yet."); }

  @Get("matters/:id/contacts")
  list(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m), rows = await q(`${ROW} where x.matter_id = $1 order by x.on_date desc, x.created_at desc, x.id`, [m]), k = rows.length ? await this.findings.key(q, me, m) : null;
      return { ai: !!this.ai, allowed: c.ai_allowed, today: (await q("select today_india()::text as d"))[0].d as string, clients: await q("select c.id, c.name from parties p join clients c on c.id = p.client_id where p.matter_id = $1 order by p.created_at, c.id", [m]),
        contacts: rows.map(({ body, summary, message: _, ...x }) => { const b = JSON.parse(k!.openText(`ct/${x.id}`, body)) as Talk; return { ...x, subject: b.subject, who: b.who, start: b.text.replace(/\s+/g, " ").slice(0, 160), summarised: !!summary }; }) };
    });
  }
  @Get("matters/:id/contacts/:c")
  get(@Me() me: Session, @Param("id") m: string, @Param("c") c: string) {
    return this.db.as(me, async (q) => {
      const a = await this.matter(q, m), { body, summary, ...x } = await this.one(q, m, c), k = await this.findings.key(q, me, m), b = JSON.parse(k.openText(`ct/${c}`, body)) as Talk, known = datesIn(`${b.subject}\n${b.text}`);
      // The quote and the dates are looked for again each time. Nothing about them is stored.
      return { ...x, ...b, ai: !!this.ai, allowed: a.ai_allowed, clients: await q("select c.id, c.name from parties p join clients c on c.id = p.client_id where p.matter_id = $1 order by p.created_at, c.id", [m]),
        summary: summary ? (JSON.parse(k.openText(`cs/${c}`, summary)) as NotedLine[]).map((l) => ({ ...l, found: !!l.quote && !!find(b.text, l.quote), strange: [...datesIn(l.text)].filter((d) => !known.has(d)) })) : null };
    });
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post("matters/:id/contacts")
  add(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(FIELDS.partial().required({ kind: true, date: true, subject: true }), body), c = randomUUID();
    return this.db.as(me, async (q) => {
      await this.matter(q, m); this.when(b, (await q("select today_india()::text as d"))[0].d); if (b.clientId) await this.onCase(q, m, b.clientId);
      if (!b.clientId && !b.who) throw new BadRequestException("Say who this was with.");
      const talk: Talk = { subject: b.subject, who: b.who ?? "", text: b.text ?? "" };
      await q("insert into contacts (id, firm_id, matter_id, client_id, kind, on_date, lawyers_only, body, made_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [c, me.firmId, m, b.clientId || null, b.kind, b.date, b.lawyersOnly ?? false, (await this.findings.key(q, me, m)).sealText(`ct/${c}`, JSON.stringify(talk)), me.userId]);
      await audit(q, me, "contact.added", { matterId: m, entityId: c, detail: { kind: TALK[b.kind], date: b.date } });
      return { id: c };
    });
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Patch("matters/:id/contacts/:c")
  change(@Me() me: Session, @Param("id") m: string, @Param("c") c: string, @Body() body: unknown) {
    const b = parse(FIELDS.partial().extend({ rev: z.number().int() }), body);
    return this.db.as(me, async (q) => {
      const x = await this.one(q, m, c); this.may(x); this.when(b, (await q("select today_india()::text as d"))[0].d); if (b.clientId && b.clientId !== x.client_id) await this.onCase(q, m, b.clientId);
      const k = await this.findings.key(q, me, m), old = JSON.parse(k.openText(`ct/${c}`, x.body)) as Talk, now: Talk = { subject: b.subject ?? old.subject, who: b.who ?? old.who, text: b.text ?? old.text }, client = b.clientId === undefined ? x.client_id : b.clientId || null;
      if (!client && !now.who) throw new BadRequestException("Say who this was with.");
      // The summary rests on the notes, so it goes only when they change.
      const changed = JSON.stringify(now) !== JSON.stringify({ subject: old.subject, who: old.who, text: old.text });
      const done = await q("update contacts set kind = coalesce($2, kind), on_date = coalesce($3, on_date), client_id = $4, lawyers_only = coalesce($5, lawyers_only) where id = $1 and rev = $6 returning id", [c, b.kind, b.date, client, b.lawyersOnly, b.rev]);
      if (!done.length) throw new BadRequestException("Someone else changed these notes while you were writing. Copy your changes and reload the page.");
      if (changed) await q("update contacts set body = $2 where id = $1", [c, k.sealText(`ct/${c}`, JSON.stringify(now))]);
      await audit(q, me, "contact.changed", { matterId: m, entityId: c, detail: { kind: TALK[(b.kind ?? x.kind) as "call"], date: b.date ?? x.date } });
      return {};
    });
  }
  @Delete("matters/:id/contacts/:c")
  remove(@Me() me: Session, @Param("id") m: string, @Param("c") c: string) {
    return this.db.as(me, async (q) => {
      const x = await this.one(q, m, c); this.may(x); await q("delete from contacts where id = $1", [c]);
      await audit(q, me, "contact.deleted", { matterId: m, entityId: c, detail: { kind: TALK[x.kind as "call"], date: x.date } }); return {};
    });
  }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post("matters/:id/contacts/:c/summary") @HttpCode(200)
  async summarise(@Me() me: Session, @Param("id") m: string, @Param("c") c: string) {
    await this.db.as(me, async (q) => {
      const a = await this.matter(q, m), x = await this.one(q, m, c); this.may(x);
      if (!this.ai) throw new BadRequestException("AI is not set up on this server."); if (!a.ai_allowed) throw new ForbiddenException("AI is turned off for this case.");
      const b = JSON.parse((await this.findings.key(q, me, m)).openText(`ct/${c}`, x.body)) as Talk; if (b.text.length < 40) throw new BadRequestException("Write the notes first.");
      await spend(q);
      if (!(await q("insert into jobs (firm_id, matter_id, contact_id, kind, requested_by) values ($1,$2,$3,'notes',$4) on conflict do nothing returning id", [me.firmId, m, c, me.userId])).length) throw new BadRequestException("This is already being written.");
    });
    this.jobs.kick(); return {};
  }
  @Roles("partner", "senior", "junior") @Post("matters/:id/contacts/:c/check") @HttpCode(200)
  check(@Me() me: Session, @Param("id") m: string, @Param("c") c: string, @Body() body: unknown) {
    const { rev } = parse(z.object({ rev: z.number().int() }), body);
    return this.db.as(me, async (q) => {
      const x = await this.one(q, m, c); this.may(x); if (!x.summary) throw new BadRequestException("There is no summary to check.");
      if (!(await q("update contacts set checked_by = $2, checked_at = now() where id = $1 and rev = $3 and summary = $4 returning id", [c, me.userId, rev, x.summary])).length) throw new BadRequestException("These notes were changed after you opened them. Reload the page.");
      await audit(q, me, "contact.checked", { matterId: m, entityId: c, detail: { kind: TALK[x.kind as "call"], date: x.date } }); return {};
    });
  }

  /** The last contact with a client, in the cases this person may open, and for partners and seniors what is still to be paid. */
  @Get("clients/:id/desk")
  desk(@Me() me: Session, @Param("id") c: string) {
    return this.db.as(me, async (q) => {
      if (!(await q("select 1 from clients where id = $1", [id(c)])).length) throw new NotFoundException("Not found.");
      const rows = await q(`${ROW} where x.client_id = $1 order by x.on_date desc, x.created_at desc, x.id limit 5`, [c]), keys = new Map<string, Awaited<ReturnType<Findings["key"]>>>(), out = [];
      for (const x of rows) { if (!keys.has(x.matter_id)) keys.set(x.matter_id, await this.findings.key(q, me, x.matter_id)); out.push({ id: x.id, matter_id: x.matter_id, kind: x.kind, date: x.date, by: x.by, subject: (JSON.parse(keys.get(x.matter_id)!.openText(`ct/${x.id}`, x.body)) as Talk).subject }); }
      const lead = !me.support && (me.role === "partner" || me.role === "senior"), [f] = lead ? await q("select coalesce(sum(n.total - (select coalesce(sum(p.amount), 0) from fee_payments p where p.fee_note_id = n.id)), 0)::bigint as due, count(*)::int as n from fee_notes n join matters m on m.id = n.matter_id where n.client_id = $1 and n.status = 'issued' and not m.sample", [c]) : [];
      return { contacts: out, fees: f && f.n ? { due: Number(f.due), notes: f.n } : null };
    });
  }
}
