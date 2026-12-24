import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Ai, AI } from "./ai";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { id, Me, parse, Roles, Session } from "./http";
import { Jobs } from "./jobs";
import { spend } from "./usage";
import { foot, hearingFacts, letter, TODO } from "./letters";
import { Mail } from "./mail";
import { datesIn } from "./quotes";

const text = (n: number) => z.string().trim().max(n);
const WHY: Record<string, string> = { sent: "This has already been sent.", sending: "This is being sent now.", changed: "The text was changed after you opened it. Read it again before you approve it.", client: "This client is no longer on the case.", address: "The client's email address was changed or taken out. Reload the page and check it." };
const most = async (q: Q) => `Your firm has reached the limit of ${(await q("select plan from firms"))[0].plan === "trial" ? 20 : 200} emails to clients in a day. Try again tomorrow.`;

@Controller("matters/:id/updates")
export class UpdatesController {
  constructor(private db: Db, private findings: Findings, private jobs: Jobs, private mail: Mail, @Optional() @Inject(AI) private ai: Ai | null) {}
  private async matter(q: Q, m: string) { const [c] = await q("select id, title, ai_allowed from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found."); return c; }
  private async one(q: Q, m: string, u: string) {
    const [x] = await q(`select x.*, x.status = 'sending' and x.approved_at < now() - interval '3 minutes' as stuck, c.name as client, c.email, b.name as by, a.name as approver, f.name as firm, j.status as job, j.message from client_updates x join users b on b.id = x.made_by join firms f on f.id = x.firm_id
      left join clients c on c.id = x.client_id left join users a on a.id = x.approved_by left join lateral (select status, message from jobs where update_id = x.id order by created_at desc, id limit 1) j on true where x.id = $1 and x.matter_id = $2`, [id(u), id(m)]);
    if (!x) throw new NotFoundException("Not found."); return x;
  }
  private checkAi(c: any) { if (!this.ai) throw new BadRequestException("AI is not set up on this server."); if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case."); }
  private ask(q: Q, me: Session, m: string, u: string) { return q("insert into jobs (firm_id, matter_id, update_id, kind, requested_by) values ($1,$2,$3,'update',$4) on conflict do nothing returning id", [me.firmId, m, u, me.userId]); }

  @Get()
  list(@Me() me: Session, @Param("id") m: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m), rows = await q(`select x.id, x.lang, x.origin, x.status, x.how, x.body, x.sent_to, x.created_at, x.sent_at, c.name as client, b.name as by, a.name as approver, h.on_date::text as date, j.status as job from client_updates x join users b on b.id = x.made_by
        left join clients c on c.id = x.client_id left join users a on a.id = x.approved_by left join hearings h on h.id = x.hearing_id left join lateral (select status from jobs where update_id = x.id order by created_at desc, id limit 1) j on true where x.matter_id = $1 order by x.created_at desc, x.id`, [m]), k = rows.length ? await this.findings.key(q, me, m) : null;
      return { ai: !!this.ai, allowed: c.ai_allowed, clients: await q("select c.id, c.name, c.email from parties p join clients c on c.id = p.client_id where p.matter_id = $1 order by p.created_at, c.id", [m]),
        hearings: await q("select id, on_date::text as date, purpose from hearings where matter_id = $1 and result <> '' order by on_date desc, id limit 50", [m]),
        updates: rows.map(({ body, sent_to, ...x }) => ({ ...x, written: !!body, client: sent_to ? JSON.parse(k!.openText(`us/${x.id}`, sent_to)).name : x.client })) };
    });
  }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post()
  async add(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(z.object({ clientId: z.string().uuid(), hearingId: z.union([z.literal(""), z.string().uuid()]).nullish(), lang: z.enum(["en", "ml"]), note: text(2000).default(""), ai: z.boolean() }), body), u = randomUUID();
    await this.db.as(me, async (q) => {
      const c = await this.matter(q, m); if (b.ai) { this.checkAi(c); await spend(q); }
      const [p] = await q("select c.name, f.name as firm from parties p join clients c on c.id = p.client_id join firms f on f.id = p.firm_id where p.matter_id = $1 and p.client_id = $2", [m, b.clientId]); if (!p) throw new BadRequestException("Choose a client who is on this case.");
      const f = await hearingFacts(q, m, b.hearingId || null); if (b.hearingId && !f.hearing?.result) throw new BadRequestException("Enter what happened at that hearing first.");
      if (b.ai && !f.hearing && !b.note) throw new BadRequestException("Choose a hearing, or write what to tell the client.");
      const k = await this.findings.key(q, me, m), own = b.ai ? null : k.sealText(`u/${u}`, JSON.stringify(letter(b.lang, p.name, TODO, p.firm)));
      await q("insert into client_updates (id, firm_id, matter_id, client_id, hearing_id, lang, origin, note, body, made_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [u, me.firmId, m, b.clientId, f.hearing?.id ?? null, b.lang, b.ai ? "ai" : "person", k.sealText(`un/${u}`, b.note), own, me.userId]);
      if (b.ai) await this.ask(q, me, m, u);
      await audit(q, me, "update.started", { matterId: m, entityId: u, detail: { name: p.name } });
    });
    if (b.ai) this.jobs.kick();
    return { id: u };
  }
  @Get(":u")
  get(@Me() me: Session, @Param("id") m: string, @Param("u") u: string) {
    return this.db.as(me, async (q) => {
      const c = await this.matter(q, m), x = await this.one(q, m, u), k = await this.findings.key(q, me, m), f = await hearingFacts(q, m, x.hearing_id), note = k.openText(`un/${u}`, x.note), b = x.body ? JSON.parse(k.openText(`u/${u}`, x.body)) as { subject: string; text: string } : null;
      const to = x.sent_to ? JSON.parse(k.openText(`us/${u}`, x.sent_to)) as { name: string; email: string } : null, open = x.status !== "sent";
      // Dates in the text that nobody has entered. Worked out each time, so a date that was moved since shows up too.
      const known = new Set([...datesIn(`${f.hearing?.result ?? ""}\n${note}`), ...(await q("select on_date::text as d from hearings where matter_id = $1", [m])).map((h) => h.d as string)]), said = b ? datesIn(`${b.subject}\n${b.text}`) : new Set<string>();
      return { id: u, matter: c.title, lang: x.lang, origin: x.origin, status: x.status, stuck: x.stuck, how: x.how, rev: x.rev, by: x.by, at: x.created_at, approver: x.approver, sentAt: x.sent_at, client: open || !to ? x.client : to.name, email: open || !to ? x.email : to.email,
        job: x.job, message: x.message, note, hearing: f.hearing, next: f.next, ...b, foot: foot(x.firm, x.approver && !open ? x.approver : me.name),
        ...(b && open && { strange: [...said].filter((d) => !known.has(d)).sort(), silent: f.next[0] && !said.has(f.next[0].date) ? f.next[0].date : null, todo: b.text.includes(TODO) }) };
    });
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Patch(":u")
  change(@Me() me: Session, @Param("id") m: string, @Param("u") u: string, @Body() body: unknown) {
    const b = parse(z.object({ rev: z.number().int(), subject: text(200).min(1).transform((s) => s.replace(/\s+/g, " ")), text: text(8000).min(1) }), body);
    return this.db.as(me, async (q) => {
      const x = await this.one(q, m, u); if (!["draft", "failed"].includes(x.status)) throw new BadRequestException(WHY[x.status]!); if (!x.body || x.rev !== b.rev) throw new BadRequestException("Someone else changed this text while you were writing. Copy your changes and reload the page.");
      const done = await q("update client_updates set body = $2 where id = $1 and rev = $3 returning rev", [u, (await this.findings.key(q, me, m)).sealText(`u/${u}`, JSON.stringify({ subject: b.subject, text: b.text })), b.rev]);
      if (!done.length) throw new BadRequestException("Someone else changed this text while you were writing. Copy your changes and reload the page.");
      await audit(q, me, "update.changed", { matterId: m, entityId: u, detail: { name: x.client } });
      return { rev: done[0]!.rev };
    });
  }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post(":u/again") @HttpCode(200)
  async again(@Me() me: Session, @Param("id") m: string, @Param("u") u: string) {
    await this.db.as(me, async (q) => { this.checkAi(await this.matter(q, m)); await spend(q); const x = await this.one(q, m, u); if (x.body || x.origin !== "ai") throw new BadRequestException("This is already written."); if (!(await this.ask(q, me, m, u)).length) throw new BadRequestException("This is already being written."); });
    this.jobs.kick(); return {};
  }
  /** Approves exactly the text and the address that the person saw, and sends it. `other` only records that it was given in another way. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior") @Post(":u/send") @HttpCode(200)
  async send(@Me() me: Session, @Param("id") m: string, @Param("u") u: string, @Body() body: unknown) {
    const b = parse(z.object({ rev: z.number().int(), how: z.enum(["email", "other"]), email: z.string().max(254).default("") }), body);
    const x = await this.db.as(me, async (q) => {
      const x = await this.one(q, m, u), k = await this.findings.key(q, me, m); if (!x.body) throw new BadRequestException(WHY.changed!);
      const t = JSON.parse(k.openText(`u/${u}`, x.body)) as { subject: string; text: string }; if (x.status !== "sent" && t.text.includes(TODO)) throw new BadRequestException("Write what happened first.");
      const [{ said }] = await q("select approve_update($1,$2,$3,$4,$5) as said", [u, b.rev, b.how, b.email, k.sealText(`us/${u}`, JSON.stringify({ name: x.client, email: b.how === "email" ? b.email : "" }))]) as [any]; if (said !== "ok") throw new BadRequestException(said === "limit" ? await most(q) : WHY[said]!);
      await audit(q, me, b.how === "email" ? "update.approved" : "update.given", { matterId: m, entityId: u, detail: { name: x.client } });
      return { ...t, firm: x.firm as string, client: x.client as string };
    });
    if (b.how === "other") return {};
    let ok = true;
    try { await this.mail.send(b.email, x.subject, x.text + foot(x.firm, me.name), { name: x.firm, replyTo: me.email }); } catch (e: any) { ok = false; console.error("An update to a client could not be sent:", e?.message); }
    await this.db.as(me, async (q) => { await q("select update_sent($1, $2)", [u, ok]); await audit(q, me, ok ? "update.sent" : "update.failed", { matterId: m, entityId: u, detail: { name: x.client } }); });
    if (!ok) throw new BadRequestException("The email could not be sent. Check the address and try again.");
    return {};
  }
  @Roles("partner", "senior", "junior") @Delete(":u")
  remove(@Me() me: Session, @Param("id") m: string, @Param("u") u: string) {
    return this.db.as(me, async (q) => {
      const x = await this.one(q, m, u); if (!(await q("delete from client_updates where id = $1 returning id", [u])).length) throw new BadRequestException("What was sent to a client stays on the case.");
      await audit(q, me, "update.deleted", { matterId: m, entityId: u, detail: { name: x.client } }); return {};
    });
  }
}
