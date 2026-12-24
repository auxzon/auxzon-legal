import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Optional, Param, Post, Put, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { Alerts } from "./alerts";
import { CONFIG, Config } from "./config";
import { audit, Db, Q } from "./db";
import { gstin, RATE, STATES } from "./gst";
import { Hook, id, Me, parse, Roles, Session } from "./http";
import { Mail } from "./mail";
import { invoicePdf } from "./pdf";

/** What a payment company tells us. Amounts are in paise. */
export interface PayEvent { id: string; ref: string; kind: "charged" | "failed" | "stopped"; amount?: number; payment?: string }
/** The payment company. It keeps the card or UPI details, charges each month by itself, and reports what happened. */
export interface Pay {
  /** Sets up a monthly payment. `url` is the company's own page, where the person approves it. */
  start(o: { id: string; plan: string; total: number; name: string; email: string }): Promise<{ ref: string; url: string }>;
  stop(ref: string): Promise<void>;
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
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const line = (max: number) => z.string().trim().max(max).refine((s) => !/[<>]/.test(s), "cannot contain < or >");
const details = z.object({ name: line(200).min(2).transform((s) => s.replace(/\s+/g, " ")), address: line(400).min(5), state: z.string().refine((s) => !!STATES[s], "choose a state"), gstin: z.string().trim().toUpperCase().refine((s) => !s || gstin(s), "this is not a correct GSTIN. Check each letter and number") })
  .refine((d) => !d.gstin || d.gstin.slice(0, 2) === d.state, { path: ["gstin"], message: "belongs to another state than the one chosen" });

/** Drawn from the stored invoice, for the page and for the download of everything. */
export const invoiceFile = async (i: any) => ({ name: `${i.number.replaceAll("/", "-")}.pdf`, file: await invoicePdf({ ...i, plan: PLANS[i.plan as Plan].name, rate: RATE, place: (s: string) => `${STATES[s] ?? s} (${s})` }) });
export const INVOICE = "select number, plan, base, cgst, sgst, igst, total, seller, buyer, payment, on_date::text as on_date, period_from::text as period_from, period_to::text as period_to from invoices";

@Injectable()
export class Billing {
  constructor(@Inject(CONFIG) private c: Config, private db: Db, private mail: Mail, private alerts: Alerts, @Optional() @Inject(PAY) private pay: Pay | null) {}
  price(p: Plan) { const base = { solo: this.c.PRICE_SOLO, professional: this.c.PRICE_PROFESSIONAL, firm: this.c.PRICE_FIRM }[p]! * 100; return { base, total: base + (base * RATE) / 100 }; }

  /** One signed report. An error is passed on, so that the payment company sends the report again. */
  async take(raw: Buffer, headers: Request["headers"]) {
    if (!this.pay) throw new NotFoundException("Not found.");
    let e: PayEvent | null; try { e = this.pay.read(raw, headers); } catch { throw new BadRequestException("The signature is wrong."); }
    if (!e) return;
    const seller = { name: this.c.SELLER_NAME, address: this.c.SELLER_ADDRESS, gstin: this.c.SELLER_GSTIN, state: this.c.SELLER_GSTIN!.slice(0, 2), sac: this.c.SELLER_SAC };
    const r = await this.db.identity(async (q) => {
      const [r] = await q("select said, firm, emails, invoice, until::text as until, others from bill_event($1,$2,$3,$4,$5,$6)", [e.id, e.ref, e.kind, e.amount ?? null, e.payment ?? null, seller]);
      const action = ({ paid: "billing.paid", late: "billing.paid", failing: "billing.failed", stopped: "billing.stopped" } as Record<string, string>)[r.said];
      if (action) await audit(q, { firmId: r.firm, userId: null, ip: "" }, action, { detail: r.invoice ? { invoice: r.invoice } : {} });
      return r;
    });
    const page = this.mail.page("/usage"), tell = (subject: string, text: string) => { for (const to of r.emails ?? []) this.mail.later(to, subject, `${text}\n\n${page}`); };
    if (r.said === "paid" || r.said === "late") tell(`Payment received: invoice ${r.invoice}`, `Thank you. Your payment for Auxzon Legal came through, and your plan is paid until ${day(r.until)}. Download invoice ${r.invoice} here:`);
    if (r.said === "failing") tell("Your payment did not go through", `The monthly payment for Auxzon Legal did not go through. It is tried again by itself. Your plan keeps working until ${day(r.until)}. Check your card or UPI, or see your plan here:`);
    if (r.said === "stopped") tell("Your monthly payment has stopped", `The monthly payment for Auxzon Legal has stopped, and it will not be tried again. Your plan works until ${day(r.until)}. Nothing is deleted. To go on, choose a plan here:`);
    // The person has paid for a new plan while an older payment was still running.
    for (const ref of r.others ?? []) await this.pay.stop(ref).catch(() => this.alerts.raise("payments", `An older monthly payment could not be stopped. Stop it by hand at the payment company: ${ref}`));
    if (r.others?.length) this.alerts.raise("payments", `A firm paid for a second plan while one was running: ${e.ref}. The older one (${r.others.join(", ")}) was stopped here. Decide whether to give money back.`);
    if (r.said === "late") this.alerts.raise("payments", `A payment came in for a plan that was already stopped: ${e.ref}. An invoice was made. Decide whether to give the money back.`);
    if (r.said === "unknown" || r.said === "amount") this.alerts.raise("payments", `A payment report did not fit (${r.said === "unknown" ? "nobody here has this payment" : "the amount is not the one agreed"}): ${e.ref}. Nothing was changed. Look at it at the payment company.`);
  }

