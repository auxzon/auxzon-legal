import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Optional, Param, Post, Put, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { Alerts } from "./alerts";
import { CONFIG, Config } from "./config";
import { audit, Db, Q } from "./db";
import { gstin, RATE, STATES } from "./gst";
import { Fresh, Hook, id, Me, parse, Roles, Session } from "./http";
import { Mail } from "./mail";
import { invoicePdf } from "./pdf";

/** What a payment company tells us. Amounts are in paise. For a refund, `ref` is the id that we gave it. */
export interface PayEvent { id: string; ref: string; kind: "charged" | "failed" | "stopped" | "refunded" | "refund_failed"; amount?: number; payment?: string }
/** The payment company. It keeps the card or UPI details, charges each month or year by itself, and reports what happened. */
export interface Pay {
  /** Sets up a payment for every month, or every twelve. `url` is the company's own page, where the person approves it. */
  start(o: { id: string; plan: string; months: number; total: number; name: string; email: string }): Promise<{ ref: string; url: string }>;
  stop(ref: string): Promise<void>;
  /** Gives money back. Asked twice with the same id, it must pay once. The money counts as given back only when the company reports it. */
  refund(o: { id: string; payment: string; amount: number }): Promise<{ ref: string }>;
  /** Null for a report that does not matter to us. Throws if the signature is wrong. */
  read(raw: Buffer, headers: Request["headers"]): PayEvent | null;
}
export const PAY = Symbol("pay");

/** Stands in for the payment company until there is a contract with one. No money moves. */
export class StandInPay implements Pay {
  private key = randomBytes(32);
  readonly stopped: string[] = [];
  constructor(private web: string) {}
  async start(o: { id: string }) { return { ref: `test_${o.id}`, url: `${this.web}/usage/pay#${o.id}` }; }
  async stop(ref: string) { this.stopped.push(ref); }
  readonly refunds: { id: string; payment: string; amount: number }[] = [];
  async refund(o: { id: string; payment: string; amount: number }) { if (!this.refunds.some((x) => x.id === o.id)) this.refunds.push(o); return { ref: `test_${o.id}` }; }
  private sign(raw: Buffer) { return createHmac("sha256", this.key).update(raw).digest(); }
  read(raw: Buffer, headers: Request["headers"]) {
    const given = Buffer.from(String(headers["x-signature"] ?? ""), "hex"), right = this.sign(raw);
    if (given.length !== right.length || !timingSafeEqual(given, right)) throw new Error("bad signature");
    return JSON.parse(raw.toString()) as PayEvent;
  }
  make(e: Omit<PayEvent, "id"> & { id?: string }) { const raw = Buffer.from(JSON.stringify({ id: randomUUID(), ...e })); return { raw, headers: { "x-signature": this.sign(raw).toString("hex") } }; }
}

/** Places, storage in GB and the monthly AI allowance in US dollars. The website and the All firms page show the same. */
export const PLANS = { solo: { name: "Solo", seats: 1, storage: 50, ai: 10 }, professional: { name: "Professional", seats: 3, storage: 200, ai: 25 }, firm: { name: "Firm", seats: 10, storage: 1000, ai: 60 } } as const;
type Plan = keyof typeof PLANS;
/** Each extra place also adds this much to the monthly AI allowance, in US dollars. */
const PLACE_AI = 5, MOST_EXTRA = 50;
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const line = (max: number) => z.string().trim().max(max).refine((s) => !/[<>]/.test(s), "cannot contain < or >");
const details = z.object({ name: line(200).min(2).transform((s) => s.replace(/\s+/g, " ")), address: line(400).min(5), state: z.string().refine((s) => !!STATES[s], "choose a state"), gstin: z.string().trim().toUpperCase().refine((s) => !s || gstin(s), "this is not a correct GSTIN. Check each letter and number") })
  .refine((d) => !d.gstin || d.gstin.slice(0, 2) === d.state, { path: ["gstin"], message: "belongs to another state than the one chosen" });

/** Drawn from the stored invoice, for the page and for the download of everything. */
export const invoiceFile = async (i: any) => ({ name: `${i.number.replaceAll("/", "-")}.pdf`, file: await invoicePdf({ ...i, plan: `${PLANS[i.plan as Plan].name} plan` + (i.extra ? ` with ${i.extra} extra ${i.extra === 1 ? "place" : "places"}` : ""), rate: RATE, place: (s: string) => `${STATES[s] ?? s} (${s})` }) });
export const INVOICE = "select number, plan, base, cgst, sgst, igst, total, seller, buyer, payment, months, extra, on_date::text as on_date, period_from::text as period_from, period_to::text as period_to from invoices";
export const CREDIT = "select c.number, c.why, c.base, c.cgst, c.sgst, c.igst, c.total, c.seller, c.buyer, c.payment, c.on_date::text as on_date, i.number as against, i.on_date::text as against_on from credit_notes c join invoices i on i.id = c.invoice_id";
export const creditFile = async (n: any) => ({ name: `${n.number.replaceAll("/", "-")}.pdf`, file: await invoicePdf({ ...n, rate: RATE, place: (s: string) => `${STATES[s] ?? s} (${s})` }) });

