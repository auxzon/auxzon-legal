import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, Db, Q } from "./db";
import { Findings } from "./findings";
import { DAY } from "./hearings";
import { id, Me, parse, Roles, Session, Takes } from "./http";
import { feePdf } from "./pdf";
import { Vault } from "./vault";

export interface CaseFees { today: string; lead: boolean; work: any[]; notes?: any[]; payments?: any[]; sums?: { billed: number; paid: number; due: number; advance: number }; clients?: { id: string; name: string }[] }
export const HOW = { bank: "Bank transfer", upi: "UPI", cheque: "Cheque", cash: "Cash", tds: "Tax deducted (TDS)" } as const;
export interface FeeFrom { name: string; text: string; pay: string; foot: string }
interface NoteBody { lines: { text: string; amount: number }[]; note: string; to?: { name: string; address: string }; from?: FeeFrom }
const text = (n: number) => z.string().trim().max(n), uuid = z.string().uuid(), MONEY = z.number().int().min(1).max(100_000_000_000), DUE = z.union([z.literal(""), DAY]);
const WORK = z.object({ date: DAY, minutes: z.number().int().min(1).max(1440), amount: MONEY, text: text(500).min(1) });
const NOTE = z.object({ clientId: uuid, due: DUE, note: text(2000), lines: z.array(z.object({ text: text(500).min(1), amount: MONEY })).min(1, "Add at least one line.").max(100) });
const PAID = "coalesce((select sum(p.amount) from fee_payments p where p.fee_note_id = n.id), 0)::bigint";
const NOTES = `select n.id, n.matter_id, n.status, n.number, n.on_date::text as date, n.due::text as due, n.total, ${PAID} as paid, n.rev, n.client_id, n.created_at, n.issued_at, c.name as client, u.name as by, i.name as issued_by, n.status = 'issued' and n.due < today_india() and ${PAID} < n.total as late
  from fee_notes n join users u on u.id = n.made_by left join users i on i.id = n.issued_by left join clients c on c.id = n.client_id`;
const WORKED = "select w.id, w.matter_id, w.kind, w.on_date::text as date, w.minutes, w.amount, w.body, w.user_id = ctx_user() as mine, u.name as by, w.fee_note_id as note from work w join users u on u.id = w.user_id";
const WHY: Record<string, string> = { done: "This has already been issued or cancelled.", changed: "The fee note was changed after you opened it. Read it again before you issue it.", sample: "This is the sample case, so its fee note cannot be issued. It would use up one of your firm's numbers.", client: "This client is no longer on the case.", due: "The day to pay by has passed. Change it first.", paid: "A payment is entered on this fee note. Take the payment off it first." };
const lead = (me: Session) => !me.support && (me.role === "partner" || me.role === "senior"), sum = (l: { amount: number }[]) => l.reduce((n, x) => n + x.amount, 0);
const fits = (e: any) => { throw e?.code === "AX003" ? new BadRequestException("Choose a fee note that has been issued.") : e?.code === "AX004" ? new BadRequestException("This is more than is still to be paid on that fee note. Enter the rest as money held in advance.") : e; };

