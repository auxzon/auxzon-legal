"use client";
import { Download, Pencil, ReceiptText } from "lucide-react";
import { useState } from "react";
import { api, day, PLAN, plural } from "./api";
import { Badge, Dialog, Empty, Field, Form, Panel, Select, useTools } from "./ui";

export const rupees = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN", paise % 100 ? { minimumFractionDigits: 2 } : {});
interface Plan { id: string; name: string; seats: number; storage: number; base: number; total: number }
interface Paid { id: string; plan: string; months: number; extra: number; total: number }
export const paid = (n: Pick<Paid, "plan" | "months" | "extra" | "total">) => `${PLAN[n.plan]}${n.extra ? ` with ${plural(n.extra, "extra place")}` : ""}, ${rupees(n.total)} a ${n.months === 12 ? "year" : "month"} with GST`;
export interface Bill { on: boolean; test: boolean; rate: number; year: number | null; place: number | null; most: number; pending: Paid | null; credits: { id: string; number: string; date: string; why: string; total: number; against: string }[]; back: { id: string; amount: number; status: string; against: string }[]; states: Record<string, string>; plans: Plan[]; details: { name: string; address: string; state: string; gstin: string } | null; now: (Paid & { seats: number; base: number; status: string; until: string | null }) | null; invoices: (Paid & { number: string; date: string; from: string; to: string })[] }