@Injectable()
export class Billing {
  constructor(@Inject(CONFIG) private c: Config, private db: Db, private mail: Mail, private alerts: Alerts, @Optional() @Inject(PAY) private pay: Pay | null) {}
  price(p: Plan, months = 1, extra = 0) { const month = { solo: this.c.PRICE_SOLO, professional: this.c.PRICE_PROFESSIONAL, firm: this.c.PRICE_FIRM }[p]! + extra * (this.c.PRICE_PLACE ?? 0), base = Math.round(month * (months === 12 ? this.c.YEAR_MONTHS! : 1) * 100); return { base, total: base + Math.round((base * RATE) / 100) }; }

  /** One signed report. An error is passed on, so that the payment company sends the report again. */
  async take(raw: Buffer, headers: Request["headers"]) {
    if (!this.pay) throw new NotFoundException("Not found.");
    let e: PayEvent | null; try { e = this.pay.read(raw, headers); } catch { throw new BadRequestException("The signature is wrong."); }
    if (!e) return;
    if (e.kind === "refunded" || e.kind === "refund_failed") return this.back(e);
    const seller = { name: this.c.SELLER_NAME, address: this.c.SELLER_ADDRESS, gstin: this.c.SELLER_GSTIN, state: this.c.SELLER_GSTIN!.slice(0, 2), sac: this.c.SELLER_SAC };
    const r = await this.db.identity(async (q) => {
      const [r] = await q("select said, firm, emails, invoice, until::text as until, others from bill_event($1,$2,$3,$4,$5,$6)", [e.id, e.ref, e.kind, e.amount ?? null, e.payment ?? null, seller]);
      const action = ({ paid: "billing.paid", late: "billing.paid", failing: "billing.failed", stopped: "billing.stopped" } as Record<string, string>)[r.said];
      if (action) await audit(q, { firmId: r.firm, userId: null, ip: "" }, action, { detail: r.invoice ? { invoice: r.invoice } : {} });
      return r;
    });
    const page = this.mail.page("/usage"), tell = (subject: string, text: string) => { for (const to of r.emails ?? []) this.mail.later(to, subject, `${text}\n\n${page}`); };
    if (r.said === "paid" || r.said === "late") tell(`Payment received: invoice ${r.invoice}`, `Thank you. Your payment for Auxzon Legal came through, and your plan is paid until ${day(r.until)}. Download invoice ${r.invoice} here:`);
    if (r.said === "failing") tell("Your payment did not go through", `The payment for Auxzon Legal did not go through. It is tried again by itself. Your plan keeps working until ${day(r.until)}. Check your card or UPI, or see your plan here:`);
    if (r.said === "stopped") tell("Your payment has stopped", `The payment for Auxzon Legal has stopped, and it will not be tried again. Your plan works until ${day(r.until)}. Nothing is deleted. To go on, choose a plan here:`);
    // The person has paid for a new plan while an older payment was still running.
    for (const ref of r.others ?? []) await this.pay.stop(ref).catch(() => this.alerts.raise("payments", `An older payment could not be stopped. Stop it by hand at the payment company: ${ref}`));
    if (r.others?.length) this.alerts.raise("payments", `A firm changed its plan: ${e.ref}. The older one (${r.others.join(", ")}) was stopped. If days were left on it, the amount waits on the All firms page.`);
    if (r.said === "late") this.alerts.raise("payments", `A payment came in for a plan that was already stopped: ${e.ref}. An invoice was made. The amount waits on the All firms page. Decide whether to give it back.`);
    if (r.said === "unknown" || r.said === "amount") this.alerts.raise("payments", `A payment report did not fit (${r.said === "unknown" ? "nobody here has this payment" : "the amount is not the one agreed"}): ${e.ref}. Nothing was changed. Look at it at the payment company.`);
  }