/** Reads fees for the screens and for the downloaded copy of a case. */
@Injectable()
export class Fees {
  constructor(private findings: Findings, private vault: Vault) {}
  async matter(q: Q, m: string) { const [c] = await q("select id, title, sample from matters where id = $1", [id(m)]); if (!c) throw new NotFoundException("Not found."); return c; }
  async one(q: Q, m: string, n: string) { const [x] = await q(`${NOTES} where n.id = $1 and n.matter_id = $2`, [id(n), id(m)]); if (!x) throw new NotFoundException("Not found."); return x; }
  today(q: Q) { return q("select today_india()::text as d").then(([r]) => r.d as string); }
  async from(q: Q, me: Session): Promise<FeeFrom & { set: boolean }> {
    const [s] = await q("select f.name, x.body from firms f left join fee_settings x on x.id = f.id"), b = s.body ? JSON.parse(this.vault.openFees(me.firmId, s.body)) as FeeFrom : null;
    return { name: b?.name || s.name, text: b?.text ?? "", pay: b?.pay ?? "", foot: b?.foot ?? "", set: !!b };
  }
  /** The words of each entry, opened with the key of its own case. */
  async open(q: Q, me: Session, rows: any[]) {
    const keys = new Map<string, Awaited<ReturnType<Findings["key"]>>>(), out = [];
    for (const { body, amount, ...x } of rows) { if (!keys.has(x.matter_id)) keys.set(x.matter_id, await this.findings.key(q, me, x.matter_id)); out.push({ ...x, amount: amount === null ? null : Number(amount), text: keys.get(x.matter_id)!.openText(`w/${x.id}`, body) }); }
    return out;
  }
  money = (r: any) => ({ ...r, total: Number(r.total), paid: Number(r.paid) });
  /** All that a person may see of a case's fees. */
  async ofCase(q: Q, me: Session, m: string): Promise<CaseFees> {
    await this.matter(q, m); const work = await this.open(q, me, await q(`${WORKED} where w.matter_id = $1 order by w.on_date desc, w.created_at desc, w.id`, [m])), base = { today: await this.today(q), work, lead: lead(me) };
    if (!lead(me)) return base;
    const k = await this.findings.key(q, me, m), notes = (await q(`${NOTES} where n.matter_id = $1 order by n.status = 'draft' desc, n.issued_at desc, n.created_at desc, n.id`, [m])).map(this.money);
    const payments = (await q("select p.id, p.on_date::text as date, p.amount, p.how, p.body, p.fee_note_id as note, n.number, u.name as by from fee_payments p join users u on u.id = p.made_by left join fee_notes n on n.id = p.fee_note_id where p.matter_id = $1 order by p.on_date desc, p.created_at desc, p.id", [m])).map(({ body, ...p }) => ({ ...p, amount: Number(p.amount), ref: k.openText(`fp/${p.id}`, body) }));
    const issued = notes.filter((n) => n.status === "issued"), billed = issued.reduce((n, x) => n + x.total, 0), paid = issued.reduce((n, x) => n + x.paid, 0);
    return { ...base, notes, payments, sums: { billed, paid, due: billed - paid, advance: sum(payments.filter((p) => !p.note)) }, clients: await q("select c.id, c.name from parties p join clients c on c.id = p.client_id where p.matter_id = $1 order by p.created_at, c.id", [m]) };
  }
  /** A draft shows the client's and the firm's details as they are now. An issued one keeps those of its day. */
  async full(q: Q, me: Session, m: string, n: string) {
    const x = this.money(await this.one(q, m, n)), [raw] = await q("select n.body, c.name, c.address from fee_notes n left join clients c on c.id = n.client_id where n.id = $1", [n]), k = await this.findings.key(q, me, m), b = JSON.parse(k.openText(`fn/${n}`, raw.body)) as NoteBody;
    const { set, ...from } = await this.from(q, me); return { x, k, b, set, to: b.to ?? { name: raw.name ?? "", address: raw.address ?? "" }, from: b.from ?? from };
  }
  /** Used by the download of a whole case as well. */
  async file(q: Q, me: Session, m: string, n: string) {
    const c = await this.matter(q, m), { x, b, to, from } = await this.full(q, me, m, n);
    return { name: `${x.number ? x.number.replaceAll("/", "-") : "Draft fee note"}.pdf`, make: () => feePdf({ number: x.number, status: x.status, date: x.date, due: x.due, total: x.total, lines: b.lines, note: b.note, to, from, matter: c.title }) };
  }
}

/** Time, expenses, fee notes and payments. No tax is worked out: what a firm has to charge depends on the firm and the client. */
@Controller()
export class FeesController {
  constructor(private db: Db, private findings: Findings, private vault: Vault, private fees: Fees) {}

  @Get("matters/:id/fees") list(@Me() me: Session, @Param("id") m: string) { return this.db.as(me, (q) => this.fees.ofCase(q, me, m)); }