  private async now(q: Q) { return (await q("select id, ref, plan, base, total, status, paid_to::text as until from subscriptions where status in ('pending', 'active', 'failing') or (status = 'cancelled' and paid_to >= today_india()) order by status in ('active', 'failing') desc, created_at desc limit 1"))[0]; }
  async see(me: Session) {
    return this.db.as(me, async (q) => ({
      on: !!this.pay, test: this.pay instanceof StandInPay, rate: RATE, states: STATES,
      plans: this.pay ? (Object.keys(PLANS) as Plan[]).map((p) => ({ id: p, name: PLANS[p].name, seats: PLANS[p].seats, storage: PLANS[p].storage, ...this.price(p) })) : [],
      details: (await q("select name, address, state, gstin from billing_details"))[0] ?? null, now: ((s) => s ? { id: s.id, plan: s.plan, base: s.base, total: s.total, status: s.status, until: s.until } : null)(await this.now(q)),
      invoices: await q("select id, number, on_date::text as date, period_from::text as from, period_to::text as to, plan, total from invoices order by on_date desc, number desc"),
    }));
  }
  save(me: Session, body: unknown) {
    const d = parse(details, body);
    return this.db.as(me, async (q) => { await q("insert into billing_details (firm_id, name, address, state, gstin) values ($1,$2,$3,$4,$5) on conflict (firm_id) do update set name = $2, address = $3, state = $4, gstin = $5, updated_at = now()", [me.firmId, d.name, d.address, d.state, d.gstin]); await audit(q, me, "billing.details"); return {}; });
  }
  async start(me: Session, body: unknown) {
    const { plan } = parse(z.object({ plan: z.enum(["solo", "professional", "firm"]) }), body), want = PLANS[plan], pay = this.pay; if (!pay) throw new NotFoundException("Not found.");
    const old = await this.db.as(me, async (q) => {
      const [f] = await q("select plan, plan_until, support, delete_after, (select count(*)::int from users where active) as people, (select used from my_storage()) as used from firms");
      if (f.support) throw new BadRequestException("This firm does not need a plan."); if (f.delete_after) throw new BadRequestException("This account is going to be deleted. Stop that first, under Data and retention.");
      if (!f.plan_until) throw new BadRequestException("Your plan has no last day. Contact Auxzon to change it.");
      if (f.people > want.seats) throw new BadRequestException(`${want.name} is for ${want.seats === 1 ? "1 person" : `${want.seats} people`}, and ${f.people} have access now. Choose a larger plan, or end someone's access on the Team page first.`);
      if (Number(f.used) > want.storage * 1e9) throw new BadRequestException(`Your papers take more than the ${want.storage} GB of ${want.name}. Choose a larger plan.`);
      if (!(await q("select 1 from billing_details")).length) throw new BadRequestException("Add the details for your invoice first.");
      const s = await this.now(q); if (s && ["active", "failing"].includes(s.status)) throw new BadRequestException("Your firm already pays for a plan. Cancel it first, then choose another."); return s?.status === "pending" ? s : null;
    });
    // One that was begun and not finished is closed, so that nobody pays twice.
    if (old) { await this.stop(old.ref); await this.db.as(me, (q) => q("select cancel_subscription($1)", [old.id])); }
    const { base, total } = this.price(plan), sub = randomUUID(); let made: { ref: string; url: string };
    try { made = await pay.start({ id: sub, plan, total, name: me.name, email: me.email }); } catch (e: any) { this.alerts.raise("payments", `A payment could not be started: ${e.message}`); throw new BadRequestException("The payment page could not be opened. Nothing was charged. Try again in a few minutes."); }
    await this.db.as(me, async (q) => {
      await q("insert into subscriptions (id, firm_id, ref, plan, seats, allowance, base, total, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [sub, me.firmId, made.ref, plan, want.seats, want.ai * 1e6, base, total, me.userId]);
      await audit(q, me, "billing.started", { detail: { plan } });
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
  /** The stand-in's buttons. They go through the same door as a real report, signature and all. */
  async play(me: Session, body: unknown) {
    if (!(this.pay instanceof StandInPay)) throw new NotFoundException("Not found.");
    const { id: s, kind } = parse(z.object({ id: z.uuid(), kind: z.enum(["charged", "failed", "stopped"]) }), body), [x] = await this.db.as(me, (q) => q("select ref, total from subscriptions where id = $1", [s])); if (!x) throw new NotFoundException("Not found.");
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
  @Roles("partner") @Get("invoices/:id/pdf")
  async pdf(@Me() me: Session, @Param("id") n: string, @Res() res: Response) { const { name, file } = await this.b.pdf(me, n); res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"` }).end(file); }
}