  /** The company says that money went back, or that it did not. Only then is there a credit note. */
  private async back(e: PayEvent) {
    const known = z.uuid().safeParse(e.ref).success, r = known ? await this.db.identity(async (q) => {
      const [r] = await q("select * from refund_event($1,$2,$3,$4)", [e.id, e.ref, e.kind === "refunded", e.amount ?? null]);
      if (r.said === "refunded" && r.firm) await audit(q, { firmId: r.firm, userId: null, ip: "" }, "billing.refunded", { detail: { invoice: r.note } }); return r;
    }) : { said: "unknown" };
    if (r.said === "refunded") for (const to of r.emails) this.mail.later(to, `Money given back: credit note ${r.note}`, `We have given back ₹${(r.amount / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })} for Auxzon Legal, to the card or account that paid. It can take a few days to arrive. Download credit note ${r.note} here:\n\n${this.mail.page("/usage")}`);
    if (r.said === "failed") this.alerts.raise("payments", "A refund did not go through. It waits on the All firms page again.");
    if (r.said === "unknown" || r.said === "amount") this.alerts.raise("payments", `A report about a refund did not fit (${r.said === "unknown" ? "nobody here asked for it" : "the amount is not the one asked for"}): ${e.ref}. No credit note was made. Look at it at the payment company.`);
  }