  /** Each person enters their own time and what they paid for the case. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post("matters/:id/work")
  add(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(z.union([WORK.omit({ amount: true }).strict(), WORK.omit({ minutes: true }).strict()]), body), w = randomUUID(), minutes = "minutes" in b ? b.minutes : null, amount = "amount" in b ? b.amount : null;
    return this.db.as(me, async (q) => {
      await this.fees.matter(q, m); if (b.date > await this.fees.today(q)) throw new BadRequestException("This day has not come yet.");
      await q("insert into work (id, firm_id, matter_id, kind, on_date, minutes, amount, body, user_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [w, me.firmId, m, minutes ? "time" : "expense", b.date, minutes, amount, (await this.findings.key(q, me, m)).sealText(`w/${w}`, b.text), me.userId]);
      await audit(q, me, minutes ? "work.time" : "work.expense", { matterId: m, entityId: w, detail: { date: b.date } });
      return { id: w };
    });
  }
  private async entry(q: Q, m: string, w: string) {
    const [x] = await q("select id, kind, fee_note_id, on_date::text as date from work where id = $1 and matter_id = $2", [id(w), id(m)]); if (!x) throw new NotFoundException("Not found.");
    if (x.fee_note_id) throw new BadRequestException("This is on a fee note. Delete or cancel the fee note first."); return x;
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Patch("matters/:id/work/:w")
  change(@Me() me: Session, @Param("id") m: string, @Param("w") w: string, @Body() body: unknown) {
    const b = parse(WORK.partial(), body);
    return this.db.as(me, async (q) => {
      const x = await this.entry(q, m, w); if (b.date && b.date > await this.fees.today(q)) throw new BadRequestException("This day has not come yet.");
      if (x.kind === "time" ? b.amount !== undefined : b.minutes !== undefined) throw new BadRequestException("Time has minutes, and an expense has an amount.");
      await q("update work set on_date = coalesce($2, on_date), minutes = coalesce($3, minutes), amount = coalesce($4, amount), body = coalesce($5, body) where id = $1", [w, b.date, b.minutes, b.amount, b.text === undefined ? null : (await this.findings.key(q, me, m)).sealText(`w/${w}`, b.text)]);
      await audit(q, me, "work.changed", { matterId: m, entityId: w, detail: { date: b.date ?? x.date } }); return {};
    });
  }
  @Delete("matters/:id/work/:w")
  remove(@Me() me: Session, @Param("id") m: string, @Param("w") w: string) {
    return this.db.as(me, async (q) => { const x = await this.entry(q, m, w); await q("delete from work where id = $1", [w]); await audit(q, me, "work.deleted", { matterId: m, entityId: w, detail: { date: x.date } }); return {}; });
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Roles("partner", "senior") @Post("matters/:id/fee-notes")
  write(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(NOTE.partial({ due: true, note: true }).extend({ work: z.array(uuid).max(500).default([]) }), body), n = randomUUID(), work = [...new Set(b.work)];
    return this.db.as(me, async (q) => {
      await this.fees.matter(q, m); await this.sensible(q, m, b); const k = await this.findings.key(q, me, m), kept: NoteBody = { lines: b.lines, note: b.note ?? "" };
      await q("insert into fee_notes (id, firm_id, matter_id, client_id, due, total, body, made_by) values ($1,$2,$3,$4,$5,$6,$7,$8)", [n, me.firmId, m, b.clientId, b.due || null, sum(b.lines), k.sealText(`fn/${n}`, JSON.stringify(kept)), me.userId]);
      if (work.length && (await q("update work set fee_note_id = $1 where id = any($2) and matter_id = $3 and fee_note_id is null returning id", [n, work, m])).length !== work.length) throw new BadRequestException("Some of this time or these expenses were changed, or put on another fee note. Reload the page.");
      await audit(q, me, "fee.written", { matterId: m, entityId: n }); return { id: n };
    });
  }
  private async sensible(q: Q, m: string, b: { clientId?: string; due?: string; lines?: { amount: number }[] }) {
    if (b.clientId && !(await q("select 1 from parties where matter_id = $1 and client_id = $2", [m, b.clientId])).length) throw new BadRequestException("Choose a client who is on this case.");
    if (b.due && b.due < await this.fees.today(q)) throw new BadRequestException("The day to pay by has already passed.");
    if (b.lines && sum(b.lines) > 100_000_000_000) throw new BadRequestException("The total is too large.");
  }
  @Roles("partner", "senior") @Get("matters/:id/fee-notes/:n")
  see(@Me() me: Session, @Param("id") m: string, @Param("n") n: string) {
    return this.db.as(me, async (q) => {
      const c = await this.fees.matter(q, m), { x, b, k, set, to, from } = await this.fees.full(q, me, m, n);
      return { ...x, matter: c.title, sample: c.sample, today: await this.fees.today(q), lines: b.lines, note: b.note, to, from, set, work: await this.fees.open(q, me, await q(`${WORKED} where w.fee_note_id = $1 order by w.on_date, w.created_at, w.id`, [n])),
        clients: await q("select c.id, c.name from parties p join clients c on c.id = p.client_id where p.matter_id = $1 order by p.created_at, c.id", [m]),
        payments: (await q("select id, on_date::text as date, amount, how, body from fee_payments where fee_note_id = $1 order by on_date, created_at, id", [n])).map(({ body, ...p }) => ({ ...p, amount: Number(p.amount), ref: k.openText(`fp/${p.id}`, body) })) };
    });
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior") @Patch("matters/:id/fee-notes/:n")
  edit(@Me() me: Session, @Param("id") m: string, @Param("n") n: string, @Body() body: unknown) {
    const b = parse(NOTE.partial().extend({ rev: z.number().int() }), body);
    return this.db.as(me, async (q) => {
      const { x, b: old, k } = await this.fees.full(q, me, m, n); if (x.status !== "draft") throw new BadRequestException("What was issued stays as it was. Cancel it and write a new one.");
      await this.sensible(q, m, { ...b, clientId: b.clientId ?? x.client_id }); if (!b.clientId && !x.client_id) throw new BadRequestException(WHY.client!); const now: NoteBody = { lines: b.lines ?? old.lines, note: b.note ?? old.note };
      if (!(await q("update fee_notes set client_id = coalesce($2, client_id), due = case when $3::text is null then due else nullif($3, '')::date end, total = $4, body = $5 where id = $1 and rev = $6 returning rev", [n, b.clientId, b.due ?? null, sum(now.lines), k.sealText(`fn/${n}`, JSON.stringify(now)), b.rev])).length) throw new BadRequestException("Someone else changed this fee note. Reload the page.");
      await audit(q, me, "fee.changed", { matterId: m, entityId: n }); return {};
    });
  }
  @Roles("partner", "senior") @Delete("matters/:id/fee-notes/:n")
  drop(@Me() me: Session, @Param("id") m: string, @Param("n") n: string) {
    return this.db.as(me, async (q) => { await this.fees.one(q, m, n); if (!(await q("delete from fee_notes where id = $1 returning id", [n])).length) throw new BadRequestException("What was issued stays on record. You can cancel it."); await audit(q, me, "fee.deleted", { matterId: m, entityId: n }); return {}; });
  }
  /** Gives the number and fixes the text. Nothing is sent to the client. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior") @Post("matters/:id/fee-notes/:n/issue") @HttpCode(200)
  issue(@Me() me: Session, @Param("id") m: string, @Param("n") n: string, @Body() body: unknown) {
    const { rev } = parse(z.object({ rev: z.number().int() }), body);
    return this.db.as(me, async (q) => {
      const { x, b, k, to, from } = await this.fees.full(q, me, m, n); if (x.status !== "draft") throw new BadRequestException(WHY.done!); if (!to.name) throw new BadRequestException(WHY.client!);
      const [{ said }] = await q("select issue_fee_note($1, $2, $3) as said", [n, rev, k.sealText(`fn/${n}`, JSON.stringify({ ...b, to, from }))]) as [{ said: string }]; if (WHY[said]) throw new BadRequestException(WHY[said]!);
      await audit(q, me, "fee.issued", { matterId: m, entityId: n, detail: { number: said } }); return { number: said };
    });
  }
  @Roles("partner", "senior") @Post("matters/:id/fee-notes/:n/cancel") @HttpCode(200)
  cancel(@Me() me: Session, @Param("id") m: string, @Param("n") n: string) {
    return this.db.as(me, async (q) => {
      const x = await this.fees.one(q, m, n), [{ said }] = await q("select cancel_fee_note($1) as said", [n]) as [{ said: string }]; if (said !== "ok") throw new BadRequestException(x.status === "draft" ? "This is a draft. You can delete it." : WHY[said]!);
      await audit(q, me, "fee.cancelled", { matterId: m, entityId: n, detail: { number: x.number } }); return {};
    });
  }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Roles("partner", "senior") @Takes() @Get("matters/:id/fee-notes/:n/pdf")
  async pdf(@Me() me: Session, @Param("id") m: string, @Param("n") n: string, @Res() res: Response) {
    const f = await this.db.as(me, async (q) => { const f = await this.fees.file(q, me, m, n); await audit(q, me, "fee.downloaded", { matterId: m, entityId: n }); return f; });
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${f.name}"` }).end(await f.make());
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Roles("partner", "senior") @Post("matters/:id/payments")
  pay(@Me() me: Session, @Param("id") m: string, @Body() body: unknown) {
    const b = parse(z.object({ date: DAY, amount: MONEY, how: z.enum(["bank", "upi", "cheque", "cash", "tds"]), ref: text(200).default(""), noteId: z.union([z.literal(""), uuid]).nullish() }), body), p = randomUUID();
    return this.db.as(me, async (q) => {
      await this.fees.matter(q, m); if (b.date > await this.fees.today(q)) throw new BadRequestException("This day has not come yet."); if (b.noteId) await this.fees.one(q, m, b.noteId);
      await q("insert into fee_payments (id, firm_id, matter_id, fee_note_id, on_date, amount, how, body, made_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [p, me.firmId, m, b.noteId || null, b.date, b.amount, b.how, (await this.findings.key(q, me, m)).sealText(`fp/${p}`, b.ref), me.userId]).catch(fits);
      await audit(q, me, "payment.added", { matterId: m, entityId: p, detail: { date: b.date } }); return { id: p };
    });
  }
  /** Money held in advance is put on a fee note, or taken off it again. */
  @Roles("partner", "senior") @Patch("matters/:id/payments/:p")
  move(@Me() me: Session, @Param("id") m: string, @Param("p") p: string, @Body() body: unknown) {
    const b = parse(z.object({ noteId: z.union([z.literal(""), uuid]) }), body);
    return this.db.as(me, async (q) => {
      if (b.noteId) await this.fees.one(q, m, b.noteId);
      if (!(await q("update fee_payments set fee_note_id = $3 where id = $1 and matter_id = $2 returning id", [id(p), id(m), b.noteId || null]).catch(fits) as any[]).length) throw new NotFoundException("Not found.");
      await audit(q, me, "payment.moved", { matterId: m, entityId: p }); return {};
    });
  }
  @Roles("partner", "senior") @Delete("matters/:id/payments/:p")
  unpay(@Me() me: Session, @Param("id") m: string, @Param("p") p: string) {
    return this.db.as(me, async (q) => { const [x] = await q("delete from fee_payments where id = $1 and matter_id = $2 returning on_date::text as date, amount", [id(p), id(m)]); if (!x) throw new NotFoundException("Not found."); await audit(q, me, "payment.deleted", { matterId: m, entityId: p, detail: { date: x.date, amount: `Rs. ${(Number(x.amount) / 100).toLocaleString("en-IN")}` } }); return {}; });
  }