function Details({ b, first, onClose, saved }: { b: Bill; first: boolean; onClose: () => void; saved: () => Promise<unknown> }) {
  const d = b.details;
  return <Dialog title="Invoice details" onClose={onClose}><Form label={first ? "Save and go on" : "Save details"} onCancel={onClose} submit={async (v) => { await api("/billing/details", "PUT", { name: v.name, address: v.address, state: v.state, gstin: v.gstin }); await saved(); }}>
    <p className="soft">These go on your GST invoices. Invoices already made do not change.</p>
    <Field label="Name on the invoice" name="name" defaultValue={d?.name} minLength={2} maxLength={200} autoFocus autoComplete="organization" />
    <label className="field"><span>Address with PIN code</span><textarea name="address" rows={3} required minLength={5} maxLength={400} defaultValue={d?.address} autoComplete="street-address" /></label>
    <Select label="State" name="state" defaultValue={d?.state ?? "32"}>{Object.entries(b.states).sort((x, y) => x[1].localeCompare(y[1])).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
    <Field label="GSTIN" name="gstin" optional defaultValue={d?.gstin} maxLength={15} autoCapitalize="characters" spellCheck={false} hint="Leave it empty if you are not registered for GST." />
  </Form></Dialog>;
}

/** The plan a firm pays for: choosing, cancelling, invoice details and invoices. */
export function Billing({ b, ended, trial, reload }: { b: Bill; ended: boolean; trial: boolean; reload: () => Promise<unknown> }) {
  const { confirm, toast } = useTools(), [want, setWant] = useState<Plan | null>(null), [edit, setEdit] = useState(false), [change, setChange] = useState(false), n = b.now, pays = n?.status === "active" || n?.status === "failing";
  const cancel = () => confirm({ title: "Cancel your plan?", action: "Cancel plan", body: <><p>No more payments will be taken.</p><p>{n!.until ? `What you have paid for goes on until the end of ${day(n!.until)}. ` : ""}After that new work stops. Nothing is deleted, and you can still open, download and delete everything.</p></>, run: async () => { await api("/billing/cancel", "POST"); await reload(); toast("Plan cancelled"); } });
  return <>
    {n && n.status !== "pending" && <Panel title="Payment" flush><ul className="list set">
      <li><span><b>{paid(n)}</b><small>{n.status === "active" ? `Paid until ${day(n.until!)}. The next payment is taken by itself after that.` : n.status === "failing" ? "The last payment did not go through. It is tried again by itself. Check your card or UPI." : `Cancelled. No more payments are taken. It works until the end of ${day(n.until!)}.`}</small></span>
        <Badge tone={n.status === "active" ? "good" : n.status === "failing" ? "bad" : "plain"}>{n.status === "active" ? "Paid" : n.status === "failing" ? "Payment failed" : "Cancelled"}</Badge>{pays && <><button aria-expanded={change} onClick={() => setChange(!change)}>Change plan</button><button onClick={cancel}>Cancel plan</button></>}</li>
      {b.back.map((r) => <li key={r.id}><span><b>{rupees(r.amount)} on invoice {r.against}</b><small>{r.status === "sent" ? "On its way back to the card or account that paid." : "Our team looks at this and decides how much goes back."}</small></span><Badge tone="info">{r.status === "sent" ? "Being given back" : "Being looked at"}</Badge></li>)}
    </ul></Panel>}
    {(!pays || change) && <Panel title={pays ? "Change your plan" : ended || trial ? "Choose a plan" : "Choose your next plan"} note={b.place ? "Professional and Firm can have extra places" : undefined} flush><ul className="list set">
      {b.plans.map((p) => <li key={p.id}><span><b>{p.name}: {rupees(p.base)} a month</b><small>{plural(p.seats, "person", "people")}, {p.storage.toLocaleString("en-IN")} GB of storage. {rupees(p.total)} with {b.rate}% GST.{b.year && b.year < 12 ? ` A year costs ${b.year} months.` : ""}</small></span><button aria-label={`Choose ${p.name}`} onClick={() => setWant(p)}>Choose</button></li>)}
    </ul></Panel>}
    <Panel title="Invoices" flush action={<button onClick={() => setEdit(true)}><Pencil size={16} aria-hidden="true" />Invoice details</button>}>{!b.invoices.length ? <Empty icon={ReceiptText} title="No invoices yet"><p>Each payment makes a GST invoice, which you can download here.</p></Empty> :
      <div className="grid"><table className="tight"><thead><tr><th>Invoice</th><th>Date</th><th>Paid for</th><th className="num">Amount</th><th><span className="hide">Actions</span></th></tr></thead>
        <tbody>{b.invoices.map((i) => <tr key={i.id}><td className="main">{i.number}</td><td data-l="Date">{day(i.date)}</td><td data-l="Paid for">{PLAN[i.plan]}{i.extra ? ` + ${plural(i.extra, "place")}` : ""}, {day(i.from)} to {day(i.to)}</td><td className="num" data-l="Amount">{rupees(i.total)}</td><td className="end"><a className="icon" href={`/api/billing/invoices/${i.id}/pdf`} download aria-label={`Download invoice ${i.number}`} title="Download invoice"><Download size={16} /></a></td></tr>)}</tbody></table></div>}</Panel>
    {!!b.credits.length && <Panel title="Money given back" flush><div className="grid"><table className="tight"><thead><tr><th>Credit note</th><th>Date</th><th>For</th><th className="num">Amount</th><th><span className="hide">Actions</span></th></tr></thead>
      <tbody>{b.credits.map((i) => <tr key={i.id}><td className="main">{i.number}<small>Against {i.against}</small></td><td data-l="Date">{day(i.date)}</td><td data-l="For">{i.why}</td><td className="num" data-l="Amount">{rupees(i.total)}</td><td className="end"><a className="icon" href={`/api/billing/credits/${i.id}/pdf`} download aria-label={`Download credit note ${i.number}`} title="Download credit note"><Download size={16} /></a></td></tr>)}</tbody></table></div></Panel>}
    {(edit || (want && !b.details)) && <Details b={b} first={!edit} onClose={() => { setEdit(false); setWant(null); }} saved={async () => { await reload(); if (edit) { setEdit(false); toast("Invoice details saved"); } }} />}
    {want && b.details && !edit && <Choose key={want.id} b={b} want={want} pays={pays} ended={ended} trial={trial} onClose={() => setWant(null)} />}
  </>;
}

/** By the month or the year, with extra places. The server works out the price again. */
function Choose({ b, want, pays, ended, trial, onClose }: { b: Bill; want: Plan; pays: boolean; ended: boolean; trial: boolean; onClose: () => void }) {
  const same = b.now?.plan === want.id ? b.now : null, [months, setMonths] = useState(b.year && same ? same.months : 1), [more, setMore] = useState(String(same?.extra ?? 0)), places = !!b.place && want.id !== "solo", extra = places ? Math.min(b.most, Math.max(0, Math.trunc(Number(more)) || 0)) : 0;
  const base = Math.round((want.base + extra * (b.place ?? 0)) * (months === 12 ? b.year! : 1)), total = base + Math.round((base * b.rate) / 100), every = months === 12 ? "year" : "month";
  return <Dialog title={`${want.name} plan`} onClose={onClose}><Form label="Continue to payment" onCancel={onClose} submit={async () => { location.href = (await api("/billing/start", "POST", { plan: want.id, months, extra })).url; await new Promise(() => {}); }}>
    {b.year && <div className="seg" role="group" aria-label="How often you pay"><button type="button" aria-pressed={months === 1} onClick={() => setMonths(1)}>Each month</button><button type="button" aria-pressed={months === 12} onClick={() => setMonths(12)}>Each year</button></div>}
    {places && <Field label="Extra places" name="extra" type="number" min={0} max={b.most} value={more} onChange={(e) => setMore(e.target.value)} hint={`${want.name} has ${want.seats}. Each extra place is ${rupees(b.place!)} a month before GST, and adds some AI work.`} />}
    <p><b>{rupees(total)} is charged each {every}</b>, by itself, until you cancel. That is {rupees(base)} and {b.rate}% GST.</p>
    <p>The plan starts on the day you pay, for {plural(want.seats + extra, "person", "people")}.{pays ? " The plan you pay for now stops then. Our team works out the days left on it and gives the money for them back." : ended ? "" : trial ? " Days left on your free trial are not added." : " Days left on your plan now are not added. Our team looks at what is due back for them."} You can cancel at any time on this page{months === 12 ? ". The plan then works to the end of the year you paid for" : ""}.</p>
    <p className="soft">The invoice is made out to {b.details!.name}, {b.states[b.details!.state]}. You give your card or UPI details to the payment company, not to us.</p>
  </Form></Dialog>;
}