  private async now(q: Q) { return (await q("select id, ref, plan, months, extra, seats, base, total, status, paid_to::text as until from subscriptions where status in ('active', 'failing') or (status = 'cancelled' and paid_to >= today_india()) order by status in ('active', 'failing') desc, created_at desc limit 1"))[0]; }
  async see(me: Session) {
    return this.db.as(me, async (q) => ({
      on: !!this.pay, year: this.c.YEAR_MONTHS ?? null, place: this.c.PRICE_PLACE ? this.c.PRICE_PLACE * 100 : null, most: MOST_EXTRA, test: this.pay instanceof StandInPay, rate: RATE, states: STATES,
      plans: this.pay ? (Object.keys(PLANS) as Plan[]).map((p) => ({ id: p, name: PLANS[p].name, seats: PLANS[p].seats, storage: PLANS[p].storage, ...this.price(p) })) : [],
      details: (await q("select name, address, state, gstin from billing_details"))[0] ?? null, now: ((s) => s ? { id: s.id, plan: s.plan, months: s.months, extra: s.extra, seats: s.seats, base: s.base, total: s.total, status: s.status, until: s.until } : null)(await this.now(q)), pending: (await q("select id, plan, months, extra, total from subscriptions where status = 'pending' order by created_at desc limit 1"))[0] ?? null,
      credits: await q("select c.id, c.number, c.on_date::text as date, c.why, c.total, i.number as against from credit_notes c join invoices i on i.id = c.invoice_id order by c.on_date desc, c.number desc"), back: await q("select r.id, r.amount, r.status, i.number as against from refunds r join invoices i on i.id = r.invoice_id where r.status in ('due', 'sent') order by r.created_at"),
      invoices: await q("select id, number, on_date::text as date, period_from::text as from, period_to::text as to, plan, months, extra, total from invoices order by on_date desc, number desc"),
    }));
  }
  save(me: Session, body: unknown) {
    const d = parse(details, body);
    return this.db.as(me, async (q) => { await q("insert into billing_details (firm_id, name, address, state, gstin) values ($1,$2,$3,$4,$5) on conflict (firm_id) do update set name = $2, address = $3, state = $4, gstin = $5, updated_at = now()", [me.firmId, d.name, d.address, d.state, d.gstin]); await audit(q, me, "billing.details"); return {}; });
  }
  async start(me: Session, body: unknown) {
    const { plan, months, extra } = parse(z.object({ plan: z.enum(["solo", "professional", "firm"]), months: z.union([z.literal(1), z.literal(12)]).default(1), extra: z.number().int().min(0).max(MOST_EXTRA).default(0) }), body), want = { ...PLANS[plan], seats: PLANS[plan].seats + extra }, pay = this.pay; if (!pay) throw new NotFoundException("Not found.");
    if (months === 12 && !this.c.YEAR_MONTHS) throw new BadRequestException("Paying for a year is not offered."); if (extra && (!this.c.PRICE_PLACE || plan === "solo")) throw new BadRequestException("Extra places are not offered with this plan.");
    const old = await this.db.as(me, async (q) => {
      const [f] = await q("select plan, plan_until, support, delete_after, (select count(*)::int from users where active) as people, (select used from my_storage()) as used from firms");
      if (f.support) throw new BadRequestException("This firm does not need a plan."); if (f.delete_after) throw new BadRequestException("This account is going to be deleted. Stop that first, under Data and retention.");
      if (!f.plan_until) throw new BadRequestException("Your plan has no last day. Contact Auxzon to change it.");
      if (f.people > want.seats) throw new BadRequestException(`${want.name}${extra ? ` with ${extra} extra` : ""} is for ${want.seats === 1 ? "1 person" : `${want.seats} people`}, and ${f.people} have access now. Choose a larger plan${this.c.PRICE_PLACE && plan !== "solo" ? " or more extra places" : ""}, or end someone's access on the Team page first.`);
      if (Number(f.used) > want.storage * 1e9) throw new BadRequestException(`Your papers take more than the ${want.storage} GB of ${want.name}. Choose a larger plan.`);
      if (!(await q("select 1 from billing_details")).length) throw new BadRequestException("Add the details for your invoice first.");
      const s = await this.now(q); if (s?.status === "active" && s.plan === plan && s.months === months && s.extra === extra) throw new BadRequestException("Your firm already pays for exactly this."); return q("select id, ref from subscriptions where status = 'pending'");
    });
    // One that was begun and not finished is closed, so that nobody pays twice.
    for (const o of old) { await this.stop(o.ref); await this.db.as(me, (q) => q("select cancel_subscription($1)", [o.id])); }
    const { base, total } = this.price(plan, months, extra), sub = randomUUID(); let made: { ref: string; url: string };
    try { made = await pay.start({ id: sub, plan, months, total, name: me.name, email: me.email }); } catch (e: any) { this.alerts.raise("payments", `A payment could not be started: ${e.message}`); throw new BadRequestException("The payment page could not be opened. Nothing was charged. Try again in a few minutes."); }
    await this.db.as(me, async (q) => {
      await q("insert into subscriptions (id, firm_id, ref, plan, seats, allowance, base, total, created_by, months, extra) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [sub, me.firmId, made.ref, plan, want.seats, (want.ai + extra * PLACE_AI) * 1e6, base, total, me.userId, months, extra]);
      await audit(q, me, "billing.started", { detail: { plan, ...(months === 12 && { months }), ...(extra && { extra }) } });
    });
    return { url: made.url };
  }
  private async stop(ref: string) { try { await this.pay!.stop(ref); } catch (e: any) { this.alerts.raise("payments", `A payment could not be stopped: ${e.message}`); throw new BadRequestException("The payment company did not answer, so nothing was cancelled. Try again in a few minutes."); } }
  async cancel(me: Session) {
    if (!this.pay) throw new NotFoundException("Not found.");
    const s = await this.db.as(me, (q) => this.now(q)); if (!s || s.status === "cancelled") throw new BadRequestException("There is no payment to cancel.");
    await this.stop(s.ref);
    const until = await this.db.as(me, async (q) => { const [r] = await q("select cancel_subscription($1)::text as until", [s.id]); await audit(q, me, "billing.cancelled"); return r.until as string | null; });
    if (until) this.mail.later(me.email, "Your plan is cancelled", `No more payments will be taken for Auxzon Legal. Your plan works until ${day(until)}. After that you can still open, download and delete everything, and nothing is deleted by itself.\n\n${this.mail.page("/usage")}`);
    return { until };
  }
  async pdf(me: Session, n: string) {
    const [i] = await this.db.as(me, (q) => q(`${INVOICE} where id = $1`, [id(n)])); if (!i) throw new NotFoundException("Not found.");
    return invoiceFile(i);
  }
  async credit(me: Session, n: string) { const [c] = await this.db.as(me, (q) => q(`${CREDIT} where c.id = $1`, [id(n)])); if (!c) throw new NotFoundException("Not found."); return creditFile(c); }

  // Giving money back. Only our own team, each time with a fresh code.
  invoicesOf(me: Session, f: string) { return this.db.identity((q) => q("select id, number, on_date::text as date, period_from::text as from, period_to::text as to, plan, total, left_ as left from staff_invoices($1,$2)", [me.userId, id(f)])); }
  waiting(me: Session) { return this.db.identity((q) => q("select * from staff_refunds($1)", [me.userId])); }
  async refund(me: Session, body: unknown) {
    if (!this.pay) throw new NotFoundException("Not found."); const b = parse(z.object({ invoice: z.uuid(), amount: z.number().int().min(100), why: line(300).min(3) }), body);
    const [r] = await this.db.identity((q) => q("select * from ask_refund($1,$2,$3,$4)", [me.userId, b.invoice, b.amount, b.why])).catch((e) => { throw e.code === "AX003" ? new BadRequestException("This is more than is left on the invoice.") : e; });
    if (!r) throw new NotFoundException("Not found."); return this.send(me, r.id);
  }
  /** Asks the payment company. If it does not answer, the refund waits, and asking again cannot pay twice. */
  async send(me: Session, r: string) {
    if (!this.pay) throw new NotFoundException("Not found.");
    const [x] = await this.db.identity(async (q) => { const [x] = await q("select * from send_refund($1,$2)", [me.userId, id(r)]); if (x) await this.note(q, me, x.firm_id, "billing.refund_asked"); return [x]; }); if (!x) throw new BadRequestException("This is no longer waiting. Reload the page.");
    let ref: string | null = null; try { ref = (await this.pay.refund({ id: r, payment: x.payment, amount: x.amount })).ref; } catch (e: any) { this.alerts.raise("payments", `A refund could not be started: ${e.message}`); }
    await this.db.identity((q) => q("select refund_sent($1,$2,$3)", [me.userId, r, ref])); if (!ref) throw new BadRequestException("The payment company did not answer. The refund waits here, and you can send it again. It is paid only once."); return {};
  }
  drop(me: Session, r: string) { return this.db.identity(async (q) => { const [x] = await q("select drop_refund($1,$2) as firm", [me.userId, id(r)]); if (!x.firm) throw new BadRequestException("This is no longer waiting. Reload the page."); await this.note(q, me, x.firm, "billing.refund_dropped"); return {}; }); }
  /** In the firm's own activity log, if the firm is still there. */
  private async note(q: Q, me: Session, firmId: string, action: string) { if ((await q("select 1 from firms where id = $1", [firmId])).length) await audit(q, { firmId, userId: me.userId, ip: me.ip, support: me.name }, action, {}); }

  /** The stand-in's buttons. They go through the same door as a real report, signature and all. */
  async play(me: Session, body: unknown) {
    if (!(this.pay instanceof StandInPay)) throw new NotFoundException("Not found.");
    const { id: s, kind } = parse(z.object({ id: z.uuid(), kind: z.enum(["charged", "failed", "stopped"]) }), body); const [x] = await this.db.as(me, (q) => q("select ref, total from subscriptions where id = $1", [s])); if (!x) throw new NotFoundException("Not found.");
    const { raw, headers } = this.pay.make({ ref: x.ref, kind, ...(kind === "charged" && { amount: x.total, payment: `test_${randomUUID()}` }) }); await this.take(raw, headers); return {};
  }
}

@Controller("billing")
export class BillingController {
  constructor(private b: Billing) {}
  @Hook() @Post("events") @HttpCode(200)
  async events(@Req() req: Request & { rawBody?: Buffer }) { await this.b.take(req.rawBody ?? Buffer.alloc(0), req.headers); return {}; }
  @Roles("partner") @Get() see(@Me() me: Session) { return this.b.see(me); }
  @Roles("partner") @Put("details") save(@Me() me: Session, @Body() body: unknown) { return this.b.save(me, body); }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner") @Post("start") @HttpCode(200) start(@Me() me: Session, @Body() body: unknown) { return this.b.start(me, body); }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles("partner") @Post("cancel") @HttpCode(200) cancel(@Me() me: Session) { return this.b.cancel(me); }
  @Roles("partner") @Post("test") @HttpCode(200) play(@Me() me: Session, @Body() body: unknown) { return this.b.play(me, body); }
  @Roles("partner") @Get("credits/:id/pdf")
  async credit(@Me() me: Session, @Param("id") n: string, @Res() res: Response) { const { name, file } = await this.b.credit(me, n); res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"` }).end(file); }
  @Roles("partner") @Get("invoices/:id/pdf")
  async pdf(@Me() me: Session, @Param("id") n: string, @Res() res: Response) { const { name, file } = await this.b.pdf(me, n); res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"` }).end(file); }
}

/** For our support team: money to give back. A firm's name, invoice numbers and amounts, and nothing of its work. */
@Controller("support")
export class RefundsController {
  constructor(private b: Billing) {}
  private staff(me: Session) { if (!me.staff) throw new NotFoundException("Not found."); }
  @Get("refunds") list(@Me() me: Session) { this.staff(me); return this.b.waiting(me); }
  @Get("firms/:firm/invoices") invoices(@Me() me: Session, @Param("firm") f: string) { this.staff(me); return this.b.invoicesOf(me, f); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Fresh() @Post("refunds") @HttpCode(200) ask(@Me() me: Session, @Body() body: unknown) { this.staff(me); return this.b.refund(me, body); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Fresh() @Post("refunds/:r/send") @HttpCode(200) send(@Me() me: Session, @Param("r") r: string) { this.staff(me); return this.b.send(me, r); }
  @Fresh() @Post("refunds/:r/drop") @HttpCode(200) drop(@Me() me: Session, @Param("r") r: string) { this.staff(me); return this.b.drop(me, r); }
}