  /** One month across all cases the person may open. The sample case is left out. */
  @Get("fees")
  all(@Me() me: Session, @Query() query: unknown) {
    const b = parse(z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/).optional() }), query);
    return this.db.as(me, async (q) => {
      const today = await this.fees.today(q), month = b.month ?? today.slice(0, 7), first = `${month}-01`, inMonth = (c: string) => `${c} >= $1::date and ${c} < $1::date + interval '1 month'`;
      const rows = await q(`${WORKED} join matters m on m.id = w.matter_id where not m.sample and ${inMonth("w.on_date")} order by w.on_date desc, w.created_at desc, w.id limit 1000`, [first]), titles = new Map((await q("select id, title from matters where not sample")).map((x) => [x.id, x.title as string]));
      const work = (await this.fees.open(q, me, rows)).map((w) => ({ ...w, matter: titles.get(w.matter_id)! })), base = { today, month, work, lead: lead(me) }; if (!lead(me)) return base;
      const notes = (await q(`${NOTES} join matters m on m.id = n.matter_id where not m.sample and (n.status = 'draft' or (n.status = 'issued' and ${PAID} < n.total)) order by n.status = 'draft', n.due nulls last, n.on_date, n.id limit 500`)).map(this.fees.money).map((n) => ({ ...n, matter: titles.get(n.matter_id)! }));
      const [s] = await q(`select (select coalesce(sum(n.total), 0) from fee_notes n join matters m on m.id = n.matter_id where not m.sample and n.status = 'issued' and ${inMonth("n.on_date")})::bigint as billed, (select coalesce(sum(p.amount), 0) from fee_payments p join matters m on m.id = p.matter_id where not m.sample and ${inMonth("p.on_date")})::bigint as received,
        (select coalesce(sum(n.total - ${PAID}), 0) from fee_notes n join matters m on m.id = n.matter_id where not m.sample and n.status = 'issued')::bigint as due, (select coalesce(sum(w.minutes), 0) from work w join matters m on m.id = w.matter_id where not m.sample and w.fee_note_id is null)::int as unbilled`, [first]);
      return { ...base, notes, sums: { billed: Number(s.billed), received: Number(s.received), due: Number(s.due), unbilled: s.unbilled } };
    });
  }
  @Roles("partner", "senior") @Get("fees/details") details(@Me() me: Session) { return this.db.as(me, (q) => this.fees.from(q, me)); }
  @Roles("partner") @Put("fees/details")
  save(@Me() me: Session, @Body() body: unknown) {
    const b: FeeFrom = parse(z.object({ name: text(200).min(2), text: text(1000), pay: text(1000), foot: text(500) }), body);
    return this.db.as(me, async (q) => { await q("insert into fee_settings (id, body) values ($1, $2) on conflict (id) do update set body = excluded.body", [me.firmId, this.vault.sealFees(me.firmId, JSON.stringify(b))]); await audit(q, me, "fee.details"); return {}; });
  }
}
